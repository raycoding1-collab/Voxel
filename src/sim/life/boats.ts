import { Rng } from '../../core/rng';
import { TileMap, Use } from '../tiles';

export interface Boat {
  type: number; // 0 motorboat, 1 sailboat, 2 barge
  color: number;
  x: number; z: number; h: number; v: number;
  px: number; pz: number; ph: number;
  moored: boolean;
  turn: number;
  phase: number;
}

/** Boats wandering open water (away from banks, bridges and piers); a few moored at harbours. */
export class Boats {
  boats: Boat[] = [];
  private rng: Rng;
  private nav: Uint8Array;
  private navCount = 0;

  constructor(private tiles: TileMap, seed: string) {
    this.rng = new Rng(seed, 'boats');
    this.nav = new Uint8Array(tiles.W * tiles.D);
    this.refreshNav();
  }

  refreshNav() {
    const T = this.tiles;
    let n = 0;
    for (let i = 0; i < T.W * T.D; i++) {
      const ok = T.water[i] && T.terrain.shore[i] >= 2 && T.use[i] === Use.WATER;
      this.nav[i] = ok ? 1 : 0;
      if (ok) n++;
    }
    this.navCount = n;
  }

  private navAt(x: number, z: number) {
    const T = this.tiles;
    const tx = Math.floor(x), tz = Math.floor(z);
    if (!T.inside(tx, tz, 2)) return false;
    return this.nav[T.i(tx, tz)] === 1;
  }

  update(now: number, dt: number, harbours: number) {
    if ((Math.floor(now) % 20) === 0 && Math.floor(now - dt) % 20 !== 0) this.refreshNav();
    const want = Math.min(10, Math.floor(this.navCount / 900) + harbours * 2);
    if (this.boats.length < want && this.rng.chance(0.02)) this.spawn();
    for (const b of this.boats) {
      b.px = b.x; b.pz = b.z; b.ph = b.h;
      b.phase += dt;
      if (b.moored) continue;
      const look = 3.2;
      const ax = b.x + Math.cos(b.h) * look, az = b.z + Math.sin(b.h) * look;
      if (!this.navAt(ax, az)) {
        if (b.turn === 0) b.turn = this.rng.chance(0.5) ? 1 : -1;
        b.h += b.turn * dt * 1.4;
        b.v = Math.max(0.3, b.v - dt * 1.5);
      } else {
        b.turn = 0;
        b.h += (this.rng.float() - 0.5) * dt * 0.3;
        b.v = Math.min(b.type === 2 ? 0.8 : 1.4, b.v + dt * 0.5);
      }
      const nx = b.x + Math.cos(b.h) * b.v * dt, nz = b.z + Math.sin(b.h) * b.v * dt;
      if (this.navAt(nx, nz)) { b.x = nx; b.z = nz; }
      else b.h += Math.PI * dt;
    }
  }

  private spawn() {
    const T = this.tiles;
    for (let k = 0; k < 40; k++) {
      const x = this.rng.int(2, T.W - 3), z = this.rng.int(2, T.D - 3);
      if (!this.nav[T.i(x, z)]) continue;
      const type = this.rng.weighted([0, 1, 2], [5, 3, 1]);
      this.boats.push({
        type, color: this.rng.pick([0xc95b47, 0x5d7fa3, 0x4e9c96, 0xe9c04d, 0x3a3d42]),
        x: x + 0.5, z: z + 0.5, h: this.rng.range(0, Math.PI * 2), v: 0.5, px: x + 0.5, pz: z + 0.5, ph: 0, moored: false, turn: 0, phase: this.rng.float() * 6,
      });
      return;
    }
  }
}
