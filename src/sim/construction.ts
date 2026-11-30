import { World } from '../world/world';
import { B } from '../world/blocks';
import { TileMap, Use } from './tiles';
import { Placer } from './placer';
import { TreeSystem } from './life/trees';
import { EventBus } from '../core/events';
import { Rng } from '../core/rng';
import { Plot, Blueprint, BlueprintVoxel } from '../buildings/blueprint';
import type { Building } from './development';

export type Phase = 'demolish' | 'clearing' | 'foundation' | 'building' | 'finishing' | 'done';

export interface Crane {
  x: number;
  z: number;
  baseY: number;
  /** Target mast height (top of mast, world y). */
  height: number;
  jib: number;
}

export interface Site {
  id: number;
  plot: Plot;
  bp: Blueprint;
  phase: Phase;
  phaseStart: number;
  layers: BlueprintVoxel[][];
  layer: number;
  nextLayerAt: number;
  /** Highest y whose layer has started (scaffold follows this). */
  builtY: number;
  /** Where blocks are currently landing (crane hook target). */
  focus: { x: number; y: number; z: number };
  crane: Crane | null;
  scaffold: boolean;
  cells: number[];
  old: Building | null;
  demolishY: number;
  started: number;
  /** End time of the finishing phase (scaffold fully removed). */
  doneAt: number;
  cleared: boolean;
  founded: boolean;
}

const CLEAR_DUR = 1.2;
const FOUND_DUR = 1.1;
const FINISH_DUR = 1.8;

/** Runs construction sites: every block of every building is placed through the animated placer. */
export class Construction {
  sites: Site[] = [];
  private nextId = 0;
  private rng: Rng;
  onComplete: (s: Site, now: number) => void = () => {};

  constructor(
    private world: World,
    private tiles: TileMap,
    private placer: Placer,
    private trees: TreeSystem,
    private events: EventBus,
    seed: string,
  ) {
    this.rng = new Rng(seed, 'construction');
  }

  get active() {
    return this.sites.length;
  }

  start(plot: Plot, bp: Blueprint, now: number, old: Building | null): Site {
    const layers: BlueprintVoxel[][] = [];
    for (const v of bp.voxels) {
      const li = v.y - bp.baseY;
      (layers[li] ??= []).push(v);
    }
    const site: Site = {
      id: this.nextId++, plot, bp, phase: old ? 'demolish' : 'clearing', phaseStart: now, layers: layers.filter((l) => l && l.length),
      layer: 0, nextLayerAt: 0, builtY: bp.baseY - 1, focus: { x: (bp.foot.x0 + bp.foot.x1) / 2, y: bp.baseY, z: (bp.foot.z0 + bp.foot.z1) / 2 },
      crane: null, scaffold: bp.type !== 'park' && bp.type !== 'farm' && bp.topY - bp.baseY >= 4, cells: [], old, demolishY: old ? old.topY : 0, started: now, doneAt: 0, cleared: false, founded: false,
    };
    if (bp.crane) site.crane = this.placeCrane(plot, bp);
    plot.building = -2;
    this.sites.push(site);
    this.events.emit({ type: 'siteStart', time: now, x: site.focus.x, y: bp.baseY, z: site.focus.z, size: bp.topY - bp.baseY, id: site.id, label: bp.label });
    return site;
  }

  /** Crane stands just outside the footprint, inside the plot if possible. */
  private placeCrane(plot: Plot, bp: Blueprint): Crane {
    const f = bp.foot;
    const cands: Array<[number, number]> = [
      [f.x0 - 2, f.z0 - 2], [f.x1 + 2, f.z0 - 2], [f.x0 - 2, f.z1 + 2], [f.x1 + 2, f.z1 + 2],
      [f.x0 - 1, f.z0 - 1], [f.x1 + 1, f.z1 + 1],
    ];
    let best = cands[0], bestScore = -1e9;
    for (const [x, z] of cands) {
      const inPlot = x >= plot.x0 && x <= plot.x1 && z >= plot.z0 && z <= plot.z1;
      const T = this.tiles;
      const ok = T.inside(x, z) && !T.water[T.i(x, z)];
      const score = (inPlot ? 10 : 0) + (ok ? 5 : -100) + this.rng.float();
      if (score > bestScore) { bestScore = score; best = [x, z]; }
    }
    const span = Math.max(f.x1 - f.x0, f.z1 - f.z0);
    return { x: best[0] + 0.5, z: best[1] + 0.5, baseY: plot.level + 1, height: bp.baseY + 8, jib: Math.max(9, span + 4) };
  }

  update(now: number) {
    for (const s of this.sites) this.step(s, now);
    if (this.sites.some((s) => s.phase === 'done')) this.sites = this.sites.filter((s) => s.phase !== 'done');
  }

  private setPhase(s: Site, p: Phase, now: number) {
    s.phase = p;
    s.phaseStart = now;
  }

  private step(s: Site, now: number) {
    const T = this.tiles, W = this.world, p = s.plot, bp = s.bp;
    switch (s.phase) {
      case 'demolish': {
        // peel the old building off top-down, one layer every 0.16 s
        const old = s.old!;
        if (now < s.nextLayerAt) return;
        if (s.demolishY < old.baseY - 0) {
          this.setPhase(s, 'clearing', now + 0.4);
          return;
        }
        const y = s.demolishY;
        let n = 0;
        for (const idx of old.cells) {
          const vy = Math.floor(idx / (W.W * W.D));
          if (vy !== y) continue;
          const x = idx % W.W, z = Math.floor(idx / W.W) % W.D;
          this.placer.demolish(x, y, z, now, n * 0.004);
          n++;
        }
        s.focus = { x: (old.foot.x0 + old.foot.x1) / 2, y, z: (old.foot.z0 + old.foot.z1) / 2 };
        s.demolishY--;
        s.nextLayerAt = now + (n > 0 ? 0.16 : 0.02);
        return;
      }
      case 'clearing': {
        if (now < s.phaseStart) return;
        if (!s.cleared) {
          s.cleared = true;
          for (let z = p.z0; z <= p.z1; z++)
            for (let x = p.x0; x <= p.x1; x++) {
              this.trees.removeAtTile(x, z, now);
              const f = bp.foot;
              const onFoot = x >= f.x0 - 1 && x <= f.x1 + 1 && z >= f.z0 - 1 && z <= f.z1 + 1;
              T.setColumn(x, z, p.level, onFoot && s.scaffold ? B.DIRT : W.get(x, T.ground[T.i(x, z)], z) === B.AIR ? B.GRASS : null);
              if (W.get(x, p.level, z) === B.AIR) W.set(x, p.level, z, B.GRASS);
            }
        }
        if (now - s.phaseStart >= CLEAR_DUR) this.setPhase(s, 'foundation', now);
        return;
      }
      case 'foundation': {
        if (!s.founded) {
          s.founded = true;
          if (s.scaffold) {
            const f = bp.foot;
            let j = 0;
            const cx = (f.x0 + f.x1) / 2, cz = (f.z0 + f.z1) / 2;
            const tiles: Array<[number, number, number]> = [];
            for (let z = f.z0; z <= f.z1; z++) for (let x = f.x0; x <= f.x1; x++) tiles.push([x, z, Math.hypot(x - cx, z - cz)]);
            tiles.sort((a, b) => a[2] - b[2]);
            for (const [x, z] of tiles) this.placer.drop(x, p.level, z, B.FOUNDATION, now + (j++ / tiles.length) * FOUND_DUR * 0.7, 0.3, 1.4);
          }
        }
        if (now - s.phaseStart >= FOUND_DUR) {
          this.setPhase(s, 'building', now);
          s.nextLayerAt = now;
        }
        return;
      }
      case 'building': {
        if (now < s.nextLayerAt) return;
        if (s.layer >= s.layers.length) {
          if (now >= s.nextLayerAt + 0.6) {
            this.applyGround(s, now);
            this.setPhase(s, 'finishing', now);
            s.doneAt = now + FINISH_DUR;
          }
          return;
        }
        const layer = s.layers[s.layer];
        const ext = layer.filter((v) => v.k < 100);
        const int = layer.filter((v) => v.k >= 100);
        const n = ext.length;
        const dur = Math.min(2.2, Math.max(0.6, 0.5 + n * 0.016));
        const big = bp.topY - bp.baseY > 14;
        const drop = big ? 5 : 3.6;
        let sx = 0, sz = 0;
        for (let j = 0; j < n; j++) {
          const v = ext[j];
          this.placer.drop(v.x, v.y, v.z, v.b, now + (j / Math.max(1, n)) * dur, big ? 0.6 : 0.5, drop);
          sx += v.x; sz += v.z;
          if (!W.inBounds(v.x, v.y, v.z)) continue;
          s.cells.push(W.idx(v.x, v.y, v.z));
          const i = T.i(v.x, v.z);
          if (T.use[i] === Use.WATER) T.use[i] = Use.PIER;
        }
        // hidden interior blocks: drop silently with the last of the layer
        for (const v of int) {
          this.placer.drop(v.x, v.y, v.z, v.b, now + dur * 0.9, 0.01, 0);
          s.cells.push(W.idx(v.x, v.y, v.z));
        }
        if (n) s.focus = { x: sx / n, y: layer[0].y, z: sz / n };
        s.builtY = layer[0].y;
        if (s.crane) s.crane.height = Math.max(s.crane.height, Math.min(W.H - 2, layer[0].y + 7));
        if ((s.layer & 3) === 0) this.events.emit({ type: 'layer', time: now, x: s.focus.x, y: s.builtY, z: s.focus.z, size: bp.topY - bp.baseY, id: s.id });
        s.layer++;
        s.nextLayerAt = now + dur * 0.8;
        return;
      }
      case 'finishing': {
        if (now >= s.doneAt) {
          this.setPhase(s, 'done', now);
          this.onComplete(s, now);
        }
        return;
      }
    }
  }

  /** Paths, flower beds, fields, saplings — the landscaping pass. */
  private applyGround(s: Site, now: number) {
    const T = this.tiles, W = this.world, p = s.plot, bp = s.bp;
    // restore grass where the site was dirt (outside the building)
    for (let z = p.z0; z <= p.z1; z++)
      for (let x = p.x0; x <= p.x1; x++) {
        const y = T.ground[T.i(x, z)];
        if (W.get(x, y, z) === B.DIRT) W.set(x, y, z, B.GRASS);
      }
    let j = 0;
    for (const g of bp.ground) {
      if (!T.inside(g.x, g.z)) continue;
      const y = T.ground[T.i(g.x, g.z)];
      this.placer.drop(g.x, y, g.z, g.b, now + (j++ % 40) * 0.02, 0.3, 1.2);
    }
    for (const sp of bp.saplings) {
      if (!T.inside(sp.x, sp.z)) continue;
      const g = T.ground[T.i(sp.x, sp.z)];
      if (W.get(sp.x, g + 1, sp.z) !== B.AIR) continue;
      this.trees.add(sp.x + 0.5, g + 1, sp.z + 0.5, sp.type, this.rng.int(0, 2), this.rng.range(0.75, 1.0),
        now + 0.4 + this.rng.float() * 0.8, sp.mature ? 1.5 : 420 + this.rng.float() * 300, this.rng.float());
    }
  }
}
