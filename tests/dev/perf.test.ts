import { it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
it.skipIf(!process.env.DEVMAP)('sim perf with life', () => {
  const sim = new Simulation({ seed: 'meadow', W: 256, D: 256, H: 64, headless: true });
  for (let i = 0; i < 20 * 3600; i++) sim.step();
  sim.headless = false;
  sim.prewarmLife(30);
  const t0 = performance.now();
  const n = 20 * 120;
  let worst = 0;
  for (let i = 0; i < n; i++) { const a = performance.now(); sim.step(); worst = Math.max(worst, performance.now() - a); }
  const per = (performance.now() - t0) / n;
  console.log(`PERF per tick ${(per * 1000).toFixed(1)}us worst ${worst.toFixed(2)}ms cars=${sim.traffic.cars.length} peds=${sim.pedestrians.peds.length} → at 20x (400 ticks/s): ${(per * 400).toFixed(1)}ms per real second`);
});
