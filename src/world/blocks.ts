import { C } from './palette';

/** Shader material codes (aData.y in the voxel shader). Keep in sync with voxelMaterial.ts */
export const Mat = {
  SOLID: 0,
  WINDOW: 1,
  GLASS: 2,
  LAMP: 3,
  LINE_X: 4,
  LINE_Z: 5,
  ZEBRA_X: 6,
  ZEBRA_Z: 7,
  FOLIAGE: 8,
  FENCE: 9,
  SHOP: 10,
  CLOCK: 11,
  CROP: 12,
  RAIL: 13,
  ROOF: 14,
  BRICK: 15,
  PLANK: 16,
  PAVING: 17,
  GRASS: 18,
  SOLAR: 19,
  DOOR: 20,
  STONEWORK: 21,
  SIDEWALK: 22,
  ASPHALT: 23,
  TINT: 24, // model-only: multiplied by per-instance tint
  LEAF: 25, // model-only: tinted + wind sway
} as const;

export const Shape = {
  CUBE: 0,
  PANEL: 1, // thin fence/railing panel, auto-oriented by neighbours
  POST: 2, // thin vertical pole
  BOX: 3, // custom inset box (def.box)
} as const;

export const F = {
  SOLID: 1,
  OPAQUE: 2,
  WATER: 4,
  SNOWY: 8,
  ROAD: 16,
  NATURAL: 32,
  CONNECT: 64, // panels connect to this
} as const;

export interface BlockDef {
  id: number;
  name: string;
  color: number;
  mat: number;
  aux: number;
  flags: number;
  shape: number;
  box?: [number, number, number, number, number, number];
}

export const BLOCKS: BlockDef[] = [];

function def(
  name: string,
  color: number,
  mat: number = Mat.SOLID,
  opts: { aux?: number; flags?: number; shape?: number; box?: BlockDef['box'] } = {},
): number {
  const id = BLOCKS.length;
  const shape = opts.shape ?? Shape.CUBE;
  const baseFlags = name === 'air' ? 0 : shape === Shape.CUBE ? F.SOLID | F.OPAQUE | F.SNOWY : F.SOLID;
  BLOCKS.push({ id, name, color, mat, aux: opts.aux ?? 0, flags: opts.flags ?? baseFlags, shape, box: opts.box });
  return id;
}

const N = F.SOLID | F.OPAQUE | F.SNOWY | F.NATURAL;
const R = F.SOLID | F.OPAQUE | F.SNOWY | F.ROAD;

/* eslint-disable @typescript-eslint/naming-convention */
export const B = {
  AIR: def('air', 0x000000, Mat.SOLID, { flags: 0 }),
  // terrain
  GRASS: def('grass', C.grass, Mat.GRASS, { flags: N }),
  GRASS_DARK: def('grassDark', C.grassDark, Mat.GRASS, { flags: N }),
  GRASS_LIGHT: def('grassLight', C.grassLight, Mat.GRASS, { flags: N }),
  MEADOW: def('meadow', C.meadow, Mat.GRASS, { aux: 1, flags: N }),
  DIRT: def('dirt', C.dirt, Mat.SOLID, { flags: N }),
  DIRT_DARK: def('dirtDark', C.dirtDark, Mat.SOLID, { flags: N }),
  CLAY: def('clay', C.clay, Mat.SOLID, { flags: N }),
  STONE: def('stone', C.stone, Mat.STONEWORK, { aux: 1, flags: N }),
  STONE_DARK: def('stoneDark', C.stoneDark, Mat.STONEWORK, { aux: 1, flags: N }),
  ROCK: def('rock', C.rock, Mat.STONEWORK, { aux: 1, flags: N }),
  BEDROCK: def('bedrock', C.bedrock, Mat.SOLID, { flags: N }),
  STRATA_1: def('strata1', C.strata1, Mat.STONEWORK, { aux: 2, flags: N }),
  STRATA_2: def('strata2', C.strata2, Mat.STONEWORK, { aux: 2, flags: N }),
  STRATA_3: def('strata3', C.strata3, Mat.STONEWORK, { aux: 2, flags: N }),
  STRATA_4: def('strata4', C.strata4, Mat.STONEWORK, { aux: 2, flags: N }),
  TOPSOIL: def('topsoil', C.topsoil, Mat.STONEWORK, { aux: 2, flags: N }),
  SAND: def('sand', C.sand, Mat.GRASS, { aux: 2, flags: N }),
  SAND_WET: def('sandWet', C.sandWet, Mat.GRASS, { aux: 2, flags: N }),
  GRAVEL: def('gravel', C.gravel, Mat.GRASS, { aux: 2, flags: N }),
  WATER: def('water', C.waterShallow, Mat.SOLID, { flags: F.WATER }),

  // infrastructure
  ASPHALT: def('asphalt', C.asphalt, Mat.ASPHALT, { flags: R }),
  LINE_X: def('lineX', C.asphalt, Mat.LINE_X, { flags: R }),
  LINE_Z: def('lineZ', C.asphalt, Mat.LINE_Z, { flags: R }),
  ZEBRA_X: def('zebraX', C.asphalt, Mat.ZEBRA_X, { flags: R }),
  ZEBRA_Z: def('zebraZ', C.asphalt, Mat.ZEBRA_Z, { flags: R }),
  SIDEWALK: def('sidewalk', C.sidewalk, Mat.SIDEWALK, { flags: R }),
  PAVING: def('paving', C.paving, Mat.PAVING, { flags: R }),
  PAVING_DARK: def('pavingDark', C.pavingDark, Mat.PAVING, { flags: R }),
  CONCRETE: def('concrete', C.concrete),
  FOUNDATION: def('foundation', C.foundation),
  DIRT_ROAD: def('dirtRoad', C.dirtRoad, Mat.GRASS, { aux: 2, flags: R }),
  GRAVEL_PATH: def('gravelPath', C.gravel, Mat.GRASS, { aux: 2, flags: R }),
  BRIDGE_STONE: def('bridgeStone', C.bridgeStone, Mat.STONEWORK),
  RAILING: def('railing', C.railing, Mat.RAIL, { shape: Shape.PANEL, flags: F.SOLID | F.CONNECT }),
  /** Railings with a fixed default orientation when isolated (aux 1 = along x, 2 = along z). */
  RAILING_X: def('railingX', C.railing, Mat.RAIL, { aux: 1, shape: Shape.PANEL, flags: F.SOLID | F.CONNECT }),
  RAILING_Z: def('railingZ', C.railing, Mat.RAIL, { aux: 2, shape: Shape.PANEL, flags: F.SOLID | F.CONNECT }),

  // walls
  WALL_CREAM: def('wallCream', C.wallCream),
  WALL_LIMESTONE: def('wallLimestone', C.wallLimestone, Mat.STONEWORK),
  WALL_WHITE: def('wallWhite', C.wallWhite),
  WALL_SANDSTONE: def('wallSandstone', C.wallSandstone, Mat.STONEWORK),
  WALL_BRICK: def('wallBrick', C.wallBrick, Mat.BRICK),
  WALL_BRICK_DARK: def('wallBrickDark', C.wallBrickDark, Mat.BRICK),
  WALL_TERRACOTTA: def('wallTerracotta', C.wallTerracotta),
  WALL_SAGE: def('wallSage', C.wallSage),
  WALL_BLUE: def('wallBlue', C.wallBlue),
  WALL_ROSE: def('wallRose', C.wallRose),
  WALL_MUSTARD: def('wallMustard', C.wallMustard),
  WALL_MINT: def('wallMint', C.wallMint),
  WALL_CONCRETE: def('wallConcrete', C.wallConcrete),
  WALL_CONCRETE_DARK: def('wallConcreteDark', C.wallConcreteDark),
  WALL_STONE: def('wallStone', C.wallStone, Mat.STONEWORK),
  WALL_OCHRE: def('wallOchre', C.wallOchre),
  WALL_GREY_BLUE: def('wallGreyBlue', C.wallGreyBlue),
  TRIM_WHITE: def('trimWhite', C.trimWhite),
  TRIM_DARK: def('trimDark', C.trimDark),

  // roofs
  ROOF_TERRACOTTA: def('roofTerracotta', C.roofTerracotta, Mat.ROOF),
  ROOF_TERRACOTTA_DARK: def('roofTerracottaDark', C.roofTerracottaDark, Mat.ROOF),
  ROOF_SLATE: def('roofSlate', C.roofSlate, Mat.ROOF),
  ROOF_SLATE_LIGHT: def('roofSlateLight', C.roofSlateLight, Mat.ROOF),
  ROOF_BROWN: def('roofBrown', C.roofBrown, Mat.ROOF),
  ROOF_COPPER: def('roofCopper', C.roofCopper, Mat.ROOF),
  ROOF_FLAT: def('roofFlat', C.roofFlat, Mat.GRASS, { aux: 2 }),
  ROOF_FLAT_LIGHT: def('roofFlatLight', C.roofFlatLight, Mat.GRASS, { aux: 2 }),
  ROOF_BARN: def('roofBarn', C.roofBarn, Mat.ROOF),
  ROOF_GREEN: def('roofGreen', C.roofGreen, Mat.ROOF),

  // glazing
  WINDOW: def('window', C.glass, Mat.WINDOW, { aux: 0 }),
  WINDOW_DARK: def('windowDark', C.glass, Mat.WINDOW, { aux: 1 }),
  WINDOW_WOOD: def('windowWood', C.glass, Mat.WINDOW, { aux: 2 }),
  GLASS_BLUE: def('glassBlue', C.glassBlue, Mat.GLASS, { aux: 0 }),
  GLASS_TEAL: def('glassTeal', C.glassTeal, Mat.GLASS, { aux: 1 }),
  GLASS_DARK: def('glassDark', C.glassDark, Mat.GLASS, { aux: 2 }),
  GLASS_GOLD: def('glassGold', C.glassGold, Mat.GLASS, { aux: 3 }),
  SHOP_WINDOW: def('shopWindow', C.shopGlass, Mat.SHOP),
  DOOR_WOOD: def('doorWood', C.doorWood, Mat.DOOR),
  DOOR_DARK: def('doorDark', C.doorDark, Mat.DOOR, { aux: 1 }),
  DOOR_GLASS: def('doorGlass', C.shopGlass, Mat.SHOP, { aux: 1 }),

  // details
  WOOD: def('wood', C.wood, Mat.PLANK),
  WOOD_DARK: def('woodDark', C.woodDark, Mat.PLANK),
  PLANK: def('plank', C.plank, Mat.PLANK, { aux: 1 }),
  METAL: def('metal', C.metal),
  METAL_DARK: def('metalDark', C.metalDark),
  AC_UNIT: def('acUnit', C.acUnit, Mat.SOLID, { shape: Shape.BOX, box: [0.12, 0, 0.12, 0.88, 0.62, 0.88] }),
  WATER_TANK: def('waterTank', C.waterTank, Mat.PLANK, { shape: Shape.BOX, box: [0.06, 0, 0.06, 0.94, 1, 0.94] }),
  ANTENNA: def('antenna', C.metal, Mat.SOLID, { shape: Shape.POST }),
  POLE: def('pole', C.metalDark, Mat.SOLID, { shape: Shape.POST }),
  LAMP: def('lamp', C.lamp, Mat.LAMP),
  BEACON: def('beacon', C.awningRed, Mat.LAMP, { aux: 1, shape: Shape.BOX, box: [0.3, 0, 0.3, 0.7, 0.4, 0.7] }),
  AWNING_RED: def('awningRed', C.awningRed, Mat.ROOF, { aux: 1 }),
  AWNING_TEAL: def('awningTeal', C.awningTeal, Mat.ROOF, { aux: 1 }),
  AWNING_YELLOW: def('awningYellow', C.awningYellow, Mat.ROOF, { aux: 1 }),
  AWNING_GREEN: def('awningGreen', C.awningGreen, Mat.ROOF, { aux: 1 }),
  FENCE_WHITE: def('fenceWhite', C.fenceWhite, Mat.FENCE, { shape: Shape.PANEL, flags: F.SOLID | F.CONNECT }),
  FENCE_WOOD: def('fenceWood', C.fenceWood, Mat.FENCE, { aux: 1, shape: Shape.PANEL, flags: F.SOLID | F.CONNECT }),
  HEDGE: def('hedge', C.hedge, Mat.FOLIAGE, { flags: N }),
  FLOWER_RED: def('flowerRed', C.grassDark, Mat.FOLIAGE, { aux: 1, flags: N }),
  FLOWER_YELLOW: def('flowerYellow', C.grassDark, Mat.FOLIAGE, { aux: 2, flags: N }),
  FLOWER_PINK: def('flowerPink', C.grassDark, Mat.FOLIAGE, { aux: 3, flags: N }),
  CROP_WHEAT: def('cropWheat', C.wheat, Mat.CROP, { aux: 0, flags: N }),
  CROP_GREEN: def('cropGreen', C.cropGreen, Mat.CROP, { aux: 1, flags: N }),
  CROP_SOIL: def('cropSoil', C.cropSoil, Mat.CROP, { aux: 2, flags: N }),
  HAY: def('hay', C.hay, Mat.SOLID, { shape: Shape.BOX, box: [0.08, 0, 0.08, 0.92, 0.8, 0.92] }),
  SILO: def('silo', C.silo),
  BARN_WALL: def('barnWall', C.roofBarn, Mat.PLANK),
  STONE_PATH: def('stonePath', C.pavingDark, Mat.PAVING, { flags: F.SOLID | F.OPAQUE | F.SNOWY | F.ROAD }),
  POND: def('pond', C.waterShallow, Mat.SOLID, { flags: F.WATER }),
  CRATE: def('crate', C.crate, Mat.PLANK, { shape: Shape.BOX, box: [0.1, 0, 0.1, 0.9, 0.8, 0.9] }),
  SOLAR: def('solar', C.solar, Mat.SOLAR, { shape: Shape.BOX, box: [0.04, 0, 0.04, 0.96, 0.25, 0.96] }),
  GOLD: def('gold', C.gold),
  CHIMNEY: def('chimney', C.chimney, Mat.BRICK),
  STATUE: def('statue', C.stoneStatue, Mat.STONEWORK),
  BENCH: def('bench', C.wood, Mat.PLANK, { shape: Shape.BOX, box: [0.1, 0, 0.3, 0.9, 0.38, 0.7] }),
  // clock faces: aux encodes 3x3 cell offset
  CLOCK_0: def('clock0', C.clock, Mat.CLOCK, { aux: 0 }),
  CLOCK_1: def('clock1', C.clock, Mat.CLOCK, { aux: 1 }),
  CLOCK_2: def('clock2', C.clock, Mat.CLOCK, { aux: 2 }),
  CLOCK_3: def('clock3', C.clock, Mat.CLOCK, { aux: 3 }),
  CLOCK_4: def('clock4', C.clock, Mat.CLOCK, { aux: 4 }),
  CLOCK_5: def('clock5', C.clock, Mat.CLOCK, { aux: 5 }),
  CLOCK_6: def('clock6', C.clock, Mat.CLOCK, { aux: 6 }),
  CLOCK_7: def('clock7', C.clock, Mat.CLOCK, { aux: 7 }),
  CLOCK_8: def('clock8', C.clock, Mat.CLOCK, { aux: 8 }),

  // model-only blocks (instanced props: trees, cars, people, boats)
  LEAF_A: def('leafA', 0xffffff, Mat.LEAF),
  LEAF_B: def('leafB', 0xe2e2e2, Mat.LEAF),
  LEAF_C: def('leafC', 0xc6c6c6, Mat.LEAF),
  TRUNK: def('trunk', C.trunk, Mat.SOLID),
  BIRCH_BARK: def('birchBark', 0xe9e4d8, Mat.SOLID),
  PAINT: def('paint', 0xffffff, Mat.TINT),
  PAINT_SHADE: def('paintShade', 0xcfcfcf, Mat.TINT),
  TIRE: def('tire', 0x2b2c30, Mat.SOLID),
  CAR_GLASS: def('carGlass', 0x3d4f5e, Mat.SOLID),
  HEADLIGHT: def('headlight', 0xfff3d6, Mat.LAMP, { aux: 2 }),
  TAILLIGHT: def('taillight', 0xd8463a, Mat.LAMP, { aux: 3 }),
  SKIN_1: def('skin1', C.skin1),
  SKIN_2: def('skin2', C.skin2),
  SKIN_3: def('skin3', C.skin3),
  SKIN_4: def('skin4', C.skin4),
  HAIR_DARK: def('hairDark', 0x3a2c22),
  HAIR_BLOND: def('hairBlond', 0xd8b46a),
  HAIR_GREY: def('hairGrey', 0xb9b6b0),
  PANTS_BLUE: def('pantsBlue', 0x46586f),
  PANTS_DARK: def('pantsDark', 0x3b3a3c),
  PANTS_KHAKI: def('pantsKhaki', 0xb09a73),
  HULL_WHITE: def('hullWhite', 0xf2efe8),
  SAIL: def('sail', 0xf6f2ea),
  SCAFFOLD_WOOD: def('scaffoldWood', C.scaffold, Mat.PLANK),
  SCAFFOLD_POLE: def('scaffoldPole', C.scaffoldMetal),
  CRANE: def('crane', C.craneYellow, Mat.SOLID),
  CRANE_RED: def('craneRed', C.craneRed, Mat.SOLID),
  SMOKE: def('smoke', 0xf0f0f0),
} as const;

export const CLOCK_BLOCKS = [B.CLOCK_0, B.CLOCK_1, B.CLOCK_2, B.CLOCK_3, B.CLOCK_4, B.CLOCK_5, B.CLOCK_6, B.CLOCK_7, B.CLOCK_8];

export const NUM_BLOCKS = BLOCKS.length;

/** Flat lookup tables (shared with mesher worker). */
export const BLOCK_FLAGS = new Uint8Array(256);
export const BLOCK_MAT = new Uint8Array(256);
export const BLOCK_AUX = new Uint8Array(256);
export const BLOCK_SHAPE = new Uint8Array(256);
export const BLOCK_RGB = new Uint8Array(256 * 3);
for (const b of BLOCKS) {
  BLOCK_FLAGS[b.id] = b.flags;
  BLOCK_MAT[b.id] = b.mat;
  BLOCK_AUX[b.id] = b.aux;
  BLOCK_SHAPE[b.id] = b.shape;
  BLOCK_RGB[b.id * 3] = (b.color >> 16) & 255;
  BLOCK_RGB[b.id * 3 + 1] = (b.color >> 8) & 255;
  BLOCK_RGB[b.id * 3 + 2] = b.color & 255;
}

export const isOpaque = (id: number) => (BLOCK_FLAGS[id] & F.OPAQUE) !== 0;
export const isSolid = (id: number) => (BLOCK_FLAGS[id] & F.SOLID) !== 0;
export const isWater = (id: number) => (BLOCK_FLAGS[id] & F.WATER) !== 0;
