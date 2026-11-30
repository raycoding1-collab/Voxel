import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Simulation } from '../sim/simulation';
import { ChunkRenderer } from './chunks';
import { createVoxelMaterial } from './voxelMaterial';
import { createWaterMaterial, createInfoTexture } from './water';
import { createEnvUniforms, EnvUniforms } from './shaderlib';
import { Sky } from './sky';
import { createDayNightState, evalDayNight, DayNightState } from './daynight';
import { TreeRenderer } from './instanced/trees';
import { createPlinth } from './plinth';
import { FallingRenderer } from './instanced/falling';
import { LampRenderer } from './instanced/lamps';
import { SiteRenderer } from './instanced/sites';

export interface FrameInfo {
  /** Interpolated sim time (seconds). */
  time: number;
  timeOfDay: number;
  season: number;
  overcast: number;
  snow: number;
  wet: number;
  realDt: number;
}

export class CityRenderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  readonly env: EnvUniforms;
  readonly chunks: ChunkRenderer;
  readonly sun: THREE.DirectionalLight;
  readonly hemi: THREE.HemisphereLight;
  readonly sky = new Sky();
  readonly trees: TreeRenderer;
  readonly falling: FallingRenderer;
  readonly lamps: LampRenderer;
  readonly sites: SiteRenderer;
  readonly dn: DayNightState = createDayNightState();
  readonly infoTex: THREE.DataTexture;
  private waterMat: THREE.MeshStandardMaterial;
  perf = { frameMs: 0, renderMs: 0, fps: 0, calls: 0, tris: 0 };
  private fpsAcc = 0;
  private fpsFrames = 0;

  constructor(readonly canvas: HTMLCanvasElement, readonly sim: Simulation) {
    const W = sim.world.W, D = sim.world.D;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.camera = new THREE.PerspectiveCamera(32, window.innerWidth / window.innerHeight, 0.5, 6000);
    const f = sim.terrain.founding;
    this.camera.position.set(f.x + 40, 60, f.z + 60);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.target.set(f.x, sim.terrain.waterLevel + 2, f.z);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.maxPolarAngle = Math.PI * 0.47;
    this.controls.minDistance = 8;
    this.controls.maxDistance = Math.max(W, D) * 2.2;
    this.controls.update();

    this.env = createEnvUniforms();
    this.infoTex = createInfoTexture(W, D);
    this.refreshInfoTexture();
    const voxelMat = createVoxelMaterial(this.env);
    this.waterMat = createWaterMaterial(this.env, this.infoTex, W, D, sim.terrain.waterLevel);
    this.chunks = new ChunkRenderer(sim.world, voxelMat, this.waterMat);
    this.scene.add(this.chunks.group);

    this.sun = new THREE.DirectionalLight(0xffffff, 3);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(4096, 4096);
    const ext = Math.max(W, D) * 0.74;
    const sc = this.sun.shadow.camera;
    sc.left = -ext; sc.right = ext; sc.top = ext; sc.bottom = -ext;
    sc.near = 1; sc.far = 1400;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.04;
    this.sun.shadow.radius = 2.5;
    this.sun.target.position.set(W / 2, 0, D / 2);
    this.scene.add(this.sun, this.sun.target);
    this.hemi = new THREE.HemisphereLight(0xcfe2f3, 0x6d6a55, 1);
    this.scene.add(this.hemi);
    this.scene.add(this.sky.mesh);
    this.scene.fog = new THREE.Fog(0xe4edf0, 900, 2600);

    this.trees = new TreeRenderer(this.env, sim.trees);
    this.scene.add(this.trees.group);
    this.scene.add(createPlinth(W, D));
    this.falling = new FallingRenderer(this.env, sim.placer, sim.world, this.chunks);
    this.scene.add(this.falling.mesh);
    this.lamps = new LampRenderer(this.env, sim.roads);
    this.scene.add(this.lamps.mesh);
    this.sites = new SiteRenderer(sim.dev.construction);
    this.scene.add(this.sites.group);

    window.addEventListener('resize', () => this.resize());
  }

  refreshInfoTexture() {
    const t = this.sim.terrain;
    const W = t.W, D = t.D;
    const data = this.infoTex.image.data as Uint8Array;
    for (let i = 0; i < W * D; i++) {
      data[i * 4] = Math.max(0, Math.min(255, t.height[i]));
      data[i * 4 + 1] = t.water[i] ? Math.min(255, t.shore[i]) : 0;
      data[i * 4 + 2] = t.water[i] ? 255 : 0;
      data[i * 4 + 3] = 255;
    }
    this.infoTex.needsUpdate = true;
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  frame(fi: FrameInfo) {
    const t0 = performance.now();
    const dn = evalDayNight(fi.timeOfDay, fi.overcast, this.dn);
    const W = this.sim.world.W, D = this.sim.world.D;
    const env = this.env;
    env.uTime.value = fi.time;
    env.uTimeOfDay.value = fi.timeOfDay;
    env.uNight.value = dn.night;
    env.uWindowLit.value = dn.windowLit;
    env.uSnow.value = fi.snow;
    env.uWet.value = fi.wet;
    env.uSeason.value = fi.season;

    this.sun.color.copy(dn.sunColor);
    this.sun.intensity = dn.sunIntensity;
    this.sun.position.set(W / 2, 0, D / 2).addScaledVector(dn.sunDir, 700);
    this.hemi.color.copy(dn.sky);
    this.hemi.groundColor.copy(dn.ground);
    this.hemi.intensity = dn.hemiIntensity;
    this.renderer.toneMappingExposure = dn.exposure;
    (this.scene.fog as THREE.Fog).color.copy(dn.bgBot);
    const sunVis = dn.isMoon ? 0.15 : Math.min(1, dn.sunIntensity / 2);
    this.sky.update(this.camera, dn.bgTop, dn.bgBot, dn.night, dn.sunDir, dn.sunColor, sunVis);
    (this.waterMat.userData.extra.uSkyRefl.value as THREE.Color).copy(dn.sky).lerp(dn.bgTop, 0.4);
    env.uSkyTint.value.copy(dn.sky).lerp(dn.bgTop, 0.5).multiplyScalar(0.55 + 0.45 * (1 - dn.night));

    this.chunks.update(t0);
    this.falling.update(fi.time);
    this.trees.update(fi.time, fi.season);
    this.lamps.update(fi.time);
    this.sites.night = dn.night;
    this.sites.update(fi.time);
    this.controls.update();

    const r0 = performance.now();
    this.renderer.render(this.scene, this.camera);
    const r1 = performance.now();
    this.perf.renderMs = r1 - r0;
    this.perf.frameMs = r1 - t0;
    this.perf.calls = this.renderer.info.render.calls;
    this.perf.tris = this.renderer.info.render.triangles;
    this.fpsAcc += fi.realDt;
    this.fpsFrames++;
    if (this.fpsAcc > 0.5) {
      this.perf.fps = this.fpsFrames / this.fpsAcc;
      this.fpsAcc = 0;
      this.fpsFrames = 0;
    }
  }
}
