import * as THREE from 'three';
import { Mesher } from './mesher';

const meshers = new Map<number, Mesher>();

export class VoxelGrid {
  readonly data: Uint8Array;
  constructor(readonly sx: number, readonly sy: number, readonly sz: number) {
    this.data = new Uint8Array(sx * sy * sz);
  }
  set(x: number, y: number, z: number, b: number) {
    if (x < 0 || y < 0 || z < 0 || x >= this.sx || y >= this.sy || z >= this.sz) return;
    this.data[x + this.sx * (z + this.sz * y)] = b;
  }
  get(x: number, y: number, z: number): number {
    if (x < 0 || y < 0 || z < 0 || x >= this.sx || y >= this.sy || z >= this.sz) return 0;
    return this.data[x + this.sx * (z + this.sz * y)];
  }
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, b: number) {
    for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) this.set(x, y, z, b);
  }
}

/**
 * Mesh a small voxel grid into a BufferGeometry (AO baked) for instancing.
 * Output is centred on x/z, with y=0 at the grid bottom, scaled by `scale`.
 */
export function meshGrid(grid: VoxelGrid, scale: number, pivot?: [number, number, number]): THREE.BufferGeometry {
  const S = Math.max(grid.sx, grid.sy, grid.sz);
  let mesher = meshers.get(S);
  if (!mesher) { mesher = new Mesher(S); meshers.set(S, mesher); }
  const P = S + 2;
  const pad = new Uint8Array(P * P * P);
  for (let y = 0; y < grid.sy; y++)
    for (let z = 0; z < grid.sz; z++)
      for (let x = 0; x < grid.sx; x++) pad[(x + 1) + P * ((z + 1) + P * (y + 1))] = grid.get(x, y, z);
  const m = mesher.mesh(pad);
  const px = pivot ? pivot[0] : grid.sx / 2, py = pivot ? pivot[1] : 0, pz = pivot ? pivot[2] : grid.sz / 2;
  const pos = new Float32Array(m.pos.length);
  for (let i = 0; i < m.pos.length; i += 3) {
    pos[i] = (m.pos[i] - px) * scale;
    pos[i + 1] = (m.pos[i + 1] - py) * scale;
    pos[i + 2] = (m.pos[i + 2] - pz) * scale;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(m.nrm, 3, true));
  g.setAttribute('aColor', new THREE.BufferAttribute(m.col, 3, true));
  g.setAttribute('aData', new THREE.BufferAttribute(m.dat, 4, false));
  g.setIndex(new THREE.BufferAttribute(m.idx, 1));
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}
