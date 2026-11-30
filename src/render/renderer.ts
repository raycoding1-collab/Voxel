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
import { LifeRenderer } from './instanced/life';
import { Particles, LightPools, Precipitation } from './effects';
import { Building } from '../sim/development';
import { hash3, Rng } from '../core/rng';
import { PostFX } from './post/composer';
import { Birds } from './instanced/birds';
import { Quality, qualityFor } from '../config';

export interface FrameInfo {
  /** Interpolated sim time (seconds). */
  time: number;
  timeOfDay: number;
  season: number;
  overcast: number;
  snow: number;
  wet: number;
  rain: number;
  snowfall: number;
  wind: number;
  realDt: number;
  /** Interpolation factor between sim ticks. */
  alpha: number;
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
  readonly life: LifeRenderer;
  readonly birds: Birds;
  readonly particles = new Particles();
  readonly pools = new LightPools();
  readonly precip: Precipitation;
  private lastFxTime = -1;
  private emitterCache: Building[] = [];
  private emitterVersion = -1;
  private fxRng = new Rng('fx', 'emit');
  readonly post: PostFX;
  /** Adaptive resolution: scale applied to the device pixel ratio. */
  private resScale = 1;
  private maxDpr: number;
  private onResize = () => this.resize();
  private slowFrames = 0;
  private fastFrames = 0;
  adaptive = true;
  readonly dn: DayNightState = createDayNightState();
  readonly infoTex: THREE.DataTexture;
  private waterMat: THREE.MeshStandardMaterial;
  perf = { frameMs: 0, renderMs: 0, fps: 0, calls: 0, tris: 0 };
  private fpsAcc = 0;
  private fpsFrames = 0;

  constructor(readonly canvas: HTMLCanvasElement, readonly sim: Simulation, cityName = '', readonly quality: Quality = qualityFor(false)) {
    this.maxDpr = Math.min(window.devicePixelRatio || 1, quality.maxDpr);
    const W = sim.world.W, D = sim.world.D;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
    this.renderer.setPixelRatio(this.maxDpr);
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.info.autoReset = false;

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
    this.sun.shadow.mapSize.set(quality.shadowMap, quality.shadowMap);
    const ext = Math.max(W, D) * 0.74;
    const sc = this.sun.shadow.camera;
    sc.left = -ext; sc.right = ext; sc.top = ext; sc.bottom = -ext;
    sc.near = 1; sc.far = 1400;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.04;
    this.sun.shadow.radius = quality.shadowMap >= 4096 ? 2.5 : 1.6;
    this.sun.target.position.set(W / 2, 0, D / 2);
    this.scene.add(this.sun, this.sun.target);
    this.hemi = new THREE.HemisphereLight(0xcfe2f3, 0x6d6a55, 1);
    this.scene.add(this.hemi);
    this.scene.add(this.sky.mesh);
    this.scene.fog = new THREE.Fog(0xe4edf0, 900, 2600);

    this.trees = new TreeRenderer(this.env, sim.trees);
    this.scene.add(this.trees.group);
    this.scene.add(createPlinth(W, D, cityName, `founded on seed ${sim.seed}`));
    this.birds = new Birds(sim);
    this.scene.add(this.birds.mesh);
    this.falling = new FallingRenderer(this.env, sim.placer, sim.world, this.chunks);
    this.scene.add(this.falling.mesh);
    this.lamps = new LampRenderer(this.env, sim.roads);
    this.scene.add(this.lamps.mesh);
    this.sites = new SiteRenderer(sim.dev.construction);
    this.scene.add(this.sites.group);
    this.precip = new Precipitation(quality.precip);
    this.life = new LifeRenderer(this.env, sim.traffic, sim.pedestrians, sim.boats);
    this.scene.add(this.life.group);
    this.scene.add(this.particles.mesh, this.pools.mesh, this.precip.mesh);

    const dpr = this.renderer.getPixelRatio();
    this.post = new PostFX(this.renderer, Math.round(window.innerWidth * dpr), Math.round(window.innerHeight * dpr), {
      samples: quality.msaa, bloomLevels: quality.bloomLevels, dofTaps: quality.dofTaps,
    });
    window.addEventListener('resize', this.onResize);
    window.visualViewport?.addEventListener('resize', this.onResize);
    this.resize();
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

  /** Smoke, dust, fountains, light pools and precipitation. */
  private updateEffects(fi: FrameInfo, street: number, night: number) {
    const t = fi.time;
    const P = this.particles;
    P.uniforms.uTime.value = t;
    P.uniforms.uWind.value.set(0.35 + fi.wind * 0.6, 0.12 + fi.wind * 0.2);
    P.uniforms.uSunDir.value.copy(this.dn.sunDir);
    P.uniforms.uSun.value.copy(this.dn.sunColor).multiplyScalar(Math.min(1.2, this.dn.sunIntensity / 2.6));
    P.uniforms.uAmb.value.copy(this.dn.sky).multiplyScalar(0.55 * this.dn.hemiIntensity);
    const prev = this.lastFxTime < 0 ? t - 0.05 : this.lastFxTime;
    const dt = Math.max(0, Math.min(1.5, t - prev));
    this.lastFxTime = t;
    if (dt > 0) {
      const dev = this.sim.dev;
      if (this.emitterVersion !== dev.buildings.length) {
        this.emitterVersion = dev.buildings.length;
        this.emitterCache = dev.buildings.filter((b) => b.emitters.length);
      }
      const tod = fi.timeOfDay;
      // chimneys smoke more on cold mornings/evenings and in winter
      const cold = (fi.season >= 2.6 ? 0.6 : 0) + (tod < 0.3 || tod > 0.72 ? 0.35 : 0.08);
      let budget = 260;
      for (const b of this.emitterCache) {
        if (!b.alive) continue;
        for (const e of b.emitters) {
          const active = e.kind !== 0 || (hash3(b.id, 7, 0) / 4294967296) < 0.25 + cold;
          if (!active) continue;
          const rate = e.kind === 0 ? 1.6 : e.kind === 1 ? 2.4 : 22;
          const expect = rate * dt;
          let n = Math.floor(expect) + (this.fxRng.float() < expect % 1 ? 1 : 0);
          while (n-- > 0 && budget-- > 0) {
            if (e.kind === 2) P.emit(e.x + 0.5, e.y - 0.4, e.z + 0.5, t, 0.9, 2, 0.12);
            else P.emit(e.x + 0.5, e.y + 0.1, e.z + 0.5, t, e.kind === 0 ? 5.5 : 8, e.kind, e.kind === 0 ? 0.45 : 0.85);
          }
        }
      }
      for (const d of this.sim.placer.debris) {
        if (d.t0 >= prev && d.t0 < t && this.fxRng.float() < 0.12 && budget-- > 0) P.emit(d.x + 0.5, d.y, d.z + 0.5, t, 1.6, 3, 0.6);
      }
    }
    P.flush();

    // light pools
    const pools = this.pools;
    pools.begin();
    if (street > 0.01) {
      const a = street * 0.38;
      for (const l of this.sim.roads.lamps) {
        if (l.t > t) continue;
        const dx = [1, 0, -1, 0][l.dir], dz = [0, 1, 0, -1][l.dir];
        pools.add(l.x + 0.5 + dx * 0.9, l.y + 0.04, l.z + 0.5 + dz * 0.9, 6.5, 6.5, 0, 1.0, 0.72, 0.42, a);
      }
    }
    if (night > 0.35) {
      const h = this.life.headlights;
      for (let i = 0; i < this.life.headlightCount; i++) {
        const x = h[i * 4], y = h[i * 4 + 1], z = h[i * 4 + 2], hd = h[i * 4 + 3];
        pools.add(x + Math.cos(hd) * 3.1, y + 0.05, z + Math.sin(hd) * 3.1, 4.6, 2.2, -hd, 1.0, 0.93, 0.8, 0.24 * night);
      }
    }
    pools.end();

    // precipitation follows the camera target
    const pu = this.precip.uniforms;
    pu.uTime.value = t;
    pu.uCenter.value.copy(this.controls.target);
    pu.uRain.value = fi.rain;
    pu.uSnow.value = fi.snowfall;
    pu.uWind.value.set(0.25 + fi.wind * 0.5, 0.1);
    pu.uLight.value.setScalar(0.35 + 0.65 * (1 - night));
    this.precip.mesh.visible = fi.rain > 0.01 || fi.snowfall > 0.01;
  }

  /** Release GPU resources, workers and listeners (used when switching cities in place). */
  dispose() {
    window.removeEventListener('resize', this.onResize);
    window.visualViewport?.removeEventListener('resize', this.onResize);
    this.chunks.dispose();
    this.controls.dispose();
    this.post.dispose();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose()); else mat?.dispose();
    });
    this.sun.shadow.map?.dispose();
    this.infoTex.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.camera.aspect = w / h;
    // portrait screens: widen the lens so the diorama still fits across
    this.camera.fov = w < h ? 32 + 14 * Math.min(1, (h / w - 1) / 1.2) : 32;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(this.maxDpr * this.resScale);
    this.renderer.setSize(w, h, false);
    const dpr = this.renderer.getPixelRatio();
    this.post.setSize(Math.round(w * dpr), Math.round(h * dpr));
  }

  /** Keep 60 fps: lower internal resolution when frames are slow, raise it back when there's headroom. */
  private adapt(realDt: number) {
    if (!this.adaptive || realDt <= 0) return;
    if (realDt > 1 / 45) { this.slowFrames++; this.fastFrames = 0; }
    else if (realDt < 1 / 70) { this.fastFrames++; this.slowFrames = 0; }
    else { this.slowFrames = Math.max(0, this.slowFrames - 1); this.fastFrames = 0; }
    if (this.slowFrames > 90 && this.resScale > this.quality.minResScale) { this.resScale = Math.max(this.quality.minResScale, this.resScale - 0.1); this.slowFrames = 0; this.resize(); }
    else if (this.fastFrames > 240 && this.resScale < 1) { this.resScale = Math.min(1, this.resScale + 0.1); this.fastFrames = 0; this.resize(); }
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
    this.sky.update(this.camera, dn.bgTop, dn.bgBot, dn.night, dn.sunDir, dn.sunColor, sunVis, dn.sunDir, dn.isMoon ? Math.min(1, dn.night * 1.2) * (1 - fi.overcast) : 0);
    env.uWind.value = fi.wind;
    env.uCloud.value = (1 - dn.night) * (0.32 - fi.overcast * 0.2);
    env.uCloudOff.value.set(fi.time * 0.006 * (1 + fi.wind), fi.time * 0.0025 * (1 + fi.wind));
    (this.waterMat.userData.extra.uSkyRefl.value as THREE.Color).copy(dn.sky).lerp(dn.bgTop, 0.4);
    env.uSkyTint.value.copy(dn.sky).lerp(dn.bgTop, 0.5).multiplyScalar(0.55 + 0.45 * (1 - dn.night));

    this.chunks.update(t0);
    this.falling.update(fi.time);
    this.trees.update(fi.time, fi.season);
    this.lamps.update(fi.time);
    this.sites.night = dn.night;
    this.sites.update(fi.time);
    this.life.update(fi.alpha, fi.time, dn.night, this.sim.terrain.waterLevel);
    this.birds.update(fi.time, dn.night, fi.rain + fi.snowfall);
    this.updateEffects(fi, dn.streetLights, dn.night);

    // focus follows the orbit target (the director keeps it on the action)
    this.post.settings.focusDist = this.camera.position.distanceTo(this.controls.target);
    this.post.settings.bloom = 0.35 + dn.night * 0.55;
    this.post.settings.exposure = dn.exposure;
    this.post.settings.tilt = 0.38;
    const r0 = performance.now();
    this.renderer.info.reset();
    this.post.render(this.scene, this.camera, fi.time);
    const r1 = performance.now();
    this.adapt(fi.realDt);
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
