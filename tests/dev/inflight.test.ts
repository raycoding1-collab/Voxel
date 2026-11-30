import { it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
it.skipIf(!process.env.DEVMAP)('inflight', () => {
  const sim = new Simulation({ seed: 'meadow', W: 256, D: 256, H: 64, headless: true });
  const T = Number(process.env.T ?? 3736.1);
  while (sim.time < T) sim.step();
  const pl = sim.placer.inflight;
  console.log('INFLIGHT', pl.length, 'debris', sim.placer.debris.length);
  const byY: Record<number, number> = {};
  for (const p of pl) byY[p.y] = (byY[p.y] ?? 0) + 1;
  console.log('BYY', JSON.stringify(byY));
  const late = pl.filter((p) => p.t0 > sim.time).length;
  console.log('FUTURE', late, 'now', sim.time.toFixed(2), 'maxT0', Math.max(...pl.map((p) => p.t0)).toFixed(2));
  for (const s of sim.dev.construction.sites) console.log('SITE', s.bp.type, s.phase, s.layer, '/', s.layers.length, 'builtY', s.builtY, JSON.stringify(s.bp.foot));
});
