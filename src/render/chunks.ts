import * as THREE from 'three';
import { World, CHUNK } from '../world/world';
import type { MeshData } from './mesher';

interface Result {
  job: number;
  ci: number;
  version: number;
  mesh: MeshData;
  vox: Uint8Array;
}

/**
 * Owns one opaque + one water mesh per chunk. Dirty chunks are snapshotted
 * (with a 1-voxel border) and meshed in a worker pool; results are uploaded
 * on the main thread. A chunk is re-meshed at most every MIN_INTERVAL ms.
 */
export class ChunkRenderer {
  readonly group = new THREE.Group();
  private opaque: Array<THREE.Mesh | null>;
  private water: Array<THREE.Mesh | null>;
  private workers: Worker[] = [];
  private workerLoad: number[] = [];
  private inflight: Uint8Array;
  private queued: Uint8Array;
  private queue: number[] = [];
  private lastDispatch: Float64Array;
  /** World version each chunk's current mesh reflects. */
  readonly meshedVersion: Uint32Array;
  private pool: Uint8Array[] = [];
  private job = 0;
  private P = CHUNK + 2;
  stats = { meshesBuilt: 0, triangles: 0, lastMeshMs: 0, pending: 0 };
  private triPerChunk: Uint32Array;
  minInterval = 70;

  constructor(
    private world: World,
    private material: THREE.Material,
    private waterMaterial: THREE.Material,
    workerCount = Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 4) - 1)),
  ) {
    const n = world.cx * world.cy * world.cz;
    this.opaque = new Array(n).fill(null);
    this.water = new Array(n).fill(null);
    this.inflight = new Uint8Array(n);
    this.queued = new Uint8Array(n);
    this.lastDispatch = new Float64Array(n);
    this.meshedVersion = new Uint32Array(n);
    this.triPerChunk = new Uint32Array(n);
    for (let i = 0; i < workerCount; i++) {
      const w = new Worker(new URL('./mesher.worker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (e: MessageEvent<Result>) => this.onResult(i, e.data);
      w.onerror = (e) => console.error('mesher worker error', e.message);
      this.workers.push(w);
      this.workerLoad.push(0);
    }
  }

  /** Pull dirty chunks from the world and dispatch jobs. */
  update(now: number) {
    for (const ci of this.world.takeDirty()) {
      if (!this.queued[ci]) {
        this.queued[ci] = 1;
        this.queue.push(ci);
      }
    }
    if (this.queue.length === 0) return;
    const keep: number[] = [];
    for (const ci of this.queue) {
      if (this.inflight[ci] || now - this.lastDispatch[ci] < this.minInterval) {
        keep.push(ci);
        continue;
      }
      let wi = -1, best = 3;
      for (let i = 0; i < this.workers.length; i++) if (this.workerLoad[i] < best) { best = this.workerLoad[i]; wi = i; }
      if (wi < 0) { keep.push(ci); continue; }
      this.dispatch(wi, ci, now);
    }
    this.queue = keep;
    this.stats.pending = keep.length;
  }

  private dispatch(wi: number, ci: number, now: number) {
    const vox = this.pool.pop() ?? new Uint8Array(this.P * this.P * this.P);
    this.world.snapshotPadded(ci, vox);
    this.queued[ci] = 0;
    this.inflight[ci] = 1;
    this.lastDispatch[ci] = now;
    this.workerLoad[wi]++;
    this.workers[wi].postMessage({ job: this.job++, ci, version: this.world.version, vox }, [vox.buffer]);
  }

  get busy(): boolean {
    return this.queue.length > 0 || this.workerLoad.some((l) => l > 0);
  }

  private onResult(wi: number, r: Result) {
    this.workerLoad[wi]--;
    this.inflight[r.ci] = 0;
    this.pool.push(r.vox);
    const t0 = performance.now();
    const [ox, oy, oz] = this.world.chunkOrigin(r.ci);
    const m = r.mesh;
    this.replace(this.opaque, r.ci, m.idx.length ? this.buildOpaque(m) : null, this.material, ox, oy, oz, true);
    this.replace(this.water, r.ci, m.widx.length ? this.buildWater(m) : null, this.waterMaterial, ox, oy, oz, false);
    this.stats.triangles += m.idx.length / 3 - this.triPerChunk[r.ci];
    this.triPerChunk[r.ci] = m.idx.length / 3;
    this.meshedVersion[r.ci] = Math.max(this.meshedVersion[r.ci], r.version);
    this.stats.meshesBuilt++;
    this.stats.lastMeshMs = performance.now() - t0;
  }

  private buildOpaque(m: MeshData): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(m.pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(m.nrm, 3, true));
    g.setAttribute('aColor', new THREE.BufferAttribute(m.col, 3, true));
    g.setAttribute('aData', new THREE.BufferAttribute(m.dat, 4, false));
    g.setIndex(new THREE.BufferAttribute(m.idx, 1));
    g.boundingBox = new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(CHUNK, CHUNK, CHUNK));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(CHUNK / 2, CHUNK / 2, CHUNK / 2), CHUNK * 0.87);
    return g;
  }

  private buildWater(m: MeshData): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(m.wpos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(m.wnrm, 3, true));
    g.setIndex(new THREE.BufferAttribute(m.widx, 1));
    g.boundingBox = new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(CHUNK, CHUNK, CHUNK));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(CHUNK / 2, CHUNK / 2, CHUNK / 2), CHUNK * 0.87);
    return g;
  }

  private replace(list: Array<THREE.Mesh | null>, ci: number, geo: THREE.BufferGeometry | null, mat: THREE.Material,
    ox: number, oy: number, oz: number, shadows: boolean) {
    const old = list[ci];
    if (old && geo) {
      old.geometry.dispose();
      old.geometry = geo;
      return;
    }
    if (old && !geo) {
      old.geometry.dispose();
      this.group.remove(old);
      list[ci] = null;
      return;
    }
    if (!old && geo) {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(ox, oy, oz);
      mesh.castShadow = shadows;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      if (!shadows) mesh.renderOrder = 1;
      this.group.add(mesh);
      list[ci] = mesh;
    }
  }

  dispose() {
    for (const w of this.workers) w.terminate();
    for (const m of [...this.opaque, ...this.water]) if (m) m.geometry.dispose();
    this.group.clear();
  }
}
