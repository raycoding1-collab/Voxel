export interface Config {
  seed: string;
  W: number;
  D: number;
  H: number;
  /** Dev: fast-forward this many sim seconds on load. */
  warp: number;
  debug: boolean;
  /** Dev: fixed time of day 0..1 (for screenshots). */
  tod: number | null;
  /** Dev: disable auto camera. */
  noDirector: boolean;
  /** Dev: after warping, keep in-flight blocks and pause (to inspect animations). */
  freeze: boolean;
  /** Dev: disable adaptive resolution (screenshots). */
  fixedRes: boolean;
  /** Phone/tablet profile: smaller world, lighter rendering, touch-first UI. */
  mobile: boolean;
}

export interface Quality {
  shadowMap: number;
  maxDpr: number;
  minResScale: number;
  msaa: number;
  bloomLevels: number;
  dofTaps: number;
  precip: number;
  lifeScale: number;
}

export function qualityFor(mobile: boolean): Quality {
  return mobile
    ? { shadowMap: 2048, maxDpr: 1.25, minResScale: 0.55, msaa: 4, bloomLevels: 5, dofTaps: 14, precip: 4000, lifeScale: 0.6 }
    : { shadowMap: 4096, maxDpr: 1.5, minResScale: 0.6, msaa: 4, bloomLevels: 6, dofTaps: 28, precip: 9000, lifeScale: 1 };
}

export function detectMobile(): boolean {
  if (typeof window === 'undefined') return false;
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const small = Math.min(window.screen?.width ?? 1e4, window.screen?.height ?? 1e4) < 820;
  return coarse && small || /iPhone|iPad|Android|Mobile/i.test(navigator.userAgent);
}

/** Seeds live in the URL hash (#meadow) so they survive hosts that drop query strings. */
export function seedFromHash(hash: string): string {
  return hash.replace(/^#/, '').replace(/[^a-zA-Z0-9-]/g, '').slice(0, 24);
}

export const SIM_HZ = 20;
export const SIM_DT = 1 / SIM_HZ;
/** Sim seconds per in-game day. */
export const DAY_LENGTH = 240;
export const DAYS_PER_YEAR = 8;
/** Day starts at dawn so the opening shot is sunrise. */
export const START_TIME_OF_DAY = 0.235;

export function readConfig(search: string, hash = ''): Config {
  const p = new URLSearchParams(search);
  const mobile = p.has('mobile') || (!p.has('desktop') && detectMobile());
  const num = (k: string, d: number, min: number, max: number) => {
    const v = Number(p.get(k));
    return Number.isFinite(v) && p.has(k) ? Math.min(max, Math.max(min, Math.round(v))) : d;
  };
  const size = num('size', mobile ? 192 : 256, 96, 512);
  const tod = p.has('tod') ? Number(p.get('tod')) : null;
  return {
    seed: seedFromHash(hash) || (p.get('seed') || '').replace(/[^a-zA-Z0-9-]/g, '').slice(0, 24),
    W: size,
    D: size,
    H: num('height', 64, 48, 128),
    warp: Math.max(0, Number(p.get('warp')) || 0),
    debug: p.has('debug'),
    tod: tod !== null && Number.isFinite(tod) ? tod : null,
    noDirector: p.has('nodirector'),
    freeze: p.has('freeze'),
    fixedRes: p.has('fixedres'),
    mobile,
  };
}
