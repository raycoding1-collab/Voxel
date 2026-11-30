import { B } from '../world/blocks';
import { Rng } from '../core/rng';

export interface Scheme {
  wall: number;
  trim: number;
  roof: number;
  accent: number;
  window: number;
  door: number;
  base: number;
}

const W = B;

/** Hand-picked combinations — buildings only ever choose from these. */
export const HOUSE_SCHEMES: Scheme[] = [
  { wall: W.WALL_CREAM, trim: W.TRIM_WHITE, roof: W.ROOF_TERRACOTTA, accent: W.AWNING_GREEN, window: W.WINDOW, door: W.DOOR_WOOD, base: W.WALL_STONE },
  { wall: W.WALL_WHITE, trim: W.TRIM_DARK, roof: W.ROOF_SLATE, accent: W.AWNING_RED, window: W.WINDOW_DARK, door: W.DOOR_DARK, base: W.WALL_STONE },
  { wall: W.WALL_SAGE, trim: W.TRIM_WHITE, roof: W.ROOF_TERRACOTTA_DARK, accent: W.AWNING_YELLOW, window: W.WINDOW, door: W.DOOR_WOOD, base: W.WALL_STONE },
  { wall: W.WALL_BLUE, trim: W.TRIM_WHITE, roof: W.ROOF_SLATE, accent: W.AWNING_YELLOW, window: W.WINDOW, door: W.DOOR_DARK, base: W.WALL_STONE },
  { wall: W.WALL_ROSE, trim: W.TRIM_WHITE, roof: W.ROOF_TERRACOTTA, accent: W.AWNING_TEAL, window: W.WINDOW, door: W.DOOR_WOOD, base: W.WALL_STONE },
  { wall: W.WALL_MUSTARD, trim: W.TRIM_WHITE, roof: W.ROOF_BROWN, accent: W.AWNING_TEAL, window: W.WINDOW, door: W.DOOR_DARK, base: W.WALL_STONE },
  { wall: W.WALL_BRICK, trim: W.TRIM_WHITE, roof: W.ROOF_SLATE, accent: W.AWNING_GREEN, window: W.WINDOW, door: W.DOOR_DARK, base: W.WALL_STONE },
  { wall: W.WALL_SANDSTONE, trim: W.TRIM_WHITE, roof: W.ROOF_TERRACOTTA, accent: W.AWNING_RED, window: W.WINDOW_WOOD, door: W.DOOR_WOOD, base: W.WALL_STONE },
  { wall: W.WALL_MINT, trim: W.TRIM_WHITE, roof: W.ROOF_SLATE_LIGHT, accent: W.AWNING_RED, window: W.WINDOW, door: W.DOOR_WOOD, base: W.WALL_STONE },
  { wall: W.WALL_LIMESTONE, trim: W.TRIM_DARK, roof: W.ROOF_TERRACOTTA_DARK, accent: W.AWNING_GREEN, window: W.WINDOW_DARK, door: W.DOOR_DARK, base: W.WALL_STONE },
  { wall: W.WALL_TERRACOTTA, trim: W.TRIM_WHITE, roof: W.ROOF_BROWN, accent: W.AWNING_YELLOW, window: W.WINDOW_WOOD, door: W.DOOR_WOOD, base: W.WALL_STONE },
];

export const APARTMENT_SCHEMES: Scheme[] = [
  { wall: W.WALL_LIMESTONE, trim: W.TRIM_WHITE, roof: W.ROOF_FLAT_LIGHT, accent: W.AWNING_RED, window: W.WINDOW, door: W.DOOR_GLASS, base: W.WALL_STONE },
  { wall: W.WALL_CREAM, trim: W.TRIM_WHITE, roof: W.ROOF_FLAT, accent: W.AWNING_TEAL, window: W.WINDOW, door: W.DOOR_GLASS, base: W.WALL_SANDSTONE },
  { wall: W.WALL_OCHRE, trim: W.TRIM_WHITE, roof: W.ROOF_FLAT, accent: W.AWNING_GREEN, window: W.WINDOW, door: W.DOOR_WOOD, base: W.WALL_STONE },
  { wall: W.WALL_BRICK, trim: W.TRIM_WHITE, roof: W.ROOF_FLAT, accent: W.AWNING_YELLOW, window: W.WINDOW, door: W.DOOR_DARK, base: W.WALL_STONE },
  { wall: W.WALL_BRICK_DARK, trim: W.WALL_LIMESTONE, roof: W.ROOF_FLAT, accent: W.AWNING_RED, window: W.WINDOW, door: W.DOOR_DARK, base: W.WALL_LIMESTONE },
  { wall: W.WALL_GREY_BLUE, trim: W.TRIM_WHITE, roof: W.ROOF_FLAT_LIGHT, accent: W.AWNING_YELLOW, window: W.WINDOW, door: W.DOOR_GLASS, base: W.WALL_CONCRETE_DARK },
  { wall: W.WALL_TERRACOTTA, trim: W.WALL_CREAM, roof: W.ROOF_FLAT, accent: W.AWNING_TEAL, window: W.WINDOW_WOOD, door: W.DOOR_WOOD, base: W.WALL_STONE },
  { wall: W.WALL_SANDSTONE, trim: W.TRIM_WHITE, roof: W.ROOF_FLAT_LIGHT, accent: W.AWNING_GREEN, window: W.WINDOW, door: W.DOOR_GLASS, base: W.WALL_STONE },
  { wall: W.WALL_ROSE, trim: W.TRIM_WHITE, roof: W.ROOF_FLAT, accent: W.AWNING_TEAL, window: W.WINDOW, door: W.DOOR_WOOD, base: W.WALL_STONE },
  { wall: W.WALL_SAGE, trim: W.TRIM_WHITE, roof: W.ROOF_FLAT_LIGHT, accent: W.AWNING_RED, window: W.WINDOW, door: W.DOOR_GLASS, base: W.WALL_CONCRETE },
];

export interface TowerScheme {
  glass: number;
  frame: number;
  podium: number;
  crown: number;
}

export const TOWER_SCHEMES: TowerScheme[] = [
  { glass: W.GLASS_BLUE, frame: W.WALL_CONCRETE, podium: W.WALL_LIMESTONE, crown: W.WALL_CONCRETE },
  { glass: W.GLASS_TEAL, frame: W.WALL_LIMESTONE, podium: W.WALL_SANDSTONE, crown: W.WALL_LIMESTONE },
  { glass: W.GLASS_DARK, frame: W.WALL_CONCRETE_DARK, podium: W.WALL_CONCRETE_DARK, crown: W.METAL_DARK },
  { glass: W.GLASS_BLUE, frame: W.WALL_WHITE, podium: W.WALL_WHITE, crown: W.WALL_WHITE },
  { glass: W.GLASS_GOLD, frame: W.WALL_STONE, podium: W.WALL_STONE, crown: W.GOLD },
  { glass: W.GLASS_TEAL, frame: W.WALL_CONCRETE, podium: W.WALL_BRICK, crown: W.WALL_CONCRETE },
];

export function pickScheme<T>(rng: Rng, list: T[]): T {
  return list[rng.int(0, list.length - 1)];
}
