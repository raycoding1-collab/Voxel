import './style.css';
import { readConfig, SIM_DT } from './config';
import { randomSeedString } from './core/rng';
import { FixedClock } from './core/clock';
import { Simulation } from './sim/simulation';
import { CityRenderer } from './render/renderer';

const cfg = readConfig(location.search);
if (!cfg.seed) {
  cfg.seed = randomSeedString();
  const p = new URLSearchParams(location.search);
  p.set('seed', cfg.seed);
  history.replaceState(null, '', `${location.pathname}?${p.toString()}`);
}

const canvas = document.getElementById('scene') as HTMLCanvasElement;
const sim = new Simulation({ seed: cfg.seed, W: cfg.W, D: cfg.D, H: cfg.H });
if (cfg.warp > 0) {
  const steps = Math.round(cfg.warp / SIM_DT);
  sim.headless = true;
  sim.world.trackCommits = cfg.freeze;
  for (let i = 0; i < steps; i++) sim.step();
  if (!cfg.freeze) sim.placer.flush();
  sim.world.trackCommits = true;
  sim.headless = false;
}
const view = new CityRenderer(canvas, sim);
const clock = new FixedClock();
if (cfg.freeze) clock.paused = true;

let last = performance.now();
let simMs = 0;
function loop(now: number) {
  const dt = (now - last) / 1000;
  last = now;
  const s0 = performance.now();
  clock.advance(dt, () => sim.step());
  simMs = performance.now() - s0;
  const t = sim.time + clock.alpha * SIM_DT;
  const tod = cfg.tod ?? sim.timeOfDay;
  view.frame({ time: t, timeOfDay: tod, season: sim.season, overcast: 0, snow: 0, wet: 0, realDt: dt });
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

// dev / test hooks
(window as unknown as Record<string, unknown>).__voxel = {
  sim, view, clock, cfg,
  get simMs() { return simMs; },
  debugInfo() {
    return {
      trees: sim.trees.count, feature: sim.terrain.feature, founding: sim.terrain.founding, day: sim.day, tod: sim.timeOfDay.toFixed(3),
      segments: sim.roads.segments.length, roadLen: sim.roads.totalLength, agents: sim.roads.activeAgents, bridges: sim.roads.bridges.length,
      inflight: sim.placer.count, radius: sim.city.radius(sim.time).toFixed(1),
    };
  },
  get ready() { return !view.chunks.busy && view.chunks.stats.meshesBuilt > 0; },
  setCamera(px: number, py: number, pz: number, tx: number, ty: number, tz: number) {
    view.camera.position.set(px, py, pz);
    view.controls.target.set(tx, ty, tz);
    view.controls.update();
  },
};
