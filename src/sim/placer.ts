import { World } from '../world/world';

export interface Placement {
  x: number;
  y: number;
  z: number;
  block: number;
  /** Sim time the block appears above its slot. */
  t0: number;
  /** Fall duration (s). */
  dur: number;
  /** Start height above the slot. */
  drop: number;
  /** 0 = drop-in with bounce, 1 = demolition debris (falls & shrinks, commits AIR at start). */
  style: number;
  seq: number;
}

/**
 * Animated block placement. The *simulation* owns timing: a block is written
 * to the world exactly at t0+dur, independent of frame rate. The renderer
 * merely draws the in-flight list.
 */
export class Placer {
  /** Min-heap on landing time. */
  private heap: Placement[] = [];
  private seq = 0;
  /** Debris pieces purely visual, removed after their animation. */
  debris: Placement[] = [];
  /** Latest in-flight placement per cell. */
  private byCell = new Map<number, Placement>();

  constructor(private world: World) {}

  private cellKey(x: number, y: number, z: number) {
    return x + this.world.W * (z + this.world.D * y);
  }

  /** Change the block a cell will end up with: in-flight placements are retargeted, settled cells set directly. */
  retarget(x: number, y: number, z: number, block: number, _now: number) {
    const p = this.byCell.get(this.cellKey(x, y, z));
    if (p) p.block = block;
    else this.world.set(x, y, z, block);
  }

  /** Is anything still falling into this cell? */
  pending(x: number, y: number, z: number): boolean {
    return this.byCell.has(this.cellKey(x, y, z));
  }

  get inflight(): readonly Placement[] {
    return this.heap;
  }

  get count() {
    return this.heap.length;
  }

  drop(x: number, y: number, z: number, block: number, t0: number, dur = 0.5, drop = 3.5) {
    const p: Placement = { x, y, z, block, t0, dur, drop, style: 0, seq: this.seq++ };
    this.byCell.set(this.cellKey(x, y, z), p);
    this.push(p);
  }

  /** Remove a voxel now and spawn a visual debris piece. */
  demolish(x: number, y: number, z: number, now: number, delay: number) {
    const b = this.world.get(x, y, z);
    if (!b) return;
    this.debris.push({ x, y, z, block: b, t0: now + delay, dur: 0.9, drop: 0, style: 1, seq: this.seq++ });
  }

  update(now: number) {
    const h = this.heap;
    while (h.length && h[0].t0 + h[0].dur <= now) {
      const p = this.pop()!;
      const k = this.cellKey(p.x, p.y, p.z);
      if (this.byCell.get(k) === p) this.byCell.delete(k);
      this.world.commit(p.x, p.y, p.z, p.block);
    }
    if (this.debris.length) {
      let k = 0;
      for (const d of this.debris) {
        if (now >= d.t0 && this.world.get(d.x, d.y, d.z) === d.block) this.world.set(d.x, d.y, d.z, 0);
        if (now < d.t0 + d.dur) this.debris[k++] = d;
      }
      this.debris.length = k;
    }
  }

  /** Land everything immediately (used when skipping ahead). */
  flush() {
    while (this.heap.length) {
      const p = this.pop()!;
      this.world.set(p.x, p.y, p.z, p.block);
    }
    this.byCell.clear();
    for (const d of this.debris) if (this.world.get(d.x, d.y, d.z) === d.block) this.world.set(d.x, d.y, d.z, 0);
    this.debris.length = 0;
  }

  private key(p: Placement) {
    return p.t0 + p.dur;
  }

  private push(p: Placement) {
    const h = this.heap;
    h.push(p);
    let i = h.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.less(h[i], h[parent])) {
        [h[i], h[parent]] = [h[parent], h[i]];
        i = parent;
      } else break;
    }
  }

  private less(a: Placement, b: Placement) {
    const ka = this.key(a), kb = this.key(b);
    return ka < kb || (ka === kb && a.seq < b.seq);
  }

  private pop(): Placement | undefined {
    const h = this.heap;
    if (!h.length) return undefined;
    const top = h[0];
    const last = h.pop()!;
    if (h.length) {
      h[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < h.length && this.less(h[l], h[m])) m = l;
        if (r < h.length && this.less(h[r], h[m])) m = r;
        if (m === i) break;
        [h[i], h[m]] = [h[m], h[i]];
        i = m;
      }
    }
    return top;
  }
}
