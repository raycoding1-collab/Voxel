import * as THREE from 'three';
import { GLSL_HASH } from './shaderlib';
import { Rng } from '../core/rng';

/**
 * GPU particles: each instance stores origin, birth time, lifetime and kind;
 * the vertex shader animates it from the shared clock. CPU only writes into a
 * ring buffer when something emits.
 * kinds: 0 chimney smoke, 1 factory smoke, 2 fountain spray, 3 dust
 */
export class Particles {
  readonly mesh: THREE.Mesh;
  private cap: number;
  private head = 0;
  private origin: THREE.InstancedBufferAttribute;
  private params: THREE.InstancedBufferAttribute;
  private dirty = false;
  readonly uniforms = {
    uTime: { value: 0 },
    uWind: { value: new THREE.Vector2(0.4, 0.15) },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uSun: { value: new THREE.Color(1, 1, 1) },
    uAmb: { value: new THREE.Color(0.5, 0.5, 0.6) },
    uNight: { value: 0 },
  };
  private rng = new Rng('fx', 'particles');

  constructor(cap = 6000) {
    this.cap = cap;
    const base = new THREE.BoxGeometry(1, 1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = base.index;
    geo.setAttribute('position', base.getAttribute('position'));
    geo.setAttribute('normal', base.getAttribute('normal'));
    this.origin = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    this.params = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4).fill(-1000), 4);
    this.origin.setUsage(THREE.DynamicDrawUsage);
    this.params.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iOrigin', this.origin);
    geo.setAttribute('iParams', this.params);
    geo.instanceCount = cap;
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        attribute vec4 iOrigin; // xyz, seed
        attribute vec4 iParams; // birth, life, kind, size
        uniform float uTime;
        uniform vec2 uWind;
        varying float vAlpha;
        varying vec3 vN;
        varying float vKind;
        varying float vShade;
        ${GLSL_HASH}
        void main() {
          float age = (uTime - iParams.x) / iParams.y;
          float kind = iParams.z;
          vKind = kind;
          if (age < 0.0 || age > 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vAlpha = 0.0; return; }
          float seed = iOrigin.w;
          vec3 p = iOrigin.xyz;
          float size = iParams.w;
          float a = age;
          vec3 rnd = vec3(hash12(vec2(seed, 1.0)), hash12(vec2(seed, 2.0)), hash12(vec2(seed, 3.0))) - 0.5;
          if (kind < 0.5) { // chimney smoke
            p += vec3(uWind.x, 0.0, uWind.y) * a * 6.0 + vec3(rnd.x, 0.0, rnd.z) * a * 1.5;
            p.y += a * 5.0;
            size *= 0.35 + a * 1.3;
            vAlpha = smoothstep(0.0, 0.1, a) * (1.0 - a) * 0.55;
          } else if (kind < 1.5) { // factory smoke: bigger, darker, rises higher
            p += vec3(uWind.x, 0.0, uWind.y) * a * 12.0 + vec3(rnd.x, 0.0, rnd.z) * a * 3.0;
            p.y += a * 10.0;
            size *= 0.5 + a * 2.2;
            vAlpha = smoothstep(0.0, 0.08, a) * (1.0 - a) * 0.5;
          } else if (kind < 2.5) { // fountain spray: ballistic arc
            vec3 v = vec3(rnd.x * 1.6, 3.2 + rnd.y, rnd.z * 1.6);
            float t = a * 1.2;
            p += v * t + vec3(0.0, -4.9 * t * t, 0.0);
            size *= 1.0 - a * 0.5;
            vAlpha = (1.0 - a) * 0.8;
          } else { // dust
            p += vec3(rnd.x, 0.0, rnd.z) * a * 3.0;
            p.y += a * 1.6;
            size *= 0.6 + a * 1.8;
            vAlpha = smoothstep(0.0, 0.1, a) * (1.0 - a) * 0.6;
          }
          // tumble
          float ang = seed * 6.28 + a * 2.0;
          mat3 rot = mat3(cos(ang), 0.0, sin(ang), 0.0, 1.0, 0.0, -sin(ang), 0.0, cos(ang));
          vec3 local = rot * (position * size);
          vN = rot * normal;
          vShade = 0.8 + 0.2 * rnd.y;
          gl_Position = projectionMatrix * viewMatrix * vec4(p + local, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uSunDir; uniform vec3 uSun; uniform vec3 uAmb; uniform float uNight;
        varying float vAlpha; varying vec3 vN; varying float vKind; varying float vShade;
        void main() {
          if (vAlpha <= 0.001) discard;
          vec3 base = vKind < 0.5 ? vec3(0.92, 0.92, 0.93) : vKind < 1.5 ? vec3(0.72, 0.71, 0.70) : vKind < 2.5 ? vec3(0.75, 0.88, 0.95) : vec3(0.72, 0.64, 0.54);
          float d = max(dot(normalize(vN), normalize(uSunDir)), 0.0);
          vec3 c = base * vShade * (uAmb + uSun * d * 0.9);
          gl_FragColor = vec4(c, vAlpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }

  emit(x: number, y: number, z: number, time: number, life: number, kind: number, size: number) {
    const i = this.head;
    this.head = (this.head + 1) % this.cap;
    this.origin.setXYZW(i, x, y, z, this.rng.float() * 100);
    this.params.setXYZW(i, time, life, kind, size);
    this.dirty = true;
  }

  flush() {
    if (!this.dirty) return;
    this.origin.needsUpdate = true;
    this.params.needsUpdate = true;
    this.dirty = false;
  }
}

/** Additive warm light pools on the ground (street lamps, headlights). */
export class LightPools {
  readonly mesh: THREE.InstancedMesh;
  private colors: THREE.InstancedBufferAttribute;
  private n = 0;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private p = new THREE.Vector3();
  private s = new THREE.Vector3();
  private up = new THREE.Vector3(0, 1, 0);

  constructor(cap = 4000) {
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.rotateX(-Math.PI / 2);
    this.colors = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    this.colors.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iColor', this.colors);
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute vec4 iColor;
        varying vec4 vColor;
        varying vec2 vUv;
        void main() {
          vColor = iColor;
          vUv = uv;
          gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec4 vColor;
        varying vec2 vUv;
        void main() {
          vec2 d = vUv - 0.5;
          float r = length(d) * 2.0;
          float a = smoothstep(1.0, 0.0, r);
          a *= a;
          gl_FragColor = vec4(vColor.rgb * a * vColor.a, 1.0);
        }`,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, cap);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.renderOrder = 4;
  }
  begin() { this.n = 0; }
  add(x: number, y: number, z: number, sx: number, sz: number, rot: number, r: number, g: number, b: number, a: number) {
    if (this.n >= this.mesh.instanceMatrix.count || a <= 0.001) return;
    this.q.setFromAxisAngle(this.up, rot);
    this.m.compose(this.p.set(x, y, z), this.q, this.s.set(sx, 1, sz));
    this.mesh.setMatrixAt(this.n, this.m);
    this.colors.setXYZW(this.n, r, g, b, a);
    this.n++;
  }
  end() {
    this.mesh.count = this.n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.colors.needsUpdate = true;
  }
}

/** Rain streaks / snow flakes in a box that follows the camera target. */
export class Precipitation {
  readonly mesh: THREE.Mesh;
  readonly uniforms = {
    uTime: { value: 0 },
    uCenter: { value: new THREE.Vector3() },
    uRain: { value: 0 },
    uSnow: { value: 0 },
    uWind: { value: new THREE.Vector2(0.4, 0.15) },
    uLight: { value: new THREE.Color(1, 1, 1) },
  };
  constructor(count = 9000) {
    const base = new THREE.BoxGeometry(1, 1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = base.index;
    geo.setAttribute('position', base.getAttribute('position'));
    const seeds = new Float32Array(count * 4);
    const rng = new Rng('fx', 'precip');
    for (let i = 0; i < count; i++) { seeds[i * 4] = rng.float(); seeds[i * 4 + 1] = rng.float(); seeds[i * 4 + 2] = rng.float(); seeds[i * 4 + 3] = rng.float(); }
    geo.setAttribute('iSeed', new THREE.InstancedBufferAttribute(seeds, 4));
    geo.instanceCount = count;
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        attribute vec4 iSeed;
        uniform float uTime; uniform vec3 uCenter; uniform float uRain; uniform float uSnow; uniform vec2 uWind;
        varying float vA; varying float vSnow;
        void main() {
          float amt = max(uRain, uSnow);
          float isSnow = step(uRain, uSnow);
          vSnow = isSnow;
          if (iSeed.w > amt) { gl_Position = vec4(2.0); vA = 0.0; return; }
          vec3 box = vec3(140.0, 70.0, 140.0);
          float speed = mix(38.0, 3.2, isSnow);
          vec3 p;
          p.x = iSeed.x * box.x;
          p.z = iSeed.z * box.z;
          p.y = box.y - mod(iSeed.y * box.y + uTime * speed, box.y);
          vec2 drift = uWind * (box.y - p.y) * mix(0.25, 1.2, isSnow);
          p.xz += drift + isSnow * vec2(sin(uTime * 0.9 + iSeed.x * 40.0), cos(uTime * 0.7 + iSeed.z * 40.0)) * 0.6;
          // wrap around the centre so the volume follows the camera
          p.x = mod(p.x - uCenter.x + box.x * 0.5, box.x) + uCenter.x - box.x * 0.5;
          p.z = mod(p.z - uCenter.z + box.z * 0.5, box.z) + uCenter.z - box.z * 0.5;
          p.y += uCenter.y - 6.0;
          vec3 s = isSnow > 0.5 ? vec3(0.1, 0.07, 0.1) : vec3(0.03, 0.85, 0.03);
          vA = isSnow > 0.5 ? 0.9 : 0.35;
          gl_Position = projectionMatrix * viewMatrix * vec4(p + position * s, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uLight;
        varying float vA; varying float vSnow;
        void main() {
          if (vA <= 0.0) discard;
          vec3 c = mix(vec3(0.75, 0.8, 0.88), vec3(0.97, 0.98, 1.0), vSnow) * uLight;
          gl_FragColor = vec4(c, vA);
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
  }
}
