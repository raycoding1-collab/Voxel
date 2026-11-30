import * as THREE from 'three';
import { B } from '../../world/blocks';
import { VoxelGrid, meshGrid } from '../models';
import { createPropMaterial } from '../propMaterial';
import { EnvUniforms } from '../shaderlib';
import { RoadNetwork } from '../../sim/roads';

function lampModel(): THREE.BufferGeometry {
  // 1/4-voxel resolution: pole 12 high, arm reaching toward the road (+x), lantern
  const g = new VoxelGrid(8, 14, 8);
  g.box(3, 0, 3, 4, 0, 4, B.METAL_DARK);
  g.box(3, 1, 3, 3, 12, 3, B.METAL_DARK);
  g.box(4, 12, 3, 6, 12, 3, B.METAL_DARK);
  g.box(6, 11, 3, 6, 11, 3, B.LAMP);
  g.box(5, 13, 3, 6, 13, 3, B.METAL_DARK);
  return meshGrid(g, 0.25, [3.5, 0, 3.5]);
}

export class LampRenderer {
  readonly mesh: THREE.InstancedMesh;
  private shown = 0;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private up = new THREE.Vector3(0, 1, 0);
  private animating = false;

  constructor(env: EnvUniforms, private roads: RoadNetwork, cap = 3000) {
    this.mesh = new THREE.InstancedMesh(lampModel(), createPropMaterial(env), cap);
    this.mesh.count = 0;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
  }

  update(time: number) {
    const lamps = this.roads.lamps;
    if (lamps.length === this.shown && !this.animating) return;
    const cap = this.mesh.instanceMatrix.count;
    let n = 0;
    this.animating = false;
    for (const l of lamps) {
      if (n >= cap) break;
      if (time < l.t) { this.animating = true; continue; }
      const u = Math.min(1, (time - l.t) / 0.5);
      if (u < 1) this.animating = true;
      const s = 1 - Math.pow(1 - u, 3);
      // arm points toward road centre: model arm is +x; dir index 0:+x 1:+z 2:-x 3:-z
      this.q.setFromAxisAngle(this.up, -l.dir * Math.PI / 2);
      const off = 0.32;
      const dx = [1, 0, -1, 0][l.dir], dz = [0, 1, 0, -1][l.dir];
      this.m.compose(new THREE.Vector3(l.x + 0.5 - dx * off, l.y, l.z + 0.5 - dz * off), this.q, new THREE.Vector3(1, s, 1));
      this.mesh.setMatrixAt(n++, this.m);
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.shown = lamps.length;
  }
}
