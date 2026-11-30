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
}

export const SIM_HZ = 20;
export const SIM_DT = 1 / SIM_HZ;
/** Sim seconds per in-game day. */
export const DAY_LENGTH = 240;
export const DAYS_PER_YEAR = 8;
/** Day starts at dawn so the opening shot is sunrise. */
export const START_TIME_OF_DAY = 0.235;

export function readConfig(search: string): Config {
  const p = new URLSearchParams(search);
  const num = (k: string, d: number, min: number, max: number) => {
    const v = Number(p.get(k));
    return Number.isFinite(v) && p.has(k) ? Math.min(max, Math.max(min, Math.round(v))) : d;
  };
  const size = num('size', 256, 96, 512);
  const tod = p.has('tod') ? Number(p.get('tod')) : null;
  return {
    seed: (p.get('seed') || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24),
    W: size,
    D: size,
    H: num('height', 64, 48, 128),
    warp: Math.max(0, Number(p.get('warp')) || 0),
    debug: p.has('debug'),
    tod: tod !== null && Number.isFinite(tod) ? tod : null,
    noDirector: p.has('nodirector'),
    freeze: p.has('freeze'),
    fixedRes: p.has('fixedres'),
  };
}
