/** Tree entities (rendered instanced). Growth/removal are functions of sim time, so rendering just samples them. */
export class TreeSystem {
  capacity: number;
  count = 0;
  x: Float32Array;
  y: Float32Array;
  z: Float32Array;
  type: Uint8Array;
  variant: Uint8Array;
  scale: Float32Array;
  /** Sim time the tree was planted; growth over growDur. */
  planted: Float32Array;
  growDur: Float32Array;
  /** Sim time removal started (−1 = alive). */
  removed: Float32Array;
  alive: Uint8Array;
  tintSeed: Float32Array;
  version = 0;
  private free: number[] = [];
  /** Tile → tree index (−1 none) for fast clearing. */
  readonly tileIndex: Int32Array;

  constructor(private W: number, D: number, capacity = 8000) {
    this.capacity = capacity;
    this.x = new Float32Array(capacity);
    this.y = new Float32Array(capacity);
    this.z = new Float32Array(capacity);
    this.type = new Uint8Array(capacity);
    this.variant = new Uint8Array(capacity);
    this.scale = new Float32Array(capacity);
    this.planted = new Float32Array(capacity);
    this.growDur = new Float32Array(capacity);
    this.removed = new Float32Array(capacity).fill(-1);
    this.alive = new Uint8Array(capacity);
    this.tintSeed = new Float32Array(capacity);
    this.tileIndex = new Int32Array(W * D).fill(-1);
  }

  add(x: number, y: number, z: number, type: number, variant: number, scale: number, planted: number, growDur: number, tintSeed: number): number {
    let i: number;
    if (this.free.length) i = this.free.pop()!;
    else if (this.count < this.capacity) i = this.count++;
    else return -1;
    this.x[i] = x; this.y[i] = y; this.z[i] = z;
    this.type[i] = type; this.variant[i] = variant; this.scale[i] = scale;
    this.planted[i] = planted; this.growDur[i] = growDur;
    this.removed[i] = -1; this.alive[i] = 1; this.tintSeed[i] = tintSeed;
    const ti = Math.floor(x) + this.W * Math.floor(z);
    this.tileIndex[ti] = i;
    this.version++;
    return i;
  }

  /** Start removal animation for the tree on a tile, if any. */
  removeAtTile(tx: number, tz: number, now: number): boolean {
    const ti = tx + this.W * tz;
    const i = this.tileIndex[ti];
    if (i < 0 || !this.alive[i] || this.removed[i] >= 0) return false;
    this.removed[i] = now;
    this.tileIndex[ti] = -1;
    this.version++;
    return true;
  }

  /** Free slots whose removal finished. */
  collect(now: number) {
    for (let i = 0; i < this.count; i++) {
      if (this.alive[i] && this.removed[i] >= 0 && now - this.removed[i] > 1.0) {
        this.alive[i] = 0;
        this.free.push(i);
        this.version++;
      }
    }
  }

  /** Visual scale factor at time t (0 = invisible). */
  displayScale(i: number, t: number): number {
    if (!this.alive[i]) return 0;
    let g = this.growDur[i] > 0 ? Math.min(1, Math.max(0, (t - this.planted[i]) / this.growDur[i])) : 1;
    g = 0.22 + 0.78 * (1 - (1 - g) * (1 - g));
    if (t < this.planted[i]) return 0;
    // sapling pop-in
    const pop = Math.min(1, (t - this.planted[i]) / 0.6);
    g *= easeOutBack(pop);
    if (this.removed[i] >= 0) {
      const r = Math.min(1, (t - this.removed[i]) / 0.7);
      g *= 1 - r * r;
    }
    return g * this.scale[i];
  }

  isAnimating(i: number, t: number): boolean {
    if (!this.alive[i]) return false;
    if (this.removed[i] >= 0) return true;
    return t - this.planted[i] < Math.max(this.growDur[i], 0.6) + 0.1;
  }
}

function easeOutBack(t: number) {
  const c1 = 1.70158, c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}
