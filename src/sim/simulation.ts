import { World } from '../world/world';
import { generateTerrain, Terrain } from '../gen/terrain';
import { Rng } from '../core/rng';
import { EventBus } from '../core/events';
import { SIM_DT, DAY_LENGTH, DAYS_PER_YEAR, START_TIME_OF_DAY } from '../config';
import { TreeSystem } from './life/trees';
import { TileMap } from './tiles';
import { Placer } from './placer';
import { City } from './city';
import { RoadNetwork } from './roads';
import { Zoning } from './zoning';
import { Development } from './development';
import { Traffic } from './life/traffic';
import { Pedestrians } from './life/pedestrians';
import { Boats } from './life/boats';
import { Weather } from './weather';

export interface SimOptions {
  seed: string;
  W: number;
  D: number;
  H: number;
  /** Skip ambient-life updates (used when fast-forwarding / in tests). */
  headless?: boolean;
  /** Scale on traffic/pedestrian counts (lighter on phones). Never affects the city. */
  lifeScale?: number;
}

/**
 * The authoritative city simulation. Deterministic: same seed + same tick
 * count ⇒ identical world. Never reads anything from the renderer.
 */
export class Simulation {
  readonly seed: string;
  readonly world: World;
  readonly terrain: Terrain;
  readonly events = new EventBus();
  readonly trees: TreeSystem;
  readonly tiles: TileMap;
  readonly placer: Placer;
  readonly city: City;
  readonly roads: RoadNetwork;
  readonly zoning: Zoning;
  readonly dev: Development;
  readonly traffic: Traffic;
  readonly pedestrians: Pedestrians;
  readonly boats: Boats;
  readonly weather: Weather;
  plaza: { x0: number; z0: number; x1: number; z1: number } | null = null;
  tick = 0;
  /** Sim seconds since founding. */
  time = 0;
  headless: boolean;
  lifeScale: number;

  constructor(opts: SimOptions) {
    this.lifeScale = opts.lifeScale ?? 1;
    this.seed = opts.seed;
    this.headless = !!opts.headless;
    this.world = new World(opts.W, opts.D, opts.H);
    this.terrain = generateTerrain(this.world, opts.seed);
    this.trees = new TreeSystem(opts.W, opts.D);
    const rng = new Rng(opts.seed, 'trees-init');
    for (const t of this.terrain.trees) {
      const y = this.terrain.height[t.x + opts.W * t.z] + 1;
      this.trees.add(t.x + 0.5, y, t.z + 0.5, t.type, rng.int(0, 2), t.scale, -1000, 0, rng.float());
    }
    this.tiles = new TileMap(this.world, this.terrain);
    this.placer = new Placer(this.world);
    const f = this.terrain.founding;
    this.city = new City(f.x, f.z, opts.W);
    this.roads = new RoadNetwork(this.world, this.tiles, this.placer, this.trees, this.city, this.events, opts.seed);
    const founding = this.roads.found(0);
    this.plaza = founding.plaza;
    this.zoning = new Zoning(this.tiles, this.roads, this.city, opts.seed);
    this.dev = new Development(this.world, this.tiles, this.zoning, this.city, this.trees, this.events, opts.seed, opts.H, this.placer);
    this.traffic = new Traffic(this.roads, this.tiles, opts.seed);
    this.pedestrians = new Pedestrians(this.roads, this.tiles, opts.seed);
    this.boats = new Boats(this.tiles, opts.seed);
    this.weather = new Weather(opts.seed);
    const pz = founding.plaza;
    if (pz) {
      const front = founding.plazaFront;
      const level = this.tiles.ground[this.tiles.i(f.x, f.z)];
      const plazaPlot = this.zoning.addPlaza(pz, front, level, 0);
      this.dev.setPlaza(plazaPlot);
    }
  }

  /** Absolute day counter (fractional), starting at dawn of day 0. */
  get dayFloat(): number {
    return START_TIME_OF_DAY + this.time / DAY_LENGTH;
  }
  get timeOfDay(): number {
    const d = this.dayFloat;
    return d - Math.floor(d);
  }
  get day(): number {
    return Math.floor(this.dayFloat);
  }
  get year(): number {
    return Math.floor(this.day / DAYS_PER_YEAR);
  }
  get dayOfYear(): number {
    return this.day % DAYS_PER_YEAR;
  }
  /** 0 spring … 3 winter, fractional. Year starts in spring. */
  get season(): number {
    return ((this.dayFloat % DAYS_PER_YEAR) / DAYS_PER_YEAR) * 4;
  }

  /** Populate streets/water after a fast-forward (life only; the city is untouched). */
  prewarmLife(seconds: number) {
    const n = Math.round(seconds / SIM_DT);
    const t0 = this.time;
    for (let i = 0; i < n; i++) {
      const t = t0 - seconds + i * SIM_DT;
      this.traffic.update(t, SIM_DT, this.city.population, this.lifeScale);
      this.pedestrians.update(t, SIM_DT, this.city.population, this.lifeScale);
      this.boats.update(t, SIM_DT, this.zoning.harbors);
    }
  }

  step() {
    this.tick++;
    this.time = this.tick * SIM_DT;
    const t = this.time;
    this.roads.update(t);
    if ((this.tick & 3) === 0) this.zoning.update(t);
    this.dev.update(t);
    this.placer.update(t);
    this.city.setPopulationRadius(6 + 1.05 * Math.sqrt(this.city.population));
    this.weather.update(this.dayFloat, this.season, SIM_DT);
    // ambient life never feeds back into the city, so it can be skipped when fast-forwarding
    if (!this.headless) {
      const tod = this.timeOfDay;
      const day = Math.min(1, Math.max(0.18, Math.min((tod - 0.22) / 0.08, (0.92 - tod) / 0.1)));
      this.traffic.update(t, SIM_DT, this.city.population, day * this.lifeScale);
      this.pedestrians.update(t, SIM_DT, this.city.population, day * (1 - this.weather.rain * 0.7) * this.lifeScale);
      this.boats.update(t, SIM_DT, this.zoning.harbors);
    }
    if ((this.tick & 31) === 0) this.trees.collect(t);
  }
}
