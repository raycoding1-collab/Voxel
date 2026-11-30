import * as THREE from 'three';
import { Simulation } from '../../sim/simulation';
import { Rng } from '../../core/rng';

/**
 * A loose flock wheeling over town by day (gulls near the water).
 * Purely decorative: positions are a function of time, no state.
 */
export class Birds {
  readonly mesh: THREE.InstancedMesh;
  private n: number;
  private seeds: Float32Array;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private p = new THREE.Vector3();
  private s = new THREE.Vector3();

  constructor(private sim: Simulation, n = 18) {
    this.n = n;
    // a tiny "V": two wings as one flattened, folded box pair
    const wingL = new THREE.BoxGeometry(0.55, 0.05, 0.18);
    wingL.translate(-0.27, 0, 0);
    wingL.rotateZ(0.25);
    const wingR = new THREE.BoxGeometry(0.55, 0.05, 0.18);
    wingR.translate(0.27, 0, 0);
    wingR.rotateZ(-0.25);
    const body = new THREE.BoxGeometry(0.12, 0.1, 0.4);
    const geo = mergeGeos([wingL, wingR, body]);
    this.mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: 0xf2efe8, roughness: 0.8 }), n);
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    const rng = new Rng(sim.seed, 'birds');
    this.seeds = new Float32Array(n * 4);
    for (let i = 0; i < n * 4; i++) this.seeds[i] = rng.float();
  }

  update(time: number, night: number, precip: number) {
    const vis = Math.max(0, 1 - night * 1.6) * (1 - Math.min(1, precip * 1.5));
    this.mesh.visible = vis > 0.02;
    if (!this.mesh.visible) return;
    const c = this.sim.city;
    const R = Math.max(26, Math.min(70, c.radius(this.sim.time) * 0.6));
    const baseY = this.sim.terrain.waterLevel + 34;
    for (let i = 0; i < this.n; i++) {
      const a = this.seeds[i * 4], b = this.seeds[i * 4 + 1], cc = this.seeds[i * 4 + 2], d = this.seeds[i * 4 + 3];
      const speed = 0.045 + a * 0.02;
      const ang = time * speed + b * 0.9;
      const r = R * (0.75 + cc * 0.35) + Math.sin(time * 0.13 + d * 6) * 6;
      const x = c.cx + Math.cos(ang) * r + Math.sin(time * 0.31 + a * 9) * 3;
      const z = c.cz + Math.sin(ang) * r * 0.8 + Math.cos(time * 0.27 + b * 9) * 3;
      const y = baseY + d * 10 + Math.sin(time * 0.5 + cc * 6) * 2.5;
      // heading = tangent of the orbit
      const hx = -Math.sin(ang), hz = Math.cos(ang) * 0.8;
      const yaw = Math.atan2(hx, hz);
      const flap = Math.sin(time * (7 + a * 3) + d * 20);
      this.e.set(0, yaw, flap * 0.25 - 0.3);
      this.q.setFromEuler(this.e);
      this.s.set(1.4 * vis, (1 + flap * 0.6) * vis, 1.4 * vis);
      this.m.compose(this.p.set(x, y, z), this.q, this.s);
      this.mesh.setMatrixAt(i, this.m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

function mergeGeos(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const pos: number[] = [], nrm: number[] = [], idx: number[] = [];
  let off = 0;
  for (const g of list) {
    const p = g.getAttribute('position'), n = g.getAttribute('normal');
    for (let i = 0; i < p.count; i++) { pos.push(p.getX(i), p.getY(i), p.getZ(i)); nrm.push(n.getX(i), n.getY(i), n.getZ(i)); }
    const ix = g.getIndex()!;
    for (let i = 0; i < ix.count; i++) idx.push(ix.getX(i) + off);
    off += p.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  out.setIndex(idx);
  return out;
}
