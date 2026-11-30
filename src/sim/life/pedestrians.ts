import { Rng } from '../../core/rng';
import { RoadNetwork, RoadGraph, HALF_WIDTH, HAS_SIDEWALK } from '../roads';
import { TileMap } from '../tiles';

export interface Ped {
  variant: number;
  shirt: number;
  edge: number;
  dir: number;
  side: number;
  s: number;
  v: number;
  pause: number;
  // crossing transition
  cross: boolean;
  cu: number; clen: number;
  cx0: number; cz0: number; cx1: number; cz1: number;
  next: number; nextDir: number; nextSide: number;
  x: number; y: number; z: number; h: number;
  px: number; py: number; pz: number; ph: number;
  phase: number;
  born: number;
  seg: number;
}

const SHIRTS = [0xc95b47, 0x5d7fa3, 0xe9c04d, 0x4e9c96, 0x6c9b5b, 0xf0ede6, 0xd08b5c, 0x9eb4c5, 0xdfa79a, 0x7c828a, 0x8f4a37];

/** People strolling the sidewalks; they cross at junctions. Own RNG stream. */
export class Pedestrians {
  peds: Ped[] = [];
  private graph: RoadGraph | null = null;
  private graphAt = -1;
  private rng: Rng;

  constructor(private roads: RoadNetwork, private tiles: TileMap, seed: string) {
    this.rng = new Rng(seed, 'pedestrians');
  }

  private walkable(edge: number) {
    const seg = this.roads.segments[this.graph!.edges[edge].seg];
    return HAS_SIDEWALK[seg.cls] && !seg.bridge;
  }

  private offset(edge: number) {
    return HALF_WIDTH[this.roads.segments[this.graph!.edges[edge].seg].cls] - 0.05;
  }

  update(now: number, dt: number, pop: number, dayFactor: number) {
    if (!this.graph || (this.graph.version !== this.roads.version && now - this.graphAt > 1.5)) {
      const g = this.roads.getGraph();
      if (g !== this.graph) {
        // simplest robust policy on graph change: keep people whose edge still matches its segment
        const old = this.graph;
        this.graph = g;
        this.graphAt = now;
        if (old) this.peds = this.peds.filter((p) => this.resnap(p));
      }
    }
    const g = this.graph;
    if (!g || !g.edges.length) return;
    const want = Math.round(Math.min(240, pop / 28) * (0.15 + 0.85 * dayFactor));
    if (this.peds.length < want && this.rng.chance(0.3)) this.spawn(now);
    let excess = this.peds.length - want;
    for (const p of this.peds) {
      p.px = p.x; p.py = p.y; p.pz = p.z; p.ph = p.h;
      if (p.pause > 0) { p.pause -= dt; continue; }
      p.phase += dt * p.v * 5.5;
      if (p.cross) {
        p.cu += (p.v * dt) / Math.max(0.3, p.clen);
        if (p.cu >= 1) {
          p.cross = false;
          p.edge = p.next; p.dir = p.nextDir; p.side = p.nextSide; p.s = 0.6;
          p.seg = g.edges[p.edge].seg;
        } else {
          p.x = p.cx0 + (p.cx1 - p.cx0) * p.cu;
          p.z = p.cz0 + (p.cz1 - p.cz0) * p.cu;
          p.h = Math.atan2(p.cz1 - p.cz0, p.cx1 - p.cx0);
          this.updateY(p);
          continue;
        }
      }
      const e = g.edges[p.edge];
      const A = g.nodes[p.dir > 0 ? e.a : e.b], Bn = g.nodes[p.dir > 0 ? e.b : e.a];
      const len = Math.hypot(Bn.x - A.x, Bn.z - A.z);
      p.s += p.v * dt;
      if (this.rng.chance(dt * 0.04)) p.pause = this.rng.range(1, 4);
      if (p.s >= len - 0.6) {
        if (excess > 0) { p.v = -1; excess--; continue; }
        this.chooseNext(p, p.dir > 0 ? e.b : e.a);
      }
      this.place(p);
    }
    if (this.peds.some((p) => p.v < 0)) this.peds = this.peds.filter((p) => p.v >= 0);
  }

  private resnap(p: Ped): boolean {
    const g = this.graph!;
    for (let ei = 0; ei < g.edges.length; ei++) {
      const e = g.edges[ei];
      if (e.seg !== p.seg) continue;
      const A = g.nodes[e.a], Bn = g.nodes[e.b];
      const len = Math.hypot(Bn.x - A.x, Bn.z - A.z);
      const fx = (Bn.x - A.x) / len, fz = (Bn.z - A.z) / len;
      const t = (p.x - A.x - 0.5) * fx + (p.z - A.z - 0.5) * fz;
      if (t < 0 || t > len) continue;
      const d = Math.cos(p.h) * fx + Math.sin(p.h) * fz >= 0 ? 1 : -1;
      p.edge = ei; p.dir = d; p.s = d > 0 ? t : len - t; p.cross = false;
      return true;
    }
    return false;
  }

  private chooseNext(p: Ped, node: number) {
    const g = this.graph!;
    const n = g.nodes[node];
    const opts = n.edges.filter((e) => this.walkable(e));
    let ne = opts.length ? opts[this.rng.int(0, opts.length - 1)] : p.edge;
    if (opts.length > 1 && ne === p.edge && this.rng.chance(0.8)) ne = opts.find((o) => o !== p.edge) ?? ne;
    const nd = g.edges[ne].a === node ? 1 : -1;
    const ns = ne === p.edge ? -p.side : this.rng.chance(0.5) ? p.side : -p.side;
    const from = this.posOn(p.edge, p.dir, p.side, this.lenOf(p.edge) - 0.6);
    const to = this.posOn(ne, nd, ns, 0.6);
    p.cross = true; p.cu = 0;
    p.cx0 = from[0]; p.cz0 = from[1]; p.cx1 = to[0]; p.cz1 = to[1];
    p.clen = Math.hypot(to[0] - from[0], to[1] - from[1]);
    p.next = ne; p.nextDir = nd; p.nextSide = ns;
  }

  private lenOf(edge: number) {
    const g = this.graph!;
    const e = g.edges[edge];
    return Math.hypot(g.nodes[e.b].x - g.nodes[e.a].x, g.nodes[e.b].z - g.nodes[e.a].z);
  }

  private posOn(edge: number, dir: number, side: number, s: number): [number, number] {
    const g = this.graph!;
    const e = g.edges[edge];
    const A = g.nodes[dir > 0 ? e.a : e.b], Bn = g.nodes[dir > 0 ? e.b : e.a];
    const len = Math.hypot(Bn.x - A.x, Bn.z - A.z) || 1;
    const fx = (Bn.x - A.x) / len, fz = (Bn.z - A.z) / len;
    const off = this.offset(edge) * side;
    return [A.x + 0.5 + fx * s - fz * off, A.z + 0.5 + fz * s + fx * off];
  }

  private place(p: Ped) {
    const [x, z] = this.posOn(p.edge, p.dir, p.side, p.s);
    p.x = x; p.z = z;
    const g = this.graph!;
    const e = g.edges[p.edge];
    const A = g.nodes[p.dir > 0 ? e.a : e.b], Bn = g.nodes[p.dir > 0 ? e.b : e.a];
    p.h = Math.atan2(Bn.z - A.z, Bn.x - A.x);
    this.updateY(p);
  }

  private updateY(p: Ped) {
    const T = this.tiles;
    const tx = Math.floor(p.x), tz = Math.floor(p.z);
    if (!T.inside(tx, tz)) return;
    const target = T.ground[T.i(tx, tz)] + 1;
    p.y = p.y === 0 ? target : p.y + (target - p.y) * 0.4;
  }

  private spawn(now: number) {
    const g = this.graph!;
    for (let k = 0; k < 6; k++) {
      const ei = this.rng.int(0, g.edges.length - 1);
      if (!this.walkable(ei)) continue;
      const len = this.lenOf(ei);
      if (len < 6) continue;
      const p: Ped = {
        variant: this.rng.int(0, 5), shirt: this.rng.pick(SHIRTS), edge: ei, dir: this.rng.chance(0.5) ? 1 : -1, side: this.rng.chance(0.5) ? 1 : -1,
        s: this.rng.range(1, len - 1), v: this.rng.range(0.7, 1.1), pause: 0, cross: false, cu: 0, clen: 1,
        cx0: 0, cz0: 0, cx1: 0, cz1: 0, next: ei, nextDir: 1, nextSide: 1,
        x: 0, y: 0, z: 0, h: 0, px: 0, py: 0, pz: 0, ph: 0, phase: this.rng.float() * 6, born: now, seg: g.edges[ei].seg,
      };
      this.place(p);
      p.px = p.x; p.py = p.y; p.pz = p.z; p.ph = p.h;
      this.peds.push(p);
      return;
    }
  }
}
