import { Rng } from '../../core/rng';
import { B, CLOCK_BLOCKS } from '../../world/blocks';
import { Canvas, Plot, Blueprint } from '../blueprint';
import { Rect, faceCells, gableRoof, hipRoof, ring } from '../helpers';
import { TREE_TYPES } from '../../gen/terrain';
import { HOUSE_SCHEMES } from '../schemes';

const clampi = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

/** 3×3 clock on a vertical face. Local face dir: 0 front(−v), 1 +u, 2 +v, 3 −u. */
function clockFace(c: Canvas, cu: number, cy: number, cv: number, face: number) {
  // world-space normal of this face
  const out: Array<[number, number]> = [[0, -1], [1, 0], [0, 1], [-1, 0]];
  const [ou, ov] = out[face];
  const [x0, z0] = c.toWorld(cu, cv);
  const [x1, z1] = c.toWorld(cu + ou, cv + ov);
  const nx = x1 - x0, nz = z1 - z0;
  // right = cross(up, N) = (Nz, 0, −Nx)
  const tx = nz, tz = -nx;
  const along: Array<[number, number]> = face === 0 || face === 2 ? [[1, 0]] : [[0, 1]];
  const [au, av] = along[0];
  for (let d = -1; d <= 1; d++)
    for (let dy = -1; dy <= 1; dy++) {
      const u = cu + au * d, v = cv + av * d;
      const [wx, wz] = c.toWorld(u, v);
      const ox = Math.round((wx - x0) * tx + (wz - z0) * tz);
      c.set(u, cy + dy, v, CLOCK_BLOCKS[(ox + 1) + 3 * (dy + 1)]);
    }
}

/** The founding landmark: paved plaza with fountain and a clock-tower town hall. */
export function plazaTownHall(rng: Rng, plot: Plot): Blueprint {
  const c = new Canvas(plot);
  const fw = c.fw, fd = c.fd;
  // paving
  for (let v = 0; v < fd; v++)
    for (let u = 0; u < fw; u++) {
      const ring2 = Math.max(Math.abs(u - (fw - 1) / 2), Math.abs(v - 5.5));
      c.setGround(u, v, (Math.round(ring2) % 3 === 0) ? B.PAVING_DARK : B.PAVING);
    }
  // fountain in the front square
  const fu = Math.floor(fw / 2), fv = 5;
  ring(c, { u0: fu - 2, v0: fv - 2, u1: fu + 2, v1: fv + 2 }, 0, B.WALL_STONE);
  for (let v = fv - 1; v <= fv + 1; v++) for (let u = fu - 1; u <= fu + 1; u++) c.setGround(u, v, B.POND);
  c.set(fu, 0, fv, B.STATUE);
  c.set(fu, 1, fv, B.STATUE);
  c.emitters.push({ u: fu, y: 2, v: fv, kind: 2 });
  // benches + trees at the corners
  for (const [u, v] of [[1, 1], [fw - 2, 1], [1, 9], [fw - 2, 9]]) c.plant(u, v, TREE_TYPES.ROUND, true);
  for (const [u, v] of [[fu - 4, fv], [fu + 4, fv]]) c.set(u, 0, v, B.BENCH);
  // town hall at the back
  const r: Rect = { u0: 1, v0: 11, u1: fw - 2, v1: fd - 1 };
  const top = 6;
  c.box(r.u0, 0, r.v0, r.u1, 0, r.v1, B.WALL_STONE);
  c.box(r.u0, 1, r.v0, r.u1, top, r.v1, B.WALL_LIMESTONE);
  for (let u = r.u0; u <= r.u1; u++) { c.set(u, 3, r.v0, B.WALL_STONE); c.set(u, top, r.v0, B.WALL_STONE); }
  faceCells(r, (_f, t, _l, u, v) => {
    if (t % 2 === 1) { c.set(u, 1, v, B.WINDOW); c.set(u, 2, v, B.WINDOW); c.set(u, 4, v, B.WINDOW); c.set(u, 5, v, B.WINDOW); }
  });
  const tu = Math.floor((r.u0 + r.u1) / 2);
  // steps + door
  for (let du = -1; du <= 1; du++) { c.set(tu + du, 0, r.v0 - 1, B.WALL_STONE); c.set(tu + du, 1, r.v0, B.DOOR_WOOD); c.set(tu + du, 2, r.v0, B.DOOR_WOOD); }
  hipRoof(c, r, top + 1, B.ROOF_SLATE, B.WALL_LIMESTONE, 1);
  // clock tower
  const t: Rect = { u0: tu - 2, v0: r.v0, u1: tu + 2, v1: r.v0 + 4 };
  const th = 20;
  c.box(t.u0, 1, t.v0, t.u1, th, t.v1, B.WALL_STONE);
  for (let y = 8; y < th - 4; y += 3) faceCells(t, (_f, tt, _l, u, v) => { if (tt === 2) c.set(u, y, v, B.WINDOW_DARK); });
  const cy = th - 2;
  const cv = (t.v0 + t.v1) / 2;
  clockFace(c, tu, cy, t.v0, 0);
  clockFace(c, tu, cy, t.v1, 2);
  clockFace(c, t.u1, cy, cv, 1);
  clockFace(c, t.u0, cy, cv, 3);
  ring(c, { u0: t.u0 - 1, v0: t.v0 - 1, u1: t.u1 + 1, v1: t.v1 + 1 }, th + 1, B.WALL_STONE);
  c.box(t.u0, th + 1, t.v0, t.u1, th + 1, t.v1, B.WALL_STONE);
  const ridge = hipRoof(c, t, th + 2, B.ROOF_COPPER, B.WALL_STONE, 0);
  c.set(tu, ridge + 1, cv, B.GOLD);
  c.set(tu, ridge + 2, cv, B.ANTENNA);
  c.set(tu, ridge + 3, cv, B.ANTENNA);
  void rng;
  return c.bake({ foot: [r.u0, r.v0, r.u1, r.v1], crane: true, residents: 0, jobs: 40, label: 'town hall', type: 'landmark', level: 3 });
}

export function church(rng: Rng, plot: Plot): Blueprint {
  const c = new Canvas(plot);
  const w = clampi(c.fw - 4, 7, 9);
  const u0 = Math.floor((c.fw - w) / 2);
  const r: Rect = { u0, v0: 5, u1: u0 + w - 1, v1: clampi(c.fd - 2, 14, 22) };
  const top = 6;
  c.box(r.u0, 0, r.v0, r.u1, top, r.v1, B.WALL_SANDSTONE);
  faceCells(r, (f, t, _l, u, v) => { if ((f === 1 || f === 3) && t % 3 === 1) { for (let y = 2; y <= 5; y++) c.set(u, y, v, B.GLASS_GOLD); } });
  gableRoof(c, r, top + 1, B.ROOF_SLATE, B.WALL_SANDSTONE, false, 1);
  // bell tower at the front
  const tu = Math.floor((r.u0 + r.u1) / 2);
  const t: Rect = { u0: tu - 2, v0: r.v0 - 4, u1: tu + 2, v1: r.v0 };
  const th = 18;
  c.box(t.u0, 0, t.v0, t.u1, th, t.v1, B.WALL_SANDSTONE);
  c.set(tu, 1, t.v0, B.DOOR_WOOD); c.set(tu, 2, t.v0, B.DOOR_WOOD); c.set(tu, 3, t.v0, B.DOOR_WOOD);
  faceCells(t, (_f, tt, _l, u, v) => { if (tt === 2) { c.set(u, th - 3, v, B.WINDOW_DARK); c.set(u, th - 2, v, B.WINDOW_DARK); } });
  const ridge = hipRoof(c, t, th + 1, B.ROOF_SLATE, B.WALL_SANDSTONE, 0);
  for (let k = 1; k <= 4; k++) c.set(tu, ridge + k, (t.v0 + t.v1) / 2, k === 4 ? B.GOLD : B.ROOF_SLATE);
  for (let v = 0; v < t.v0; v++) c.setGround(tu, v, B.STONE_PATH);
  for (let i = 0; i < 4; i++) c.plant(rng.chance(0.5) ? 1 : c.fw - 2, rng.int(2, c.fd - 2), TREE_TYPES.CONIFER, true);
  return c.bake({ foot: [r.u0, t.v0, r.u1, r.v1], crane: false, residents: 0, jobs: 4, label: 'church', type: 'landmark', level: 2 });
}

export function factory(rng: Rng, plot: Plot): Blueprint {
  const c = new Canvas(plot);
  const r: Rect = { u0: 1, v0: 3, u1: c.fw - 2, v1: c.fd - 2 };
  const wall = rng.pick([B.WALL_BRICK, B.WALL_BRICK_DARK, B.WALL_CONCRETE]);
  const top = rng.int(4, 6);
  c.box(r.u0, 0, r.v0, r.u1, top, r.v1, wall);
  faceCells(r, (_f, t, _l, u, v) => { if (t % 3 === 1) { c.set(u, 2, v, B.WINDOW_DARK); c.set(u, 3, v, B.WINDOW_DARK); } });
  // loading door
  const du = Math.floor((r.u0 + r.u1) / 2);
  for (let k = -1; k <= 1; k++) for (let y = 1; y <= 3; y++) c.set(du + k, y, r.v0, B.METAL_DARK);
  // sawtooth roof
  for (let v = r.v0; v <= r.v1; v++) {
    const k = (v - r.v0) % 4;
    for (let u = r.u0; u <= r.u1; u++) {
      if (k === 0) { c.set(u, top + 1, v, B.ROOF_FLAT); c.set(u, top + 2, v, B.GLASS_DARK); c.set(u, top + 3, v, B.ROOF_SLATE); }
      else if (k === 1) { c.set(u, top + 1, v, B.ROOF_SLATE); c.set(u, top + 2, v, B.ROOF_SLATE); }
      else if (k === 2) c.set(u, top + 1, v, B.ROOF_SLATE);
      else c.set(u, top + 1, v, B.ROOF_FLAT);
    }
  }
  // smokestacks
  const n = rng.int(1, 2);
  for (let i = 0; i < n; i++) {
    const su = i === 0 ? r.u1 - 2 : r.u0 + 1;
    const sv = r.v1 - 2;
    const sh = top + rng.int(9, 14);
    for (let y = 0; y <= sh; y++) {
      const blk = y % 5 === 4 ? B.WALL_CONCRETE : B.CHIMNEY;
      c.box(su, y, sv, su + 1, y, sv + 1, blk);
    }
    c.emitters.push({ u: su + 0.5, y: sh + 1, v: sv + 0.5, kind: 1 });
  }
  // yard
  for (let v = 0; v < r.v0; v++) for (let u = 0; u < c.fw; u++) c.setGround(u, v, B.CONCRETE);
  for (let i = 0; i < 5; i++) c.set(rng.int(1, c.fw - 2), 0, rng.int(0, r.v0 - 1), rng.chance(0.5) ? B.CRATE : B.HAY);
  for (let u = 0; u < c.fw; u++) if (Math.abs(u - du) > 2) c.set(u, 0, 0, B.RAILING);
  return c.bake({ foot: [r.u0, r.v0, r.u1, r.v1], crane: false, residents: 0, jobs: 60, label: 'factory', type: 'factory', level: 2 });
}

export function farm(rng: Rng, plot: Plot): Blueprint {
  const c = new Canvas(plot);
  // farmhouse near the road
  const s = HOUSE_SCHEMES[rng.int(0, HOUSE_SCHEMES.length - 1)];
  const h: Rect = { u0: 2, v0: 2, u1: 7, v1: 6 };
  c.box(h.u0, 0, h.v0, h.u1, 3, h.v1, s.wall);
  c.box(h.u0, 0, h.v0, h.u1, 0, h.v1, s.base);
  faceCells(h, (_f, t, _l, u, v) => { if (t % 2 === 1) c.set(u, 2, v, s.window); });
  c.set(4, 1, h.v0, s.door); c.set(4, 2, h.v0, s.door);
  gableRoof(c, h, 4, s.roof, s.wall, true);
  c.set(h.u1 - 1, 7, 4, B.CHIMNEY);
  c.emitters.push({ u: h.u1 - 1, y: 8, v: 4, kind: 0 });
  for (let v = 0; v < h.v0; v++) c.setGround(4, v, B.GRAVEL_PATH);
  // barn with gambrel roof
  const bw = 7, bd = 9;
  const bu0 = c.fw - bw - 2, bv0 = 2;
  const b: Rect = { u0: bu0, v0: bv0, u1: bu0 + bw - 1, v1: bv0 + bd - 1 };
  c.box(b.u0, 0, b.v0, b.u1, 4, b.v1, B.BARN_WALL);
  for (let y = 1; y <= 3; y++) for (let du = 2; du <= 4; du++) c.set(b.u0 + du, y, b.v0, B.WOOD_DARK);
  for (let v = b.v0 - 1; v <= b.v1 + 1; v++) {
    c.set(b.u0 - 1, 5, v, B.ROOF_SLATE); c.set(b.u1 + 1, 5, v, B.ROOF_SLATE);
    c.set(b.u0, 6, v, B.ROOF_SLATE); c.set(b.u1, 6, v, B.ROOF_SLATE);
    c.set(b.u0 + 1, 7, v, B.ROOF_SLATE); c.set(b.u1 - 1, 7, v, B.ROOF_SLATE);
    for (let u = b.u0 + 2; u <= b.u1 - 2; u++) c.set(u, 8, v, B.ROOF_SLATE);
    if (v >= b.v0 && v <= b.v1) {
      for (let u = b.u0; u <= b.u1; u++) c.set(u, 5, v, B.BARN_WALL);
      for (let u = b.u0 + 1; u <= b.u1 - 1; u++) c.set(u, 6, v, B.BARN_WALL);
      for (let u = b.u0 + 2; u <= b.u1 - 2; u++) c.set(u, 7, v, B.BARN_WALL);
    }
  }
  // silo
  const su = b.u0 - 3, sv = b.v1 - 1;
  for (let y = 0; y <= 11; y++)
    for (let dv = -1; dv <= 1; dv++) for (let du = -1; du <= 1; du++) c.set(su + du, y, sv + dv, B.SILO);
  for (let y = 0; y <= 11; y += 4) { c.set(su - 2, y, sv, B.SILO); c.set(su + 2, y, sv, B.SILO); c.set(su, y, sv - 2, B.SILO); c.set(su, y, sv + 2, B.SILO); }
  c.set(su, 12, sv, B.ROOF_SLATE);
  // fields
  const crops = [B.CROP_WHEAT, B.CROP_GREEN, B.CROP_SOIL, B.CROP_WHEAT];
  const f0 = Math.max(b.v1, h.v1) + 3;
  const strip = rng.int(5, 8);
  for (let v = f0; v < c.fd - 1; v++)
    for (let u = 1; u < c.fw - 1; u++) c.setGround(u, v, crops[Math.floor((u - 1) / strip + rng.float() * 0) % crops.length]);
  for (let u = 0; u < c.fw; u++) { c.set(u, 0, f0 - 1, B.FENCE_WOOD); c.set(u, 0, c.fd - 1, B.FENCE_WOOD); }
  for (let v = f0 - 1; v < c.fd; v++) { c.set(0, 0, v, B.FENCE_WOOD); c.set(c.fw - 1, 0, v, B.FENCE_WOOD); }
  for (let i = 0; i < 4; i++) c.set(rng.int(2, c.fw - 3), 0, rng.int(h.v1 + 1, f0 - 2), B.HAY);
  c.plant(1, 1, TREE_TYPES.ROUND);
  c.plant(c.fw - 2, f0 - 2, TREE_TYPES.POPLAR);
  return c.bake({ foot: [h.u0, h.v0, b.u1, b.v1], crane: false, residents: 4, jobs: 6, label: 'farm', type: 'farm', level: 1 });
}

export function park(rng: Rng, plot: Plot): Blueprint {
  const c = new Canvas(plot);
  const cu = Math.floor(c.fw / 2), cv = Math.floor(c.fd / 2);
  const cross = rng.chance(0.6);
  for (let v = 0; v < c.fd; v++) for (let u = 0; u < c.fw; u++) {
    const onPath = cross ? (u === cu || v === cv) : Math.abs(Math.max(Math.abs(u - cu), Math.abs(v - cv)) - Math.min(cu, cv) + 2) < 0.5 || (u === cu && v < cv);
    if (onPath) c.setGround(u, v, B.GRAVEL_PATH);
  }
  if (c.fw >= 10 && c.fd >= 10 && rng.chance(0.55)) {
    // little pond
    for (let v = cv - 1; v <= cv + 1; v++) for (let u = cu - 1; u <= cu + 1; u++) c.setGround(u, v, B.POND);
    ring(c, { u0: cu - 2, v0: cv - 2, u1: cu + 2, v1: cv + 2 }, 0, B.WALL_STONE);
  } else {
    c.set(cu, 0, cv, B.STATUE);
    c.set(cu, 1, cv, B.STATUE);
  }
  const n = Math.round((c.fw * c.fd) / 20);
  for (let i = 0; i < n; i++) {
    const u = rng.int(0, c.fw - 1), v = rng.int(1, c.fd - 1);
    if (Math.abs(u - cu) <= 1 || Math.abs(v - cv) <= 1) continue;
    c.plant(u, v, rng.pick([TREE_TYPES.ROUND, TREE_TYPES.ROUND, TREE_TYPES.BIRCH, TREE_TYPES.CONIFER, TREE_TYPES.BUSH]), rng.chance(0.4));
  }
  for (let i = 0; i < 3; i++) { const u = rng.int(1, c.fw - 2); if (Math.abs(u - cu) > 1) c.set(u, 0, cv + (rng.chance(0.5) ? 1 : -1), B.BENCH); }
  for (let u = 0; u < c.fw; u++) if (Math.abs(u - cu) > 1 && rng.chance(0.85)) c.set(u, 0, 0, B.HEDGE);
  for (let i = 0; i < 4; i++) c.setGround(rng.int(1, c.fw - 2), rng.int(1, c.fd - 2), rng.pick([B.FLOWER_RED, B.FLOWER_YELLOW, B.FLOWER_PINK]));
  return c.bake({ foot: [0, 0, c.fw - 1, c.fd - 1], crane: false, residents: 0, jobs: 0, label: 'park', type: 'park', level: 0 });
}

/** Waterfront warehouse + wooden pier reaching into the water (pier voxels may extend beyond the plot). */
export function harbor(rng: Rng, plot: Plot, waterLevel: number): Blueprint {
  const c = new Canvas(plot);
  const r: Rect = { u0: 1, v0: 1, u1: c.fw - 2, v1: Math.min(c.fd - 3, 7) };
  const wall = rng.pick([B.WALL_BRICK, B.WOOD, B.WALL_SANDSTONE]);
  c.box(r.u0, 0, r.v0, r.u1, 4, r.v1, wall);
  for (let y = 1; y <= 3; y++) for (let du = -1; du <= 1; du++) c.set(Math.floor((r.u0 + r.u1) / 2) + du, y, r.v1, B.WOOD_DARK);
  faceCells(r, (f, t, _l, u, v) => { if (f !== 2 && t % 3 === 1) c.set(u, 2, v, B.WINDOW_DARK); });
  gableRoof(c, r, 5, rng.pick([B.ROOF_SLATE, B.ROOF_TERRACOTTA_DARK]), wall, true);
  // quay + pier: plank deck at water level + 1
  const deckY = waterLevel - plot.level - 1; // relative y such that world y = waterLevel
  const pu = Math.floor(c.fw / 2);
  for (let v = r.v1 + 1; v < c.fd; v++) for (let u = 0; u < c.fw; u++) c.setGround(u, v, B.PLANK);
  const len = rng.int(7, 12);
  for (let v = c.fd; v < c.fd + len; v++)
    for (let du = -1; du <= 1; du++) {
      c.set(pu + du, deckY, v, B.PLANK);
      if (du !== 0 && (v - c.fd) % 3 === 0) for (let y = deckY - 4; y < deckY; y++) c.set(pu + du, y, v, B.WOOD_DARK);
    }
  c.set(pu - 1, deckY + 1, c.fd + len - 1, B.POLE);
  c.set(pu + 1, deckY + 1, c.fd + len - 1, B.POLE);
  for (let i = 0; i < 4; i++) c.set(rng.int(0, c.fw - 1), 0, rng.int(r.v1 + 1, c.fd - 1), B.CRATE);
  return c.bake({ foot: [r.u0, r.v0, r.u1, r.v1], crane: false, residents: 0, jobs: 20, label: 'harbor', type: 'harbor', level: 1 });
}
