/**
 * Greedy mesher with per-vertex ambient occlusion.
 * Pure function over a padded voxel snapshot ((S+2)^3), safe to run in a worker.
 * Faces merge only when block id AND the 4-corner AO pattern match, so AO stays exact.
 */
import { BLOCK_FLAGS, BLOCK_MAT, BLOCK_AUX, BLOCK_SHAPE, BLOCK_RGB, BLOCKS, F, Shape } from '../world/blocks';

export interface MeshData {
  pos: Float32Array;
  nrm: Int8Array;
  col: Uint8Array;
  dat: Uint8Array;
  idx: Uint32Array;
  wpos: Float32Array;
  wnrm: Int8Array;
  widx: Uint32Array;
}

class Buf<T extends Float32Array | Int8Array | Uint8Array | Uint32Array> {
  arr: T;
  n = 0;
  constructor(private ctor: { new (n: number): T }, cap: number) {
    this.arr = new ctor(cap);
  }
  ensure(extra: number) {
    if (this.n + extra <= this.arr.length) return;
    let cap = this.arr.length * 2;
    while (cap < this.n + extra) cap *= 2;
    const next = new this.ctor(cap);
    next.set(this.arr);
    this.arr = next;
  }
  push(v: number) {
    this.arr[this.n++] = v;
  }
  out(): T {
    return this.arr.slice(0, this.n) as T;
  }
  reset() {
    this.n = 0;
  }
}

const OPAQ = F.OPAQUE;
const WATR = F.WATER;

export class Mesher {
  readonly S: number;
  readonly P: number;
  private mask: Int32Array;
  private pos = new Buf(Float32Array, 1 << 16);
  private nrm = new Buf(Int8Array, 1 << 16);
  private col = new Buf(Uint8Array, 1 << 16);
  private dat = new Buf(Uint8Array, 1 << 16);
  private idx = new Buf(Uint32Array, 1 << 16);
  private wpos = new Buf(Float32Array, 1 << 12);
  private wnrm = new Buf(Int8Array, 1 << 12);
  private widx = new Buf(Uint32Array, 1 << 12);
  private vcount = 0;
  private wcount = 0;

  constructor(S: number) {
    this.S = S;
    this.P = S + 2;
    this.mask = new Int32Array(S * S);
  }

  mesh(vox: Uint8Array): MeshData {
    const S = this.S, P = this.P;
    this.pos.reset(); this.nrm.reset(); this.col.reset(); this.dat.reset(); this.idx.reset();
    this.wpos.reset(); this.wnrm.reset(); this.widx.reset();
    this.vcount = 0; this.wcount = 0;
    // stride per axis: 0=x, 1=y, 2=z
    const stride = [1, P * P, P];
    const mask = this.mask;
    const c = [0, 0, 0];

    for (let d = 0; d < 3; d++) {
      const u = (d + 1) % 3, v = (d + 2) % 3;
      const su = stride[u], sv = stride[v], sd = stride[d];
      for (let sign = -1; sign <= 1; sign += 2) {
        const off = sign * sd;
        for (let pass = 0; pass < 2; pass++) {
          const water = pass === 1;
          if (water && d === 1 && sign < 0) continue; // never see water from below
          for (let s = 0; s < S; s++) {
            // build mask
            let n = 0;
            let any = false;
            c[d] = s;
            for (let j = 0; j < S; j++) {
              c[v] = j;
              for (let i = 0; i < S; i++) {
                c[u] = i;
                const p = (c[0] + 1) + P * ((c[2] + 1) + P * (c[1] + 1));
                const a = vox[p];
                let m = 0;
                if (a !== 0) {
                  const fa = BLOCK_FLAGS[a];
                  if (!water) {
                    if (BLOCK_SHAPE[a] === Shape.CUBE && (fa & OPAQ)) {
                      const q = p + off;
                      const b = vox[q];
                      if (!(BLOCK_FLAGS[b] & OPAQ)) {
                        const s1a = (BLOCK_FLAGS[vox[q - su]] & OPAQ) !== 0;
                        const s1b = (BLOCK_FLAGS[vox[q + su]] & OPAQ) !== 0;
                        const s2a = (BLOCK_FLAGS[vox[q - sv]] & OPAQ) !== 0;
                        const s2b = (BLOCK_FLAGS[vox[q + sv]] & OPAQ) !== 0;
                        const c00 = (BLOCK_FLAGS[vox[q - su - sv]] & OPAQ) !== 0;
                        const c10 = (BLOCK_FLAGS[vox[q + su - sv]] & OPAQ) !== 0;
                        const c11 = (BLOCK_FLAGS[vox[q + su + sv]] & OPAQ) !== 0;
                        const c01 = (BLOCK_FLAGS[vox[q - su + sv]] & OPAQ) !== 0;
                        const ao0 = s1a && s2a ? 0 : 3 - (+s1a + +s2a + +c00);
                        const ao1 = s1b && s2a ? 0 : 3 - (+s1b + +s2a + +c10);
                        const ao2 = s1b && s2b ? 0 : 3 - (+s1b + +s2b + +c11);
                        const ao3 = s1a && s2b ? 0 : 3 - (+s1a + +s2b + +c01);
                        m = a | (ao0 << 8) | (ao1 << 10) | (ao2 << 12) | (ao3 << 14);
                        any = true;
                      }
                    }
                  } else if (fa & WATR) {
                    const b = vox[p + off];
                    const fb = BLOCK_FLAGS[b];
                    if (!(fb & OPAQ) && !(fb & WATR)) { m = 1; any = true; }
                  }
                }
                mask[n++] = m;
              }
            }
            if (!any) continue;
            // greedy merge
            for (let j = 0; j < S; j++) {
              for (let i = 0; i < S; ) {
                const m = mask[i + j * S];
                if (m === 0) { i++; continue; }
                let w = 1;
                while (i + w < S && mask[i + w + j * S] === m) w++;
                let h = 1;
                outer: for (; j + h < S; h++) {
                  for (let k = 0; k < w; k++) if (mask[i + k + (j + h) * S] !== m) break outer;
                }
                if (water) this.emitWater(d, u, v, sign, s, i, j, w, h);
                else this.emitQuad(d, u, v, sign, s, i, j, w, h, m);
                for (let hh = 0; hh < h; hh++) for (let k = 0; k < w; k++) mask[i + k + (j + hh) * S] = 0;
                i += w;
              }
            }
          }
        }
      }
    }

    this.emitSpecialShapes(vox);

    return {
      pos: this.pos.out(), nrm: this.nrm.out(), col: this.col.out(), dat: this.dat.out(), idx: this.idx.out(),
      wpos: this.wpos.out(), wnrm: this.wnrm.out(), widx: this.widx.out(),
    };
  }

  private emitQuad(d: number, u: number, v: number, sign: number, s: number, i: number, j: number, w: number, h: number, m: number) {
    const block = m & 255;
    const ao0 = (m >> 8) & 3, ao1 = (m >> 10) & 3, ao2 = (m >> 12) & 3, ao3 = (m >> 14) & 3;
    const base = [0, 0, 0];
    base[d] = s + (sign > 0 ? 1 : 0);
    base[u] = i;
    base[v] = j;
    const du = [0, 0, 0]; du[u] = w;
    const dv = [0, 0, 0]; dv[v] = h;
    const nx = d === 0 ? sign * 127 : 0, ny = d === 1 ? sign * 127 : 0, nz = d === 2 ? sign * 127 : 0;
    const r = BLOCK_RGB[block * 3], g = BLOCK_RGB[block * 3 + 1], b = BLOCK_RGB[block * 3 + 2];
    const mat = BLOCK_MAT[block], aux = BLOCK_AUX[block];
    const aos = [ao0, ao1, ao2, ao3];
    this.pos.ensure(12); this.nrm.ensure(12); this.col.ensure(12); this.dat.ensure(16); this.idx.ensure(6);
    for (let k = 0; k < 4; k++) {
      const ox = k === 1 || k === 2 ? 1 : 0;
      const oy = k === 2 || k === 3 ? 1 : 0;
      this.pos.push(base[0] + du[0] * ox + dv[0] * oy);
      this.pos.push(base[1] + du[1] * ox + dv[1] * oy);
      this.pos.push(base[2] + du[2] * ox + dv[2] * oy);
      this.nrm.push(nx); this.nrm.push(ny); this.nrm.push(nz);
      this.col.push(r); this.col.push(g); this.col.push(b);
      this.dat.push(aos[k]); this.dat.push(mat); this.dat.push(aux); this.dat.push(0);
    }
    const o = this.vcount;
    const flip = ao0 + ao2 < ao1 + ao3;
    if (sign > 0) {
      if (flip) { this.tri(o, o + 1, o + 3); this.tri(o + 1, o + 2, o + 3); }
      else { this.tri(o, o + 1, o + 2); this.tri(o, o + 2, o + 3); }
    } else {
      if (flip) { this.tri(o, o + 3, o + 1); this.tri(o + 1, o + 3, o + 2); }
      else { this.tri(o, o + 2, o + 1); this.tri(o, o + 3, o + 2); }
    }
    this.vcount += 4;
  }

  private tri(a: number, b: number, c: number) {
    this.idx.push(a); this.idx.push(b); this.idx.push(c);
  }

  private emitWater(d: number, u: number, v: number, sign: number, s: number, i: number, j: number, w: number, h: number) {
    const base = [0, 0, 0];
    base[d] = s + (sign > 0 ? 1 : 0);
    base[u] = i;
    base[v] = j;
    const du = [0, 0, 0]; du[u] = w;
    const dv = [0, 0, 0]; dv[v] = h;
    const nx = d === 0 ? sign * 127 : 0, ny = d === 1 ? sign * 127 : 0, nz = d === 2 ? sign * 127 : 0;
    this.wpos.ensure(12); this.wnrm.ensure(12); this.widx.ensure(6);
    for (let k = 0; k < 4; k++) {
      const ox = k === 1 || k === 2 ? 1 : 0;
      const oy = k === 2 || k === 3 ? 1 : 0;
      this.wpos.push(base[0] + du[0] * ox + dv[0] * oy);
      this.wpos.push(base[1] + du[1] * ox + dv[1] * oy);
      this.wpos.push(base[2] + du[2] * ox + dv[2] * oy);
      this.wnrm.push(nx); this.wnrm.push(ny); this.wnrm.push(nz);
    }
    const o = this.wcount;
    if (sign > 0) { this.widx.push(o); this.widx.push(o + 1); this.widx.push(o + 2); this.widx.push(o); this.widx.push(o + 2); this.widx.push(o + 3); }
    else { this.widx.push(o); this.widx.push(o + 2); this.widx.push(o + 1); this.widx.push(o); this.widx.push(o + 3); this.widx.push(o + 2); }
    this.wcount += 4;
  }

  /** Thin panels, posts and inset boxes — emitted per voxel, not merged. */
  private emitSpecialShapes(vox: Uint8Array) {
    const S = this.S, P = this.P;
    for (let y = 0; y < S; y++)
      for (let z = 0; z < S; z++)
        for (let x = 0; x < S; x++) {
          const p = (x + 1) + P * ((z + 1) + P * (y + 1));
          const a = vox[p];
          if (a === 0) continue;
          const shape = BLOCK_SHAPE[a];
          if (shape === Shape.CUBE) continue;
          if (shape === Shape.POST) {
            this.emitBox(vox, p, a, x, y, z, 0.42, 0, 0.42, 0.58, 1, 0.58);
          } else if (shape === Shape.BOX) {
            const bx = BLOCKS[a].box!;
            this.emitBox(vox, p, a, x, y, z, bx[0], bx[1], bx[2], bx[3], bx[4], bx[5]);
          } else if (shape === Shape.PANEL) {
            const ht = BLOCK_MAT[a] === 13 ? 0.9 : 0.72; // railing taller than fence
            const conn = (q: number) => (BLOCK_FLAGS[vox[q]] & F.CONNECT) !== 0;
            const cxn = conn(p - 1), cxp = conn(p + 1), czn = conn(p - P), czp = conn(p + P);
            const t0 = 0.45, t1 = 0.55;
            let any = false;
            if (cxn) { this.emitBox(vox, p, a, x, y, z, 0, 0, t0, 0.5, ht, t1, 2); any = true; }
            if (cxp) { this.emitBox(vox, p, a, x, y, z, 0.5, 0, t0, 1, ht, t1, 2); any = true; }
            if (czn) { this.emitBox(vox, p, a, x, y, z, t0, 0, 0, t1, ht, 0.5, 2); any = true; }
            if (czp) { this.emitBox(vox, p, a, x, y, z, t0, 0, 0.5, t1, ht, 1, 2); any = true; }
            if (!any) {
              if (BLOCK_AUX[a] === 2) this.emitBox(vox, p, a, x, y, z, t0, 0, 0, t1, ht, 1, 2);
              else this.emitBox(vox, p, a, x, y, z, 0, 0, t0, 1, ht, t1, 2);
            } else if (BLOCK_AUX[a] === 1 && !cxn && !cxp) {
              this.emitBox(vox, p, a, x, y, z, 0, 0, t0, 1, ht, t1, 2);
            } else if (BLOCK_AUX[a] === 2 && !czn && !czp) {
              this.emitBox(vox, p, a, x, y, z, t0, 0, 0, t1, ht, 1, 2);
            }
            this.emitBox(vox, p, a, x, y, z, 0.4, 0, 0.4, 0.6, ht + 0.08, 0.6);
          }
        }
  }

  private emitBox(vox: Uint8Array, p: number, block: number, x: number, y: number, z: number,
    x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, kind = 1) {
    const P = this.P;
    const r = BLOCK_RGB[block * 3], g = BLOCK_RGB[block * 3 + 1], b = BLOCK_RGB[block * 3 + 2];
    const mat = BLOCK_MAT[block], aux = BLOCK_AUX[block];
    const X0 = x + x0, X1 = x + x1, Y0 = y + y0, Y1 = y + y1, Z0 = z + z0, Z1 = z + z1;
    const opq = (q: number) => (BLOCK_FLAGS[vox[q]] & OPAQ) !== 0;
    // faces: [nx,ny,nz, culled?, 4 verts]
    const faces: Array<[number, number, number, boolean, number[]]> = [
      [1, 0, 0, x1 >= 1 && opq(p + 1), [X1, Y0, Z0, X1, Y1, Z0, X1, Y1, Z1, X1, Y0, Z1]],
      [-1, 0, 0, x0 <= 0 && opq(p - 1), [X0, Y0, Z1, X0, Y1, Z1, X0, Y1, Z0, X0, Y0, Z0]],
      [0, 1, 0, y1 >= 1 && opq(p + P * P), [X0, Y1, Z0, X0, Y1, Z1, X1, Y1, Z1, X1, Y1, Z0]],
      [0, -1, 0, y0 <= 0 && opq(p - P * P), [X0, Y0, Z0, X1, Y0, Z0, X1, Y0, Z1, X0, Y0, Z1]],
      [0, 0, 1, z1 >= 1 && opq(p + P), [X1, Y0, Z1, X1, Y1, Z1, X0, Y1, Z1, X0, Y0, Z1]],
      [0, 0, -1, z0 <= 0 && opq(p - P), [X0, Y0, Z0, X0, Y1, Z0, X1, Y1, Z0, X1, Y0, Z0]],
    ];
    for (const [nx, ny, nz, culled, vs] of faces) {
      if (culled) continue;
      this.pos.ensure(12); this.nrm.ensure(12); this.col.ensure(12); this.dat.ensure(16); this.idx.ensure(6);
      for (let k = 0; k < 4; k++) {
        const vy = vs[k * 3 + 1];
        this.pos.push(vs[k * 3]); this.pos.push(vy); this.pos.push(vs[k * 3 + 2]);
        this.nrm.push(nx * 127); this.nrm.push(ny * 127); this.nrm.push(nz * 127);
        this.col.push(r); this.col.push(g); this.col.push(b);
        this.dat.push(vy <= Y0 + 0.001 && ny === 0 ? 2 : 3); this.dat.push(mat); this.dat.push(aux); this.dat.push(kind);
      }
      const o = this.vcount;
      this.idx.ensure(6);
      this.tri(o, o + 1, o + 2); this.tri(o, o + 2, o + 3);
      this.vcount += 4;
    }
  }
}
