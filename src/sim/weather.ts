import { hash3 } from '../core/rng';
import { hashString } from '../core/rng';

export type Sky = 'clear' | 'cloudy' | 'rain' | 'snow';

/** Deterministic per-day weather plan with smooth transitions. */
export class Weather {
  overcast = 0;
  rain = 0;
  snow = 0;
  snowCover = 0;
  wet = 0;
  wind = 0.3;
  today: Sky = 'clear';
  private seedHash: number;

  constructor(seed: string) {
    this.seedHash = hashString(seed + '|weather');
  }

  plan(day: number, season: number): { sky: Sky; start: number; end: number } {
    if (day === 0) return { sky: 'clear', start: 0, end: 0 };
    const r = hash3(day, 1, 0, this.seedHash) / 4294967296;
    const r2 = hash3(day, 2, 0, this.seedHash) / 4294967296;
    const winter = season >= 3;
    let sky: Sky = 'clear';
    if (winter) sky = r < 0.55 ? 'snow' : r < 0.8 ? 'cloudy' : 'clear';
    else sky = r < 0.16 ? 'rain' : r < 0.36 ? 'cloudy' : 'clear';
    const start = 0.15 + r2 * 0.45;
    const end = Math.min(0.98, start + 0.22 + r2 * 0.3);
    return { sky, start, end };
  }

  update(dayFloat: number, season: number, dt: number) {
    const day = Math.floor(dayFloat);
    const f = dayFloat - day;
    const p = this.plan(day, season);
    this.today = p.sky;
    // ramp in/out over ~3% of a day
    const ramp = Math.min(1, Math.max(0, Math.min((f - p.start) / 0.03, (p.end - f) / 0.03)));
    const on = f >= p.start && f <= p.end ? ramp : 0;
    const tOver = p.sky === 'clear' ? 0 : p.sky === 'cloudy' ? 0.55 * on : 0.85 * on;
    const tRain = p.sky === 'rain' ? on : 0;
    const tSnow = p.sky === 'snow' ? on : 0;
    const k = 1 - Math.exp(-dt / 6);
    this.overcast += (tOver - this.overcast) * k;
    this.rain += (tRain - this.rain) * k;
    this.snow += (tSnow - this.snow) * k;
    this.wind = 0.25 + this.overcast * 0.6;
    if (this.snow > 0.25) this.snowCover = Math.min(1, this.snowCover + dt * 0.012 * this.snow);
    else this.snowCover = Math.max(0, this.snowCover - dt * (season >= 3 ? 0.0015 : 0.012));
    if (this.rain > 0.2) this.wet = Math.min(1, this.wet + dt * 0.06 * this.rain);
    else this.wet = Math.max(0, this.wet - dt * 0.006);
  }
}
