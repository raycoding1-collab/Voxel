/** City-level state: centre, radius, demographics. */
export class City {
  cx: number;
  cz: number;
  population = 0;
  jobs = 0;
  buildings = 0;
  /** Extra radius granted by population (set by the growth model). */
  private popRadius = 0;
  readonly maxRadius: number;

  constructor(cx: number, cz: number, W: number) {
    this.cx = cx;
    this.cz = cz;
    this.maxRadius = W * 0.62;
  }

  /** Current development radius (tiles). Grows with time and population. */
  radius(time: number): number {
    const base = 22 + 1.35 * Math.sqrt(Math.max(0, time));
    return Math.min(this.maxRadius, Math.max(base, 22 + this.popRadius));
  }

  setPopulationRadius(r: number) {
    this.popRadius = r;
  }

  dist(x: number, z: number) {
    return Math.hypot(x - this.cx, z - this.cz);
  }
}
