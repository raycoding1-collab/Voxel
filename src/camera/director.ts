import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Simulation } from '../sim/simulation';
import { SimEvent } from '../core/events';
import { Rng } from '../core/rng';

type ShotKind = 'opening' | 'site' | 'establish' | 'flyover' | 'street' | 'event';

interface Shot {
  kind: ShotKind;
  /** Where to look (may be refreshed for moving subjects). */
  target: THREE.Vector3;
  dist: number;
  pitch: number;
  yawSpeed: number;
  duration: number;
  started: number;
  siteId?: number;
  from?: THREE.Vector3;
  to?: THREE.Vector3;
}

/**
 * Cinematic auto-camera. Picks shots from what the simulation is doing
 * (construction, milestones, wide establishing views, street level at night)
 * and glides between them with damped springs. Any user input hands control
 * to OrbitControls; after a few idle seconds the director eases back in from
 * wherever the user left the camera.
 */
export class Director {
  enabled = true;
  manual = false;
  private lastInput = -1e9;
  private shot: Shot | null = null;
  private target = new THREE.Vector3();
  private dist = 60;
  private yaw = 0.8;
  private pitch = 0.5;
  private rng = new Rng('director', 'shots');
  private events: SimEvent[] = [];
  private recent: THREE.Vector3[] = [];
  private shotsSinceWide = 0;
  private realTime = 0;
  private transitionBoost = 0;
  idleResume = 6;
  private lift = 0;

  constructor(private sim: Simulation, private camera: THREE.PerspectiveCamera, private controls: OrbitControls) {
    sim.events.on((e) => {
      if (e.type === 'roadGrow' || e.type === 'layer') return;
      this.events.push(e);
      if (this.events.length > 64) this.events.shift();
    });
    const markInput = () => {
      this.lastInput = this.realTime;
      if (!this.manual) {
        this.manual = true;
        this.controls.enableDamping = true;
      }
    };
    controls.addEventListener('start', markInput);
    controls.addEventListener('end', () => { this.lastInput = this.realTime; });
    this.syncFromCamera();
  }

  /** Initialise spring state from the current camera so resuming never snaps. */
  private syncFromCamera() {
    const off = this.camera.position.clone().sub(this.controls.target);
    this.target.copy(this.controls.target);
    this.dist = off.length();
    this.yaw = Math.atan2(off.z, off.x);
    this.pitch = Math.asin(THREE.MathUtils.clamp(off.y / this.dist, -1, 1));
  }

  private groundY(x: number, z: number) {
    const W = this.sim.world;
    const tx = Math.max(0, Math.min(W.W - 1, Math.floor(x))), tz = Math.max(0, Math.min(W.D - 1, Math.floor(z)));
    return this.sim.tiles.ground[tx + W.W * tz];
  }

  private cityCenter(): THREE.Vector3 {
    const c = this.sim.city;
    return new THREE.Vector3(c.cx, this.sim.terrain.waterLevel + 3, c.cz);
  }

  private novelty(p: THREE.Vector3) {
    let pen = 0;
    for (const r of this.recent) pen += Math.max(0, 1 - r.distanceTo(p) / 40);
    return -pen;
  }

  private pickShot(): Shot {
    const sim = this.sim;
    const t = sim.time;
    const R = sim.city.radius(t);
    const now = this.realTime;
    // the opening: hold close on the founding while the first road and town hall rise
    if (t < 75) {
      const f = sim.terrain.founding;
      const site = sim.dev.construction.sites[0];
      const tgt = site ? new THREE.Vector3(site.focus.x, site.builtY, site.focus.z) : new THREE.Vector3(f.x, this.groundY(f.x, f.z) + 1, f.z);
      return { kind: 'opening', target: tgt, dist: t < 20 ? 26 : 38, pitch: 0.32, yawSpeed: 0.035, duration: 14, started: now, siteId: site?.id };
    }
    const cands: Array<{ score: number; shot: Shot }> = [];
    // milestones and bridges get priority
    for (const e of this.events) {
      if ((e.type === 'milestone' || e.type === 'bridge') && t - e.time < 40) {
        const p = new THREE.Vector3(e.x, e.y, e.z);
        cands.push({ score: 6 + this.novelty(p), shot: { kind: 'event', target: p, dist: 30 + e.size * 1.4, pitch: 0.38, yawSpeed: 0.05, duration: 13, started: now } });
      }
    }
    // construction sites: taller is more interesting
    for (const s of sim.dev.construction.sites) {
      if (s.phase === 'finishing') continue;
      const h = s.bp.topY - s.bp.baseY;
      const p = new THREE.Vector3(s.focus.x, s.builtY, s.focus.z);
      const score = 1.2 + Math.min(3, h / 12) + (s.old ? 0.6 : 0) + this.novelty(p) * 1.5 + this.rng.float();
      cands.push({ score, shot: { kind: 'site', target: p, dist: 22 + h * 1.15, pitch: 0.3 + this.rng.float() * 0.15, yawSpeed: (this.rng.chance(0.5) ? 1 : -1) * 0.045, duration: 12 + this.rng.float() * 6, started: now, siteId: s.id } });
    }
    // establishing shot of the whole diorama now and then
    const wide = this.cityCenter();
    cands.push({ score: 1.5 + this.shotsSinceWide * 0.7, shot: { kind: 'establish', target: wide, dist: Math.max(90, R * 2.3 + 30), pitch: 0.55 + this.rng.float() * 0.12, yawSpeed: 0.03, duration: 15, started: now } });
    // a slow flyover across town
    if (R > 45) {
      const a = this.rng.range(0, Math.PI * 2);
      const from = wide.clone().add(new THREE.Vector3(Math.cos(a) * R * 0.6, 4, Math.sin(a) * R * 0.6));
      const to = wide.clone().add(new THREE.Vector3(-Math.cos(a) * R * 0.6, 4, -Math.sin(a) * R * 0.6));
      cands.push({ score: 1.2 + this.rng.float(), shot: { kind: 'flyover', target: from.clone(), from, to, dist: 55, pitch: 0.42, yawSpeed: 0.0, duration: 16, started: now } });
    }
    // street level when it's dark (lights!) or busy
    const cars = sim.traffic.cars;
    if (cars.length > 6) {
      const c = cars[this.rng.int(0, cars.length - 1)];
      const night = sim.timeOfDay > 0.74 || sim.timeOfDay < 0.26;
      const p = new THREE.Vector3(c.x, c.y + 1, c.z);
      cands.push({ score: (night ? 2.2 : 0.8) + this.novelty(p) + this.rng.float(), shot: { kind: 'street', target: p, dist: 20, pitch: 0.24, yawSpeed: 0.06, duration: 11, started: now } });
    }
    cands.sort((a, b) => b.score - a.score);
    const pick = cands[0].shot;
    this.shotsSinceWide = pick.kind === 'establish' ? 0 : this.shotsSinceWide + 1;
    this.recent.push(pick.target.clone());
    if (this.recent.length > 5) this.recent.shift();
    return pick;
  }

  /** realDt: elapsed real seconds (may be large on slow frames); motion uses a clamped step. */
  update(realDt: number) {
    this.realTime += Math.min(realDt, 1);
    realDt = Math.min(realDt, 0.1);
    if (!this.enabled) { this.controls.update(); return; }
    if (this.manual) {
      this.controls.update();
      if (this.realTime - this.lastInput > this.idleResume) {
        this.manual = false;
        this.syncFromCamera();
        this.shot = null;
      }
      return;
    }
    const now = this.realTime;
    if (!this.shot || now - this.shot.started > this.shot.duration) {
      const prev = this.shot ? this.shot.target.clone() : null;
      this.shot = this.pickShot();
      if (prev) this.transitionBoost = Math.min(60, prev.distanceTo(this.shot.target) * 0.35);
    }
    const s = this.shot;
    // track moving subjects
    if ((s.kind === 'site' || s.kind === 'opening') && s.siteId !== undefined) {
      const site = this.sim.dev.construction.sites.find((x) => x.id === s.siteId);
      if (site) s.target.set(site.focus.x, Math.max(site.builtY - 2, site.bp.baseY), site.focus.z);
    }
    if (s.kind === 'opening' && this.sim.time >= 20 && s.dist < 38) s.dist = 38;
    if (s.kind === 'flyover' && s.from && s.to) {
      const u = Math.min(1, (now - s.started) / s.duration);
      const e = u * u * (3 - 2 * u);
      s.target.lerpVectors(s.from, s.to, e);
    }
    // springs
    const k = (tau: number) => 1 - Math.exp(-realDt / tau);
    this.target.lerp(s.target, k(s.kind === 'flyover' ? 1.2 : 2.2));
    this.transitionBoost *= 1 - k(3.0);
    this.dist += (s.dist + this.transitionBoost - this.dist) * k(2.6);
    this.pitch += (s.pitch - this.pitch) * k(3.0);
    this.yaw += s.yawSpeed * realDt;
    this.applyCamera();
  }

  private applyCamera() {
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const dist = this.dist * (this.camera.aspect < 1 ? 1.18 : 1);
    const pos = new THREE.Vector3(
      this.target.x + Math.cos(this.yaw) * cp * dist,
      this.target.y + sp * dist,
      this.target.z + Math.sin(this.yaw) * cp * dist,
    );
    // keep clear of terrain and buildings along the last part of the view ray
    const W = this.sim.world;
    let lift = 0;
    for (let i = 0; i <= 12; i++) {
      const u = i / 12 * 0.75;
      const x = pos.x + (this.target.x - pos.x) * u, z = pos.z + (this.target.z - pos.z) * u;
      // sample a small cone around the ray so buildings beside the line of sight count too
      const spread = 1 + Math.round(3 * (1 - u));
      let top = -1;
      for (let dz = -spread; dz <= spread; dz += spread) for (let dx = -spread; dx <= spread; dx += spread) {
        const tx = Math.floor(x + dx), tz = Math.floor(z + dz);
        if (tx < 0 || tz < 0 || tx >= W.W || tz >= W.D) continue;
        top = Math.max(top, W.top[tx + W.W * tz]);
      }
      if (top < 0) continue;
      const ry = pos.y + (this.target.y - pos.y) * u;
      if (top + 2.5 > ry) lift = Math.max(lift, (top + 2.5 - ry) / (1 - u));
    }
    this.lift += (lift - this.lift) * (lift > this.lift ? 0.2 : 0.04);
    pos.y += this.lift;
    this.camera.position.copy(pos);
    this.controls.target.copy(this.target);
    this.camera.lookAt(this.target);
  }
}
