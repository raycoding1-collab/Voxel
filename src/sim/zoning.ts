import { Rng } from '../core/rng';
import { TileMap, Use } from './tiles';
import { RoadNetwork, HALF_WIDTH, RoadClass, Segment } from './roads';
import { City } from './city';
import { Plot, Ring, PlotKind } from '../buildings/blueprint';

/** Splits land along road frontage into plots. Plot size depends on distance from the centre. */
export class Zoning {
  plots: Plot[] = [];
  private cursor = 0;
  private rng: Rng;
  private sc: number;
  harbors = 0;
  private segRows: number[] = [];

  constructor(private tiles: TileMap, private roads: RoadNetwork, private city: City, seed: string) {
    this.rng = new Rng(seed, 'zoning');
    this.sc = tiles.W / 256;
  }

  ringAt(x: number, z: number, roadCls: number): Ring {
    const d = this.city.dist(x, z) / this.sc;
    if (roadCls === RoadClass.LANE || d > 100) return 'rural';
    if (d < 30) return 'core';
    if (d < 58) return 'mid';
    return 'suburb';
  }

  potential(x: number, z: number): number {
    return Math.max(0, Math.min(1, 1 - this.city.dist(x, z) / (100 * this.sc)));
  }

  /** Register the founding plaza as a plot. */
  addPlaza(rect: { x0: number; z0: number; x1: number; z1: number }, front: number, level: number, now: number): Plot {
    const T = this.tiles;
    const p: Plot = {
      id: this.plots.length, ...rect, front, level, potential: 1, ring: 'core', seg: -1, kind: 'plaza',
      building: -1, born: now, roadCls: 0, waterBack: false,
    };
    for (let z = rect.z0; z <= rect.z1; z++) for (let x = rect.x0; x <= rect.x1; x++) {
      const i = T.i(x, z);
      T.use[i] = Use.PLOT;
      T.plot[i] = p.id;
    }
    this.plots.push(p);
    return p;
  }

  /** Process one segment per call (round-robin). */
  update(now: number) {
    const segs = this.roads.segments;
    if (!segs.length) return;
    for (let n = 0; n < 2; n++) {
      this.cursor = (this.cursor + 1) % segs.length;
      const seg = segs[this.cursor];
      if (seg.bridge || seg.rows < 4) continue;
      const sig = seg.rows + seg.junctions.length * 1000 + (seg.growing === 0 ? 500000 : 0);
      if (this.segRows[seg.id] === sig) continue;
      this.segRows[seg.id] = sig;
      this.zoneSegment(seg, now);
    }
  }

  private zoneSegment(seg: Segment, now: number) {
    const hw = HALF_WIDTH[seg.cls];
    // stay clear of a growing head so its upcoming branches have room
    const sMin = seg.growing < 0 ? seg.lo + 8 : seg.lo;
    const sMax = seg.growing > 0 ? seg.hi - 8 : seg.hi + 2;
    for (const side of [-1, 1]) {
      let s = sMin;
      while (s <= sMax) {
        const w = this.tryPlot(seg, side, s, hw, now, sMax);
        s += w > 0 ? w : 1;
      }
    }
  }

  private tryPlot(seg: Segment, side: number, s: number, hw: number, now: number, sMax: number): number {
    const T = this.tiles;
    const lat0 = seg.c + side * (hw + 1);
    const [mx, mz] = seg.axis === 0 ? [s, lat0] : [lat0, s];
    if (!T.inside(mx, mz, 2)) return 0;
    if (T.use[T.i(mx, mz)] !== Use.FREE) return 0;
    const R = this.city.radius(now);
    if (this.city.dist(mx, mz) > R + 6) return 0;
    const ring = this.ringAt(mx, mz, seg.cls);
    let kind: PlotKind = ring === 'rural' ? 'farm' : 'lot';
    let wT: number, dT: number, wMin: number, dMin: number;
    const r = this.rng;
    const dist = this.city.dist(mx, mz) / this.sc;
    if (kind === 'farm') { wT = r.int(20, 28); dT = r.int(18, 26); wMin = 16; dMin = 16; }
    else if (ring === 'core') { wT = r.int(11, 15); dT = r.int(11, 15); wMin = 9; dMin = 9; }
    else if (ring === 'mid') { wT = r.int(10, 13); dT = r.int(10, 13); wMin = 8; dMin = 9; }
    else { wT = r.int(8, 10); dT = r.int(10, 13); wMin = 7; dMin = 9; }
    if (kind === 'lot' && ring !== 'core' && dist > 64 && r.chance(0.1)) { kind = 'industrial'; wT = r.int(16, 20); dT = r.int(15, 19); wMin = 14; dMin = 13; }
    // don't settle for a narrow plot just because the road hasn't finished growing
    if (seg.growing !== 0 && s + wT - 1 > sMax) return 0;
    // road height at the frontage sets the plot level
    const level = T.ground[T.i(seg.axis === 0 ? s : seg.c + side * hw, seg.axis === 0 ? seg.c + side * hw : s)];
    let fit = this.fit(seg, side, s, hw, wT, dT, wMin, dMin, level, sMax);
    if (!fit && kind !== 'lot') {
      kind = 'lot';
      fit = this.fit(seg, side, s, hw, r.int(8, 10), r.int(10, 13), 7, 9, level, sMax);
    }
    if (!fit) return 0;
    const { w, d } = fit;
    const sA = s, sB = s + w - 1;
    const lA = seg.c + side * (hw + 1), lB = seg.c + side * (hw + d);
    const rect = seg.axis === 0
      ? { x0: sA, x1: sB, z0: Math.min(lA, lB), z1: Math.max(lA, lB) }
      : { x0: Math.min(lA, lB), x1: Math.max(lA, lB), z0: sA, z1: sB };
    const front = seg.axis === 0 ? (side > 0 ? 3 : 1) : side > 0 ? 2 : 0;
    // water directly behind → harbour candidate
    let waterBack = false;
    const behind = seg.c + side * (hw + d + 1);
    for (let k = sA; k <= sB; k++) {
      const [bx, bz] = seg.axis === 0 ? [k, behind] : [behind, k];
      if (T.inside(bx, bz) && T.water[T.i(bx, bz)]) { waterBack = true; break; }
    }
    if (kind === 'lot' && waterBack && dist < 75 && this.harbors < 2 + Math.floor(this.plots.length / 120) && this.waterRunOk(seg, side, sA, sB, hw + d + 1)) {
      kind = 'harbor';
      this.harbors++;
    }
    if (kind === 'lot' && ring !== 'core' && w >= 10 && d >= 10 && r.chance(ring === 'mid' ? 0.09 : 0.06)) kind = 'park';
    const p: Plot = {
      id: this.plots.length, ...rect, front, level, potential: this.potential(mx, mz), ring, seg: seg.id, kind,
      building: -1, born: now, roadCls: seg.cls, waterBack,
    };
    for (let z = rect.z0; z <= rect.z1; z++) for (let x = rect.x0; x <= rect.x1; x++) {
      const i = T.i(x, z);
      T.use[i] = Use.PLOT;
      T.plot[i] = p.id;
    }
    this.plots.push(p);
    return w;
  }

  /** Enough open water behind for a pier. */
  private waterRunOk(seg: Segment, side: number, sA: number, sB: number, lat: number): boolean {
    const T = this.tiles;
    const mid = Math.floor((sA + sB) / 2);
    for (let k = 0; k < 10; k++) {
      const l = seg.c + side * (lat + k);
      for (let o = -1; o <= 1; o++) {
        const [x, z] = seg.axis === 0 ? [mid + o, l] : [l, mid + o];
        if (!T.inside(x, z)) return false;
        const i = T.i(x, z);
        if (!T.water[i] || T.use[i] !== Use.WATER) return false;
      }
    }
    return true;
  }

  private fit(seg: Segment, side: number, s: number, hw: number, wT: number, dT: number, wMin: number, dMin: number, level: number, sMax: number) {
    const T = this.tiles;
    for (let w = wT; w >= wMin; w--) {
      if (s + w - 1 > sMax) continue;
      for (let d = dT; d >= dMin; d--) {
        let ok = true;
        let lo = 999, hi = -999;
        for (let a = 0; a < w && ok; a++)
          for (let l = 1; l <= d; l++) {
            const lat = seg.c + side * (hw + l);
            const [x, z] = seg.axis === 0 ? [s + a, lat] : [lat, s + a];
            if (!T.inside(x, z, 2)) { ok = false; break; }
            const i = T.i(x, z);
            if (T.use[i] !== Use.FREE || T.water[i]) { ok = false; break; }
            const g = T.ground[i];
            lo = Math.min(lo, g); hi = Math.max(hi, g);
          }
        if (!ok) continue;
        if (hi - level > 4 || level - lo > 3) continue;
        // the frontage must face a sidewalk/road for its whole width
        for (let a = 0; a < w; a++) {
          const [x, z] = seg.axis === 0 ? [s + a, seg.c + side * hw] : [seg.c + side * hw, s + a];
          if (!T.isRoadLike(x, z)) { ok = false; break; }
        }
        if (ok) return { w, d };
      }
    }
    return null;
  }
}
