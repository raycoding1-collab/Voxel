import { it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
it.skipIf(!process.env.DEVMAP)('bridge', () => {
  const sim = new Simulation({ seed: process.env.SEED ?? 'meadow', W: 256, D: 256, H: 64, headless: true });
  const roads = sim.roads as unknown as { agents: Array<Record<string, unknown>>; segments: Array<Record<string, unknown>> };
  const a1 = roads.agents[1];
  console.log('agent1 at spawn', JSON.stringify({ x: a1.x, z: a1.z, dir: a1.dir, state: a1.state, nextAt: a1.nextAt }));
  for (let i = 0; i < 20 * 400; i++) {
    sim.step();
    if (i % 200 === 0 && sim.time > 148 && sim.time < 170) console.log('t', sim.time.toFixed(1), JSON.stringify({ x: a1.x, z: a1.z, state: a1.state, rows: roads.segments[a1.seg as number].rows }));
  }
  const T = sim.tiles;
  const x0 = a1.x as number, z0 = a1.z as number;
  let row = '';
  for (let k = 0; k < 30; k++) { const x = x0 + [1, 0, -1, 0][a1.dir as number] * k, z = z0 + [0, 1, 0, -1][a1.dir as number] * k; row += T.use[T.i(x, z)] + (T.water[T.i(x, z)] ? 'w' : '') + ' '; }
  console.log('ahead', row, 'bridges', sim.roads.bridges.length, 'R', sim.city.radius(sim.time));
});
