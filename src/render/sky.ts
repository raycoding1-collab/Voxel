import * as THREE from 'three';
import { GLSL_HASH } from './shaderlib';

/** Studio-style gradient backdrop with stars at night, follows the camera. */
export class Sky {
  readonly mesh: THREE.Mesh;
  readonly uniforms = {
    uTop: { value: new THREE.Color() },
    uBot: { value: new THREE.Color() },
    uNight: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uSunColor: { value: new THREE.Color() },
    uSunVis: { value: 1 },
    uMoonDir: { value: new THREE.Vector3(0, 1, 0) },
    uMoonVis: { value: 0 },
  };

  constructor() {
    const geo = new THREE.SphereGeometry(3000, 32, 16);
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          gl_Position = p.xyww;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uTop; uniform vec3 uBot; uniform float uNight;
        uniform vec3 uSunDir; uniform vec3 uSunColor; uniform float uSunVis;
        uniform vec3 uMoonDir; uniform float uMoonVis;
        varying vec3 vDir;
        ${GLSL_HASH}
        void main() {
          vec3 d = normalize(vDir);
          float h = clamp(d.y * 0.5 + 0.5, 0.0, 1.0);
          float g = smoothstep(0.38, 0.95, h);
          vec3 col = mix(uBot, uTop, g);
          // horizon haze below
          col = mix(col, mix(uBot, vec3(dot(uBot, vec3(0.333))), 0.35) * 0.74, smoothstep(0.5, 0.15, h));
          // sun glow
          float sd = max(dot(d, normalize(uSunDir)), 0.0);
          col += uSunColor * (pow(sd, 6.0) * 0.18 + pow(sd, 60.0) * 0.35) * uSunVis;
          // moon
          float md = dot(d, normalize(uMoonDir));
          col += vec3(0.75, 0.8, 0.95) * pow(max(md, 0.0), 40.0) * 0.12 * uMoonVis;
          col = mix(col, vec3(0.93, 0.92, 0.86), smoothstep(0.99955, 0.9997, md) * uMoonVis);
          // stars
          if (uNight > 0.01 && d.y > 0.0) {
            vec3 sp = d * 180.0;
            vec3 cell = floor(sp);
            float r = hash13(cell);
            if (r > 0.985) {
              vec3 f = fract(sp) - 0.5;
              float s = smoothstep(0.25, 0.0, length(f)) * (r - 0.985) * 66.0;
              col += vec3(0.9, 0.92, 1.0) * s * uNight * smoothstep(0.0, 0.3, d.y);
            }
          }
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1000;
  }

  update(camera: THREE.Camera, top: THREE.Color, bot: THREE.Color, night: number, sunDir: THREE.Vector3, sunColor: THREE.Color, sunVis: number, moonDir?: THREE.Vector3, moonVis = 0) {
    if (moonDir) this.uniforms.uMoonDir.value.copy(moonDir);
    this.uniforms.uMoonVis.value = moonVis;
    this.mesh.position.copy(camera.position);
    this.uniforms.uTop.value.copy(top);
    this.uniforms.uBot.value.copy(bot);
    this.uniforms.uNight.value = night;
    this.uniforms.uSunDir.value.copy(sunDir);
    this.uniforms.uSunColor.value.copy(sunColor);
    this.uniforms.uSunVis.value = sunVis;
  }
}
