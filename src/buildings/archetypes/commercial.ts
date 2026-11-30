import { Rng } from '../../core/rng';
import { B } from '../../world/blocks';
import { Canvas, Plot, Blueprint } from '../blueprint';
import { TOWER_SCHEMES, pickScheme } from '../schemes';
import { Rect, faceCells, ring, roofClutter } from '../helpers';

const clampi = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

/** Office tower: podium, curtain-wall shaft with setbacks, mechanical crown, rooftop details. */
export function tower(rng: Rng, plot: Plot, maxHeight: number): Blueprint {
  const c = new Canvas(plot);
  const s = pickScheme(rng, TOWER_SCHEMES);
  const pod: Rect = { u0: 0, v0: 0, u1: c.fw - 1, v1: Math.min(c.fd - 1, 17) };
  const podFloors = rng.int(1, 2);
  const podTop = podFloors * 3;
  // podium: stone with shopfront glass
  c.box(pod.u0, 0, pod.v0, pod.u1, podTop, pod.v1, s.podium);
  faceCells(pod, (face, t, _l, u, v) => {
    for (let y = 1; y <= podTop - 1; y++) {
      if (y % 3 === 0) continue;
      if (t % 4 !== 0) c.set(u, y, v, face === 0 && y <= 2 ? B.SHOP_WINDOW : B.WINDOW_DARK);
    }
  });
  const doorU = Math.floor((pod.u0 + pod.u1) / 2);
  c.set(doorU, 1, pod.v0, B.DOOR_GLASS); c.set(doorU, 2, pod.v0, B.DOOR_GLASS);
  c.set(doorU + 1, 1, pod.v0, B.DOOR_GLASS); c.set(doorU + 1, 2, pod.v0, B.DOOR_GLASS);
  ring(c, pod, podTop + 1, s.frame);
  c.box(pod.u0 + 1, podTop, pod.v0 + 1, pod.u1 - 1, podTop, pod.v1 - 1, B.ROOF_FLAT_LIGHT);

  // shaft
  const inset = c.fw >= 13 && c.fd >= 13 ? 2 : 1;
  let r: Rect = { u0: pod.u0 + inset, v0: pod.v0 + inset, u1: pod.u1 - inset, v1: pod.v1 - inset };
  const total = clampi(maxHeight - 12, podTop + 10, 54);
  const setbackAt = podTop + Math.floor((total - podTop) * rng.range(0.55, 0.75));
  const style = rng.int(0, 2); // 0 bands, 1 vertical fins, 2 grid
  let y = podTop + 1;
  let setDone = false;
  while (y <= total) {
    if (!setDone && y >= setbackAt && r.u1 - r.u0 >= 6 && r.v1 - r.v0 >= 6) {
      // setback terrace with a frame ring
      ring(c, r, y, s.frame);
      c.box(r.u0 + 1, y, r.v0 + 1, r.u1 - 1, y, r.v1 - 1, s.frame);
      r = { u0: r.u0 + 1, v0: r.v0 + 1, u1: r.u1 - 1, v1: r.v1 - 1 };
      roofClutterTerrace(c, rng, r, y + 1);
      y++;
      setDone = true;
      continue;
    }
    c.box(r.u0, y, r.v0, r.u1, y, r.v1, s.frame);
    const band = (y - podTop) % 3 === 0;
    faceCells(r, (_f, t, _l, u, v) => {
      if (style === 0) c.set(u, y, v, band ? s.frame : s.glass);
      else if (style === 1) c.set(u, y, v, t % 3 === 0 ? s.frame : s.glass);
      else c.set(u, y, v, band || t % 4 === 0 ? s.frame : s.glass);
    });
    // corners stay solid frame
    y++;
  }
  // crown: mechanical floor + parapet
  c.box(r.u0, y, r.v0, r.u1, y + 1, r.v1, s.crown);
  faceCells(r, (_f, t, _l, u, v) => { if (t % 2 === 0) c.set(u, y + 1, v, B.METAL_DARK); });
  ring(c, r, y + 2, s.crown);
  const roofY = y + 2;
  const inner: Rect = { u0: r.u0 + 1, v0: r.v0 + 1, u1: r.u1 - 1, v1: r.v1 - 1 };
  c.box(inner.u0, y + 1, inner.v0, inner.u1, y + 1, inner.v1, B.ROOF_FLAT);
  roofClutter(c, inner, roofY, rng, { tank: rng.chance(0.5), stair: true });
  // antenna / spire with beacon
  const cu = Math.floor((r.u0 + r.u1) / 2), cv = Math.floor((r.v0 + r.v1) / 2);
  const spire = s.crown === B.GOLD || rng.chance(0.35);
  const ah = Math.max(2, Math.min(spire ? rng.int(6, 10) : rng.int(3, 6), maxHeight - (roofY - 0) - 2));
  if (spire) c.box(cu, roofY, cv, cu, roofY + 1, cv, s.crown);
  for (let k = spire ? 2 : 0; k < ah; k++) c.set(cu, roofY + k, cv, B.ANTENNA);
  c.set(cu, roofY + ah, cv, B.BEACON);
  const floors = Math.floor((total - podTop) / 3);
  const area = (r.u1 - r.u0 + 1) * (r.v1 - r.v0 + 1);
  return c.bake({ foot: [pod.u0, pod.v0, pod.u1, pod.v1], crane: true, residents: Math.round(area * floors * 0.25), jobs: Math.round(area * floors * 0.8), label: 'tower', type: 'tower', level: 4 });
}

function roofClutterTerrace(c: Canvas, rng: Rng, r: Rect, y: number) {
  // planters on the setback terrace
  for (let u = r.u0 - 1; u <= r.u1 + 1; u += 3) {
    if (rng.chance(0.5)) c.set(u, y, r.v0 - 1, B.HEDGE);
    if (rng.chance(0.5)) c.set(u, y, r.v1 + 1, B.HEDGE);
  }
}
