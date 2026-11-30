/**
 * Seeded, splittable PRNG. Every random decision in the simulation flows
 * through an Rng created from (seed, streamName), so independent systems
 * (terrain, roads, traffic…) never perturb each other's sequences.
 */

/** 32-bit string hash (cyrb53 folded to 32 bits). */
export function hashString(str: string, seed = 0): number {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h1 ^ h2) >>> 0;
}

/** Integer hash of up to 3 ints → uint32. Stateless, used for per-cell variation. */
export function hash3(x: number, y: number, z: number, seed = 0): number {
  let h = (seed ^ 0x9e3779b9) >>> 0;
  h = Math.imul(h ^ (x | 0), 0x85ebca6b);
  h = (h ^ (h >>> 13)) >>> 0;
  h = Math.imul(h ^ (y | 0), 0xc2b2ae35);
  h = (h ^ (h >>> 16)) >>> 0;
  h = Math.imul(h ^ (z | 0), 0x27d4eb2f);
  h = (h ^ (h >>> 15)) >>> 0;
  return h;
}

export function hash3f(x: number, y: number, z: number, seed = 0): number {
  return hash3(x, y, z, seed) / 4294967296;
}

export class Rng {
  private a: number;
  private b: number;
  private c: number;
  private d: number;

  constructor(seed: number | string, stream = '') {
    const s = typeof seed === 'string' ? seed : String(seed);
    this.a = hashString(s + '|' + stream, 1);
    this.b = hashString(s + '|' + stream, 2);
    this.c = hashString(s + '|' + stream, 3);
    this.d = hashString(s + '|' + stream, 4) | 1;
    for (let i = 0; i < 12; i++) this.nextU32();
  }

  /** sfc32 */
  nextU32(): number {
    let a = this.a, b = this.b, c = this.c, d = this.d;
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    this.a = a; this.b = b; this.c = c; this.d = d;
    return t >>> 0;
  }

  /** [0, 1) */
  float(): number {
    return this.nextU32() / 4294967296;
  }

  range(min: number, max: number): number {
    return min + (max - min) * this.float();
  }

  /** Integer in [min, max] inclusive. */
  int(min: number, max: number): number {
    return min + Math.floor(this.float() * (max - min + 1));
  }

  chance(p: number): boolean {
    return this.float() < p;
  }

  pick<T>(arr: readonly T[]): T {
    return arr[Math.floor(this.float() * arr.length)];
  }

  weighted<T>(items: readonly T[], weights: readonly number[]): T {
    let total = 0;
    for (const w of weights) total += w;
    let r = this.float() * total;
    for (let i = 0; i < items.length; i++) {
      r -= weights[i];
      if (r <= 0) return items[i];
    }
    return items[items.length - 1];
  }

  shuffle<T>(arr: T[]): T[] {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(this.float() * (i + 1));
      const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }

  /** Derive an independent child stream. */
  fork(name: string): Rng {
    return new Rng(String(this.nextU32()), name);
  }
}

const SEED_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

/** Human-friendly random seed (only used to *choose* a new seed). */
export function randomSeedString(len = 6): string {
  let s = '';
  const buf = new Uint32Array(len);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(buf);
  else for (let i = 0; i < len; i++) buf[i] = Math.floor(Math.random() * 1e9);
  for (let i = 0; i < len; i++) s += SEED_ALPHABET[buf[i] % SEED_ALPHABET.length];
  return s;
}
