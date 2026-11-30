import './style.css';
import { readConfig, SIM_DT, qualityFor, seedFromHash, Config } from './config';
import { randomSeedString } from './core/rng';
import { FixedClock } from './core/clock';
import { Simulation } from './sim/simulation';
import { CityRenderer } from './render/renderer';
import { Director } from './camera/director';
import { Hud } from './ui/hud';
import { cityName } from './ui/names';

const cfg: Config = readConfig(location.search, location.hash);
const quality = qualityFor(cfg.mobile);

function writeSeedToUrl(seed: string) {
  // the seed lives in the hash (#meadow): it survives hosts that strip query strings
  try { history.replaceState(null, '', `${location.pathname}${location.search}#${seed}`); } catch { /* sandboxed frame */ }
}

const fade = document.createElement('div');
fade.id = 'fade';
document.body.appendChild(fade);

interface Running {
  sim: Simulation;
  view: CityRenderer;
  director: Director;
  hud: Hud;
  clock: FixedClock;
  canvas: HTMLCanvasElement;
  revealed: boolean;
  simMs: number;
  last: number;
  raf: number;
}

let app: Running | null = null;

function freshCanvas(): HTMLCanvasElement {
  const old = document.getElementById('scene');
  const c = document.createElement('canvas');
  c.id = 'scene';
  if (old) old.replaceWith(c); else document.body.prepend(c);
  return c;
}

function start(seed: string, speed = 1) {
  writeSeedToUrl(seed);
  const canvas = freshCanvas();
  const sim = new Simulation({ seed, W: cfg.W, D: cfg.D, H: cfg.H, lifeScale: quality.lifeScale });
  if (cfg.warp > 0) {
    const steps = Math.round(cfg.warp / SIM_DT);
    sim.headless = true;
    sim.world.trackCommits = cfg.freeze;
    for (let i = 0; i < steps; i++) sim.step();
    if (!cfg.freeze) sim.placer.flush();
    sim.world.trackCommits = true;
    sim.headless = false;
    sim.prewarmLife(40);
  }
  const name = cityName(sim.seed, sim.terrain.feature);
  document.title = `${name} · Voxel City`;
  const view = new CityRenderer(canvas, sim, name, quality);
  if (cfg.fixedRes) view.adaptive = false;
  const director = new Director(sim, view.camera, view.controls);
  if (cfg.noDirector) director.enabled = false;
  const clock = new FixedClock();
  clock.speed = speed;
  if (cfg.freeze) clock.paused = true;
  const run: Running = { sim, view, director, hud: null as unknown as Hud, clock, canvas, revealed: false, simMs: 0, last: performance.now(), raf: 0 };
  run.hud = new Hud(sim, clock, name, {
    newSeed: () => switchTo(randomSeedString()),
    restart: () => switchTo(sim.seed),
  }, () => {
    const p = view.perf;
    return [
      `fps      ${p.fps.toFixed(0)}`,
      `frame    ${p.frameMs.toFixed(2)} ms`,
      `render   ${p.renderMs.toFixed(2)} ms`,
      `sim      ${run.simMs.toFixed(2)} ms (${clock.lastSteps} ticks)`,
      `calls    ${p.calls}`,
      `tris     ${(p.tris / 1000).toFixed(0)}k`,
      `chunks   ${(view.chunks.stats.triangles / 1000).toFixed(0)}k tris`,
      `cars ${sim.traffic.cars.length}  people ${sim.pedestrians.peds.length}`,
      `res ×${view.renderer.getPixelRatio().toFixed(2)}  world ${cfg.W}`,
    ].join('\n');
  }, canvas, cfg.mobile);
  const loop = (now: number) => {
    if (app !== run) return;
    const dt = (now - run.last) / 1000;
    run.last = now;
    const s0 = performance.now();
    clock.advance(dt, () => sim.step());
    run.simMs = performance.now() - s0;
    const t = sim.time + clock.alpha * SIM_DT;
    director.update(dt);
    run.hud.update(dt);
    if (!run.revealed && view.chunks.stats.meshesBuilt >= sim.world.cx * sim.world.cy * sim.world.cz) {
      run.revealed = true;
      fade.classList.add('out');
      run.hud.onRevealed();
    }
    const w = sim.weather;
    view.frame({
      time: t, timeOfDay: cfg.tod ?? sim.timeOfDay, season: sim.season, overcast: w.overcast, snow: w.snowCover, wet: w.wet,
      rain: w.rain, snowfall: w.snow, wind: w.wind, realDt: dt, alpha: clock.alpha,
    });
    run.raf = requestAnimationFrame(loop);
  };
  app = run;
  run.raf = requestAnimationFrame(loop);
}

function stop() {
  if (!app) return;
  const a = app;
  app = null;
  cancelAnimationFrame(a.raf);
  a.hud.dispose();
  a.view.dispose();
}

let switching = false;
/** Swap to another city in place: fade out, tear down, rebuild, fade back in. */
function switchTo(seed: string) {
  if (switching) return;
  switching = true;
  const speed = app?.clock.speed ?? 1;
  fade.classList.remove('out');
  setTimeout(() => {
    cfg.warp = 0;
    stop();
    start(seed, speed);
    switching = false;
  }, 650);
}

window.addEventListener('hashchange', () => {
  const s = seedFromHash(location.hash);
  if (s && app && s !== app.sim.seed) switchTo(s);
});
document.addEventListener('visibilitychange', () => {
  // don't try to catch up on minutes of hidden time in one frame
  if (!document.hidden && app) app.last = performance.now();
});

try {
  start(cfg.seed || randomSeedString());
  (window as unknown as Record<string, unknown>).__voxelStarted = true;
} catch (e) {
  const msg = e instanceof Error ? e.message : String(e);
  (window as unknown as { __bootError?: (m: string) => void }).__bootError?.(`Voxel City couldn’t start: ${msg}`);
  throw e;
}

// dev / test hooks (always reflect the running city)
(window as unknown as Record<string, unknown>).__voxel = {
  get sim() { return app!.sim; },
  get view() { return app!.view; },
  get clock() { return app!.clock; },
  get director() { return app!.director; },
  get hud() { return app!.hud; },
  cfg,
  switchTo,
  get simMs() { return app!.simMs; },
  debugInfo() {
    const sim = app!.sim;
    return {
      trees: sim.trees.count, feature: sim.terrain.feature, founding: sim.terrain.founding, day: sim.day, tod: sim.timeOfDay.toFixed(3),
      segments: sim.roads.segments.length, roadLen: sim.roads.totalLength, agents: sim.roads.activeAgents, bridges: sim.roads.bridges.length,
      inflight: sim.placer.count, radius: sim.city.radius(sim.time).toFixed(1),
      cars: sim.traffic.cars.length, peds: sim.pedestrians.peds.length, boats: sim.boats.boats.length, weather: sim.weather.today,
      pop: sim.city.population, buildings: sim.city.buildings, sites: sim.dev.construction.active, mobile: cfg.mobile, size: cfg.W,
    };
  },
  get ready() {
    if (!app) return false;
    const { view, sim } = app;
    return view.chunks.stats.meshesBuilt >= sim.world.cx * sim.world.cy * sim.world.cz && view.chunks.stats.pending <= 4;
  },
  setCamera(px: number, py: number, pz: number, tx: number, ty: number, tz: number) {
    const view = app!.view;
    view.camera.position.set(px, py, pz);
    view.controls.target.set(tx, ty, tz);
    view.controls.update();
  },
};
