import * as THREE from 'three';
import { B } from '../../world/blocks';
import { VoxelGrid, meshGrid } from '../models';
import { createPropMaterial } from '../propMaterial';
import { EnvUniforms } from '../shaderlib';
import { Traffic, CAR_TYPES } from '../../sim/life/traffic';
import { Pedestrians } from '../../sim/life/pedestrians';
import { Boats } from '../../sim/life/boats';

const S = 0.2; // vehicle voxel size

function carModel(type: number): THREE.BufferGeometry {
  // x forward, y up, z across (4 wide = 0.8)
  const lens = [11, 9, 12, 20, 16];
  const L = lens[type];
  const g = new VoxelGrid(L, 7, 4);
  const wheel = (x: number) => { g.set(x, 0, 0, B.TIRE); g.set(x + 1, 0, 0, B.TIRE); g.set(x, 0, 3, B.TIRE); g.set(x + 1, 0, 3, B.TIRE); };
  if (type <= 1) {
    g.box(0, 1, 0, L - 1, 2, 3, B.PAINT);
    wheel(1); wheel(L - 3);
    const c0 = type === 0 ? 3 : 2, c1 = type === 0 ? 7 : 6;
    g.box(c0, 3, 0, c1, 3, 3, B.CAR_GLASS);
    g.box(c0, 4, 0, c1, 4, 3, B.PAINT_SHADE);
    g.box(c0, 3, 1, c1, 3, 2, B.CAR_GLASS);
    g.set(c0, 3, 0, B.PAINT); g.set(c0, 3, 3, B.PAINT);
  } else if (type === 2) {
    g.box(0, 1, 0, L - 1, 4, 3, B.PAINT);
    g.box(L - 3, 3, 0, L - 2, 4, 3, B.CAR_GLASS);
    g.box(2, 3, 0, L - 4, 3, 0, B.CAR_GLASS);
    g.box(2, 3, 3, L - 4, 3, 3, B.CAR_GLASS);
    g.box(0, 5, 0, L - 2, 5, 3, B.PAINT_SHADE);
    wheel(1); wheel(L - 3);
  } else if (type === 3) {
    g.box(0, 1, 0, L - 1, 5, 3, B.PAINT);
    for (let x = 1; x < L - 1; x += 2) { g.set(x, 4, 0, B.CAR_GLASS); g.set(x, 4, 3, B.CAR_GLASS); g.set(x, 3, 0, B.CAR_GLASS); g.set(x, 3, 3, B.CAR_GLASS); }
    g.box(L - 1, 3, 0, L - 1, 4, 3, B.CAR_GLASS);
    g.box(0, 6, 0, L - 1, 6, 3, B.HULL_WHITE);
    wheel(2); wheel(L - 4);
  } else {
    g.box(L - 4, 1, 0, L - 1, 4, 3, B.PAINT);
    g.box(L - 2, 3, 0, L - 1, 3, 3, B.CAR_GLASS);
    g.box(0, 1, 0, L - 5, 5, 3, B.HULL_WHITE);
    g.box(0, 1, 0, L - 5, 1, 3, B.METAL_DARK);
    wheel(1); wheel(5); wheel(L - 3);
  }
  const hy = type === 3 ? 2 : 2;
  g.set(L - 1, hy, 0, B.HEADLIGHT); g.set(L - 1, hy, 3, B.HEADLIGHT);
  g.set(0, hy, 0, B.TAILLIGHT); g.set(0, hy, 3, B.TAILLIGHT);
  return meshGrid(g, S);
}

function pedModel(variant: number): THREE.BufferGeometry {
  const skins = [B.SKIN_1, B.SKIN_2, B.SKIN_3, B.SKIN_4];
  const hairs = [B.HAIR_DARK, B.HAIR_BLOND, B.HAIR_GREY, B.HAIR_DARK];
  const pants = [B.PANTS_BLUE, B.PANTS_DARK, B.PANTS_KHAKI];
  const g = new VoxelGrid(2, 7, 2);
  const skin = skins[variant % 4], hair = hairs[(variant >> 1) % 4], pant = pants[variant % 3];
  g.box(0, 0, 0, 1, 1, 1, pant);
  g.box(0, 2, 0, 1, 3, 1, B.PAINT);
  g.box(0, 4, 0, 1, 4, 1, skin);
  g.box(0, 5, 0, 1, 5, 1, hair);
  if (variant % 3 === 1) g.set(0, 4, 0, hair); // long hair at the back
  return meshGrid(g, 0.18);
}

function boatModel(type: number): THREE.BufferGeometry {
  if (type === 0) {
    const g = new VoxelGrid(10, 4, 4);
    g.box(1, 0, 0, 8, 0, 3, B.HULL_WHITE);
    g.box(0, 1, 0, 9, 1, 3, B.HULL_WHITE);
    g.box(9, 1, 1, 9, 1, 2, B.PAINT);
    g.box(1, 1, 0, 8, 1, 0, B.PAINT); g.box(1, 1, 3, 8, 1, 3, B.PAINT);
    g.box(3, 2, 1, 5, 2, 2, B.CAR_GLASS);
    g.box(3, 3, 1, 5, 3, 2, B.HULL_WHITE);
    return meshGrid(g, 0.25);
  }
  if (type === 1) {
    const g = new VoxelGrid(10, 16, 4);
    g.box(1, 0, 1, 8, 0, 2, B.PAINT);
    g.box(0, 1, 0, 9, 1, 3, B.HULL_WHITE);
    for (let y = 2; y < 15; y++) g.set(4, y, 1, B.WOOD_DARK);
    for (let y = 3; y < 14; y++) for (let x = 5; x < 5 + Math.floor((14 - y) * 0.4) + 1; x++) g.set(x, y, 1, B.SAIL);
    return meshGrid(g, 0.25);
  }
  const g = new VoxelGrid(16, 4, 5);
  g.box(0, 0, 0, 15, 1, 4, B.PAINT);
  g.box(0, 1, 0, 15, 1, 0, B.METAL_DARK); g.box(0, 1, 4, 15, 1, 4, B.METAL_DARK);
  g.box(12, 2, 1, 14, 3, 3, B.HULL_WHITE);
  g.box(2, 2, 1, 4, 2, 3, B.CRATE); g.box(6, 2, 1, 8, 3, 3, B.CRATE);
  return meshGrid(g, 0.25);
}

class Fleet {
  readonly meshes: THREE.InstancedMesh[] = [];
  readonly tints: THREE.InstancedBufferAttribute[] = [];
  readonly lights: THREE.InstancedBufferAttribute[] = [];
  counts: number[] = [];
  constructor(geos: THREE.BufferGeometry[], mat: THREE.Material, cap: number, lights: boolean) {
    for (const geo of geos) {
      const tint = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
      tint.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('aTint', tint);
      const light = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1);
      if (lights) geo.setAttribute('aLight', light);
      const mesh = new THREE.InstancedMesh(geo, mat, cap);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.count = 0;
      this.meshes.push(mesh);
      this.tints.push(tint);
      this.lights.push(light);
      this.counts.push(0);
    }
  }
  begin() { this.counts.fill(0); }
  end() {
    this.meshes.forEach((m, i) => {
      m.count = this.counts[i];
      m.instanceMatrix.needsUpdate = true;
      this.tints[i].needsUpdate = true;
      this.lights[i].needsUpdate = true;
    });
  }
}

const tmpM = new THREE.Matrix4();
const tmpQ = new THREE.Quaternion();
const tmpP = new THREE.Vector3();
const tmpS = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const col = new THREE.Color();

function lerpAngle(a: number, b: number, t: number) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

export class LifeRenderer {
  readonly group = new THREE.Group();
  private cars: Fleet;
  private peds: Fleet;
  private boats: Fleet;
  /** Headlight positions for light pools: x, y, z, heading. */
  headlights: Float32Array = new Float32Array(0);
  headlightCount = 0;

  constructor(env: EnvUniforms, private traffic: Traffic, private people: Pedestrians, private fleet: Boats) {
    const mat = createPropMaterial(env, { tint: true, lights: true });
    this.cars = new Fleet(Array.from({ length: CAR_TYPES }, (_, i) => carModel(i)), mat, 300, true);
    this.peds = new Fleet(Array.from({ length: 6 }, (_, i) => pedModel(i)), mat, 260, true);
    this.boats = new Fleet([0, 1, 2].map(boatModel), mat, 16, true);
    for (const f of [this.cars, this.peds, this.boats]) for (const m of f.meshes) this.group.add(m);
    this.headlights = new Float32Array(300 * 4);
  }

  update(alpha: number, time: number, night: number, waterY: number) {
    const lightOn = night > 0.35 ? 1 : 0;
    // cars
    const cf = this.cars;
    cf.begin();
    this.headlightCount = 0;
    for (const c of this.traffic.cars) {
      const t = c.type;
      const k = cf.counts[t]++;
      if (k >= cf.meshes[t].instanceMatrix.count) continue;
      const x = c.px + (c.x - c.px) * alpha, y = c.py + (c.y - c.py) * alpha, z = c.pz + (c.z - c.pz) * alpha;
      const h = lerpAngle(c.ph, c.h, alpha);
      const pop = Math.min(1, (time - c.born) / 0.5);
      tmpQ.setFromAxisAngle(UP, -h);
      tmpM.compose(tmpP.set(x, y, z), tmpQ, tmpS.setScalar(pop));
      cf.meshes[t].setMatrixAt(k, tmpM);
      col.setHex(c.color);
      cf.tints[t].setXYZ(k, col.r, col.g, col.b);
      cf.lights[t].setX(k, lightOn);
      if (lightOn && this.headlightCount < 300) {
        const o = this.headlightCount * 4;
        this.headlights[o] = x; this.headlights[o + 1] = y; this.headlights[o + 2] = z; this.headlights[o + 3] = h;
        this.headlightCount++;
      }
    }
    cf.end();
    // pedestrians
    const pf = this.peds;
    pf.begin();
    for (const p of this.people.peds) {
      const v = p.variant;
      const k = pf.counts[v]++;
      if (k >= pf.meshes[v].instanceMatrix.count) continue;
      const x = p.px + (p.x - p.px) * alpha, y = p.py + (p.y - p.py) * alpha, z = p.pz + (p.z - p.pz) * alpha;
      const h = lerpAngle(p.ph, p.h, alpha);
      const bob = p.pause > 0 ? 0 : Math.abs(Math.sin(p.phase)) * 0.07;
      const pop = Math.min(1, (time - p.born) / 0.4);
      tmpQ.setFromAxisAngle(UP, -h);
      tmpM.compose(tmpP.set(x, y + bob, z), tmpQ, tmpS.setScalar(pop));
      pf.meshes[v].setMatrixAt(k, tmpM);
      col.setHex(p.shirt);
      pf.tints[v].setXYZ(k, col.r, col.g, col.b);
    }
    pf.end();
    // boats
    const bf = this.boats;
    bf.begin();
    for (const b of this.fleet.boats) {
      const k = bf.counts[b.type]++;
      if (k >= bf.meshes[b.type].instanceMatrix.count) continue;
      const x = b.px + (b.x - b.px) * alpha, z = b.pz + (b.z - b.pz) * alpha;
      const h = lerpAngle(b.ph, b.h, alpha);
      const bob = Math.sin(time * 1.7 + b.phase) * 0.05;
      const roll = Math.sin(time * 1.3 + b.phase * 2) * 0.05;
      tmpQ.setFromEuler(new THREE.Euler(roll, -h, 0, 'YXZ'));
      tmpM.compose(tmpP.set(x, waterY - 0.32 + bob, z), tmpQ, tmpS.setScalar(1));
      bf.meshes[b.type].setMatrixAt(k, tmpM);
      col.setHex(b.color);
      bf.tints[b.type].setXYZ(k, col.r, col.g, col.b);
      bf.lights[b.type].setX(k, lightOn);
    }
    bf.end();
  }
}
