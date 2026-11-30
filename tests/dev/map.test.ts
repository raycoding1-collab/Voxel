import { it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { Simulation } from '../../src/sim/simulation';
import { Use } from '../../src/sim/tiles';

const SEED = process.env.SEED ?? 'meadow';
const SECS = Number(process.env.SECS ?? 600);
const OUT = process.env.OUT ?? '/tmp/map.txt';

it.skipIf(!process.env.DEVMAP)('dev map', async () => {
  const t0 = performance.now();
  const SZ = Number(process.env.SIZE ?? 256);
  const sim = new Simulation({ seed: SEED, W: SZ, D: SZ, H: 64, headless: true });
  const t1 = performance.now();
  const steps = SECS * 20;
  for (let i = 0; i < steps; i++) sim.step();
  const t2 = performance.now();
  const T = sim.tiles;
  const ch: Record<number, string> = { [Use.FREE]: '.', [Use.ROAD]: '#', [Use.SIDEWALK]: '+', [Use.BRIDGE]: '=', [Use.PLOT]: 'p', [Use.RESERVED]: 'R', [Use.WATER]: '~', [Use.PIER]: 'P', [Use.CORRIDOR]: 'c' };
  let s = '';
  for (let z = 0; z < SZ; z += 2) {
    for (let x = 0; x < SZ; x++) {
      const u = T.use[T.i(x, z)];
      const u2 = T.use[T.i(x, z + 1)];
      const pick = u === Use.FREE || u === Use.WATER ? u2 : u;
      s += ch[pick] ?? '?';
    }
    s += '\n';
  }
  const g = sim.roads.getGraph();
  const info = `seed=${SEED} t=${SECS}s gen=${(t1 - t0).toFixed(0)}ms sim=${(t2 - t1).toFixed(0)}ms (${((t2 - t1) / steps * 1000).toFixed(1)}us/tick)
segments=${sim.roads.segments.length} len=${sim.roads.totalLength} bridges=${sim.roads.bridges.length} agents(active)=${sim.roads.activeAgents} total agents=${sim.roads.agents.length}
graph nodes=${g.nodes.length} edges=${g.edges.length} lamps=${sim.roads.lamps.length} R=${sim.city.radius(sim.time).toFixed(1)}
deadends=${g.nodes.filter((n) => n.edges.length === 1).length}
plots=${sim.zoning.plots.length} buildings=${sim.dev.buildings.filter((b) => b.alive).length} pop=${sim.city.population} jobs=${sim.city.jobs} maxLevel=${sim.dev.maxLevel()} redev=${sim.dev.redevelopments}
types=${JSON.stringify(sim.dev.buildings.filter((b) => b.alive).reduce((a: Record<string, number>, b) => { a[b.type] = (a[b.type] ?? 0) + 1; return a; }, {}))}
kinds=${JSON.stringify(sim.zoning.plots.reduce((a: Record<string, number>, p) => { a[p.kind + ':' + p.ring] = (a[p.kind + ':' + p.ring] ?? 0) + 1; return a; }, {}))}
`;
  writeFileSync(OUT, info + s);
  console.log(info);
});
