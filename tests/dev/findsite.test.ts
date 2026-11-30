import { it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
it.skipIf(!process.env.DEVMAP)('find tower site', () => {
  const sim = new Simulation({ seed: process.env.SEED ?? 'meadow', W: 256, D: 256, H: 64, headless: true });
  let found = 0;
  const type = process.env.TYPE ?? 'tower';
  for (let i = 0; i < 20 * 7000 && found < 3; i++) {
    sim.step();
    if (i % 20) continue;
    for (const s of sim.dev.construction.sites) {
      if (s.bp.type === type && s.phase === (process.env.PHASE ?? 'building') && s.layer === Math.floor(s.layers.length * Number(process.env.FRAC ?? 0.55))) {
        console.log(`FOUND ${type} t=${sim.time.toFixed(1)} foot=${JSON.stringify(s.bp.foot)} base=${s.bp.baseY} top=${s.bp.topY} old=${!!s.old}`);
        found++;
        i += 20 * 200;
        for (let k = 0; k < 20 * 200; k++) sim.step();
      }
    }
  }
});
