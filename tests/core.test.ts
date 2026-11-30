import { describe, it, expect } from 'vitest';
import { Rng } from '../src/core/rng';
import { Mesher } from '../src/render/mesher';
import { B } from '../src/world/blocks';
import { Simulation } from '../src/sim/simulation';

describe('rng', () => {
  it('is deterministic per seed+stream and independent across streams', () => {
    const a = new Rng('abc', 'roads'), b = new Rng('abc', 'roads'), c = new Rng('abc', 'zoning');
    const sa = Array.from({ length: 8 }, () => a.nextU32());
    const sb = Array.from({ length: 8 }, () => b.nextU32());
    const sc = Array.from({ length: 8 }, () => c.nextU32());
    expect(sa).toEqual(sb);
    expect(sa).not.toEqual(sc);
  });
});

describe('mesher', () => {
  it('greedy-merges a flat slab into few quads with full AO on top', () => {
    const S = 8, P = S + 2;
    const vox = new Uint8Array(P * P * P);
    for (let z = 0; z < S; z++) for (let x = 0; x < S; x++) vox[(x + 1) + P * ((z + 1) + P * 1)] = B.GRASS;
    const m = new Mesher(S).mesh(vox);
    // 6 faces of a box → 6 quads → 24 verts (sides/bottom touch padding air)
    expect(m.pos.length / 3).toBe(24);
    expect(m.idx.length).toBe(36);
  });
  it('splits quads where AO differs', () => {
    const S = 8, P = S + 2;
    const vox = new Uint8Array(P * P * P);
    for (let z = 0; z < S; z++) for (let x = 0; x < S; x++) vox[(x + 1) + P * ((z + 1) + P * 1)] = B.STONE;
    vox[(4 + 1) + P * ((4 + 1) + P * 2)] = B.STONE; // a bump casts AO on its neighbours
    const m = new Mesher(S).mesh(vox);
    expect(m.pos.length / 3).toBeGreaterThan(24 + 20);
  });
});

describe('simulation determinism', () => {
  it('ambient life and fast-forward never change the city', () => {
    const steps = 20 * 900; // 15 sim-minutes: roads, plots, construction, redevelopment
    const a = new Simulation({ seed: 'gamma', W: 160, D: 160, H: 64, headless: true });
    for (let i = 0; i < steps; i++) a.step();
    a.placer.flush();
    const b = new Simulation({ seed: 'gamma', W: 160, D: 160, H: 64, headless: false });
    for (let i = 0; i < steps; i++) {
      b.step();
      if (i % 97 === 0) b.roads.getGraph(); // observers reading state mid-run
    }
    b.placer.flush();
    expect(b.traffic.cars.length).toBeGreaterThan(0);
    expect(a.world.hash()).toBe(b.world.hash());
    expect(a.city.population).toBe(b.city.population);
    expect(a.dev.buildings.length).toBe(b.dev.buildings.length);
  });

  it('same seed ⇒ same world; different seed ⇒ different world', () => {
    const run = (seed: string) => {
      const s = new Simulation({ seed, W: 128, D: 128, H: 64, headless: true });
      for (let i = 0; i < 2000; i++) s.step();
      return s.world.hash();
    };
    const h1 = run('alpha'), h2 = run('alpha'), h3 = run('beta');
    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);
  });
});
