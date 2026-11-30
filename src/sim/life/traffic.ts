import { Rng } from '../../core/rng';
import { RoadNetwork, RoadGraph, HALF_WIDTH, LANE_OFFSET, RoadClass } from '../roads';
import { TileMap } from '../tiles';

export interface Car {
  id: number;
  type: number;
  color: number;
  edge: number;
  /** +1: a→b, −1: b→a */
  dir: number;
  s: number;
  v: number;
  vmax: number;
  len: number;
  // turn state
  turning: boolean;
  tu: number;
  tlen: number;
  p0x: number; p0z: number; p1x: number; p1z: number; p2x: number; p2z: number;
  next: number;
  nextDir: number;
  // render state (current + previous tick)
  x: number; y: number; z: number; h: number;
  px: number; py: number; pz: number; ph: number;
  born: number;
  /** For re-snapping after the graph changes. */
  seg: number;
  wait: number;
}

export const CAR_TYPES = 5; // sedan, hatch, van, bus, truck
const CAR_LEN = [2.2, 1.8, 2.4, 4.0, 3.2];
const CAR_COLORS = [0xc95b47, 0x5d7fa3, 0xefe3c6, 0x4e9c96, 0xe9c04d, 0x6c9b5b, 0xf0ede6, 0x7c828a, 0x3a3d42, 0xd08b5c, 0x9eb4c5];

/** Graph-following traffic with car-following and junction gating. Uses its own RNG stream. */
export class Traffic {
  cars: Car[] = [];
  private graph: RoadGraph | null = null;
  private graphAt = -1;
  private rng: Rng;
  private nextId = 0;
  private nodeBusy: Float64Array = new Float64Array(0);
  private nodeR: Float32Array = new Float32Array(0);

  constructor(private roads: RoadNetwork, private tiles: TileMap, seed: string) {
    this.rng = new Rng(seed, 'traffic');
  }

  private laneOf(edge: number): number {
    const seg = this.roads.segments[this.graph!.edges[edge].seg];
    return LANE_OFFSET[seg.cls];
  }

  private refreshGraph(now: number) {
    if (this.graph && (this.graph.version === this.roads.version || now - this.graphAt < 1.0)) return;
    const g = this.roads.getGraph();
    if (g === this.graph) return;
    const old = this.graph;
    this.graph = g;
    this.graphAt = now;
    this.nodeBusy = new Float64Array(g.nodes.length);
    this.nodeR = new Float32Array(g.nodes.length);
    for (let n = 0; n < g.nodes.length; n++) {
      const node = g.nodes[n];
      let hw = 1;
      for (const e of node.edges) hw = Math.max(hw, HALF_WIDTH[this.roads.segments[g.edges[e].seg].cls]);
      this.nodeR[n] = node.edges.length >= 3 ? hw + 0.6 : node.edges.length === 1 ? 1.2 : 1.6;
    }
    if (!old) return;
    // re-snap every car onto the new graph by segment + position
    const bySeg = new Map<number, number[]>();
    g.edges.forEach((e, i) => { const l = bySeg.get(e.seg); if (l) l.push(i); else bySeg.set(e.seg, [i]); });
    this.cars = this.cars.filter((c) => {
      if (c.turning) {
        const ok = this.resnap(c, c.seg, c.p2x, c.p2z, bySeg, true);
        return ok;
      }
      return this.resnap(c, c.seg, c.x, c.z, bySeg, false);
    });
  }

  /** Find the edge of `seg` containing (x,z); keep the travel direction. */
  private resnap(c: Car, seg: number, x: number, z: number, bySeg: Map<number, number[]>, forNext: boolean): boolean {
    const g = this.graph!;
    const list = bySeg.get(seg);
    if (!list) return false;
    for (const ei of list) {
      const e = g.edges[ei];
      const A = g.nodes[e.a], Bn = g.nodes[e.b];
      const ax = A.x + 0.5, az = A.z + 0.5, bx = Bn.x + 0.5, bz = Bn.z + 0.5;
      const len = Math.hypot(bx - ax, bz - az);
      const fx = (bx - ax) / len, fz = (bz - az) / len;
      const t = (x - ax) * fx + (z - az) * fz;
      const lat = Math.abs(-(x - ax) * fz + (z - az) * fx);
      if (t < -0.5 || t > len + 0.5 || lat > 4) continue;
      // which way? compare with old heading
      const hx = Math.cos(c.h), hz = Math.sin(c.h);
      const d = hx * fx + hz * fz >= 0 ? 1 : -1;
      if (forNext) { c.next = ei; c.nextDir = d; }
      else { c.edge = ei; c.dir = d; c.s = d > 0 ? t : len - t; }
      return true;
    }
    return false;
  }

  private target(pop: number, dayFactor: number): number {
    const g = this.graph;
    if (!g) return 0;
    const byRoads = this.roads.totalLength / 22;
    return Math.round(Math.min(260, Math.min(byRoads, 3 + pop / 22)) * (0.35 + 0.65 * dayFactor));
  }

  update(now: number, dt: number, pop: number, dayFactor: number) {
    this.refreshGraph(now);
    const g = this.graph;
    if (!g || !g.edges.length) return;
    // spawn / despawn toward target
    const want = this.target(pop, dayFactor);
    if (this.cars.length < want && this.rng.chance(0.25)) this.spawn(now);
    let excess = this.cars.length - want;

    // bucket by (edge, dir) for car following
    const buckets = new Map<number, Car[]>();
    for (const c of this.cars) {
      c.px = c.x; c.py = c.y; c.pz = c.z; c.ph = c.h;
      if (c.turning) continue;
      const k = c.edge * 2 + (c.dir > 0 ? 1 : 0);
      const b = buckets.get(k);
      if (b) b.push(c); else buckets.set(k, [c]);
    }
    for (const b of buckets.values()) b.sort((p, q) => p.s - q.s);

    const remove = new Set<Car>();
    for (const b of buckets.values()) {
      for (let i = 0; i < b.length; i++) {
        const c = b[i];
        const e = g.edges[c.edge];
        const len = Math.hypot(g.nodes[e.b].x - g.nodes[e.a].x, g.nodes[e.b].z - g.nodes[e.a].z);
        const endNode = c.dir > 0 ? e.b : e.a;
        const rEnd = this.nodeR[endNode];
        let limit = len - rEnd;
        const leader = b[i + 1];
        let vt = c.vmax;
        if (leader) {
          const gap = leader.s - leader.len / 2 - (c.s + c.len / 2);
          vt = Math.min(vt, Math.max(0, (gap - 0.8) * 1.8));
        }
        // junction gate
        const deg = g.nodes[endNode].edges.length;
        if (deg >= 3 && this.nodeBusy[endNode] > now) limit -= 0.6;
        const toEnd = limit - c.s;
        vt = Math.min(vt, Math.max(0, toEnd * 2.2 + (deg >= 3 && this.nodeBusy[endNode] > now ? 0 : 1.2)));
        c.v += Math.max(-6 * dt, Math.min(2.5 * dt, vt - c.v));
        c.s += c.v * dt;
        if (c.s >= limit - 0.02 && (deg < 3 || this.nodeBusy[endNode] <= now)) {
          if (excess > 0 && deg === 1) { remove.add(c); excess--; continue; }
          this.beginTurn(c, endNode, len, rEnd, now);
        } else if (c.s > limit) c.s = limit;
        this.place(c);
      }
    }
    for (const c of this.cars) {
      if (!c.turning || remove.has(c)) continue;
      c.v += Math.max(-6 * dt, Math.min(2.5 * dt, c.vmax * 0.6 - c.v));
      c.tu += (c.v * dt) / Math.max(0.5, c.tlen);
      if (c.tu >= 1) {
        c.turning = false;
        c.edge = c.next; c.dir = c.nextDir;
        const ne = g.edges[c.edge];
        c.seg = ne.seg;
        const startNode = c.dir > 0 ? ne.a : ne.b;
        c.s = this.nodeR[startNode];
        this.place(c);
      } else {
        const u = c.tu, iu = 1 - u;
        const x = iu * iu * c.p0x + 2 * iu * u * c.p1x + u * u * c.p2x;
        const z = iu * iu * c.p0z + 2 * iu * u * c.p1z + u * u * c.p2z;
        const dx = 2 * iu * (c.p1x - c.p0x) + 2 * u * (c.p2x - c.p1x);
        const dz = 2 * iu * (c.p1z - c.p0z) + 2 * u * (c.p2z - c.p1z);
        c.x = x; c.z = z;
        if (dx * dx + dz * dz > 1e-6) c.h = Math.atan2(dz, dx);
        this.updateY(c);
      }
    }
    if (remove.size) this.cars = this.cars.filter((c) => !remove.has(c));
  }

  private beginTurn(c: Car, node: number, len: number, rEnd: number, now: number) {
    const g = this.graph!;
    const n = g.nodes[node];
    const cur = g.edges[c.edge];
    let opts = n.edges.filter((e) => e !== c.edge);
    if (!opts.length) opts = [c.edge];
    // prefer going straight a bit
    let ne = opts[this.rng.int(0, opts.length - 1)];
    const [fx, fz] = this.dirVec(c.edge, c.dir);
    for (const o of opts) {
      const od = g.edges[o].a === node ? 1 : -1;
      const [ox, oz] = this.dirVec(o, od);
      if (ox * fx + oz * fz > 0.9 && this.rng.chance(0.35)) ne = o;
    }
    const nd = g.edges[ne].a === node ? 1 : -1;
    const [f2x, f2z] = this.dirVec(ne, nd);
    const L = this.laneOf(c.edge), L2 = this.laneOf(ne);
    const bx = n.x + 0.5, bz = n.z + 0.5;
    const rx = -fz, rz = fx, r2x = -f2z, r2z = f2x;
    const r2 = this.nodeR[node];
    c.p0x = bx - fx * rEnd + rx * L; c.p0z = bz - fz * rEnd + rz * L;
    c.p2x = bx + f2x * r2 + r2x * L2; c.p2z = bz + f2z * r2 + r2z * L2;
    const dot = fx * f2x + fz * f2z;
    if (dot > 0.9) { c.p1x = (c.p0x + c.p2x) / 2; c.p1z = (c.p0z + c.p2z) / 2; }
    else if (dot < -0.9) { c.p1x = bx + fx * (rEnd + 1.2); c.p1z = bz + fz * (rEnd + 1.2); }
    else { c.p1x = bx + rx * L + r2x * L2; c.p1z = bz + rz * L + r2z * L2; }
    c.tlen = Math.hypot(c.p1x - c.p0x, c.p1z - c.p0z) + Math.hypot(c.p2x - c.p1x, c.p2z - c.p1z);
    c.tu = 0;
    c.turning = true;
    c.next = ne; c.nextDir = nd;
    if (n.edges.length >= 3) this.nodeBusy[node] = now + Math.max(0.6, c.tlen / Math.max(1, c.vmax * 0.6)) * 0.7;
    void len; void cur;
  }

  private dirVec(edge: number, dir: number): [number, number] {
    const g = this.graph!;
    const e = g.edges[edge];
    const A = g.nodes[e.a], Bn = g.nodes[e.b];
    const len = Math.hypot(Bn.x - A.x, Bn.z - A.z) || 1;
    return [((Bn.x - A.x) / len) * dir, ((Bn.z - A.z) / len) * dir];
  }

  private place(c: Car) {
    const g = this.graph!;
    const e = g.edges[c.edge];
    const A = g.nodes[c.dir > 0 ? e.a : e.b];
    const [fx, fz] = this.dirVec(c.edge, c.dir);
    const L = this.laneOf(c.edge);
    c.x = A.x + 0.5 + fx * c.s - fz * L;
    c.z = A.z + 0.5 + fz * c.s + fx * L;
    c.h = Math.atan2(fz, fx);
    this.updateY(c);
  }

  private updateY(c: Car) {
    const T = this.tiles;
    const tx = Math.floor(c.x), tz = Math.floor(c.z);
    if (!T.inside(tx, tz)) return;
    const target = T.ground[T.i(tx, tz)] + 1;
    c.y = c.y === 0 ? target : c.y + (target - c.y) * 0.35;
  }

  private spawn(now: number) {
    const g = this.graph!;
    for (let k = 0; k < 6; k++) {
      const ei = this.rng.int(0, g.edges.length - 1);
      const e = g.edges[ei];
      const len = Math.hypot(g.nodes[e.b].x - g.nodes[e.a].x, g.nodes[e.b].z - g.nodes[e.a].z);
      if (len < 8) continue;
      const seg = this.roads.segments[e.seg];
      const dir = this.rng.chance(0.5) ? 1 : -1;
      const s = this.rng.range(2, len - 3);
      if (this.cars.some((c) => !c.turning && c.edge === ei && c.dir === dir && Math.abs(c.s - s) < 4)) continue;
      const r = this.rng.float();
      const type = seg.cls === RoadClass.AVENUE && r < 0.1 ? 3 : r < 0.18 ? 4 : r < 0.32 ? 2 : r < 0.62 ? 1 : 0;
      const c: Car = {
        id: this.nextId++, type, color: type === 3 ? this.rng.pick([0xe9c04d, 0x4e9c96]) : this.rng.pick(CAR_COLORS), edge: ei, dir, s, v: 0,
        vmax: (type >= 3 ? 3.2 : 4.4) * this.rng.range(0.85, 1.15), len: CAR_LEN[type], turning: false, tu: 0, tlen: 1,
        p0x: 0, p0z: 0, p1x: 0, p1z: 0, p2x: 0, p2z: 0, next: ei, nextDir: dir,
        x: 0, y: 0, z: 0, h: 0, px: 0, py: 0, pz: 0, ph: 0, born: now, seg: e.seg, wait: 0,
      };
      this.place(c);
      c.px = c.x; c.py = c.y; c.pz = c.z; c.ph = c.h;
      this.cars.push(c);
      return;
    }
  }
}
