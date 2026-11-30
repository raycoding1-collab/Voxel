import { it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
it.skipIf(!process.env.DEVMAP)('segs', () => {
  const sim = new Simulation({ seed: 'meadow', W: 256, D: 256, H: 64, headless: true });
  for (let i = 0; i < 20 * 1500; i++) sim.step();
  const segs = [...sim.roads.segments].sort((a, b) => (b.hi - b.lo) - (a.hi - a.lo)).slice(0, 6);
  for (const s of segs) console.log(`seg ${s.id} axis=${s.axis} c=${s.c} lo=${s.lo} hi=${s.hi} cls=${s.cls} rows=${s.rows} J=${JSON.stringify(s.junctions)}`);
});
