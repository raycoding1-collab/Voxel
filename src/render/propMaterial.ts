import * as THREE from 'three';
import { GLSL_HASH, EnvUniforms } from './shaderlib';

export interface PropMaterialOptions {
  /** Leaves sway in the wind. */
  sway?: boolean;
  /** Instances carry aTint (vec3) multiplied into TINT/LEAF voxels. */
  tint?: boolean;
  /** Instances carry aAnim.x = per-instance light flag (headlights on/off). */
  lights?: boolean;
  transparent?: boolean;
}

/**
 * Material for instanced voxel models (trees, cars, people, cranes…).
 * Colors + AO come from the baked model; optional per-instance tint and wind.
 */
export function createPropMaterial(env: EnvUniforms, opts: PropMaterialOptions = {}): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0 });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, env);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uTime;
uniform float uWind;
attribute vec3 aColor;
attribute vec4 aData;
${opts.tint ? 'attribute vec3 aTint;' : ''}
${opts.lights ? 'attribute float aLight;' : ''}
varying vec3 vCol;
varying float vAO;
flat varying float vMat;
flat varying float vAux;
varying float vLightOn;
varying vec3 vWP;
varying float vNy;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vCol = aColor;
vAO = aData.x;
vMat = aData.y;
vAux = aData.z;
vLightOn = 1.0;
${opts.lights ? 'vLightOn = aLight;' : ''}
${opts.tint ? 'if (int(aData.y + 0.5) == 24 || int(aData.y + 0.5) == 25) vCol *= pow(aTint, vec3(1.0 / 2.2));' : ''}
#ifdef USE_INSTANCING
vec3 iPos = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
#else
vec3 iPos = vec3(0.0);
#endif
${opts.sway ? `
if (int(aData.y + 0.5) == 25) {
  float ph = iPos.x * 0.37 + iPos.z * 0.23;
  float h = max(position.y, 0.0);
  float sw = (sin(uTime * 1.6 + ph) * 0.6 + sin(uTime * 2.7 + ph * 1.7) * 0.4) * uWind * 0.05 * h;
  transformed.x += sw;
  transformed.z += sw * 0.6;
}` : ''}
vWP = iPos + transformed;
#ifdef USE_INSTANCING
vNy = normalize(mat3(instanceMatrix) * normal).y;
#else
vNy = normal.y;
#endif`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uNight;
uniform float uSnow;
uniform float uSeason;
varying vec3 vCol;
varying float vAO;
flat varying float vMat;
flat varying float vAux;
varying float vLightOn;
varying vec3 vWP;
varying float vNy;
${GLSL_HASH}`,
      )
      .replace(
        '#include <color_fragment>',
        `
int m = int(vMat + 0.5);
int aux = int(vAux + 0.5);
vec3 albedo = pow(vCol, vec3(2.2));
vec3 emit = vec3(0.0);
float ao = vAO / 3.0;
albedo *= mix(0.45, 1.0, ao);
if (m == 25) {
  albedo *= 0.88 + 0.24 * hash13(floor(vWP * 4.0));
  if (uSnow > 0.01 && vNy > 0.3) albedo = mix(albedo, vec3(0.88, 0.9, 0.93) * mix(0.45, 1.0, ao), uSnow * 0.85);
}
if (m == 3) {
  float on = vLightOn;
  if (aux == 2) emit = vec3(1.0, 0.92, 0.75) * uNight * 4.0 * on;
  else if (aux == 3) emit = vec3(1.0, 0.18, 0.12) * (0.2 + uNight * 2.5) * on;
  else emit = albedo * (0.3 + uNight * 3.5);
}
diffuseColor.rgb = albedo;
`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
totalEmissiveRadiance += emit;`,
      );
  };
  mat.customProgramCacheKey = () => `prop-${opts.sway ? 1 : 0}${opts.tint ? 1 : 0}${opts.lights ? 1 : 0}`;
  return mat;
}
