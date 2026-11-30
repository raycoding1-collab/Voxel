import * as THREE from 'three';

interface Key {
  t: number;
  sun: number;
  sunI: number;
  sky: number;
  ground: number;
  hemiI: number;
  bgTop: number;
  bgBot: number;
  night: number;
  exposure: number;
}

// Time-of-day keyframes (0 = midnight, 0.25 sunrise, 0.5 noon, 0.75 sunset).
const KEYS: Key[] = [
  { t: 0.0, sun: 0x8fa6d8, sunI: 0.55, sky: 0x2a3866, ground: 0x10131f, hemiI: 0.55, bgTop: 0x060a1a, bgBot: 0x18203f, night: 1, exposure: 1.15 },
  { t: 0.18, sun: 0x8fa6d8, sunI: 0.45, sky: 0x2d3a6a, ground: 0x12141f, hemiI: 0.5, bgTop: 0x0b1130, bgBot: 0x3a3560, night: 1, exposure: 1.1 },
  { t: 0.225, sun: 0xff8a5a, sunI: 0.0, sky: 0x8a7fa8, ground: 0x2c2632, hemiI: 0.6, bgTop: 0x3d4f8a, bgBot: 0xe59a86, night: 0.75, exposure: 1.05 },
  { t: 0.255, sun: 0xff9a5e, sunI: 1.6, sky: 0xf0b9a6, ground: 0x4c3d3c, hemiI: 0.85, bgTop: 0x7b98c8, bgBot: 0xf6b48c, night: 0.35, exposure: 1.0 },
  { t: 0.31, sun: 0xffc994, sunI: 2.8, sky: 0xc9d9ea, ground: 0x6a5e4e, hemiI: 1.0, bgTop: 0x8ab3dc, bgBot: 0xf4d8b8, night: 0.0, exposure: 1.0 },
  { t: 0.42, sun: 0xfff2df, sunI: 3.3, sky: 0xcfe2f3, ground: 0x6d6a55, hemiI: 1.05, bgTop: 0x86bde6, bgBot: 0xe4edf0, night: 0, exposure: 1.0 },
  { t: 0.6, sun: 0xfff0d8, sunI: 3.2, sky: 0xcfe0f0, ground: 0x6d6852, hemiI: 1.0, bgTop: 0x86bce4, bgBot: 0xe8ecec, night: 0, exposure: 1.0 },
  { t: 0.69, sun: 0xffc27a, sunI: 2.7, sky: 0xe5d2bd, ground: 0x6e5a45, hemiI: 0.95, bgTop: 0x7fa6d2, bgBot: 0xf3cf9f, night: 0.0, exposure: 1.0 },
  { t: 0.745, sun: 0xff7444, sunI: 1.5, sky: 0xd99a8c, ground: 0x4d3634, hemiI: 0.8, bgTop: 0x4c5c9c, bgBot: 0xf0906c, night: 0.3, exposure: 1.02 },
  { t: 0.775, sun: 0xff6040, sunI: 0.0, sky: 0x7d6a96, ground: 0x2a2232, hemiI: 0.62, bgTop: 0x27306a, bgBot: 0x9a6a8e, night: 0.75, exposure: 1.06 },
  { t: 0.83, sun: 0x8fa6d8, sunI: 0.4, sky: 0x34406e, ground: 0x13151f, hemiI: 0.55, bgTop: 0x0c1230, bgBot: 0x2a2c56, night: 1, exposure: 1.12 },
  { t: 1.0, sun: 0x8fa6d8, sunI: 0.55, sky: 0x2a3866, ground: 0x10131f, hemiI: 0.55, bgTop: 0x060a1a, bgBot: 0x18203f, night: 1, exposure: 1.15 },
];

const tmpA = new THREE.Color();
const tmpB = new THREE.Color();

export interface DayNightState {
  sunDir: THREE.Vector3;
  isMoon: boolean;
  sunColor: THREE.Color;
  sunIntensity: number;
  sky: THREE.Color;
  ground: THREE.Color;
  hemiIntensity: number;
  bgTop: THREE.Color;
  bgBot: THREE.Color;
  night: number;
  windowLit: number;
  streetLights: number;
  exposure: number;
  sunElevation: number;
}

export function createDayNightState(): DayNightState {
  return {
    sunDir: new THREE.Vector3(0, 1, 0), isMoon: false, sunColor: new THREE.Color(), sunIntensity: 1,
    sky: new THREE.Color(), ground: new THREE.Color(), hemiIntensity: 1, bgTop: new THREE.Color(),
    bgBot: new THREE.Color(), night: 0, windowLit: 0, streetLights: 0, exposure: 1, sunElevation: 0,
  };
}

function lerpHex(out: THREE.Color, a: number, b: number, t: number) {
  tmpA.setHex(a);
  tmpB.setHex(b);
  out.copy(tmpA).lerp(tmpB, t);
}

/** Evaluate lighting for a time of day (0..1). Weather darkens (overcast 0..1). */
export function evalDayNight(tod: number, overcast: number, out: DayNightState): DayNightState {
  tod = ((tod % 1) + 1) % 1;
  let i = 0;
  while (i < KEYS.length - 2 && KEYS[i + 1].t <= tod) i++;
  const a = KEYS[i], b = KEYS[i + 1];
  const t = (tod - a.t) / (b.t - a.t);
  const s = t * t * (3 - 2 * t);
  lerpHex(out.sunColor, a.sun, b.sun, s);
  lerpHex(out.sky, a.sky, b.sky, s);
  lerpHex(out.ground, a.ground, b.ground, s);
  lerpHex(out.bgTop, a.bgTop, b.bgTop, s);
  lerpHex(out.bgBot, a.bgBot, b.bgBot, s);
  out.sunIntensity = a.sunI + (b.sunI - a.sunI) * s;
  out.hemiIntensity = a.hemiI + (b.hemiI - a.hemiI) * s;
  out.night = a.night + (b.night - a.night) * s;
  out.exposure = a.exposure + (b.exposure - a.exposure) * s;

  // Sun path: rises in the east (+x), sets in the west, tilted south (+z).
  const th = (tod - 0.25) * Math.PI * 2;
  const el = Math.sin(th);
  out.sunElevation = el;
  const isMoon = el < 0;
  out.isMoon = isMoon;
  const sx = Math.cos(th), sy = Math.max(Math.abs(el), 0.05);
  // moon follows the opposite arc
  out.sunDir.set(isMoon ? -sx * 0.7 : sx * 0.85, isMoon ? Math.max(-el, 0.05) * 0.9 + 0.2 : sy * 0.92 + 0.02, 0.5).normalize();

  // windows: switch on through dusk, thin out after midnight, off in daylight
  out.windowLit = piecewise(tod, [[0, 0.46], [0.2, 0.3], [0.285, 0], [0.7, 0], [0.82, 0.72], [1, 0.46]]);
  out.streetLights = Math.max(smooth(0.735, 0.775, tod), 1 - smooth(0.235, 0.265, tod));

  if (overcast > 0) {
    out.sunIntensity *= 1 - overcast * 0.75;
    out.hemiIntensity *= 1 - overcast * 0.15;
    const grey = tmpA.setRGB(0.55, 0.58, 0.62);
    out.sky.lerp(grey, overcast * 0.6);
    out.bgTop.lerp(tmpB.copy(grey).multiplyScalar(0.8 + 0.4 * (1 - out.night)), overcast * 0.7);
    out.bgBot.lerp(tmpB.copy(grey).multiplyScalar(0.9 + 0.4 * (1 - out.night)), overcast * 0.6);
    out.windowLit = Math.min(1, out.windowLit + overcast * 0.15);
  }
  return out;
}

function smooth(e0: number, e1: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

function piecewise(x: number, pts: number[][]): number {
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[i + 1];
    if (x >= x0 && x <= x1) return y0 + (y1 - y0) * ((x - x0) / (x1 - x0 || 1));
  }
  return pts[pts.length - 1][1];
}
