import { World } from '../world/world';
import { Terrain } from '../gen/terrain';
import { B } from '../world/blocks';

export const Use = {
  FREE: 0,
  ROAD: 1,
  SIDEWALK: 2,
  BRIDGE: 3,
  PLOT: 4,
  RESERVED: 5,
  WATER: 6,
  PIER: 7,
  /** Reserved for a planned road (branch corridor). Roads may use it, zoning may not. */
  CORRIDOR: 8,
} as const;

/** 2D logical layers the city reasons over. Voxels are derived from these. */
export class TileMap {
  readonly W: number;
  readonly D: number;
  readonly use: Uint8Array;
  /** Current ground/surface height (top voxel y) for land tiles; road surface height for roads. */
  readonly ground: Int16Array;
  readonly plot: Int32Array;
  readonly edge: Int32Array;
  readonly water: Uint8Array;

  constructor(readonly world: World, readonly terrain: Terrain) {
    const { W, D } = terrain;
    this.W = W;
    this.D = D;
    this.use = new Uint8Array(W * D);
    this.ground = Int16Array.from(terrain.height);
    this.plot = new Int32Array(W * D).fill(-1);
    this.edge = new Int32Array(W * D).fill(-1);
    this.water = Uint8Array.from(terrain.water);
    for (let i = 0; i < W * D; i++) if (this.water[i]) this.use[i] = Use.WATER;
  }

  i(x: number, z: number) {
    return x + this.W * z;
  }

  inside(x: number, z: number, margin = 0) {
    return x >= margin && z >= margin && x < this.W - margin && z < this.D - margin;
  }

  isRoadLike(x: number, z: number) {
    if (!this.inside(x, z)) return false;
    const u = this.use[this.i(x, z)];
    return u === Use.ROAD || u === Use.SIDEWALK || u === Use.BRIDGE;
  }

  /**
   * Re-level a land column to height h with the given surface block.
   * Cuts (removes voxels) or fills (dirt) as needed. Does not touch water columns.
   */
  setColumn(x: number, z: number, h: number, surface: number | null) {
    const i = this.i(x, z);
    if (this.water[i]) return;
    const w = this.world;
    const cur = this.ground[i];
    if (h < cur) {
      for (let y = cur; y > h; y--) w.set(x, y, z, B.AIR);
    } else if (h > cur) {
      for (let y = cur; y < h; y++) w.set(x, y, z, B.DIRT);
    }
    if (surface !== null) w.set(x, h, z, surface);
    this.ground[i] = h;
  }
}
