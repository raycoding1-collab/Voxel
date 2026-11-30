import * as THREE from 'three';
import { Construction, Site } from '../../sim/construction';
import { C } from '../../world/palette';

/** A per-frame batch of coloured unit boxes (centred), optionally rotated about Y. */
class BoxBatch {
  readonly mesh: THREE.InstancedMesh;
  private n = 0;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private p = new THREE.Vector3();
  private s = new THREE.Vector3();
  private c = new THREE.Color();
  private up = new THREE.Vector3(0, 1, 0);
  constructor(material: THREE.Material, cap: number, shadows = true) {
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), material, cap);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
    this.mesh.castShadow = shadows;
    this.mesh.receiveShadow = shadows;
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
  }
  begin() { this.n = 0; }
  add(x: number, y: number, z: number, sx: number, sy: number, sz: number, color: number | THREE.Color, rotY = 0, scale = 1) {
    if (this.n >= this.mesh.instanceMatrix.count) return;
    this.q.setFromAxisAngle(this.up, rotY);
    this.p.set(x, y, z);
    this.s.set(sx, sy, sz);
    this.m.compose(this.p, this.q, this.s);
    this.mesh.setMatrixAt(this.n, this.m);
    if (typeof color === 'number') this.c.setHex(color); else this.c.copy(color);
    if (scale !== 1) this.c.multiplyScalar(scale);
    this.mesh.setColorAt(this.n, this.c);
    this.n++;
  }
  addMatrix(m: THREE.Matrix4, color: number) {
    if (this.n >= this.mesh.instanceMatrix.count) return;
    this.mesh.setMatrixAt(this.n, m);
    this.mesh.setColorAt(this.n, this.c.setHex(color));
    this.n++;
  }
  end() {
    this.mesh.count = this.n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}

interface SiteVis { scaf: number; mast: number; angle: number; trolley: number }

const POLE = C.scaffoldMetal;
const PLANK = C.scaffold;
const YELLOW = C.craneYellow;
const RED = C.craneRed;

/** Scaffolding + tower cranes for active construction sites. */
export class SiteRenderer {
  readonly group = new THREE.Group();
  private solid: BoxBatch;
  private lights: BoxBatch;
  private vis = new Map<number, SiteVis>();
  private lastTime = 0;
  night = 0;

  constructor(private construction: Construction) {
    this.solid = new BoxBatch(new THREE.MeshStandardMaterial({ roughness: 0.65, metalness: 0.1 }), 12000);
    this.lights = new BoxBatch(new THREE.MeshBasicMaterial({ toneMapped: false }), 256, false);
    this.group.add(this.solid.mesh, this.lights.mesh);
  }

  update(time: number) {
    const dt = Math.max(0, Math.min(0.25, time - this.lastTime));
    this.lastTime = time;
    this.solid.begin();
    this.lights.begin();
    const seen = new Set<number>();
    for (const s of this.construction.sites) {
      seen.add(s.id);
      let v = this.vis.get(s.id);
      if (!v) {
        v = { scaf: s.bp.baseY - 1, mast: s.crane ? s.crane.baseY + 2 : 0, angle: 0, trolley: 4 };
        if (s.crane) v.angle = Math.atan2(s.focus.z - s.crane.z, s.focus.x - s.crane.x);
        this.vis.set(s.id, v);
      }
      this.drawSite(s, v, time, dt);
    }
    for (const id of [...this.vis.keys()]) if (!seen.has(id)) this.vis.delete(id);
    this.solid.end();
    this.lights.end();
  }

  private drawSite(s: Site, v: SiteVis, time: number, dt: number) {
    const bp = s.bp;
    const k = 1 - Math.exp(-dt * 3);
    // scaffold height target
    let target = bp.baseY - 1;
    if (s.phase === 'building') target = s.builtY + 2;
    else if (s.phase === 'finishing') {
      const u = Math.min(1, (time - s.phaseStart) / Math.max(0.1, s.doneAt - s.phaseStart));
      target = bp.topY + 1 - (bp.topY + 2 - bp.baseY) * u * u;
      v.scaf = target;
    } else if (s.phase === 'foundation') target = bp.baseY + 1;
    if (s.phase !== 'finishing') v.scaf += (target - v.scaf) * k;
    if (s.scaffold && v.scaf > bp.baseY) this.drawScaffold(s, v.scaf);

    if (s.crane) {
      const c = s.crane;
      let mastTarget = c.height;
      if (s.phase === 'finishing') {
        const u = Math.min(1, (time - s.phaseStart) / Math.max(0.1, s.doneAt - s.phaseStart));
        mastTarget = c.baseY + (c.height - c.baseY) * (1 - u);
        v.mast = mastTarget;
      } else if (s.phase === 'demolish' || s.phase === 'clearing') {
        mastTarget = c.baseY + 3;
      }
      v.mast += (mastTarget - v.mast) * (1 - Math.exp(-dt * 1.5));
      const want = Math.atan2(s.focus.z - c.z, s.focus.x - c.x);
      let da = want - v.angle;
      while (da > Math.PI) da -= Math.PI * 2;
      while (da < -Math.PI) da += Math.PI * 2;
      v.angle += da * (1 - Math.exp(-dt * 1.2));
      const dist = Math.hypot(s.focus.x - c.x, s.focus.z - c.z);
      v.trolley += (Math.max(2.5, Math.min(c.jib - 0.8, dist)) - v.trolley) * (1 - Math.exp(-dt * 1.5));
      if (v.mast > c.baseY + 1.5) this.drawCrane(s, v);
    }
  }

  private drawScaffold(s: Site, top: number) {
    const f = s.bp.foot;
    const b = this.solid;
    const y0 = s.bp.baseY;
    const h = top - y0;
    if (h <= 0.05) return;
    const x0 = f.x0 - 0.85, x1 = f.x1 + 1.85, z0 = f.z0 - 0.85, z1 = f.z1 + 1.85;
    const xi0 = f.x0 - 0.05, xi1 = f.x1 + 1.05, zi0 = f.z0 - 0.05, zi1 = f.z1 + 1.05;
    // poles (outer and inner lines) every 2 voxels
    const poles = (ax: number, az: number) => b.add(ax, y0 + h / 2, az, 0.1, h, 0.1, POLE);
    for (let x = x0; x <= x1 + 0.01; x += Math.max(1.5, (x1 - x0) / Math.ceil((x1 - x0) / 2.2))) {
      poles(x, z0); poles(x, z1);
    }
    for (let z = z0; z <= z1 + 0.01; z += Math.max(1.5, (z1 - z0) / Math.ceil((z1 - z0) / 2.2))) {
      poles(x0, z); poles(x1, z);
    }
    // ledgers every 1.5 voxels, plank decks every 3
    for (let y = y0 + 1; y <= top; y += 1.5) {
      const w = x1 - x0, d = z1 - z0;
      b.add((x0 + x1) / 2, y, z0, w, 0.07, 0.07, POLE);
      b.add((x0 + x1) / 2, y, z1, w, 0.07, 0.07, POLE);
      b.add(x0, y, (z0 + z1) / 2, 0.07, 0.07, d, POLE);
      b.add(x1, y, (z0 + z1) / 2, 0.07, 0.07, d, POLE);
    }
    for (let y = y0 + 1.95; y <= top; y += 3) {
      const w = x1 - x0;
      b.add((x0 + x1) / 2, y, (z0 + zi0) / 2, w, 0.08, zi0 - z0, PLANK);
      b.add((x0 + x1) / 2, y, (z1 + zi1) / 2, w, 0.08, z1 - zi1, PLANK);
      b.add((x0 + xi0) / 2, y, (z0 + z1) / 2, xi0 - x0, 0.08, z1 - z0, PLANK);
      b.add((x1 + xi1) / 2, y, (z0 + z1) / 2, x1 - xi1, 0.08, z1 - z0, PLANK);
    }
    // diagonal braces on the long sides give it a real scaffold silhouette
    const braceH = Math.min(h, 3);
    for (let y = y0; y + braceH <= top + 0.01; y += 3) {
      const len = Math.hypot(2.2, braceH);
      const ang = Math.atan2(braceH, 2.2);
      for (const zz of [z0, z1]) {
        for (let x = x0; x + 2.2 <= x1; x += 4.4) {
          this.tmpM.makeRotationZ(ang).scale(this.tmpV.set(len, 0.06, 0.06)).setPosition(x + 1.1, y + braceH / 2, zz);
          this.solid.addMatrix(this.tmpM, POLE);
        }
      }
    }
  }

  private tmpM = new THREE.Matrix4();
  private tmpV = new THREE.Vector3();

  private drawCrane(s: Site, v: { mast: number; angle: number; trolley: number }) {
    const c = s.crane!;
    const b = this.solid;
    const top = v.mast;
    const y0 = c.baseY;
    const h = top - y0;
    // base slab
    b.add(c.x, y0 + 0.15, c.z, 2.2, 0.3, 2.2, 0x8f8b84);
    // lattice mast: 4 corner chords + rings
    const r = 0.42;
    for (const [dx, dz] of [[-r, -r], [r, -r], [-r, r], [r, r]]) b.add(c.x + dx, y0 + h / 2, c.z + dz, 0.12, h, 0.12, YELLOW);
    for (let y = y0 + 1; y < top; y += 1.2) {
      b.add(c.x, y, c.z - r, 0.84, 0.08, 0.08, YELLOW);
      b.add(c.x, y, c.z + r, 0.84, 0.08, 0.08, YELLOW);
      b.add(c.x - r, y, c.z, 0.08, 0.08, 0.84, YELLOW);
      b.add(c.x + r, y, c.z, 0.08, 0.08, 0.84, YELLOW);
    }
    // slewing unit, cab, jib, counter-jib — rotated about the mast
    const a = v.angle;
    const ca = Math.cos(a), sa = Math.sin(a);
    const at = (d: number): [number, number] => [c.x + ca * d, c.z + sa * d];
    const rot = -a;
    b.add(c.x, top + 0.25, c.z, 1.1, 0.5, 1.1, 0x5f656b, rot);
    const [cx, cz] = at(0.6);
    b.add(cx, top + 0.95, cz, 0.8, 0.8, 0.9, 0xe9e5dd, rot);
    // apex
    b.add(c.x, top + 1.9, c.z, 0.3, 2.8, 0.3, YELLOW, rot);
    // jib (triangular lattice suggested by 2 chords)
    const J = c.jib;
    const [jx, jz] = at(J / 2 + 0.4);
    b.add(jx, top + 0.6, jz, J, 0.12, 0.12, YELLOW, rot);
    const [jx2, jz2] = at(J / 2 + 0.4);
    b.add(jx2, top + 1.05, jz2, J, 0.1, 0.1, YELLOW, rot);
    for (let d = 1; d < J; d += 1.1) {
      const [px, pz] = at(d + 0.4);
      b.add(px, top + 0.82, pz, 0.08, 0.45, 0.08, YELLOW, rot);
    }
    // counter-jib + counterweight
    const [kx, kz] = at(-2.2);
    b.add(kx, top + 0.6, kz, 4, 0.14, 0.4, YELLOW, rot);
    const [wx, wz] = at(-3.6);
    b.add(wx, top + 0.3, wz, 1.0, 0.9, 1.0, 0x8f8b84, rot);
    // tie bars from apex to jib tip and tail (approximated as thin rotated beams)
    const [tx, tz] = at(J * 0.55);
    b.add(tx, top + 2.2, tz, J * 1.08, 0.05, 0.05, 0x5f656b, rot);
    // trolley + hook
    const [hx, hz] = at(v.trolley);
    b.add(hx, top + 0.45, hz, 0.5, 0.25, 0.5, RED, rot);
    const hookY = Math.max(s.focus.y + 3.5, y0 + 1.5);
    const cable = Math.max(0.1, top + 0.4 - hookY);
    b.add(hx, hookY + cable / 2, hz, 0.04, cable, 0.04, 0x2b2c30);
    b.add(hx, hookY - 0.15, hz, 0.35, 0.3, 0.35, RED);
    // load: a little pallet of the layer's block colour swinging on the hook
    b.add(hx, hookY - 0.55, hz, 0.7, 0.35, 0.7, 0xb98c56);
    // warning lights
    const lit = 0.5 + this.night * 5;
    const [ex, ez] = at(J + 0.4);
    this.lights.add(c.x, top + 3.35, c.z, 0.18, 0.18, 0.18, RED, 0, lit);
    this.lights.add(ex, top + 0.75, ez, 0.16, 0.16, 0.16, RED, 0, lit);
  }
}
