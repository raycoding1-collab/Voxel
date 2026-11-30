import { Rng } from '../../core/rng';
import { B } from '../../world/blocks';
import { Canvas, Plot, Blueprint } from '../blueprint';
import { HOUSE_SCHEMES, APARTMENT_SCHEMES, pickScheme, Scheme } from '../schemes';
import { Rect, faceCells, FACE_OUT, gableRoof, hipRoof, ring, roofClutter } from '../helpers';
import { TREE_TYPES } from '../../gen/terrain';

const clampi = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

/** Front garden: path to the door, fence or hedge along the street, flower beds. */
function frontGarden(c: Canvas, rng: Rng, doorU: number, houseV0: number, s: Scheme, u0 = 0, u1 = c.fw - 1) {
  for (let v = 0; v < houseV0; v++) c.setGround(doorU, v, B.STONE_PATH);
  const style = rng.int(0, 3);
  for (let u = u0; u <= u1; u++) {
    if (Math.abs(u - doorU) <= 0) continue;
    if (style === 0) c.set(u, 0, 0, B.FENCE_WHITE);
    else if (style === 1) c.set(u, 0, 0, B.HEDGE);
    else if (style === 2) c.set(u, 0, 0, B.FENCE_WOOD);
  }
  if (houseV0 >= 2) {
    const fl = rng.pick([B.FLOWER_RED, B.FLOWER_YELLOW, B.FLOWER_PINK]);
    for (const du of [-2, -1, 1, 2]) {
      const u = doorU + du;
      if (u >= u0 && u <= u1 && rng.chance(0.8)) c.setGround(u, houseV0 - 1, fl);
    }
  }
  void s;
}

export function house(rng: Rng, plot: Plot): Blueprint {
  const c = new Canvas(plot);
  const s = pickScheme(rng, HOUSE_SCHEMES);
  const hw = clampi(rng.int(5, 8), 5, c.fw - 2);
  const hd = clampi(rng.int(5, 7), 5, c.fd - 4);
  const u0 = clampi(Math.floor((c.fw - hw) / 2) + rng.int(-1, 1), 1, c.fw - hw - 1);
  const v0 = clampi(rng.int(2, 3), 2, Math.max(2, c.fd - hd - 2));
  const r: Rect = { u0, v0, u1: u0 + hw - 1, v1: v0 + hd - 1 };
  const storeys = rng.chance(0.45) ? 2 : 1;
  const top = storeys * 3;
  c.box(r.u0, 0, r.v0, r.u1, 0, r.v1, s.base);
  c.box(r.u0, 1, r.v0, r.u1, top, r.v1, s.wall);
  const corners = rng.chance(0.4);
  if (corners) for (const [u, v] of [[r.u0, r.v0], [r.u1, r.v0], [r.u0, r.v1], [r.u1, r.v1]]) c.box(u, 1, v, u, top, v, s.trim);
  const doorU = Math.floor((r.u0 + r.u1) / 2) + (hw % 2 === 0 ? rng.int(0, 1) - 0 : 0);
  // windows
  for (let st = 0; st < storeys; st++) {
    const y = st * 3 + 2;
    faceCells(r, (face, t, len, u, v) => {
      if (face === 0 && st === 0 && Math.abs(u - doorU) <= 0) return;
      const mid = (len - 1) / 2;
      const off = Math.abs(t - mid);
      const win = face === 0 || face === 2 ? Math.round(off) % 2 === (len % 2 === 0 ? 1 : 0) || len <= 5 && off >= 1 : Math.abs(t - mid) < 0.6 || (len >= 7 && Math.abs(Math.abs(t - mid) - 2) < 0.6);
      if (win && t > 0 && t < len - 1) c.set(u, y, v, s.window);
    });
  }
  c.set(doorU, 1, r.v0, s.door);
  c.set(doorU, 2, r.v0, s.door);
  // small porch canopy
  if (rng.chance(0.6)) for (let du = -1; du <= 1; du++) c.set(doorU + du, 3, r.v0 - 1, s.roof);
  // roof
  const alongU = hw >= hd ? true : false;
  const hip = Math.abs(hw - hd) <= 1 && rng.chance(0.5);
  const ridge = hip ? hipRoof(c, r, top + 1, s.roof, s.wall) : gableRoof(c, r, top + 1, s.roof, s.wall, alongU);
  // chimney
  if (rng.chance(0.85)) {
    const cu = alongU ? (rng.chance(0.5) ? r.u0 + 1 : r.u1 - 1) : clampi(Math.floor((r.u0 + r.u1) / 2) + rng.int(-1, 1), r.u0 + 1, r.u1 - 1);
    const cv = alongU ? clampi(Math.floor((r.v0 + r.v1) / 2) + rng.int(-1, 1), r.v0 + 1, r.v1 - 1) : (rng.chance(0.5) ? r.v0 + 1 : r.v1 - 1);
    const chTop = Math.min(ridge, top + 1 + Math.max(1, ridge - top - 1));
    for (let y = top + 1; y <= chTop; y++) c.set(cu, y, cv, B.CHIMNEY);
    c.emitters.push({ u: cu, y: chTop + 1, v: cv, kind: 0 });
  }
  frontGarden(c, rng, doorU, r.v0, s);
  // back garden: trees, maybe a shed
  const backV = r.v1 + 1;
  if (c.fd - backV >= 3) {
    const n = rng.int(1, 2);
    for (let i = 0; i < n; i++) c.plant(rng.int(1, c.fw - 2), rng.int(backV + 1, c.fd - 1), rng.pick([TREE_TYPES.ROUND, TREE_TYPES.BIRCH, TREE_TYPES.POPLAR, TREE_TYPES.BUSH]));
    if (rng.chance(0.3) && c.fw >= 8) {
      const su = rng.chance(0.5) ? 1 : c.fw - 3;
      const sv = c.fd - 2;
      c.box(su, 0, sv, su + 1, 1, sv, B.WOOD);
      c.box(su, 2, sv, su + 1, 2, sv, s.roof);
    }
  } else if (rng.chance(0.5)) {
    c.plant(rng.chance(0.5) ? 0 : c.fw - 1, rng.int(0, c.fd - 1), TREE_TYPES.BUSH);
  }
  return c.bake({ foot: [r.u0, r.v0, r.u1, r.v1], crane: false, residents: storeys * 5 + rng.int(2, 6), jobs: 0, label: 'house', type: 'house', level: 1 });
}

export function rowhouses(rng: Rng, plot: Plot): Blueprint {
  const c = new Canvas(plot);
  const roof = rng.pick([B.ROOF_SLATE, B.ROOF_TERRACOTTA, B.ROOF_SLATE_LIGHT, B.ROOF_TERRACOTTA_DARK]);
  const v0 = 1;
  const hd = clampi(rng.int(6, 8), 5, c.fd - 3);
  const storeys = rng.int(2, 3);
  const top = storeys * 3;
  const unitW = rng.int(4, 5);
  const n = Math.max(1, Math.floor((c.fw - 1) / unitW));
  const startU = Math.floor((c.fw - n * unitW) / 2);
  const r: Rect = { u0: startU, v0, u1: startU + n * unitW - 1, v1: v0 + hd - 1 };
  let prev = -1;
  for (let i = 0; i < n; i++) {
    let si = rng.int(0, HOUSE_SCHEMES.length - 1);
    if (si === prev) si = (si + 3) % HOUSE_SCHEMES.length;
    prev = si;
    const s = HOUSE_SCHEMES[si];
    const ua = startU + i * unitW, ub = ua + unitW - 1;
    c.box(ua, 0, r.v0, ub, 0, r.v1, s.base);
    c.box(ua, 1, r.v0, ub, top, r.v1, s.wall);
    // cornice
    for (let u = ua; u <= ub; u++) c.set(u, top, r.v0, s.trim);
    const door = rng.chance(0.5) ? ua + 1 : ub - 1;
    c.set(door, 1, r.v0, s.door);
    c.set(door, 2, r.v0, s.door);
    c.setGround(door, 0, B.STONE_PATH);
    for (let st = 0; st < storeys; st++) {
      const y = st * 3 + 2;
      for (let u = ua; u <= ub; u++) {
        if (u === ua) continue;
        if (st === 0 && u === door) continue;
        if ((u - ua) % 2 === 1 || unitW === 4 && u === ub - (door === ub - 1 ? 2 : 0)) c.set(u, y, r.v0, s.window);
        if ((u - ua) % 2 === 1) c.set(u, y, r.v1, s.window);
      }
    }
    // chimney on party wall
    if (rng.chance(0.6)) c.emitters.push({ u: ua, y: top + Math.floor(hd / 2) + 2, v: r.v0 + Math.floor(hd / 2), kind: 0 });
  }
  const ridge = gableRoof(c, r, top + 1, roof, B.WALL_CREAM, true);
  for (const e of c.emitters) {
    for (let y = top + 1; y <= ridge; y++) c.set(e.u, y, e.v, B.CHIMNEY);
    e.y = ridge + 1;
  }
  if (c.fd - r.v1 >= 3) for (let i = 0; i < n; i++) if (rng.chance(0.6)) c.plant(startU + i * unitW + 2, rng.int(r.v1 + 2, c.fd - 1), rng.pick([TREE_TYPES.ROUND, TREE_TYPES.BUSH, TREE_TYPES.BIRCH]));
  return c.bake({ foot: [r.u0, r.v0, r.u1, r.v1], crane: false, residents: n * storeys * 5, jobs: 0, label: 'rowhouses', type: 'rowhouse', level: 2 });
}

/** 2–3 storey mixed-use: shop below, flats above, flat roof with parapet. */
export function shophouse(rng: Rng, plot: Plot): Blueprint {
  const c = new Canvas(plot);
  const s = pickScheme(rng, APARTMENT_SCHEMES);
  const r: Rect = { u0: 1, v0: 0, u1: c.fw - 2, v1: clampi(rng.int(7, 10), 6, c.fd - 2) };
  const storeys = rng.int(2, 3);
  const top = storeys * 3;
  c.box(r.u0, 0, r.v0, r.u1, top, r.v1, s.wall);
  shopFront(c, rng, r, s);
  for (let st = 1; st < storeys; st++) {
    const y = st * 3 + 2;
    faceCells(r, (face, t, _len, u, v) => {
      if (face === 0 && t % 2 === 1) c.set(u, y, v, s.window);
      else if (face !== 0 && t % 3 === 1) c.set(u, y, v, s.window);
    });
    if (rng.chance(0.5)) for (let u = r.u0; u <= r.u1; u++) c.set(u, st * 3, r.v0, s.trim);
  }
  ring(c, r, top + 1, s.trim);
  c.box(r.u0 + 1, top, r.v0 + 1, r.u1 - 1, top, r.v1 - 1, s.roof);
  roofClutter(c, { u0: r.u0 + 1, v0: r.v0 + 1, u1: r.u1 - 1, v1: r.v1 - 1 }, top + 1, rng, { stair: false, tank: rng.chance(0.3) });
  return c.bake({ foot: [r.u0, r.v0, r.u1, r.v1], crane: false, residents: (storeys - 1) * 10, jobs: 12, label: 'shops', type: 'shophouse', level: 2 });
}

function shopFront(c: Canvas, rng: Rng, r: Rect, s: Scheme) {
  const awning = s.accent;
  const doorU = rng.int(r.u0 + 1, r.u1 - 1);
  for (let u = r.u0 + 1; u <= r.u1 - 1; u++) {
    if (u === doorU) { c.set(u, 1, r.v0, B.DOOR_GLASS); c.set(u, 2, r.v0, B.DOOR_GLASS); continue; }
    c.set(u, 1, r.v0, B.SHOP_WINDOW);
    c.set(u, 2, r.v0, B.SHOP_WINDOW);
  }
  for (let u = r.u0; u <= r.u1; u++) c.set(u, 0, r.v0, s.base);
  if (r.v0 >= 0) for (let u = r.u0 + 1; u <= r.u1 - 1; u++) c.set(u, 3, r.v0 - 1, awning);
}

/** Mid-rise apartment block with balconies; ground-floor shops on busy streets. */
export function apartment(rng: Rng, plot: Plot, maxStoreys: number): Blueprint {
  const c = new Canvas(plot);
  const s = pickScheme(rng, APARTMENT_SCHEMES);
  const v0 = plot.ring === 'core' || plot.roadCls === 0 ? 0 : 1;
  const r: Rect = { u0: 1, v0, u1: c.fw - 2, v1: clampi(c.fd - 2, v0 + 6, v0 + 13) };
  const storeys = clampi(maxStoreys + rng.int(-2, 0), 3, 8);
  const top = storeys * 3;
  c.box(r.u0, 0, r.v0, r.u1, top, r.v1, s.wall);
  const shops = plot.ring === 'core' || plot.roadCls === 0 || rng.chance(0.3);
  if (shops) shopFront(c, rng, r, s);
  else {
    const doorU = Math.floor((r.u0 + r.u1) / 2);
    c.set(doorU, 1, r.v0, s.door); c.set(doorU, 2, r.v0, s.door);
    faceCells(r, (face, t, _l, u, v) => { if (!(face === 0 && u === doorU) && t % 2 === 1) c.set(u, 2, v, s.window); });
    for (let u = r.u0; u <= r.u1; u++) c.set(u, 0, r.v0, s.base);
  }
  const pairs = rng.chance(0.5);
  const balconies = rng.chance(0.75);
  const bands = rng.chance(0.6);
  for (let st = 1; st < storeys; st++) {
    const y = st * 3;
    if (bands) ring(c, r, y, s.trim);
    faceCells(r, (face, t, len, u, v) => {
      const isWin = pairs ? t % 3 !== 0 : t % 2 === 1;
      if (!isWin) return;
      const balc = balconies && (face === 0 || face === 2) && (pairs ? t % 3 === 1 : t % 4 === 1);
      c.set(u, y + 1, v, s.window);
      c.set(u, y + 2, v, s.window);
      if (balc && t > 1 && t < len - 2 && st >= 1) {
        const [ou, ov] = FACE_OUT[face];
        // balconies span the window and its neighbour so railings join up
        for (const du of [0, face === 0 ? 1 : -1]) {
          if (c.has(u + du + ou, y, v + ov)) continue;
          c.set(u + du + ou, y, v + ov, s.trim);
          c.set(u + du + ou, y + 1, v + ov, c.railing(true));
        }
      }
    });
  }
  // corner pilasters
  for (const [u, v] of [[r.u0, r.v0], [r.u1, r.v0], [r.u0, r.v1], [r.u1, r.v1]]) c.box(u, 1, v, u, top, v, s.trim);
  const w = r.u1 - r.u0 + 1, d = r.v1 - r.v0 + 1;
  const roofStyle = storeys <= 5 && Math.max(w, d) <= 13 && rng.chance(0.45) ? 'pitched' : rng.chance(0.22) ? 'garden' : 'flat';
  if (roofStyle === 'pitched') {
    for (let u = r.u0; u <= r.u1; u++) { c.set(u, top, r.v0, s.trim); c.set(u, top, r.v1, s.trim); }
    const roof = rng.pick([B.ROOF_TERRACOTTA, B.ROOF_TERRACOTTA_DARK, B.ROOF_SLATE, B.ROOF_SLATE_LIGHT, B.ROOF_COPPER]);
    if (Math.abs(w - d) <= 2 && rng.chance(0.5)) hipRoof(c, r, top + 1, roof, s.wall, 1);
    else gableRoof(c, r, top + 1, roof, s.wall, w >= d, 1);
  } else {
    ring(c, r, top + 1, s.trim);
    c.box(r.u0 + 1, top, r.v0 + 1, r.u1 - 1, top, r.v1 - 1, s.roof);
    const inner = { u0: r.u0 + 1, v0: r.v0 + 1, u1: r.u1 - 1, v1: r.v1 - 1 };
    if (roofStyle === 'garden') {
      for (let v = inner.v0; v <= inner.v1; v++) for (let u = inner.u0; u <= inner.u1; u++) {
        if ((u + v) % 5 === 0 || u === inner.u0 || u === inner.u1) c.set(u, top + 1, v, rng.chance(0.25) ? B.FLOWER_YELLOW : B.HEDGE);
      }
      roofClutter(c, inner, top + 1, rng, { stair: true });
    } else roofClutter(c, inner, top + 1, rng, { tank: rng.chance(0.6), solar: rng.chance(0.25), antenna: rng.chance(0.3) });
  }
  const area = w * d;
  return c.bake({ foot: [r.u0, r.v0, r.u1, r.v1], crane: storeys >= 5, residents: Math.round(area * storeys * 0.35), jobs: shops ? 30 : 0, label: 'apartments', type: 'apartment', level: 3 });
}
