import { Rng } from '../core/rng';
import { smoothstep } from '../core/noise';
import { B } from '../world/blocks';
import { World } from '../world/world';
import { TileMap, Use } from './tiles';
import { Placer } from './placer';
import { TreeSystem } from './life/trees';
import { City } from './city';
import { EventBus } from '../core/events';

export const DX = [1, 0, -1, 0];
export const DZ = [0, 1, 0, -1];

export const RoadClass = { AVENUE: 0, STREET: 1, LANE: 2 } as const;
export const HALF_WIDTH = [3, 2, 1];
export const HAS_SIDEWALK = [true, true, false];
/** Lane offsets from the centreline for traffic, per class. */
export const LANE_OFFSET = [1.5, 1, 0.75];

export interface Junction {
  s: number;
  hw: number;
  /** −1/+1: the side the other road attaches; 0 = crossing (both sides). */
  side: number;
}

export interface Segment {
  id: number;
  axis: 0 | 1; // 0 = runs along x, 1 = along z
  c: number; // fixed coordinate (z for axis 0, x for axis 1)
  lo: number;
  hi: number;
  cls: number;
  junctions: Junction[];
  bridge: boolean;
  /** Sim time the segment started (for stats/animation). */
  born: number;
  /** Junction on the parent this segment branched from. */
  parent?: { seg: number; s: number };
  rows: number;
  /** +1 growing toward hi, −1 toward lo, 0 settled. */
  growing: number;
}

interface Agent {
  seg: number;
  x: number;
  z: number;
  dir: number;
  cls: number;
  rh: number;
  sinceStep: number;
  sinceBranch: number;
  sinceNode: number;
  spacing: number;
  energy: number;
  nextAt: number;
  state: 'grow' | 'wait' | 'bridge' | 'dead';
  bridgeLeft: number;
  bridgeIdx: number;
  deckH: number;
  corridor: number[];
}

export interface Lamp {
  x: number;
  y: number;
  z: number;
  /** Direction the lamp arm points (toward road centre): 0..3 */
  dir: number;
  t: number;
}

export interface GraphNode { x: number; z: number; edges: number[] }
export interface GraphEdge { a: number; b: number; seg: number; len: number }
export interface RoadGraph { nodes: GraphNode[]; edges: GraphEdge[]; version: number }

const SPEED = [3.4, 3.0, 3.8]; // rows per sim second

export class RoadNetwork {
  segments: Segment[] = [];
  agents: Agent[] = [];
  lamps: Lamp[] = [];
  bridges: Array<{ x: number; z: number }> = [];
  version = 0;
  totalLength = 0;
  private graph: RoadGraph | null = null;
  private rng: Rng;
  private WL: number;

  constructor(
    private world: World,
    private tiles: TileMap,
    private placer: Placer,
    private trees: TreeSystem,
    private city: City,
    private events: EventBus,
    seed: string,
  ) {
    this.rng = new Rng(seed, 'roads');
    this.WL = tiles.terrain.waterLevel;
  }

  // ── geometry helpers ─────────────────────────────────────
  private axisOf(dir: number): 0 | 1 {
    return (dir & 1) as 0 | 1;
  }
  /** Tile at along-coordinate s, lateral k of a segment. */
  private tileAt(seg: Segment, s: number, k: number): [number, number] {
    return seg.axis === 0 ? [s, seg.c + k] : [seg.c + k, s];
  }
  private alongOf(axis: number, x: number, z: number) {
    return axis === 0 ? x : z;
  }

  get activeAgents() {
    return this.agents.filter((a) => a.state === 'grow' || a.state === 'bridge').length;
  }

  // ── founding ─────────────────────────────────────────────
  /**
   * Lay the main avenue: starts by the water and grows inland through the
   * founding point. Returns the start position and the plaza rectangle.
   */
  found(now: number): { sx: number; sz: number; dir: number; plaza: { x0: number; z0: number; x1: number; z1: number } | null; plazaFront: number } {
    const f = this.tiles.terrain.founding;
    const T = this.tiles;
    // nearest water along the 4 axes
    let wd = 0, wdist = 999;
    for (let d = 0; d < 4; d++) {
      for (let k = 1; k < 60; k++) {
        const x = f.x + DX[d] * k, z = f.z + DZ[d] * k;
        if (!T.inside(x, z)) break;
        if (T.water[T.i(x, z)]) { if (k < wdist) { wdist = k; wd = d; } break; }
      }
    }
    if (wdist === 999) wdist = 12;
    const inland = (wd + 2) % 4;
    const back = Math.max(2, wdist - 5);
    const sx = f.x + DX[wd] * back, sz = f.z + DZ[wd] * back;
    // plaza beside the avenue, near the founding point, never touching water
    const hw = HALF_WIDTH[RoadClass.AVENUE];
    const size = 17;
    const near = hw + 1;
    let plaza = { x0: 0, z0: 0, x1: 0, z1: 0 };
    let pd = (inland + 1) % 4;
    let found = false;
    const sides = this.rng.chance(0.5) ? [1, 3] : [3, 1];
    for (let shift = 0; shift <= 30 && !found; shift += 2) {
      for (const sd of sides) {
        const d = (inland + sd) % 4;
        const ccx = f.x + DX[inland] * shift + DX[d] * (near + size / 2);
        const ccz = f.z + DZ[inland] * shift + DZ[d] * (near + size / 2);
        const r = {
          x0: Math.round(ccx - size / 2), z0: Math.round(ccz - size / 2),
          x1: Math.round(ccx - size / 2) + size - 1, z1: Math.round(ccz - size / 2) + size - 1,
        };
        let ok = true;
        for (let z = r.z0 - 2; z <= r.z1 + 2 && ok; z++)
          for (let x = r.x0 - 2; x <= r.x1 + 2; x++) {
            if (!T.inside(x, z, 2) || T.water[T.i(x, z)]) { ok = false; break; }
          }
        if (ok) { plaza = r; pd = d; found = true; break; }
      }
    }
    for (let z = plaza.z0; z <= plaza.z1; z++)
      for (let x = plaza.x0; x <= plaza.x1; x++)
        if (found && T.inside(x, z) && T.use[T.i(x, z)] === Use.FREE) T.use[T.i(x, z)] = Use.RESERVED;
    const rh = T.ground[T.i(sx, sz)];
    this.spawn(sx - DX[inland], sz - DZ[inland], inland, RoadClass.AVENUE, rh, now + 1.5, 400, true);
    // later that first day: the avenue pushes the other way, over the water (first bridge)
    if (wdist < 30) {
      const b = this.spawn(sx, sz, wd, RoadClass.AVENUE, rh, now + 150, 60);
      b.sinceBranch = 0;
      this.reserveCorridor(b, wdist + 2);
    }
    this.events.emit({ type: 'founded', time: now, x: sx, y: rh, z: sz, size: 1 });
    return { sx, sz, dir: inland, plaza: found ? plaza : null, plazaFront: (pd + 2) % 4 };
  }

  private newSegment(axis: 0 | 1, c: number, s: number, cls: number, now: number): Segment {
    const seg: Segment = { id: this.segments.length, axis, c, lo: s, hi: s, cls, junctions: [], bridge: false, born: now, rows: 0, growing: 0 };
    this.segments.push(seg);
    this.version++;
    return seg;
  }

  /** Create an agent whose segment starts at centreline (x,z) and grows in `dir` (first row placed at x+dx). */
  private spawn(x: number, z: number, dir: number, cls: number, rh: number, at: number, energy: number, first = false): Agent {
    const axis = this.axisOf(dir);
    const seg = this.newSegment(axis, axis === 0 ? z : x, this.alongOf(axis, x, z), cls, at);
    const a: Agent = {
      seg: seg.id, x, z, dir, cls, rh, sinceStep: 4, sinceBranch: first ? 6 : 0, sinceNode: 0,
      spacing: this.pickSpacing(x, z, axis), energy, nextAt: at, state: 'grow', bridgeLeft: 0, bridgeIdx: 0, deckH: 0,
      corridor: [],
    };
    seg.growing = DX[dir] + DZ[dir];
    this.agents.push(a);
    this.events.emit({ type: 'roadStart', time: at, x, y: rh, z, size: cls === 0 ? 3 : 1 });
    return a;
  }

  /** City blocks are rectangles: spacing along one axis is longer than the other. */
  private longAxis = -1;
  /** Reserve the first rows of a planned road so zoning leaves room for it. */
  private reserveCorridor(a: Agent, rows: number) {
    const T = this.tiles;
    const hw = HALF_WIDTH[a.cls];
    const pd = (a.dir + 1) % 4;
    for (let r = 1; r <= rows; r++) {
      const cx = a.x + DX[a.dir] * r, cz = a.z + DZ[a.dir] * r;
      for (let k = -hw; k <= hw; k++) {
        const x = cx + DX[pd] * k, z = cz + DZ[pd] * k;
        if (!T.inside(x, z)) continue;
        const i = T.i(x, z);
        if (T.use[i] === Use.FREE && !T.water[i]) { T.use[i] = Use.CORRIDOR; a.corridor.push(i); }
      }
    }
  }

  private releaseCorridor(a: Agent) {
    const T = this.tiles;
    for (const i of a.corridor) if (T.use[i] === Use.CORRIDOR) T.use[i] = Use.FREE;
    a.corridor.length = 0;
  }

  private pickSpacing(x: number, z: number, axis = 0) {
    if (this.longAxis < 0) this.longAxis = this.rng.int(0, 1);
    const d = this.city.dist(x, z) / (this.tiles.W * 0.45);
    const base = 21 + 9 * smoothstep(0.1, 1, d) + this.rng.int(-1, 3);
    return Math.round(axis === this.longAxis ? base * 1.45 : base);
  }

  // ── per-tick update ─────────────────────────────────────
  update(now: number) {
    const R = this.city.radius(now);
    const maxActive = 2 + Math.floor(R / 14);
    let active = 0;
    for (const a of this.agents) if (a.state === 'grow' || a.state === 'bridge') active++;
    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i];
      if (a.state === 'dead' || now < a.nextAt) continue;
      if (a.state === 'wait') {
        const nx = a.x + DX[a.dir], nz = a.z + DZ[a.dir];
        if (this.city.dist(nx, nz) < R - 1 && active < maxActive) { a.state = 'grow'; this.segments[a.seg].growing = DX[a.dir] + DZ[a.dir]; active++; }
        else { a.nextAt = now + 1.5 + this.rng.float(); continue; }
      }
      const early = now < 40 ? 0.55 : 1;
      a.nextAt = now + 1 / (SPEED[a.cls] * early);
      this.stepAgent(a, now, R);
      const st = a.state as Agent['state'];
      if (st === 'wait' || st === 'dead') active--;
    }
    if ((this.agents.length & 63) === 0 && this.agents.length > 256) this.agents = this.agents.filter((a) => a.state !== 'dead');
    if (now >= this.nextInfill) {
      this.nextInfill = now + 0.6 + this.rng.float() * 0.8;
      if (active < maxActive) this.infill(now, R);
    }
  }

  private nextInfill = 20;

  /** Densify: sprout a side street from the middle of an existing road. */
  private infill(now: number, R: number) {
    const T = this.tiles;
    let total = 0;
    for (const sg of this.segments) if (!sg.bridge && sg.rows >= 12) total += sg.hi - sg.lo;
    if (total === 0) return;
    for (let attempt = 0; attempt < 8; attempt++) {
      let r = this.rng.float() * total;
      let seg = this.segments[0];
      for (const sg of this.segments) {
        if (sg.bridge || sg.rows < 12) continue;
        r -= sg.hi - sg.lo;
        if (r <= 0) { seg = sg; break; }
      }
      if (!seg || seg.bridge || seg.rows < 12) continue;
      const len = seg.hi - seg.lo;
      if (len < 16) continue;
      const s = seg.lo + this.rng.int(6, len - 6);
      const [cx, cz] = this.tileAt(seg, s, 0);
      if (this.city.dist(cx, cz) > R - 3) continue;
      const minSp = Math.round(this.pickSpacing(cx, cz, seg.axis) * 0.8);
      const hw = HALF_WIDTH[seg.cls];
      const d = this.city.dist(cx, cz) / (T.W * 0.45);
      let cls: number = d > 0.72 ? RoadClass.LANE : RoadClass.STREET;
      if (seg.cls === RoadClass.LANE) cls = RoadClass.LANE;
      const bhw = HALF_WIDTH[cls];
      const sd = this.rng.chance(0.5) ? 1 : -1;
      if (seg.junctions.some((j) => {
        const dd = Math.abs(j.s - s);
        if (j.side === sd || j.side === 0) return dd < Math.max(minSp, j.hw + bhw + 4);
        return dd < j.hw + bhw + 4; // opposite side: just keep the boxes apart
      })) continue;
      const bdir = seg.axis === 0 ? (sd > 0 ? 1 : 3) : sd > 0 ? 0 : 2;
      const startX = cx + DX[bdir] * hw, startZ = cz + DZ[bdir] * hw;
      if (!this.clearAhead(startX, startZ, bdir, cls, 9)) continue;
      const probe = { x: startX, z: startZ, dir: bdir, seg: seg.id } as Agent;
      const ahead = this.roadAhead(probe, 10);
      if (ahead > 0) continue;
      const rh = T.ground[T.i(cx, cz)];
      seg.junctions.push({ s, hw: bhw, side: sd });
      this.repaintRows(seg, s - bhw - 3, s + bhw + 3, now);
      const energy = cls === RoadClass.LANE ? this.rng.int(30, 80) : this.rng.int(24, 60);
      const b = this.spawn(cx, cz, bdir, cls, rh, now + 0.2, energy);
      b.x = startX; b.z = startZ;
      this.reserveCorridor(b, Math.min(b.energy, Math.round(b.spacing * 1.2)));
      const bs = this.segments[b.seg];
      bs.junctions.push({ s: this.alongOf(bs.axis, cx, cz), hw, side: 0 });
      bs.parent = { seg: seg.id, s };
      this.version++;
      return;
    }
  }

  private stepAgent(a: Agent, now: number, R: number) {
    const T = this.tiles;
    const seg = this.segments[a.seg];
    const hw = HALF_WIDTH[a.cls];
    const nx = a.x + DX[a.dir], nz = a.z + DZ[a.dir];
    const s = this.alongOf(seg.axis, nx, nz);

    if (a.state === 'bridge') {
      this.placeBridgeRow(a, seg, s, now);
      return;
    }
    if (!T.inside(nx, nz, hw + 3)) return this.finish(a, now);
    if (this.city.dist(nx, nz) > R) { a.state = 'wait'; seg.growing = 0; a.nextAt = now + 2; return; }
    if (a.energy <= 0) {
      // close a loop with a road just ahead, otherwise pause and resume later
      if (this.roadAhead(a, 14) < 0) {
        a.energy = a.cls === RoadClass.AVENUE ? this.rng.int(40, 90) : this.rng.int(20, 50);
        a.state = 'wait';
        seg.growing = 0;
        a.nextAt = now + this.rng.range(12, 50);
        return;
      }
      a.energy = 16;
    }

    const row = this.analyzeRow(a, nx, nz);
    if (row.kind === 'road') {
      return this.arrive(a, seg, row.seg!, now);
    }
    if (row.kind === 'water') {
      if (this.tryBridge(a, now)) { this.placeBridgeRow(a, seg, s, now); return; }
      return this.turnOrFinish(a, now);
    }
    if (row.kind === 'blocked') return this.turnOrFinish(a, now);

    // grade: limit steps to 1 voxel every 4 rows
    let rh = a.rh;
    if (row.target > rh && a.sinceStep >= 2) rh++;
    else if (row.target < rh && a.sinceStep >= 2 && rh > this.WL) rh--;
    if (row.maxG - rh > 4 || rh - row.minG > 4) return this.turnOrFinish(a, now);
    if (rh !== a.rh) { a.sinceStep = 0; a.rh = rh; } else a.sinceStep++;

    // decide branching before painting so junction boxes are known
    a.sinceBranch++;
    a.sinceNode++;
    a.energy--;
    if (a.sinceBranch >= a.spacing) this.tryBranch(a, seg, nx, nz, s, now);

    this.placeRow(seg, s, rh, now, false);
    if ((seg.rows & 3) === 0) this.reserveCorridor({ ...a, x: nx, z: nz, corridor: a.corridor } as Agent, 6);
    seg.lo = Math.min(seg.lo, s);
    seg.hi = Math.max(seg.hi, s);
    seg.rows++;
    a.x = nx; a.z = nz;
    this.totalLength++;
    this.version++;
    if ((this.totalLength & 7) === 0) this.events.emit({ type: 'roadGrow', time: now, x: nx, y: rh, z: nz, size: 1 });
  }

  private analyzeRow(a: Agent, nx: number, nz: number) {
    const T = this.tiles;
    const hw = HALF_WIDTH[a.cls];
    const pd = (a.dir + 1) % 4;
    let minG = 999, maxG = -999, sumG = 0, n = 0;
    let roadSeg = -1, roadCount = 0;
    let water = false, blocked = false;
    for (let k = -hw; k <= hw; k++) {
      const x = nx + DX[pd] * k, z = nz + DZ[pd] * k;
      if (!T.inside(x, z)) { blocked = true; continue; }
      const i = T.i(x, z);
      const u = T.use[i];
      if (u === Use.ROAD || u === Use.SIDEWALK) { roadCount++; roadSeg = T.edge[i]; continue; }
      if (u === Use.BRIDGE) { blocked = true; continue; }
      if (u === Use.WATER || T.water[i]) { water = true; continue; }
      if (u !== Use.FREE && u !== Use.CORRIDOR) { blocked = true; continue; }
      const g = T.ground[i];
      minG = Math.min(minG, g); maxG = Math.max(maxG, g); sumG += g; n++;
    }
    if (roadCount > 0) {
      const other = this.segments[roadSeg];
      const seg = this.segments[a.seg];
      if (roadCount === 2 * hw + 1 && other && other.axis !== seg.axis) return { kind: 'road' as const, seg: other, minG, maxG, target: 0 };
      return { kind: 'blocked' as const, minG, maxG, target: 0 };
    }
    if (water) return { kind: 'water' as const, minG, maxG, target: 0 };
    if (blocked) return { kind: 'blocked' as const, minG, maxG, target: 0 };
    // parallel-road clearance on both flanks
    const gap = 9;
    for (const sd of [-1, 1]) {
      for (let k = hw + 1; k <= hw + gap; k++) {
        const x = nx + DX[pd] * k * sd, z = nz + DZ[pd] * k * sd;
        if (!T.inside(x, z)) break;
        const i = T.i(x, z);
        const u = T.use[i];
        if (u === Use.ROAD || u === Use.SIDEWALK || u === Use.BRIDGE) {
          const o = this.segments[T.edge[i]];
          if (o && o.axis === this.segments[a.seg].axis) return { kind: 'blocked' as const, minG, maxG, target: 0 };
          break;
        }
      }
    }
    return { kind: 'free' as const, minG, maxG, target: Math.round(sumG / Math.max(1, n)) };
  }

  /** Distance (rows) to a perpendicular road straight ahead, or −1. */
  private roadAhead(a: Agent, maxRows: number): number {
    const T = this.tiles;
    const seg = this.segments[a.seg];
    for (let k = 1; k <= maxRows; k++) {
      const x = a.x + DX[a.dir] * k, z = a.z + DZ[a.dir] * k;
      if (!T.inside(x, z)) return -1;
      const i = T.i(x, z);
      const u = T.use[i];
      if (u === Use.ROAD || u === Use.SIDEWALK) {
        const o = this.segments[T.edge[i]];
        return o && o.axis !== seg.axis ? k : -1;
      }
      if (u !== Use.FREE && u !== Use.CORRIDOR) return -1;
    }
    return -1;
  }

  /** Our agent reached a perpendicular road: make a junction, maybe continue across. */
  private arrive(a: Agent, seg: Segment, other: Segment, now: number) {
    const T = this.tiles;
    const hwO = HALF_WIDTH[other.cls];
    const hw = HALF_WIDTH[a.cls];
    // junction centre: our centreline crosses other's centreline
    const jx = seg.axis === 0 ? other.c : seg.c;
    const jz = seg.axis === 0 ? seg.c : other.c;
    const sO = this.alongOf(other.axis, jx, jz);
    if (sO < other.lo || sO > other.hi) return this.turnOrFinish(a, now);
    for (const j of other.junctions) if (Math.abs(j.s - sO) < j.hw + hw + 3) return this.turnOrFinish(a, now);
    const oh = T.ground[T.i(jx, jz)];
    if (Math.abs(oh - a.rh) > 1) return this.turnOrFinish(a, now);
    // which side of `other` we come from
    const ourLat = seg.axis === 0 ? a.x - other.c : a.z - other.c; // lateral coord relative to other's centreline
    const side = Math.sign(ourLat) as -1 | 1;
    // continue across?
    const sJ = this.alongOf(seg.axis, jx, jz);
    let cross = false;
    if (this.rng.chance(0.55) && a.energy > 10) {
      const fx = jx + DX[a.dir] * (hwO + 1), fz = jz + DZ[a.dir] * (hwO + 1);
      cross = this.clearAhead(fx - DX[a.dir], fz - DZ[a.dir], a.dir, a.cls, 8);
    }
    other.junctions.push({ s: sO, hw, side: cross ? 0 : side });
    seg.junctions.push({ s: sJ, hw: hwO, side: 0 });
    // our segment now reaches the junction centre
    seg.lo = Math.min(seg.lo, sJ); seg.hi = Math.max(seg.hi, sJ);
    this.repaintRows(other, sO - hw - 2, sO + hw + 2, now);
    this.repaintRows(seg, sJ - hwO - 3, sJ + hwO + 3, now);
    this.version++;
    if (cross) {
      a.x = jx + DX[a.dir] * hwO;
      a.z = jz + DZ[a.dir] * hwO;
      a.rh = oh;
      a.sinceBranch = 0;
      a.sinceNode = 0;
      a.sinceStep = 0;
    } else {
      this.kill(a);
    }
  }

  private clearAhead(x: number, z: number, dir: number, cls: number, rows: number): boolean {
    const T = this.tiles;
    const hw = HALF_WIDTH[cls];
    const pd = (dir + 1) % 4;
    let prevG = T.inside(x, z) ? T.ground[T.i(x, z)] : 0;
    for (let r = 1; r <= rows; r++) {
      const cx = x + DX[dir] * r, cz = z + DZ[dir] * r;
      if (!T.inside(cx, cz, hw + 3)) return false;
      for (let k = -hw - 1; k <= hw + 1; k++) {
        const tx = cx + DX[pd] * k, tz = cz + DZ[pd] * k;
        const i = T.i(tx, tz);
        if ((T.use[i] !== Use.FREE && T.use[i] !== Use.CORRIDOR) || T.water[i]) return false;
      }
      const g = T.ground[T.i(cx, cz)];
      if (Math.abs(g - prevG) > 2) return false;
      prevG = g;
    }
    return true;
  }

  private tryBranch(a: Agent, seg: Segment, nx: number, nz: number, s: number, now: number) {
    const hw = HALF_WIDTH[a.cls];
    const d = this.city.dist(nx, nz) / (this.tiles.W * 0.45);
    const pSide = d < 0.35 ? 0.85 : d < 0.7 ? 0.7 : 0.5;
    let made = false;
    const sides = this.rng.chance(0.5) ? [1, -1] : [-1, 1];
    for (const sd of sides) {
      if (!this.rng.chance(pSide)) continue;
      const bdir = (a.dir + (sd > 0 ? 1 : 3)) % 4;
      let cls: number = d > 0.72 ? RoadClass.LANE : RoadClass.STREET;
      if (a.cls === RoadClass.AVENUE && d < 0.45 && this.rng.chance(0.22)) cls = RoadClass.AVENUE;
      const bhw = HALF_WIDTH[cls];
      // keep junction boxes apart
      if (seg.junctions.some((j) => Math.abs(j.s - s) < j.hw + bhw + 4 && j.s !== s)) continue;
      const startX = nx + DX[bdir] * hw, startZ = nz + DZ[bdir] * hw;
      if (!this.clearAhead(startX, startZ, bdir, cls, 10)) continue;
      // don't start a branch that will immediately hit another road
      const probe = { x: startX, z: startZ, dir: bdir, seg: a.seg } as Agent;
      const ahead = this.roadAhead(probe, 12);
      if (ahead > 0 && ahead < 12) continue;
      const lateral = seg.axis === 0 ? DZ[bdir] : DX[bdir];
      seg.junctions.push({ s, hw: bhw, side: lateral });
      const energy = cls === RoadClass.AVENUE ? this.rng.int(60, 140) : cls === RoadClass.LANE ? this.rng.int(30, 90) : this.rng.int(26, 64);
      const b = this.spawn(nx, nz, bdir, cls, a.rh, now + 0.3 + this.rng.float() * 0.6, energy);
      b.x = startX; b.z = startZ; // first row placed beyond our sidewalk
      this.reserveCorridor(b, Math.min(b.energy, Math.round(b.spacing * 1.2)));
      const bs = this.segments[b.seg];
      bs.junctions.push({ s: this.alongOf(bs.axis, nx, nz), hw, side: 0 });
      bs.parent = { seg: seg.id, s };
      made = true;
    }
    if (made) {
      this.repaintRows(seg, s - 6, s - 1, now);
      a.sinceBranch = 0;
      a.sinceNode = 0;
      a.spacing = this.pickSpacing(nx, nz, seg.axis);
    } else {
      a.sinceBranch = Math.max(0, a.spacing - 3);
    }
  }

  private turnOrFinish(a: Agent, now: number) {
    if (a.sinceNode >= 6 && this.rng.chance(0.7)) {
      const seg = this.segments[a.seg];
      const hw = HALF_WIDTH[a.cls];
      const opts = this.rng.chance(0.5) ? [1, 3] : [3, 1];
      for (const turn of opts) {
        const nd = (a.dir + turn) % 4;
        const sx = a.x + DX[nd] * hw, sz = a.z + DZ[nd] * hw;
        if (!this.clearAhead(sx, sz, nd, a.cls, 8)) continue;
        // corner: our road gets a junction at its end so the inner sidewalk opens
        const s = this.alongOf(seg.axis, a.x, a.z);
        const lateral = seg.axis === 0 ? DZ[nd] : DX[nd];
        seg.junctions.push({ s, hw, side: lateral });
        this.repaintRows(seg, s - hw - 2, s, now);
        const b = this.spawn(a.x, a.z, nd, a.cls, a.rh, now + 0.2, a.energy);
        b.x = sx; b.z = sz;
        this.reserveCorridor(b, 10);
        const bs = this.segments[b.seg];
        bs.junctions.push({ s: this.alongOf(bs.axis, a.x, a.z), hw, side: 0 });
        b.sinceBranch = Math.floor(b.spacing / 2);
        this.kill(a);
        // fill the corner box beyond our last row
        for (let r = 1; r <= hw; r++) this.placeRow(seg, s + r * (DX[a.dir] + DZ[a.dir]), a.rh, now + 0.1 * r, false, r === hw);
        return;
      }
    }
    this.finish(a, now);
  }

  private kill(a: Agent) {
    a.state = 'dead';
    this.releaseCorridor(a);
    this.segments[a.seg].growing = 0;
  }

  private finish(a: Agent, now: number) {
    const seg = this.segments[a.seg];
    this.kill(a);
    if (seg.rows === 0 && seg.parent) {
      // stillborn branch: close the parent's sidewalk again
      const p = this.segments[seg.parent.seg];
      const ps = seg.parent.s;
      p.junctions = p.junctions.filter((j) => j.s !== ps);
      this.repaintRows(p, ps - 6, ps + 6, now);
      seg.hi = seg.lo;
      this.version++;
      return;
    }
    // dead-end: cap the last row with a kerb (sidewalk) for roads with sidewalks
    if (HAS_SIDEWALK[seg.cls] && seg.hi - seg.lo > 2) {
      const s = this.alongOf(seg.axis, a.x, a.z);
      const hw = HALF_WIDTH[seg.cls];
      for (let k = -hw; k <= hw; k++) {
        const [x, z] = this.tileAt(seg, s, k);
        const i = this.tiles.i(x, z);
        if (this.tiles.edge[i] === seg.id) this.setTileBlock(x, z, B.SIDEWALK, now);
      }
    }
  }

  // ── painting ─────────────────────────────────────────────
  private blockFor(seg: Segment, s: number, k: number): number {
    const hw = HALF_WIDTH[seg.cls];
    const sw = HAS_SIDEWALK[seg.cls];
    let blk: number = sw && Math.abs(k) === hw ? B.SIDEWALK : k === 0 && seg.cls !== RoadClass.LANE ? (seg.axis === 0 ? B.LINE_X : B.LINE_Z) : B.ASPHALT;
    for (const j of seg.junctions) {
      const d = Math.abs(s - j.s);
      if (d <= j.hw) {
        if (k === 0) blk = B.ASPHALT;
        if (sw && Math.abs(k) === hw && d < j.hw && (j.side === 0 || Math.sign(k) === j.side)) blk = B.ASPHALT;
      } else if (d === j.hw + 1 && Math.abs(k) < hw && sw) {
        blk = seg.axis === 0 ? B.ZEBRA_X : B.ZEBRA_Z;
      } else if (d <= j.hw + 3 && k === 0 && blk !== B.SIDEWALK) {
        blk = B.ASPHALT;
      }
    }
    return blk;
  }

  /** Paint a fresh row of road (grading terrain + dropping surface blocks). */
  private placeRow(seg: Segment, s: number, rh: number, now: number, bridge: boolean, cornerFill = false) {
    const T = this.tiles;
    const hw = HALF_WIDTH[seg.cls];
    for (let k = -hw; k <= hw; k++) {
      const [x, z] = this.tileAt(seg, s, k);
      if (!T.inside(x, z)) continue;
      const i = T.i(x, z);
      if (T.use[i] !== Use.FREE && T.use[i] !== Use.CORRIDOR) continue;
      T.use[i] = HAS_SIDEWALK[seg.cls] && Math.abs(k) === hw ? Use.SIDEWALK : Use.ROAD;
      T.edge[i] = seg.id;
      this.trees.removeAtTile(x, z, now);
      T.setColumn(x, z, rh, B.AIR);
      const blk = cornerFill && HAS_SIDEWALK[seg.cls] ? B.SIDEWALK : this.blockFor(seg, s, k);
      this.placer.drop(x, rh, z, blk, now + Math.abs(k) * 0.035, 0.38, 2.6);
    }
    if (!bridge) this.gradeShoulders(seg, s, rh, now);
    // street lamps on sidewalks
    if (HAS_SIDEWALK[seg.cls] && !cornerFill && !bridge && (s & 7) === 4 && !seg.junctions.some((j) => Math.abs(s - j.s) <= j.hw + 2)) {
      const side = ((s >> 3) & 1) ? 1 : -1;
      const [x, z] = this.tileAt(seg, s, side * hw);
      const toward = seg.axis === 0 ? (side > 0 ? 3 : 1) : side > 0 ? 2 : 0;
      this.lamps.push({ x, y: rh + 1, z, dir: toward, t: now + 0.5 });
    }
  }

  private gradeShoulders(seg: Segment, s: number, rh: number, now: number) {
    const T = this.tiles;
    const hw = HALF_WIDTH[seg.cls];
    for (const sd of [-1, 1]) {
      for (let m = 1; m <= 3; m++) {
        const [x, z] = this.tileAt(seg, s, sd * (hw + m));
        if (!T.inside(x, z)) continue;
        const i = T.i(x, z);
        if (T.use[i] !== Use.FREE || T.water[i]) continue;
        if (m === 1) this.trees.removeAtTile(x, z, now);
        const g = T.ground[i];
        const lo = rh - m, hi = rh + m;
        if (g < lo || g > hi) {
          const ng = Math.max(lo, Math.min(hi, g));
          const surf = this.world.get(x, g, z);
          T.setColumn(x, z, ng, surf === B.AIR ? B.GRASS : surf);
          const tr = this.trees.tileIndex[i];
          if (tr >= 0) this.trees.y[tr] = ng + 1;
        }
      }
    }
  }

  /** Re-evaluate surface blocks of existing rows (after a junction was added). */
  private repaintRows(seg: Segment, s0: number, s1: number, now: number) {
    const T = this.tiles;
    const hw = HALF_WIDTH[seg.cls];
    for (let s = s0; s <= s1; s++)
      for (let k = -hw; k <= hw; k++) {
        const [x, z] = this.tileAt(seg, s, k);
        if (!T.inside(x, z)) continue;
        const i = T.i(x, z);
        if (T.edge[i] !== seg.id) continue;
        if (T.use[i] === Use.BRIDGE) continue;
        const blk = this.blockFor(seg, s, k);
        // opened sidewalk tiles become road tiles for zoning purposes
        if (blk !== B.SIDEWALK && T.use[i] === Use.SIDEWALK) T.use[i] = Use.ROAD;
        this.setTileBlock(x, z, blk, now);
      }
  }

  private setTileBlock(x: number, z: number, blk: number, now: number) {
    const y = this.tiles.ground[this.tiles.i(x, z)];
    this.placer.retarget(x, y, z, blk, now);
  }

  // ── bridges ──────────────────────────────────────────────
  private tryBridge(a: Agent, now: number): boolean {
    const T = this.tiles;
    const hw = HALF_WIDTH[a.cls];
    if (a.cls === RoadClass.LANE) return false;
    const maxBridges = 1 + Math.floor(this.city.radius(now) / 45);
    if (this.bridges.length >= maxBridges) return false;
    const pd = (a.dir + 1) % 4;
    const maxSpan = 46;
    let land = -1;
    for (let r = 1; r <= maxSpan; r++) {
      const cx = a.x + DX[a.dir] * r, cz = a.z + DZ[a.dir] * r;
      if (!T.inside(cx, cz, hw + 4)) return false;
      let allLand = true;
      for (let k = -hw - 1; k <= hw + 1; k++) {
        const i = T.i(cx + DX[pd] * k, cz + DZ[pd] * k);
        const u = T.use[i];
        if (u !== Use.FREE && u !== Use.WATER && u !== Use.CORRIDOR) return false;
        if (T.water[i]) allLand = false;
      }
      if (allLand) { land = r; break; }
    }
    if (land < 3) return false;
    const mx = a.x + DX[a.dir] * (land >> 1), mz = a.z + DZ[a.dir] * (land >> 1);
    for (const b of this.bridges) if (Math.hypot(b.x - mx, b.z - mz) < 34) return false;
    // landing must be reachable and clear
    const lx = a.x + DX[a.dir] * (land - 1), lz = a.z + DZ[a.dir] * (land - 1);
    if (!this.clearAhead(lx, lz, a.dir, a.cls, 3)) return false;
    const lg = T.ground[T.i(lx + DX[a.dir], lz + DZ[a.dir])];
    const deckH = Math.min(a.rh + 2, Math.max(a.rh, this.WL + 2, lg - 1));
    if (lg > deckH + 3 || lg < deckH - 4) return false;
    a.state = 'bridge';
    a.bridgeLeft = land - 1;
    a.bridgeIdx = 0;
    a.deckH = deckH;
    this.bridges.push({ x: mx, z: mz });
    this.segments[a.seg].bridge = true;
    this.events.emit({ type: 'bridge', time: now, x: mx, y: deckH, z: mz, size: land, label: 'bridge' });
    return true;
  }

  private placeBridgeRow(a: Agent, seg: Segment, s: number, now: number) {
    const T = this.tiles;
    const W = this.world;
    const hw = HALF_WIDTH[a.cls];
    const pd = (a.dir + 1) % 4;
    const nx = a.x + DX[a.dir], nz = a.z + DZ[a.dir];
    const deck = a.deckH;
    a.bridgeIdx++;
    const idx = a.bridgeIdx;
    const span = a.bridgeIdx + a.bridgeLeft - 1;
    const pierEvery = 7;
    const pierPos = (idx % pierEvery) === Math.floor(pierEvery / 2) && idx > 2 && idx < span - 1;
    const distPier = Math.min(...[0, 1, 2, 3, 4].map((o) => {
      const p1 = idx + o, p2 = idx - o;
      const isP = (p: number) => (p % pierEvery) === Math.floor(pierEvery / 2) && p > 2 && p < span - 1;
      return isP(p1) || isP(p2) ? o : 99;
    }));
    let delay = 0;
    for (let k = -hw - 1; k <= hw + 1; k++) {
      const x = nx + DX[pd] * k, z = nz + DZ[pd] * k;
      const i = T.i(x, z);
      const edge = Math.abs(k) === hw + 1;
      T.use[i] = Use.BRIDGE;
      T.edge[i] = seg.id;
      T.ground[i] = deck;
      const bed = T.water[i] ? T.terrain.height[i] : this.tiles.ground[i];
      // abutment / piers / arch
      let bottom = deck - 1;
      if (!T.water[i]) bottom = Math.min(bottom, T.terrain.height[i] + 1);
      else if (pierPos) bottom = bed + 1;
      else if (distPier <= 2) bottom = Math.max(this.WL, deck - 1 - (3 - distPier));
      else bottom = deck - 1;
      if (!T.water[i]) {
        this.trees.removeAtTile(x, z, now);
        for (let y = T.terrain.height[i] + 1; y <= deck + 3; y++) W.set(x, y, z, B.AIR);
      }
      for (let y = bottom; y <= deck - 1; y++) {
        this.placer.drop(x, y, z, B.BRIDGE_STONE, now + delay + (y - bottom) * 0.04, 0.35, 2.2);
      }
      const top = edge ? B.BRIDGE_STONE : this.blockFor(seg, s, k);
      this.placer.drop(x, deck, z, top, now + delay + 0.25, 0.38, 2.6);
      if (edge) this.placer.drop(x, deck + 1, z, B.RAILING, now + delay + 0.45, 0.35, 2);
      delay += 0.02;
    }
    if ((idx % 8) === 4) {
      const side = (idx >> 3) & 1 ? 1 : -1;
      const x = nx + DX[pd] * side * (hw + 1), z = nz + DZ[pd] * side * (hw + 1);
      this.lamps.push({ x, y: deck + 1, z, dir: seg.axis === 0 ? (side > 0 ? 3 : 1) : side > 0 ? 2 : 0, t: now + 0.8 });
    }
    seg.lo = Math.min(seg.lo, s); seg.hi = Math.max(seg.hi, s);
    seg.rows++;
    a.x = nx; a.z = nz;
    a.rh = deck;
    a.sinceStep = 0;
    a.sinceBranch = 0;
    this.totalLength++;
    this.version++;
    a.bridgeLeft--;
    if (a.bridgeLeft <= 0) {
      // hand off to a fresh segment on the far bank so it can branch/infill normally
      this.kill(a);
      const b = this.spawn(a.x, a.z, a.dir, a.cls, deck, now + 0.3, a.cls === RoadClass.AVENUE ? 80 : 40);
      b.sinceStep = 0;
      b.sinceBranch = Math.floor(b.spacing * 0.6);
    }
  }

  // ── graph for traffic ────────────────────────────────────
  getGraph(): RoadGraph {
    if (this.graph && this.graph.version === this.version) return this.graph;
    const nodes: GraphNode[] = [];
    const edges: GraphEdge[] = [];
    const key = new Map<number, number>();
    const nodeAt = (x: number, z: number) => {
      const k = x * 4096 + z;
      let n = key.get(k);
      if (n === undefined) { n = nodes.length; nodes.push({ x, z, edges: [] }); key.set(k, n); }
      return n;
    };
    for (const seg of this.segments) {
      if (seg.hi - seg.lo < 1) continue;
      const hw = HALF_WIDTH[seg.cls];
      const stops = new Set<number>([seg.lo, seg.hi]);
      for (const j of seg.junctions) if (j.s >= seg.lo && j.s <= seg.hi) stops.add(j.s);
      const list = [...stops].sort((p, q) => p - q);
      // drop tiny overrun stubs at either end
      if (list.length > 2 && list[1] - list[0] <= hw + 1 && !seg.junctions.some((j) => j.s === list[0])) list.shift();
      if (list.length > 2 && list[list.length - 1] - list[list.length - 2] <= hw + 1 && !seg.junctions.some((j) => j.s === list[list.length - 1])) list.pop();
      for (let i = 0; i < list.length - 1; i++) {
        const [ax, az] = this.tileAt(seg, list[i], 0);
        const [bx, bz] = this.tileAt(seg, list[i + 1], 0);
        const a = nodeAt(ax, az), b = nodeAt(bx, bz);
        if (a === b) continue;
        const e = edges.length;
        edges.push({ a, b, seg: seg.id, len: list[i + 1] - list[i] });
        nodes[a].edges.push(e);
        nodes[b].edges.push(e);
      }
    }
    this.graph = { nodes, edges, version: this.version };
    return this.graph;
  }
}
