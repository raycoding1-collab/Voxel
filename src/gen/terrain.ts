import { Rng, hash3 } from '../core/rng';
import { Noise2D, smoothstep, lerp, clamp } from '../core/noise';
import { World } from '../world/world';
import { B } from '../world/blocks';

export type WaterFeature = 'river' | 'coast' | 'delta';

export interface TreeSpawn {
  x: number;
  z: number;
  type: number;
  scale: number;
}

export interface Terrain {
  W: number;
  D: number;
  waterLevel: number;
  /** Surface (top terrain voxel) y per column. */
  height: Int16Array;
  /** 1 where the column is under water. */
  water: Uint8Array;
  /** Manhattan-ish distance to the nearest tile of the opposite kind (land↔water), capped. */
  shore: Uint8Array;
  feature: WaterFeature;
  /** Navigable water centreline samples (for boats). */
  riverPath: Array<[number, number]>;
  founding: { x: number; z: number };
  trees: TreeSpawn[];
}

export const TREE_TYPES = {
  ROUND: 0,
  CONIFER: 1,
  POPLAR: 2,
  BUSH: 3,
  BIRCH: 4,
} as const;

export function generateTerrain(world: World, seed: string): Terrain {
  const { W, D, H } = world;
  const rng = new Rng(seed, 'terrain');
  const nMacro = new Noise2D(rng.fork('macro'));
  const nHills = new Noise2D(rng.fork('hills'));
  const nDetail = new Noise2D(rng.fork('detail'));
  const nWarp = new Noise2D(rng.fork('warp'));
  const nSurf = new Noise2D(rng.fork('surface'));
  const nForest = new Noise2D(rng.fork('forest'));

  const WL = Math.round(H * 0.17);
  const feature: WaterFeature = rng.weighted<WaterFeature>(['river', 'coast', 'delta'], [0.45, 0.25, 0.3]);
  const elev = new Float32Array(W * D);
  const cxm = W / 2, czm = D / 2;
  const scale = W / 256;

  // ── base land ─────────────────────────────────────────────
  const hillSeedX = rng.range(0, 1000), hillSeedZ = rng.range(0, 1000);
  for (let z = 0; z < D; z++)
    for (let x = 0; x < W; x++) {
      const r = Math.hypot(x - cxm, z - czm) / (W * 0.5);
      let e = WL + 3.4 + 2.0 * nMacro.fbm(x / (120 * scale), z / (120 * scale), 3);
      const hillMask = smoothstep(0.3, 1.0, r + 0.35 * nMacro.noise(x / 70 + 13.7, z / 70 - 4.1));
      const ridge = nHills.ridged((x + hillSeedX) / (80 * scale), (z + hillSeedZ) / (80 * scale), 4);
      e += hillMask * Math.pow(ridge, 1.7) * 22;
      e += 1.1 * nDetail.fbm(x / 34, z / 34, 2);
      elev[x + W * z] = e;
    }

  // ── water features ─────────────────────────────────────────
  const riverPath: Array<[number, number]> = [];
  let coastSide = -1;
  if (feature === 'coast' || feature === 'delta') {
    coastSide = rng.int(0, 3); // 0:-z 1:+x 2:+z 3:-x
    const base = W * rng.range(0.16, 0.22);
    for (let z = 0; z < D; z++)
      for (let x = 0; x < W; x++) {
        const along = coastSide === 0 || coastSide === 2 ? x : z;
        const e = coastSide === 0 ? z : coastSide === 1 ? W - 1 - x : coastSide === 2 ? D - 1 - z : x;
        const line = base + 16 * scale * nWarp.fbm(along / (90 * scale), 7.1, 3) + 5 * nWarp.noise(along / 20, 3.3);
        const i = x + W * z;
        if (e < line) {
          elev[i] = WL - 1.2 - Math.min(6, (line - e) * 0.32);
        } else {
          const t = smoothstep(line, line + 12, e);
          elev[i] = Math.min(elev[i], lerp(WL + 0.4, elev[i], t));
        }
      }
  }

  if (feature === 'river' || feature === 'delta') {
    // river runs along `a`; for deltas, perpendicular to the coast so it flows into the sea
    let horizontal = rng.chance(0.5);
    if (feature === 'delta') horizontal = coastSide === 1 || coastSide === 3;
    const LA = horizontal ? W : D, LB = horizontal ? D : W;
    const off = LB * rng.range(-0.07, 0.07);
    const amp = rng.range(10, 20) * scale;
    const freq = (Math.PI * 2) / (LA * rng.range(0.7, 1.15));
    const ph = rng.range(0, Math.PI * 2);
    const bAt = (a: number) => LB / 2 + off + amp * Math.sin(a * freq + ph) + 14 * scale * nWarp.noise(a / (75 * scale), 9.3);
    const widthAt = (a: number) => (11 + 3 * nWarp.noise(a / 50, 1.7)) * Math.max(0.8, scale);
    for (let a = -4; a < LA + 4; a += 2) riverPath.push(horizontal ? [a, bAt(a)] : [bAt(a), a]);
    for (let z = 0; z < D; z++)
      for (let x = 0; x < W; x++) {
        const a = horizontal ? x : z;
        const b = horizontal ? z : x;
        const slope = (bAt(a + 0.5) - bAt(a - 0.5));
        const d = Math.abs(b - bAt(a)) / Math.sqrt(1 + slope * slope);
        const hw = widthAt(a) / 2;
        const i = x + W * z;
        if (d < hw) {
          const k = d / hw;
          elev[i] = Math.min(elev[i], WL - 1.0 - 3.2 * (1 - k * k));
        } else {
          const t = smoothstep(hw, hw + 7, d);
          elev[i] = Math.min(elev[i], lerp(WL + 0.5, elev[i], Math.pow(t, 0.8)));
        }
      }
  }

  // ── quantise ──────────────────────────────────────────────
  const height = new Int16Array(W * D);
  for (let i = 0; i < W * D; i++) height[i] = clamp(Math.round(elev[i]), 2, H - 24);

  const computeWaterShore = () => {
    const water = new Uint8Array(W * D);
    for (let i = 0; i < W * D; i++) water[i] = height[i] < WL ? 1 : 0;
    return { water, shore: shoreDistance(water, W, D) };
  };
  let { water, shore } = computeWaterShore();

  // ── founding point: flat land near water, near the middle ──
  const founding = pickFounding(height, water, shore, W, D, WL, rng);
  // flatten a gentle pad around it so the plaza sits level
  const fh = height[founding.x + W * founding.z];
  const padR = 16 * Math.max(1, scale * 0.9);
  for (let z = 0; z < D; z++)
    for (let x = 0; x < W; x++) {
      const i = x + W * z;
      if (water[i]) continue;
      const d = Math.hypot(x - founding.x, z - founding.z);
      if (d > padR + 10) continue;
      const t = smoothstep(padR, padR + 10, d);
      height[i] = Math.round(lerp(fh, height[i], t));
      if (height[i] < WL) height[i] = WL;
    }
  ({ water, shore } = computeWaterShore());

  // ── fill voxels ───────────────────────────────────────────
  // slope ignores the river/sea bed so banks don't turn into rock walls
  const hAt = (x: number, z: number) => Math.max(WL, height[clamp(x, 0, W - 1) + W * clamp(z, 0, D - 1)]);
  const nStrata = new Noise2D(rng.fork('strata'));
  const STRATA = [B.STRATA_1, B.STRATA_3, B.STRATA_2, B.STRATA_1, B.STRATA_4, B.STRATA_3, B.STRATA_2];
  for (let z = 0; z < D; z++)
    for (let x = 0; x < W; x++) {
      const i = x + W * z;
      const h = height[i];
      const slope = Math.max(
        Math.abs(h - hAt(x + 1, z)), Math.abs(h - hAt(x - 1, z)),
        Math.abs(h - hAt(x, z + 1)), Math.abs(h - hAt(x, z - 1)),
      );
      let surface: number;
      let sub = B.DIRT;
      const hs = hash3(x, 0, z, 77) / 4294967296;
      if (water[i]) {
        const depth = WL - h;
        surface = depth <= 1 ? B.SAND_WET : depth <= 3 ? (hs < 0.5 ? B.CLAY : B.SAND_WET) : B.GRAVEL;
        sub = B.SAND_WET;
      } else if (slope >= 3 || h > WL + 21) {
        surface = hs < 0.5 ? B.ROCK : B.STONE;
        sub = B.STONE;
      } else if (shore[i] <= 2 && h <= WL + 1) {
        surface = shore[i] <= 1 && h <= WL ? B.SAND_WET : B.SAND;
        sub = B.SAND;
      } else if (shore[i] <= 3 && h <= WL + 1 && hs < 0.6) {
        surface = B.SAND;
        sub = B.SAND;
      } else {
        const v = nSurf.fbm(x / 26, z / 26, 2);
        const m = nSurf.noise(x / 14 + 50, z / 14 - 20);
        surface = v < -0.32 ? B.GRASS_DARK : v > 0.38 ? B.GRASS_LIGHT : B.GRASS;
        if (m > 0.55 && v > -0.2) surface = B.MEADOW;
        if (hs < 0.035) surface = B.GRASS_DARK;
        else if (hs > 0.975) surface = B.GRASS_LIGHT;
        if (slope === 2 && hs < 0.35) surface = B.STONE;
      }
      const warp = nStrata.fbm(x / 46, z / 46, 2) * 2.2;
      const soilBase = h - 4 - Math.round(1 + nStrata.noise(x / 30 + 9, z / 30) * 1.4);
      for (let y = 0; y <= h; y++) {
        let b: number;
        if (y === 0) b = B.BEDROCK;
        else if (y === h) b = surface;
        else if (sub === B.STONE && y > h - 3) b = B.STONE;
        else if (y > h - 2) b = sub === B.SAND || sub === B.SAND_WET ? sub : B.TOPSOIL;
        else if (y > soilBase) b = B.DIRT;
        else {
          const band = Math.floor((y + warp) / 2.6);
          b = y <= 2 + (hash3(x, 0, z, 80) & 1) ? B.STRATA_4 : STRATA[((band % STRATA.length) + STRATA.length) % STRATA.length];
        }
        world.setRaw(x, y, z, b);
      }
      for (let y = h + 1; y <= WL - 1; y++) world.setRaw(x, y, z, B.WATER);
    }
  world.recomputeTops();
  world.markAllDirty();

  // ── trees ──────────────────────────────────────────────────
  const trees: TreeSpawn[] = [];
  const trng = rng.fork('trees');
  const cell = 4;
  for (let gz = 0; gz < D; gz += cell)
    for (let gx = 0; gx < W; gx += cell) {
      const x = gx + trng.int(0, cell - 1);
      const z = gz + trng.int(0, cell - 1);
      if (x < 1 || z < 1 || x >= W - 1 || z >= D - 1) continue;
      const i = x + W * z;
      if (water[i] || shore[i] < 2) continue;
      const top = world.get(x, height[i], z);
      if (top !== B.GRASS && top !== B.GRASS_DARK && top !== B.GRASS_LIGHT && top !== B.MEADOW) continue;
      const dF = Math.hypot(x - founding.x, z - founding.z);
      if (dF < 26) continue;
      const f = nForest.fbm(x / 52, z / 52, 3) + (height[i] - WL) * 0.02 - 0.08;
      const p = f > 0.22 ? 0.7 : f > 0.1 ? 0.3 : 0.025;
      if (!trng.chance(p)) continue;
      const hi = height[i] - WL;
      const type = hi > 11 ? (trng.chance(0.75) ? TREE_TYPES.CONIFER : TREE_TYPES.ROUND)
        : trng.weighted([TREE_TYPES.ROUND, TREE_TYPES.CONIFER, TREE_TYPES.POPLAR, TREE_TYPES.BUSH, TREE_TYPES.BIRCH], [5, 2, 1, 1.5, 1.2]);
      trees.push({ x, z, type, scale: trng.range(0.8, 1.15) });
    }

  return { W, D, waterLevel: WL, height, water, shore, feature, riverPath, founding, trees };
}

function shoreDistance(water: Uint8Array, W: number, D: number): Uint8Array {
  const dist = new Uint8Array(W * D).fill(255);
  const q = new Int32Array(W * D);
  let qh = 0, qt = 0;
  for (let z = 0; z < D; z++)
    for (let x = 0; x < W; x++) {
      const i = x + W * z;
      const w = water[i];
      const edge =
        (x > 0 && water[i - 1] !== w) || (x < W - 1 && water[i + 1] !== w) ||
        (z > 0 && water[i - W] !== w) || (z < D - 1 && water[i + W] !== w);
      if (edge) { dist[i] = 1; q[qt++] = i; }
    }
  while (qh < qt) {
    const i = q[qh++];
    const d = dist[i];
    if (d >= 30) continue;
    const x = i % W, z = (i / W) | 0;
    const nb = [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, z > 0 ? i - W : -1, z < D - 1 ? i + W : -1];
    for (const j of nb) {
      if (j < 0 || water[j] !== water[i]) continue;
      if (dist[j] > d + 1) { dist[j] = d + 1; q[qt++] = j; }
    }
  }
  return dist;
}

function pickFounding(height: Int16Array, water: Uint8Array, shore: Uint8Array, W: number, D: number, WL: number, rng: Rng) {
  let best = { x: W >> 1, z: D >> 1 }, bestScore = -Infinity;
  const step = 2;
  for (let z = 12; z < D - 12; z += step)
    for (let x = 12; x < W - 12; x += step) {
      const i = x + W * z;
      if (water[i]) continue;
      const h = height[i];
      if (h < WL || h > WL + 5) continue;
      const s = shore[i];
      if (s < 6 || s > 16) continue;
      let mn = 999, mx = -999;
      for (let dz = -6; dz <= 6; dz += 2)
        for (let dx = -6; dx <= 6; dx += 2) {
          const j = (x + dx) + W * (z + dz);
          if (water[j]) { mn = -999; break; }
          mn = Math.min(mn, height[j]); mx = Math.max(mx, height[j]);
        }
      if (mn === -999) continue;
      const rough = mx - mn;
      const dc = Math.hypot(x - W / 2, z - D / 2) / W;
      const score = -rough * 3 - Math.abs(s - 9) * 0.5 - dc * 40 + rng.float() * 1.5;
      if (score > bestScore) { bestScore = score; best = { x, z }; }
    }
  return best;
}
