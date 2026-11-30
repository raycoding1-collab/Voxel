/**
 * One curated palette. Every color in the city comes from here (sRGB hex).
 * Warm, soft, slightly desaturated — "painted miniature" rather than "toy plastic".
 */
export const C = {
  // terrain
  grass: 0x8fb25a,
  grassDark: 0x77a04c,
  grassLight: 0xa5c26a,
  meadow: 0x9bb95c,
  dirt: 0x92715a,
  dirtDark: 0x7b5a3d,
  clay: 0xa48761,
  stone: 0x8f8d87,
  stoneDark: 0x6f6e6b,
  rock: 0xa9a498,
  bedrock: 0x4e4c4a,
  sand: 0xe6d5a2,
  sandWet: 0xcdbb88,
  gravel: 0xa39d92,
  strata1: 0xa89d8d,
  strata2: 0x938a7e,
  strata3: 0xb7a283,
  strata4: 0x7f786f,
  topsoil: 0x6e5038,

  // infrastructure
  asphalt: 0x5b5d63,
  asphaltLight: 0x5c5e64,
  lineWhite: 0xece8dc,
  lineYellow: 0xe5bd52,
  sidewalk: 0xc4beb1,
  paving: 0xd8cbae,
  pavingDark: 0xbcab8c,
  concrete: 0xb5b0a6,
  foundation: 0x9b968d,
  dirtRoad: 0xb49a72,
  bridgeStone: 0xc9bba0,

  // walls
  wallCream: 0xf0e3c6,
  wallLimestone: 0xe3d4b3,
  wallWhite: 0xf3eee4,
  wallSandstone: 0xdcc199,
  wallBrick: 0xb75e44,
  wallBrickDark: 0x8f4a37,
  wallTerracotta: 0xd08b5c,
  wallSage: 0xb3c3a1,
  wallBlue: 0x9eb4c5,
  wallRose: 0xe0a99b,
  wallMustard: 0xe2b453,
  wallMint: 0xc0d8c5,
  wallConcrete: 0xbab7af,
  wallConcreteDark: 0x8e8c87,
  wallStone: 0xd9cdb4,
  wallOchre: 0xd4a45c,
  wallGreyBlue: 0x8094a6,
  trimWhite: 0xf7f4ee,
  trimDark: 0x4f4a45,

  // roofs
  roofTerracotta: 0xc0633f,
  roofTerracottaDark: 0x9d4c33,
  roofSlate: 0x5e6777,
  roofSlateLight: 0x7b8595,
  roofBrown: 0x75523f,
  roofCopper: 0x7bb5a1,
  roofFlat: 0x6d6b67,
  roofFlatLight: 0x9c988f,
  roofBarn: 0xa8442f,
  roofGreen: 0x52705a,

  // glazing & openings
  glass: 0x5d8096,
  glassBlue: 0x6c94ae,
  glassTeal: 0x5e939b,
  glassDark: 0x3f5667,
  glassGold: 0xcaa96b,
  shopGlass: 0x83a6b6,
  doorWood: 0x7a5034,
  doorDark: 0x3f4752,
  clock: 0xf4efe0,

  // materials & details
  wood: 0xa1703f,
  woodDark: 0x6c4a2c,
  plank: 0xb58b5e,
  metal: 0xa4aaaf,
  metalDark: 0x5f656b,
  acUnit: 0xc8cbcc,
  waterTank: 0x8b603e,
  lamp: 0xffd690,
  awningRed: 0xc95b47,
  awningTeal: 0x4e9c96,
  awningYellow: 0xe9c04d,
  awningGreen: 0x6c9b5b,
  fenceWhite: 0xf3efe6,
  fenceWood: 0x9d7751,
  hedge: 0x5c8d45,
  flowerRed: 0xdb675b,
  flowerYellow: 0xedca4c,
  flowerPink: 0xe39bb0,
  wheat: 0xdec46b,
  cropGreen: 0x90b657,
  cropSoil: 0x8b6745,
  hay: 0xe1c87b,
  silo: 0xcacdcf,
  crate: 0xb98c56,
  solar: 0x33435f,
  gold: 0xd9b55b,
  railing: 0xe9e5dd,
  chimney: 0x9b4f3b,
  stoneStatue: 0xd5d0c4,

  // water
  waterShallow: 0x5fb3bd,
  waterDeep: 0x23627a,

  // life
  foliage: 0x5f9446,
  foliageDark: 0x4a7c3a,
  foliageLight: 0x79a952,
  conifer: 0x3f6b45,
  trunk: 0x6d4b31,
  autumnOrange: 0xd98a3d,
  autumnRed: 0xc2553a,
  autumnYellow: 0xdfb64a,
  blossom: 0xeab3c2,

  scaffold: 0xc9a15c,
  scaffoldMetal: 0x9aa0a4,
  craneYellow: 0xe9b630,
  craneRed: 0xc95b47,

  carRed: 0xc95b47,
  carBlue: 0x5d7fa3,
  carCream: 0xefe3c6,
  carTeal: 0x4e9c96,
  carYellow: 0xe9c04d,
  carGreen: 0x6c9b5b,
  carWhite: 0xf0ede6,
  carGrey: 0x7c828a,
  carBlack: 0x3a3d42,

  skin1: 0xf1c9a5,
  skin2: 0xd9a37c,
  skin3: 0x9c6b4a,
  skin4: 0x6e4a33,
} as const;

/** Harmonious facade schemes: buildings pick a scheme, never raw colors. */
export interface Scheme {
  wall: number;      // block id filled in by blocks.ts
  trim: number;
  roof: number;
  accent: number;
}

export function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

export function hexToRgb(hex: number): [number, number, number] {
  return [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];
}
