import * as THREE from 'three';
import { GLSL_HASH, EnvUniforms } from './shaderlib';
import { C } from '../world/palette';

/**
 * Animated translucent water. Depth tint + shore foam come from a W×D
 * "terrain info" texture (R = bed height, G = distance to shore).
 */
export function createWaterMaterial(env: EnvUniforms, info: THREE.DataTexture, W: number, D: number, waterTop: number) {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.06, metalness: 0.0, transparent: true, opacity: 1 });
  const extra = {
    uInfo: { value: info },
    uWorldSize: { value: new THREE.Vector2(W, D) },
    uWaterTop: { value: waterTop },
    uShallow: { value: new THREE.Color(C.waterShallow) },
    uDeep: { value: new THREE.Color(C.waterDeep) },
    uSkyRefl: { value: new THREE.Color(0x9cc4e0) },
  };
  mat.userData.extra = extra;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, env, extra);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uTime;
uniform float uWaterTop;
varying vec3 vWPos;
varying vec3 vWN;
varying float vSurf;
float waveH(vec2 p, float t) {
  return sin(p.x * 0.9 + t * 1.3) * 0.5 + sin(p.y * 1.1 - t * 1.1) * 0.5 + sin((p.x + p.y) * 0.6 + t * 0.8) * 0.4;
}`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vec3 wp0 = (modelMatrix * vec4(transformed, 1.0)).xyz;
vSurf = 0.0;
if (abs(wp0.y - uWaterTop) < 0.01) {
  transformed.y -= 0.16 - waveH(wp0.xz, uTime) * 0.035;
  vSurf = 1.0;
}
vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
vWN = normal;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uTime;
uniform float uNight;
uniform float uSnow;
uniform sampler2D uInfo;
uniform vec2 uWorldSize;
uniform float uWaterTop;
uniform vec3 uShallow;
uniform vec3 uDeep;
uniform vec3 uSkyRefl;
varying vec3 vWPos;
varying vec3 vWN;
varying float vSurf;
${GLSL_HASH}`,
      )
      .replace(
        '#include <color_fragment>',
        `
vec4 info = texture2D(uInfo, (vWPos.xz) / uWorldSize);
float bed = info.r * 255.0 + 1.0;
float depth = max(uWaterTop - bed, 0.0);
vec3 wn = vec3(0.0, 1.0, 0.0);
float t = uTime;
vec2 p = vWPos.xz;
// analytic wave normal
float dx = cos(p.x * 0.9 + t * 1.3) * 0.45 + cos((p.x + p.y) * 0.6 + t * 0.8) * 0.24 + cos(p.x * 3.1 + p.y * 1.7 + t * 2.3) * 0.12;
float dz = -cos(p.y * 1.1 - t * 1.1) * 0.55 + cos((p.x + p.y) * 0.6 + t * 0.8) * 0.24 + cos(p.y * 2.7 - p.x * 1.3 + t * 2.0) * 0.12;
wn = normalize(vec3(-dx * 0.09, 1.0, -dz * 0.09));
bool side = abs(vWN.y) < 0.5;
float sideDepth = max(uWaterTop - vWPos.y, 0.0);
float dd = side ? sideDepth + 1.5 : depth;
float k = 1.0 - exp(-dd * 0.42);
vec3 wcol = mix(uShallow, uDeep, k);
float alpha = side ? 0.82 : mix(0.5, 0.93, 1.0 - exp(-depth * 0.55));
// foam at the shoreline
float shore = info.g * 255.0;
float fn = vnoise(p * 1.6 + vec2(t * 0.25, -t * 0.2)) + 0.5 * vnoise(p * 3.7 - t * 0.3);
float band = 0.55 + 0.35 * sin(t * 1.4 - shore * 2.2 + fn * 2.0);
float foam = side ? 0.0 : smoothstep(1.9, 0.6, shore + (fn - 0.7) * 0.9) * band;
foam += side ? 0.0 : smoothstep(0.86, 0.98, fn * 0.66) * 0.18 * (1.0 - k);
foam = clamp(foam, 0.0, 1.0);
wcol = mix(wcol, vec3(0.93, 0.96, 0.97), foam * 0.85);
alpha = mix(alpha, 0.97, foam * 0.8);
diffuseColor = vec4(wcol, alpha);
`,
      )
      .replace(
        '#include <normal_fragment_begin>',
        `#include <normal_fragment_begin>
if (!side) normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz);`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
float fres = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.0);
if (!side) totalEmissiveRadiance += uSkyRefl * fres * 0.55 * (1.0 - foam);`,
      );
  };
  mat.customProgramCacheKey = () => 'water-v1';
  return mat;
}

export function createInfoTexture(W: number, D: number): THREE.DataTexture {
  const data = new Uint8Array(W * D * 4);
  const tex = new THREE.DataTexture(data, W, D, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}
