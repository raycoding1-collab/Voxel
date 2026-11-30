import * as THREE from 'three';
import { Placer } from '../../sim/placer';
import { World, CHUNK, Commit } from '../../world/world';
import { BLOCKS, BLOCK_RGB, BLOCK_MAT, BLOCK_AUX, Shape } from '../../world/blocks';
import { createVoxelMaterial } from '../voxelMaterial';
import { EnvUniforms } from '../shaderlib';
import { ChunkRenderer } from '../chunks';

/**
 * Draws in-flight blocks (drop-in with ease + bounce), demolition debris, and
 * "held" blocks that already landed but whose chunk mesh hasn't caught up yet.
 * Uses the same voxel shader (pattern computed at the target cell) so a block
 * looks identical in the air and once merged into the chunk mesh.
 */
export class FallingRenderer {
  readonly mesh: THREE.InstancedMesh;
  private cap: number;
  private color: THREE.InstancedBufferAttribute;
  private data: THREE.InstancedBufferAttribute;
  private cell: THREE.InstancedBufferAttribute;
  private held: Array<Commit & { ci: number }> = [];
  private m = new THREE.Matrix4();

  constructor(env: EnvUniforms, private placer: Placer, private world: World, private chunks: ChunkRenderer, cap = 24000) {
    this.cap = cap;
    const geo = new THREE.BoxGeometry(1, 1, 1);
    geo.translate(0.5, 0.5, 0.5);
    this.color = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
    this.data = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    this.cell = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
    for (const a of [this.color, this.data, this.cell]) a.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aColor', this.color);
    geo.setAttribute('aData', this.data);
    geo.setAttribute('iCell', this.cell);
    this.mesh = new THREE.InstancedMesh(geo, createVoxelMaterial(env, { instanced: true }), cap);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
  }

  private write(n: number, b: number, cx: number, cy: number, cz: number, px: number, py: number, pz: number, sx: number, sy: number, sz: number, ao = 3) {
    // shape-aware footprint
    const def = BLOCKS[b];
    let bx0 = 0, by0 = 0, bz0 = 0, bx1 = 1, by1 = 1, bz1 = 1;
    if (def.shape === Shape.POST) { bx0 = 0.42; bz0 = 0.42; bx1 = 0.58; bz1 = 0.58; }
    else if (def.shape === Shape.PANEL) { bz0 = 0.44; bz1 = 0.56; by1 = 0.75; }
    else if (def.shape === Shape.BOX && def.box) [bx0, by0, bz0, bx1, by1, bz1] = def.box;
    const wx = (bx1 - bx0) * sx, wy = (by1 - by0) * sy, wz = (bz1 - bz0) * sz;
    // scale around bottom centre of the cell footprint
    const ox = px + 0.5 + (bx0 - 0.5) * sx, oy = py + by0 * sy, oz = pz + 0.5 + (bz0 - 0.5) * sz;
    const e = this.m.elements;
    e[0] = wx; e[1] = 0; e[2] = 0; e[3] = 0;
    e[4] = 0; e[5] = wy; e[6] = 0; e[7] = 0;
    e[8] = 0; e[9] = 0; e[10] = wz; e[11] = 0;
    e[12] = ox; e[13] = oy; e[14] = oz; e[15] = 1;
    this.mesh.setMatrixAt(n, this.m);
    this.color.setXYZ(n, BLOCK_RGB[b * 3] / 255, BLOCK_RGB[b * 3 + 1] / 255, BLOCK_RGB[b * 3 + 2] / 255);
    this.data.setXYZW(n, ao, BLOCK_MAT[b], BLOCK_AUX[b], 0);
    this.cell.setXYZ(n, cx, cy, cz);
  }

  update(time: number) {
    // absorb new commits into the hold list
    const commits = this.world.commits;
    if (commits.length) {
      for (const c of commits) {
        const ci = this.world.chunkIndex((c.x / CHUNK) | 0, (c.y / CHUNK) | 0, (c.z / CHUNK) | 0);
        this.held.push({ ...c, ci });
      }
      commits.length = 0;
    }
    let n = 0;
    const cap = this.cap;
    // held (landed, waiting for mesh)
    let k = 0;
    for (const h of this.held) {
      if (this.chunks.meshedVersion[h.ci] >= h.version) continue;
      this.held[k++] = h;
      if (n < cap && h.block) this.write(n++, h.block, h.x, h.y, h.z, h.x, h.y, h.z, 1, 1, 1);
    }
    this.held.length = k;
    // in flight
    for (const p of this.placer.inflight) {
      if (n >= cap) break;
      if (time < p.t0) continue;
      const u = Math.min(1, (time - p.t0) / p.dur);
      let off: number, sx = 1, sy = 1;
      const fallEnd = 0.68;
      if (u < fallEnd) {
        const f = u / fallEnd;
        off = p.drop * (1 - f * f);
      } else {
        // impact squash then a small hop that settles
        const b = (u - fallEnd) / (1 - fallEnd);
        off = Math.sin(b * Math.PI) * Math.min(0.32, p.drop * 0.09) * (1 - b * 0.3);
        const sq = Math.exp(-Math.pow(b / 0.16, 2)) * 0.22;
        sy = 1 - sq;
        sx = 1 + sq * 0.5;
      }
      const pop = Math.min(1, u / 0.12);
      const s = 0.55 + 0.45 * pop;
      this.write(n++, p.block, p.x, p.y, p.z, p.x, p.y + off, p.z, sx * s, sy * s, sx * s);
    }
    // debris: tumbles down, shrinks
    for (const d of this.placer.debris) {
      if (n >= cap) break;
      if (time < d.t0) {
        this.write(n++, d.block, d.x, d.y, d.z, d.x, d.y, d.z, 1, 1, 1);
        continue;
      }
      const u = Math.min(1, (time - d.t0) / d.dur);
      const h = ((d.x * 73856093) ^ (d.z * 19349663) ^ (d.y * 83492791)) >>> 0;
      const dx = ((h & 255) / 255 - 0.5) * 1.2 * u, dz = (((h >> 8) & 255) / 255 - 0.5) * 1.2 * u;
      const s = Math.max(0.01, 1 - u * u);
      this.write(n++, d.block, d.x, d.y, d.z, d.x + dx, d.y - u * u * 2.5, d.z + dz, s, s, s);
    }
    this.mesh.count = n;
    if (n) {
      this.mesh.instanceMatrix.needsUpdate = true;
      this.color.needsUpdate = true;
      this.data.needsUpdate = true;
      this.cell.needsUpdate = true;
    }
  }
}
