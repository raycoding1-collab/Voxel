import { it } from 'vitest';
import { Weather } from '../../src/sim/weather';
it.skipIf(!process.env.DEVMAP)('weather plan', () => {
  const w = new Weather(process.env.SEED ?? 'meadow');
  const out: string[] = [];
  for (let d = 0; d < 24; d++) { const p = w.plan(d, ((d % 8) / 8) * 4); out.push(`${d}:${p.sky}@${p.start.toFixed(2)}-${p.end.toFixed(2)}`); }
  console.log('PLAN', out.join(' '));
});
