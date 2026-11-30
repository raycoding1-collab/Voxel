import * as THREE from 'three';
import { Rng } from '../../core/rng';
import { B } from '../../world/blocks';
import { VoxelGrid, meshGrid } from '../models';
import { createPropMaterial } from '../propMaterial';
import { EnvUniforms } from '../shaderlib';
import { TreeSystem } from '../../sim/life/trees';
import { TREE_TYPES } from '../../gen/terrain';
import { C } from '../../world/palette';

export const TREE_VARIANTS = 3;
const SUB = 0.5; // model voxel size in world units

function leaf(rng: Rng, yFrac: number): number {
  const r = rng.float() + yFrac * 0.5;
  return r > 1.0 ? B.LEAF_A : r > 0.55 ? B.LEAF_B : B.LEAF_C;
}

function blob(g: VoxelGrid, rng: Rng, cx: number, cy: number, cz: number, rx: number, ry: number, rz: number, y0: number, y1: number) {
  for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++)
    for (let z = Math.floor(cz - rz); z <= Math.ceil(cz + rz); z++)
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const dx = (x + 0.5 - cx) / rx, dy = (y + 0.5 - cy) / ry, dz = (z + 0.5 - cz) / rz;
        const d = dx * dx + dy * dy + dz * dz;
        if (d < 1 - rng.float() * 0.12) g.set(x, y, z, leaf(rng, (y - y0) / Math.max(1, y1 - y0)));
      }
}

function buildTree(type: number, variant: number): THREE.BufferGeometry {
  const rng = new Rng('tree', `${type}-${variant}`);
  const g = new VoxelGrid(14, 24, 14);
  const cx = 7, cz = 7;
  if (type === TREE_TYPES.ROUND) {
    const th = rng.int(4, 6);
    g.box(6, 0, 6, 7, th + 2, 7, B.TRUNK);
    const r = rng.range(4.2, 5.4);
    const cy = th + r * 0.85;
    blob(g, rng, cx, cy, cz, r, r * 0.85, r, th, cy + r);
    blob(g, rng, cx + rng.range(-2, 2), cy + rng.range(0.5, 2), cz + rng.range(-2, 2), r * 0.6, r * 0.55, r * 0.6, th, cy + r);
    if (rng.chance(0.6)) blob(g, rng, cx + rng.range(-2.5, 2.5), cy - 1, cz + rng.range(-2.5, 2.5), r * 0.55, r * 0.5, r * 0.55, th, cy + r);
  } else if (type === TREE_TYPES.CONIFER) {
    const th = rng.int(2, 3);
    g.box(6, 0, 6, 7, th + 3, 7, B.TRUNK);
    const tiers = rng.int(3, 4);
    let y = th;
    let r = rng.range(4.6, 5.4);
    for (let t = 0; t < tiers; t++) {
      const hgt = t === tiers - 1 ? 6 : 4;
      for (let yy = 0; yy < hgt; yy++) {
        const rr = t === tiers - 1 ? r * (1 - yy / hgt) + 0.4 : r * (1 - yy / (hgt + 1.2));
        for (let z = 0; z < 14; z++)
          for (let x = 0; x < 14; x++) {
            const d = Math.hypot(x + 0.5 - cx, z + 0.5 - cz);
            if (d < rr - rng.float() * 0.4) g.set(x, y + yy, z, rng.chance(0.25) ? B.LEAF_A : rng.chance(0.5) ? B.LEAF_B : B.LEAF_C);
          }
      }
      y += 3;
      r *= 0.78;
    }
  } else if (type === TREE_TYPES.POPLAR) {
    g.box(6, 0, 6, 7, 5, 7, B.TRUNK);
    const r = rng.range(2.5, 3.1);
    blob(g, rng, cx, 3 + 8.5, cz, r, 8.5, r, 3, 20);
  } else if (type === TREE_TYPES.BUSH) {
    const r = rng.range(2.6, 3.4);
    blob(g, rng, cx, r * 0.7, cz, r, r * 0.75, r * rng.range(0.85, 1.1), 0, r * 1.5);
  } else {
    // birch: slim pale trunk, airy canopy
    const th = rng.int(6, 8);
    g.box(7, 0, 7, 7, th + 4, 7, B.BIRCH_BARK);
    for (let k = 0; k < 4; k++) {
      blob(g, rng, cx + rng.range(-1.8, 1.8), th + 2 + k * 1.6, cz + rng.range(-1.8, 1.8), rng.range(2.0, 2.8), rng.range(1.8, 2.4), rng.range(2.0, 2.8), th, th + 10);
    }
  }
  // remove floating leaves under y=1 for non-bushes
  return meshGrid(g, SUB);
}

const SUMMER: Record<number, number[]> = {
  [TREE_TYPES.ROUND]: [C.foliage, C.foliageDark, C.foliageLight],
  [TREE_TYPES.CONIFER]: [C.conifer, 0x46744a, 0x3a6140],
  [TREE_TYPES.POPLAR]: [C.foliageLight, C.foliage, 0x86b058],
  [TREE_TYPES.BUSH]: [C.foliageDark, C.foliage, 0x5a8a42],
  [TREE_TYPES.BIRCH]: [0x8fb85a, 0x9fc062, C.foliageLight],
};
const AUTUMN = [C.autumnOrange, C.autumnRed, C.autumnYellow, 0xc77a3a, 0xb8902f];

/** One InstancedMesh per (type, variant); matrices refreshed only while something animates. */
export class TreeRenderer {
  readonly group = new THREE.Group();
  private meshes: THREE.InstancedMesh[][] = [];
  private tints: THREE.InstancedBufferAttribute[][] = [];
  private lastVersion = -1;
  private animating = true;
  private lastSeason = -1;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private s = new THREE.Vector3();
  private p = new THREE.Vector3();
  private up = new THREE.Vector3(0, 1, 0);
  private col = new THREE.Color();
  private col2 = new THREE.Color();

  constructor(env: EnvUniforms, private trees: TreeSystem, capacityPer = 1400) {
    const mat = createPropMaterial(env, { sway: true, tint: true });
    for (let t = 0; t < 5; t++) {
      this.meshes.push([]);
      this.tints.push([]);
      for (let v = 0; v < TREE_VARIANTS; v++) {
        const geo = buildTree(t, v);
        const tint = new THREE.InstancedBufferAttribute(new Float32Array(capacityPer * 3), 3);
        geo.setAttribute('aTint', tint);
        const mesh = new THREE.InstancedMesh(geo, mat, capacityPer);
        mesh.count = 0;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        this.meshes[t].push(mesh);
        this.tints[t].push(tint);
        this.group.add(mesh);
      }
    }
  }

  /** season: 0 spring, 1 summer, 2 autumn, 3 winter (fractional ok) */
  update(time: number, season: number) {
    const seasonKey = Math.round(season * 8);
    if (!this.animating && this.trees.version === this.lastVersion && seasonKey === this.lastSeason) return;
    this.lastVersion = this.trees.version;
    this.lastSeason = seasonKey;
    const T = this.trees;
    const counts = this.meshes.map((row) => row.map(() => 0));
    let anyAnim = false;
    // autumn factor: peaks mid-autumn, partially into winter
    const autumn = Math.max(0, 1 - Math.abs(season - 2.35) / 0.9);
    const spring = Math.max(0, 1 - Math.abs(season - 0.3) / 0.6);
    for (let i = 0; i < T.count; i++) {
      if (!T.alive[i]) continue;
      const sc = T.displayScale(i, time);
      if (T.isAnimating(i, time)) anyAnim = true;
      if (sc <= 0.001) continue;
      const t = T.type[i], v = T.variant[i] % TREE_VARIANTS;
      const mesh = this.meshes[t][v];
      const k = counts[t][v];
      if (k >= mesh.instanceMatrix.count) continue;
      const rot = T.tintSeed[i] * Math.PI * 2;
      this.q.setFromAxisAngle(this.up, Math.round(rot / (Math.PI / 2)) * (Math.PI / 2));
      this.s.setScalar(sc);
      this.p.set(T.x[i], T.y[i], T.z[i]);
      this.m.compose(this.p, this.q, this.s);
      mesh.setMatrixAt(k, this.m);
      const pal = SUMMER[t];
      this.col.setHex(pal[Math.floor(T.tintSeed[i] * 997) % pal.length]);
      if (t !== TREE_TYPES.CONIFER && autumn > 0) {
        this.col2.setHex(AUTUMN[Math.floor(T.tintSeed[i] * 7919) % AUTUMN.length]);
        this.col.lerp(this.col2, autumn * (0.6 + 0.4 * ((T.tintSeed[i] * 31) % 1)));
      }
      if (t === TREE_TYPES.ROUND && spring > 0 && (T.tintSeed[i] * 13) % 1 < 0.18) {
        this.col2.setHex(C.blossom);
        this.col.lerp(this.col2, spring * 0.85);
      }
      this.tints[t][v].setXYZ(k, this.col.r, this.col.g, this.col.b);
      counts[t][v] = k + 1;
    }
    for (let t = 0; t < this.meshes.length; t++)
      for (let v = 0; v < this.meshes[t].length; v++) {
        const mesh = this.meshes[t][v];
        mesh.count = counts[t][v];
        mesh.instanceMatrix.needsUpdate = true;
        this.tints[t][v].needsUpdate = true;
      }
    this.animating = anyAnim;
  }
}
