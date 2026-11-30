import { it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
it.skipIf(!process.env.DEVMAP)('core plots', () => {
  const sim = new Simulation({ seed: process.env.SEED ?? 'meadow', W: 256, D: 256, H: 64, headless: true });
  for (let i = 0; i < 20 * Number(process.env.SECS ?? 5500); i++) sim.step();
  for (const p of sim.zoning.plots) {
    const d = sim.city.dist((p.x0 + p.x1) / 2, (p.z0 + p.z1) / 2);
    if (d > 46) continue;
    const fw = p.front === 1 || p.front === 3 ? p.x1 - p.x0 + 1 : p.z1 - p.z0 + 1;
    const fd = p.front === 1 || p.front === 3 ? p.z1 - p.z0 + 1 : p.x1 - p.x0 + 1;
    const b = sim.dev.buildings[p.building];
    console.log(`plot ${p.id} ${p.kind} ring=${p.ring} d=${d.toFixed(0)} fw=${fw} fd=${fd} lvl=${sim.dev.plotLevel(p)} bld=${b ? b.type + '/' + b.level : '-'}`);
  }
  console.log('pop', sim.city.population, 'max', sim.dev.maxLevel());
});
