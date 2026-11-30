import { Rng } from '../core/rng';
import { World } from '../world/world';
import { B } from '../world/blocks';
import { TileMap, Use } from './tiles';
import { Zoning } from './zoning';
import { City } from './city';
import { TreeSystem } from './life/trees';
import { EventBus } from '../core/events';
import { Plot, Blueprint, Emitter } from '../buildings/blueprint';
import { house, rowhouses, shophouse, apartment } from '../buildings/archetypes/residential';
import { tower } from '../buildings/archetypes/commercial';
import { plazaTownHall, church, factory, farm, park, harbor } from '../buildings/archetypes/special';

export interface Building {
  id: number;
  plot: number;
  type: string;
  level: number;
  label: string;
  residents: number;
  jobs: number;
  born: number;
  /** Packed world voxel indices occupied by this building (for demolition). */
  cells: Int32Array;
  emitters: Emitter[];
  topY: number;
  baseY: number;
  foot: { x0: number; z0: number; x1: number; z1: number };
  alive: boolean;
}

/**
 * Decides what gets built where and when, and applies blueprints to the world.
 * (Milestone 3: instant placement. Construction sites replace `apply` later.)
 */
export class Development {
  buildings: Building[] = [];
  private rng: Rng;
  private nextAt = 6;
  private plazaPlot: Plot | null = null;
  churchBuilt = false;
  redevelopments = 0;
  firstTower = false;

  constructor(
    private world: World,
    private tiles: TileMap,
    private zoning: Zoning,
    private city: City,
    private trees: TreeSystem,
    private events: EventBus,
    seed: string,
    private H: number,
  ) {
    this.rng = new Rng(seed, 'development');
  }

  setPlaza(p: Plot) {
    this.plazaPlot = p;
  }

  /** Highest density level the city as a whole has unlocked. */
  maxLevel(): number {
    const p = this.city.population;
    // density unlocks need both people and time; eras alone guarantee progress on cramped maps
    const t = this.now;
    let lvl = 1;
    if ((p >= 320 && t >= 300) || t >= 900) lvl = 2;
    if ((p >= 1100 && t >= 1700) || t >= 2700) lvl = 3;
    if ((p >= 2600 && t >= 3700) || t >= 4700) lvl = 4;
    return lvl;
  }
  private now = 0;

  plotLevel(p: Plot): number {
    const d = this.city.dist((p.x0 + p.x1) / 2, (p.z0 + p.z1) / 2) / (this.tiles.W / 256);
    const pot = d < 30 ? 4 : d < 52 ? 3 : d < 76 ? 2 : 1;
    return Math.min(pot, this.maxLevel());
  }

  update(now: number) {
    this.now = now;
    if (now < this.nextAt) return;
    const nb = this.buildings.length;
    this.nextAt = now + Math.max(0.35, 3.2 / (1 + nb / 25)) * (0.7 + this.rng.float() * 0.6);
    // the town hall comes first
    if (this.plazaPlot && this.plazaPlot.building < 0) {
      this.construct(this.plazaPlot, plazaTownHall(this.rng.fork('plaza'), this.plazaPlot), now);
      return;
    }
    // redevelopment every few builds once the city densifies
    if (this.maxLevel() >= 2 && this.rng.chance(0.28) && this.redevelop(now)) return;
    const plot = this.pickPlot(now);
    if (plot) this.construct(plot, this.design(plot), now);
  }

  private pickPlot(now: number): Plot | null {
    let best: Plot | null = null, bestScore = -Infinity;
    const plots = this.zoning.plots;
    const n = plots.length;
    if (!n) return null;
    // sample a subset for O(1)-ish cost
    for (let k = 0; k < Math.min(n, 40); k++) {
      const p = plots[(this.rng.int(0, n - 1))];
      if (p.building >= 0) continue;
      const age = now - p.born;
      if (age < 3) continue;
      const d = this.city.dist((p.x0 + p.x1) / 2, (p.z0 + p.z1) / 2);
      const score = -d * 0.08 + Math.min(age, 60) * 0.02 + this.rng.float() * 1.5 + (p.kind === 'harbor' ? 2 : 0);
      if (score > bestScore) { bestScore = score; best = p; }
    }
    return best;
  }

  private design(p: Plot): Blueprint {
    const r = this.rng.fork(`b${p.id}-${this.buildings.length}`);
    const fw = p.front === 1 || p.front === 3 ? p.x1 - p.x0 + 1 : p.z1 - p.z0 + 1;
    const fd = p.front === 1 || p.front === 3 ? p.z1 - p.z0 + 1 : p.x1 - p.x0 + 1;
    switch (p.kind) {
      case 'park': return park(r, p);
      case 'farm': return farm(r, p);
      case 'industrial': return factory(r, p);
      case 'harbor': return harbor(r, p, this.tiles.terrain.waterLevel);
      case 'plaza': return plazaTownHall(r, p);
    }
    if (!this.churchBuilt && this.city.population > 700 && p.ring === 'mid' && fd >= 15 && fw >= 10) {
      this.churchBuilt = true;
      return church(r, p);
    }
    const lvl = this.plotLevel(p);
    if (lvl >= 4 && fw >= 9 && fd >= 9) {
      const room = this.H - p.level - 8;
      const pot = p.potential;
      const h = Math.min(room, Math.round(26 + pot * 26 + r.int(-4, 6)));
      return tower(r, p, h);
    }
    if (lvl >= 3 && fw >= 8 && fd >= 9) return apartment(r, p, p.ring === 'core' ? 8 : 6);
    if (lvl >= 2) {
      if ((p.ring === 'core' || p.roadCls === 0) && fd >= 8) return shophouse(r, p);
      if (fw >= 9 && r.chance(0.7)) return rowhouses(r, p);
      return r.chance(0.5) ? shophouse(r, p) : house(r, p);
    }
    return house(r, p);
  }

  private redevelop(now: number): boolean {
    for (let k = 0; k < 24; k++) {
      const b = this.buildings[this.rng.int(0, this.buildings.length - 1)];
      if (!b || !b.alive) continue;
      if (b.type === 'landmark' || b.type === 'park' || b.type === 'farm' || b.type === 'harbor' || b.type === 'factory') continue;
      if (now - b.born < 90) continue;
      const p = this.zoning.plots[b.plot];
      const target = this.plotLevel(p);
      if (target <= b.level) continue;
      const bp = this.design(p);
      if (bp.level <= b.level) { b.born = now; continue; } // plot too small to densify further; check again later
      this.demolish(b, now);
      this.redevelopments++;
      this.construct(p, bp, now);
      return true;
    }
    return false;
  }

  demolish(b: Building, now: number) {
    const W = this.world;
    for (const idx of b.cells) {
      const x = idx % W.W, rest = Math.floor(idx / W.W), z = rest % W.D, y = Math.floor(rest / W.D);
      W.set(x, y, z, B.AIR);
    }
    b.alive = false;
    const p = this.zoning.plots[b.plot];
    p.building = -1;
    this.city.population -= b.residents;
    this.city.jobs -= b.jobs;
    this.city.buildings--;
    for (let z = p.z0; z <= p.z1; z++) for (let x = p.x0; x <= p.x1; x++) this.trees.removeAtTile(x, z, now);
    this.events.emit({ type: 'demolish', time: now, x: (p.x0 + p.x1) / 2, y: b.baseY, z: (p.z0 + p.z1) / 2, size: b.topY - b.baseY, id: b.id });
  }

  /** Milestone 3: instant placement. */
  construct(p: Plot, bp: Blueprint, now: number) {
    const W = this.world, T = this.tiles;
    // prepare site: level ground, clear trees
    for (let z = p.z0; z <= p.z1; z++)
      for (let x = p.x0; x <= p.x1; x++) {
        this.trees.removeAtTile(x, z, now);
        T.setColumn(x, z, p.level, B.GRASS);
      }
    for (const g of bp.ground) {
      if (!T.inside(g.x, g.z)) continue;
      W.set(g.x, p.level, g.z, g.b);
    }
    const cells: number[] = [];
    for (const v of bp.voxels) {
      if (!W.inBounds(v.x, v.y, v.z)) continue;
      const i = T.i(v.x, v.z);
      if (T.use[i] === Use.WATER) T.use[i] = Use.PIER;
      W.set(v.x, v.y, v.z, v.b);
      cells.push(W.idx(v.x, v.y, v.z));
    }
    for (const s of bp.saplings) {
      if (!T.inside(s.x, s.z)) continue;
      const g = T.ground[T.i(s.x, s.z)];
      if (W.get(s.x, g + 1, s.z) !== B.AIR) continue;
      this.trees.add(s.x + 0.5, g + 1, s.z + 0.5, s.type, this.rng.int(0, 2), this.rng.range(0.75, 1.0),
        s.mature ? now - 9999 : now + 0.5, s.mature ? 0 : 400 + this.rng.float() * 300, this.rng.float());
    }
    const b: Building = {
      id: this.buildings.length, plot: p.id, type: bp.type, level: bp.level, label: bp.label,
      residents: bp.residents, jobs: bp.jobs, born: now, cells: Int32Array.from(cells), emitters: bp.emitters,
      topY: bp.topY, baseY: bp.baseY, foot: bp.foot, alive: true,
    };
    this.buildings.push(b);
    p.building = b.id;
    this.city.population += b.residents;
    this.city.jobs += b.jobs;
    this.city.buildings++;
    if (b.type === 'tower' && !this.firstTower) {
      this.firstTower = true;
      this.events.emit({ type: 'milestone', time: now, x: (bp.foot.x0 + bp.foot.x1) / 2, y: bp.topY, z: (bp.foot.z0 + bp.foot.z1) / 2, size: bp.topY - bp.baseY, label: 'first skyscraper' });
    }
    this.events.emit({ type: 'buildingDone', time: now, x: (bp.foot.x0 + bp.foot.x1) / 2, y: bp.topY, z: (bp.foot.z0 + bp.foot.z1) / 2, size: bp.topY - bp.baseY, id: b.id, label: bp.label });
  }
}
