import { B, BLOCK_FLAGS, F } from './blocks';

export const CHUNK = 32;

export interface Commit {
  x: number;
  y: number;
  z: number;
  block: number;
  version: number;
}

/**
 * Dense voxel grid + dirty-chunk tracking. Pure data: no rendering here.
 * Index layout: x fastest, then z, then y → a horizontal slice is contiguous.
 */
export class World {
  readonly W: number;
  readonly D: number;
  readonly H: number;
  readonly data: Uint8Array;
  readonly cx: number;
  readonly cy: number;
  readonly cz: number;
  /** Monotonic modification counter. */
  version = 1;
  readonly chunkVersion: Uint32Array;
  private dirtyFlags: Uint8Array;
  dirtyList: number[] = [];
  /** Top-most non-air, non-water voxel per column (-1 if none). */
  readonly top: Int16Array;
  /** Voxels committed by animated systems; the renderer drains this to hide placeholder instances. */
  commits: Commit[] = [];
  trackCommits = true;

  constructor(W: number, D: number, H: number) {
    this.W = W;
    this.D = D;
    this.H = H;
    this.data = new Uint8Array(W * D * H);
    this.cx = Math.ceil(W / CHUNK);
    this.cy = Math.ceil(H / CHUNK);
    this.cz = Math.ceil(D / CHUNK);
    this.chunkVersion = new Uint32Array(this.cx * this.cy * this.cz);
    this.dirtyFlags = new Uint8Array(this.cx * this.cy * this.cz);
    this.top = new Int16Array(W * D).fill(-1);
  }

  idx(x: number, y: number, z: number): number {
    return x + this.W * (z + this.D * y);
  }

  inBounds(x: number, y: number, z: number): boolean {
    return x >= 0 && y >= 0 && z >= 0 && x < this.W && y < this.H && z < this.D;
  }

  get(x: number, y: number, z: number): number {
    if (x < 0 || y < 0 || z < 0 || x >= this.W || y >= this.H || z >= this.D) return B.AIR;
    return this.data[x + this.W * (z + this.D * y)];
  }

  chunkIndex(cx: number, cy: number, cz: number): number {
    return cx + this.cx * (cz + this.cz * cy);
  }

  private markDirty(cx: number, cy: number, cz: number) {
    if (cx < 0 || cy < 0 || cz < 0 || cx >= this.cx || cy >= this.cy || cz >= this.cz) return;
    const ci = this.chunkIndex(cx, cy, cz);
    this.chunkVersion[ci] = this.version;
    if (!this.dirtyFlags[ci]) {
      this.dirtyFlags[ci] = 1;
      this.dirtyList.push(ci);
    }
  }

  /** Set without dirty tracking (bulk generation). Call markAllDirty() after. */
  setRaw(x: number, y: number, z: number, b: number) {
    this.data[x + this.W * (z + this.D * y)] = b;
  }

  set(x: number, y: number, z: number, b: number): boolean {
    if (x < 0 || y < 0 || z < 0 || x >= this.W || y >= this.H || z >= this.D) return false;
    const i = x + this.W * (z + this.D * y);
    if (this.data[i] === b) return false;
    this.data[i] = b;
    this.version++;
    const cx = (x / CHUNK) | 0, cy = (y / CHUNK) | 0, cz = (z / CHUNK) | 0;
    this.markDirty(cx, cy, cz);
    const lx = x - cx * CHUNK, ly = y - cy * CHUNK, lz = z - cz * CHUNK;
    if (lx === 0) this.markDirty(cx - 1, cy, cz);
    if (lx === CHUNK - 1) this.markDirty(cx + 1, cy, cz);
    if (ly === 0) this.markDirty(cx, cy - 1, cz);
    if (ly === CHUNK - 1) this.markDirty(cx, cy + 1, cz);
    if (lz === 0) this.markDirty(cx, cy, cz - 1);
    if (lz === CHUNK - 1) this.markDirty(cx, cy, cz + 1);
    // corner/edge neighbours matter for AO
    if ((lx === 0 || lx === CHUNK - 1) && (lz === 0 || lz === CHUNK - 1)) {
      this.markDirty(cx + (lx === 0 ? -1 : 1), cy, cz + (lz === 0 ? -1 : 1));
    }
    this.updateTop(x, y, z, b);
    return true;
  }

  /** Set and record as a commit (used by animated placement so the renderer can swap placeholder→mesh). */
  commit(x: number, y: number, z: number, b: number) {
    if (this.set(x, y, z, b) && this.trackCommits) this.commits.push({ x, y, z, block: b, version: this.version });
  }

  private updateTop(x: number, y: number, z: number, b: number) {
    const ci = x + this.W * z;
    const counts = b !== B.AIR && (BLOCK_FLAGS[b] & F.WATER) === 0;
    if (counts) {
      if (y > this.top[ci]) this.top[ci] = y;
    } else if (y === this.top[ci]) {
      let yy = y - 1;
      while (yy >= 0) {
        const v = this.data[x + this.W * (z + this.D * yy)];
        if (v !== B.AIR && (BLOCK_FLAGS[v] & F.WATER) === 0) break;
        yy--;
      }
      this.top[ci] = yy;
    }
  }

  recomputeTops() {
    for (let z = 0; z < this.D; z++)
      for (let x = 0; x < this.W; x++) {
        let y = this.H - 1;
        for (; y >= 0; y--) {
          const v = this.data[x + this.W * (z + this.D * y)];
          if (v !== B.AIR && (BLOCK_FLAGS[v] & F.WATER) === 0) break;
        }
        this.top[x + this.W * z] = y;
      }
  }

  markAllDirty() {
    this.version++;
    for (let ci = 0; ci < this.dirtyFlags.length; ci++) {
      this.chunkVersion[ci] = this.version;
      if (!this.dirtyFlags[ci]) {
        this.dirtyFlags[ci] = 1;
        this.dirtyList.push(ci);
      }
    }
  }

  /** Renderer pulls dirty chunks; returns and clears the list. */
  takeDirty(): number[] {
    const list = this.dirtyList;
    this.dirtyList = [];
    for (const ci of list) this.dirtyFlags[ci] = 0;
    return list;
  }

  /** Copy a chunk plus 1-voxel border into `out` ((CHUNK+2)^3), out-of-world → AIR. */
  snapshotPadded(ci: number, out: Uint8Array) {
    const P = CHUNK + 2;
    const cx = ci % this.cx;
    const rest = (ci / this.cx) | 0;
    const cz = rest % this.cz;
    const cy = (rest / this.cz) | 0;
    const ox = cx * CHUNK - 1, oy = cy * CHUNK - 1, oz = cz * CHUNK - 1;
    out.fill(0);
    const W = this.W, D = this.D, H = this.H, data = this.data;
    for (let py = 0; py < P; py++) {
      const y = oy + py;
      if (y < 0 || y >= H) continue;
      for (let pz = 0; pz < P; pz++) {
        const z = oz + pz;
        if (z < 0 || z >= D) continue;
        const rowBase = W * (z + D * y);
        const outBase = P * (pz + P * py);
        const x0 = Math.max(0, ox), x1 = Math.min(W, ox + P);
        out.set(data.subarray(rowBase + x0, rowBase + x1), outBase + (x0 - ox));
      }
    }
  }

  chunkOrigin(ci: number): [number, number, number] {
    const cx = ci % this.cx;
    const rest = (ci / this.cx) | 0;
    const cz = rest % this.cz;
    const cy = (rest / this.cz) | 0;
    return [cx * CHUNK, cy * CHUNK, cz * CHUNK];
  }

  /** FNV-1a hash of the voxel grid, for determinism tests. */
  hash(): number {
    let h = 0x811c9dc5;
    const d = this.data;
    for (let i = 0; i < d.length; i++) {
      h ^= d[i];
      h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
  }
}
