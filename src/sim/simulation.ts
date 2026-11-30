import { World } from '../world/world';
import { generateTerrain, Terrain } from '../gen/terrain';
import { Rng } from '../core/rng';
import { EventBus } from '../core/events';
import { SIM_DT, DAY_LENGTH, DAYS_PER_YEAR, START_TIME_OF_DAY } from '../config';
import { TreeSystem } from './life/trees';

export interface SimOptions {
  seed: string;
  W: number;
  D: number;
  H: number;
  /** Skip ambient-life updates (used when fast-forwarding / in tests). */
  headless?: boolean;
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
  tick = 0;
  /** Sim seconds since founding. */
  time = 0;
  headless: boolean;

  constructor(opts: SimOptions) {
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

  step() {
    this.tick++;
    this.time = this.tick * SIM_DT;
    if ((this.tick & 31) === 0) this.trees.collect(this.time);
  }
}
