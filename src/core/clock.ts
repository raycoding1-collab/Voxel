import { SIM_DT } from '../config';

/**
 * Fixed-timestep driver. Real time × speed accumulates; the simulation is
 * stepped in exact SIM_DT increments, so outcomes never depend on frame rate.
 */
export class FixedClock {
  speed = 1;
  paused = false;
  private acc = 0;
  /** Cap per frame; beyond this, time is dropped (sim slows rather than freezing the tab). */
  maxStepsPerFrame = 48;
  lastSteps = 0;
  droppedTime = 0;

  advance(realDt: number, step: () => void): number {
    if (this.paused) { this.lastSteps = 0; return 0; }
    this.acc += Math.min(realDt, 0.25) * this.speed;
    let n = 0;
    while (this.acc >= SIM_DT) {
      if (n >= this.maxStepsPerFrame) {
        this.droppedTime += this.acc;
        this.acc = 0;
        break;
      }
      step();
      this.acc -= SIM_DT;
      n++;
    }
    this.lastSteps = n;
    return n;
  }

  /** Interpolation factor [0,1) between the previous and current sim tick. */
  get alpha(): number {
    return this.acc / SIM_DT;
  }
}
