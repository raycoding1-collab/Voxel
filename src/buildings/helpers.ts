import { Canvas } from './blueprint';
import { B } from '../world/blocks';

export interface Rect { u0: number; v0: number; u1: number; v1: number }

/** Iterate the 4 faces of a rect: face 0 front (v0), 1 right (u1), 2 back (v1), 3 left (u0). */
export function faceCells(r: Rect, fn: (face: number, t: number, len: number, u: number, v: number) => void) {
  const w = r.u1 - r.u0 + 1, d = r.v1 - r.v0 + 1;
  for (let t = 1; t < w - 1; t++) fn(0, t, w, r.u0 + t, r.v0);
  for (let t = 1; t < d - 1; t++) fn(1, t, d, r.u1, r.v0 + t);
  for (let t = 1; t < w - 1; t++) fn(2, t, w, r.u1 - t, r.v1);
  for (let t = 1; t < d - 1; t++) fn(3, t, d, r.u0, r.v1 - t);
}

/** Outward offset of a face. */
export const FACE_OUT: Array<[number, number]> = [[0, -1], [1, 0], [0, 1], [-1, 0]];

/**
 * Stepped gable roof. Ridge runs along u if alongU, otherwise along v.
 * Returns the y of the ridge.
 */
export function gableRoof(c: Canvas, r: Rect, y: number, roof: number, gable: number, alongU: boolean, overhang = 1): number {
  const a0 = alongU ? r.v0 : r.u0, a1 = alongU ? r.v1 : r.u1;
  const b0 = alongU ? r.u0 : r.v0, b1 = alongU ? r.u1 : r.v1;
  const put = (a: number, yy: number, b: number, blk: number) => (alongU ? c.set(b, yy, a, blk) : c.set(a, yy, b, blk));
  let k = 0;
  for (;;) {
    const L = a0 - overhang + k, R = a1 + overhang - k;
    const yy = y + k;
    if (L > R) return yy - 1;
    if (R - L <= 1) {
      for (let b = b0 - 1; b <= b1 + 1; b++) for (let a = L; a <= R; a++) put(a, yy, b, roof);
      return yy;
    }
    for (let b = b0 - 1; b <= b1 + 1; b++) { put(L, yy, b, roof); put(R, yy, b, roof); }
    for (let b = b0; b <= b1; b++) for (let a = L + 1; a <= R - 1; a++) put(a, yy, b, gable);
    k++;
  }
}

/** Stepped hip roof (insets on all four sides). */
export function hipRoof(c: Canvas, r: Rect, y: number, roof: number, fill: number, overhang = 1): number {
  let k = 0;
  for (;;) {
    const u0 = r.u0 - overhang + k, u1 = r.u1 + overhang - k, v0 = r.v0 - overhang + k, v1 = r.v1 + overhang - k;
    const yy = y + k;
    if (u0 > u1 || v0 > v1) return yy - 1;
    for (let v = v0; v <= v1; v++)
      for (let u = u0; u <= u1; u++) {
        const edge = u === u0 || u === u1 || v === v0 || v === v1;
        const inner = u >= r.u0 && u <= r.u1 && v >= r.v0 && v <= r.v1;
        if (edge || u1 - u0 <= 1 || v1 - v0 <= 1) c.set(u, yy, v, roof);
        else if (inner) c.set(u, yy, v, fill);
      }
    if (u1 - u0 <= 1 || v1 - v0 <= 1) return yy;
    k++;
  }
}

/** Ring of blocks on the perimeter of a rect at height y. */
export function ring(c: Canvas, r: Rect, y: number, b: number) {
  for (let u = r.u0; u <= r.u1; u++) { c.set(u, y, r.v0, b); c.set(u, y, r.v1, b); }
  for (let v = r.v0; v <= r.v1; v++) { c.set(r.u0, y, v, b); c.set(r.u1, y, v, b); }
}

/** Rooftop clutter on a flat roof at height y (inside rect). */
export function roofClutter(c: Canvas, r: Rect, y: number, rng: { int(a: number, b: number): number; chance(p: number): boolean }, opts: { tank?: boolean; stair?: boolean; solar?: boolean; antenna?: boolean } = {}) {
  const w = r.u1 - r.u0 + 1, d = r.v1 - r.v0 + 1;
  if (w < 4 || d < 4) return;
  const free = (u: number, v: number) => !c.has(u, y, v);
  if (opts.stair !== false && w >= 6 && d >= 6) {
    const su = rng.chance(0.5) ? r.u0 + 1 : r.u1 - 3, sv = rng.chance(0.5) ? r.v0 + 1 : r.v1 - 3;
    c.box(su, y, sv, su + 2, y + 1, sv + 2, B.WALL_CONCRETE);
    c.box(su, y + 2, sv, su + 2, y + 2, sv + 2, B.ROOF_FLAT);
    c.set(su + 1, y, sv, B.DOOR_DARK);
  }
  if (opts.tank && w >= 5) {
    const tu = rng.int(r.u0 + 1, r.u1 - 1), tv = rng.int(r.v0 + 1, r.v1 - 1);
    if (free(tu, tv)) {
      c.set(tu, y, tv, B.POLE);
      c.set(tu, y + 1, tv, B.WATER_TANK);
      c.set(tu, y + 2, tv, B.ROOF_BROWN);
    }
  }
  const nAc = rng.int(1, Math.max(1, Math.floor((w * d) / 18)));
  for (let i = 0; i < nAc; i++) {
    const u = rng.int(r.u0 + 1, r.u1 - 1), v = rng.int(r.v0 + 1, r.v1 - 1);
    if (free(u, v)) c.set(u, y, v, B.AC_UNIT);
  }
  if (opts.solar) {
    for (let v = r.v0 + 1; v <= r.v1 - 1; v += 2) for (let u = r.u0 + 1; u <= r.u1 - 1; u++) if (free(u, v) && rng.chance(0.7)) c.set(u, y, v, B.SOLAR);
  }
  if (opts.antenna) {
    const u = rng.int(r.u0 + 1, r.u1 - 1), v = rng.int(r.v0 + 1, r.v1 - 1);
    if (free(u, v)) { c.set(u, y, v, B.ANTENNA); c.set(u, y + 1, v, B.ANTENNA); }
  }
}
