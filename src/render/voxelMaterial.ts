import * as THREE from 'three';
import { GLSL_HASH, EnvUniforms } from './shaderlib';
import { C } from '../world/palette';

const hexVec = (h: number) => {
  const c = new THREE.Color(h);
  return `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`; // linear (THREE.Color converts)
};

/**
 * Chunk material: MeshStandardMaterial with per-cell procedural detail.
 * Every merged greedy quad is re-subdivided into voxel cells in the fragment
 * shader (floor(worldPos)), so merged faces still read as individual blocks.
 */
export function createVoxelMaterial(env: EnvUniforms, opts: { instanced?: boolean } = {}): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.86, metalness: 0.0 });
  const inst = !!opts.instanced;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, env);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute vec3 aColor;
attribute vec4 aData;
${inst ? 'attribute vec3 iCell;' : ''}
varying vec3 vCol;
varying vec3 vWPos;
varying vec3 vWNrm;
varying float vAO;
flat varying float vMat;
flat varying float vAux;
flat varying float vKind;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vCol = aColor;
vAO = aData.x;
vMat = aData.y;
vAux = aData.z;
vKind = aData.w;
vWNrm = normal;
${inst ? 'vWPos = iCell + transformed;' : 'vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;'}`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uTime;
uniform float uTimeOfDay;
uniform float uNight;
uniform float uWindowLit;
uniform float uSnow;
uniform float uWet;
uniform vec3 uSkyTint;
uniform float uCloud;
uniform vec2 uCloudOff;
varying vec3 vCol;
varying vec3 vWPos;
varying vec3 vWNrm;
varying float vAO;
flat varying float vMat;
flat varying float vAux;
flat varying float vKind;
${GLSL_HASH}
float segDist(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h);
}
`,
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `
vec3 N = normalize(vWNrm);
vec3 an = abs(N);
bool isTop = N.y > 0.5;
bool isVert = an.y < 0.5;
vec3 cell = floor(vWPos - N * 0.5 + 1e-4);
vec3 T = isVert ? normalize(cross(vec3(0.0, 1.0, 0.0), N)) : vec3(1.0, 0.0, 0.0);
float hcoord = isVert ? dot(vWPos, T) : vWPos.x;
float vcoord = isVert ? vWPos.y : vWPos.z;
float fu = fract(hcoord + 1e-4);
float fv = fract(vcoord + 1e-4);
float edge = min(min(fu, 1.0 - fu), min(fv, 1.0 - fv));
int m = int(vMat + 0.5);
int aux = int(vAux + 0.5);
int kind = int(vKind + 0.5);
vec3 base = srgb2lin(vCol);
vec3 albedo = base;
vec3 emit = vec3(0.0);
float rough = 0.88;
float metal = 0.0;
float jit = hash13(cell) - 0.5;
float bevel = 1.0;
float snowMask = isTop ? 1.0 : 0.0;
vec3 warmLight = ${hexVec(0xffc77a)};

if (m == 0) { // plain (plaster / painted walls)
  float pn = vnoise(vec2(hcoord, vcoord) * 3.1 + cell.y * 0.37) - 0.5;
  albedo *= 1.0 + jit * 0.045 + pn * 0.035;
  bevel = mix(0.95, 1.0, smoothstep(0.0, 0.035, edge));
} else if (m == 18) { // grass / sand / gravel
  vec2 g = floor(vec2(vWPos.x, vWPos.z) * 4.0);
  float n = hash12(g) - 0.5;
  float lowN = vnoise(vWPos.xz * 0.35) - 0.5;
  if (isTop) {
    float amt = aux == 2 ? 0.09 : 0.14;
    albedo *= 1.0 + n * amt + lowN * 0.08 + jit * 0.05;
    if (aux == 1) {
      float f = hash12(g + 17.0);
      if (f > 0.9) albedo = f > 0.97 ? ${hexVec(C.flowerPink)} : f > 0.94 ? ${hexVec(C.flowerYellow)} : ${hexVec(0xf4f1e8)};
    }
  } else {
    albedo *= 0.92 + n * 0.06;
  }
  bevel = mix(0.94, 1.0, smoothstep(0.0, 0.05, edge));
} else if (m == 1) { // framed window
  if (isVert) {
    float fw = 0.15;
    bool glass = fu > fw && fu < 1.0 - fw && fv > 0.16 && fv < 0.86;
    vec3 frame = aux == 1 ? ${hexVec(C.trimDark)} : aux == 2 ? ${hexVec(C.woodDark)} : ${hexVec(C.trimWhite)};
    if (glass) {
      bool mull = abs(fu - 0.5) < 0.035 || abs(fv - 0.62) < 0.03;
      float refl = smoothstep(0.1, 0.9, fv) * 0.5 + 0.15 * hash13(cell + 3.0);
      albedo = mull ? frame : mix(base * (0.55 + refl), uSkyTint, 0.22 + 0.25 * fv);
      rough = 0.25;
      float lit = step(hash13(cell * 1.7 + floor(cell.y / 3.0)), uWindowLit);
      float flick = 0.85 + 0.3 * hash13(cell + 11.0);
      if (!mull) emit = warmLight * lit * uNight * 1.9 * flick * (0.75 + 0.25 * fv);
    } else {
      albedo = frame;
      if (fv < 0.16 && fv > 0.06) albedo *= 0.8; // sill shadow
    }
  } else {
    albedo = aux == 1 ? ${hexVec(C.trimDark)} : ${hexVec(C.trimWhite)};
  }
} else if (m == 2) { // curtain-wall glass
  if (isVert) {
    bool mull = fu < 0.05 || fu > 0.95;
    bool spandrel = fv < 0.07;
    float pane = hash13(vec3(cell.x, floor(cell.y), cell.z) + 5.0);
    float refl = 0.65 + 0.35 * smoothstep(0.0, 1.0, fv) + (pane - 0.5) * 0.18;
    albedo = mix(base * refl, uSkyTint, 0.18 + 0.12 * fv);
    rough = 0.18;
    metal = 0.25;
    if (mull || spandrel) { albedo = ${hexVec(C.metalDark)}; rough = 0.5; metal = 0.0; }
    float floorLit = hash13(vec3(floor(cell.x / 3.0), cell.y, floor(cell.z / 3.0)) + 9.0);
    float lit = step(hash13(cell * 2.3), uWindowLit * 0.85) * step(0.25, floorLit);
    vec3 office = mix(${hexVec(0xfff0d0)}, warmLight, 0.4 + 0.3 * floorLit);
    if (!mull && !spandrel) emit = office * lit * uNight * 1.5;
  } else {
    albedo = ${hexVec(C.metalDark)};
  }
} else if (m == 10) { // shop window / glass door
  if (isVert) {
    bool frame = fu < 0.06 || fu > 0.94 || fv < 0.1 || fv > 0.94 || (aux == 1 && abs(fu - 0.5) < 0.03);
    albedo = frame ? ${hexVec(C.trimDark)} : base * (0.6 + 0.5 * fv);
    rough = frame ? 0.6 : 0.2;
    float open = step(0.25, hash13(cell * 0.37 + 4.0));
    if (!frame) emit = warmLight * uNight * 2.2 * open * (0.7 + 0.3 * fv);
  } else albedo = ${hexVec(C.trimDark)};
} else if (m == 20) { // door
  if (isVert) {
    bool panel = fu > 0.12 && fu < 0.88 && fv < 0.96;
    albedo = panel ? base : ${hexVec(C.trimWhite)} * 0.95;
    if (panel && fv > 0.62 && fv < 0.88 && abs(fu - 0.5) < 0.22) {
      albedo = ${hexVec(C.glass)} * 0.7; emit = warmLight * uNight * 0.8;
    }
    if (panel && abs(fu - 0.75) < 0.04 && abs(fv - 0.45) < 0.04) albedo = ${hexVec(C.gold)};
  }
} else if (m == 3) { // lamp
  albedo = base;
  emit = base * (0.25 + uNight * (aux == 1 ? 6.0 : 3.5));
} else if (m == 4 || m == 5) { // road centre line
  float along = m == 4 ? vWPos.x : vWPos.z;
  float across = m == 4 ? fract(vWPos.z) : fract(vWPos.x);
  float n = hash12(floor(vWPos.xz * 5.0)) - 0.5;
  albedo = base * (1.0 + n * 0.08);
  if (isTop && abs(across - 0.5) < 0.055 && fract(along / 3.0) < 0.55) albedo = ${hexVec(C.lineWhite)} * (0.95 + n * 0.1);
  rough = 0.8 - uWet * 0.55;
  snowMask = 0.45;
} else if (m == 6 || m == 7) { // zebra
  float along = m == 6 ? vWPos.z : vWPos.x;
  float across = m == 6 ? fract(vWPos.x) : fract(vWPos.z);
  float n = hash12(floor(vWPos.xz * 5.0)) - 0.5;
  albedo = base * (1.0 + n * 0.08);
  if (isTop && fract(along * 2.0) < 0.52 && abs(across - 0.5) < 0.36) albedo = ${hexVec(C.lineWhite)} * (0.95 + n * 0.1);
  rough = 0.8 - uWet * 0.55;
  snowMask = 0.45;
} else if (m == 23) { // asphalt
  float n = hash12(floor(vWPos.xz * 5.0)) - 0.5;
  albedo = base * (1.0 + n * 0.09 + jit * 0.03);
  rough = 0.82 - uWet * 0.55;
  snowMask = 0.45;
} else if (m == 22) { // sidewalk slabs
  albedo = base * (1.0 + jit * 0.05);
  bevel = mix(0.82, 1.0, smoothstep(0.0, 0.045, edge));
  rough = 0.85 - uWet * 0.4;
} else if (m == 17) { // paving: 2x2 tiles
  vec2 q = isTop ? vWPos.xz * 2.0 : vec2(hcoord, vcoord) * 2.0;
  vec2 fq = fract(q);
  float e2 = min(min(fq.x, 1.0 - fq.x), min(fq.y, 1.0 - fq.y));
  albedo = base * (1.0 + (hash12(floor(q)) - 0.5) * 0.12);
  bevel = mix(0.84, 1.0, smoothstep(0.0, 0.06, e2));
  rough = 0.8 - uWet * 0.4;
} else if (m == 15) { // brick
  if (isVert) {
    float row = floor(fv * 4.0);
    float bu = fract(hcoord * 2.0 + mod(row, 2.0) * 0.5);
    float bv = fract(fv * 4.0);
    bool mortar = bv < 0.12 || bu < 0.05;
    float bh = hash12(vec2(floor(hcoord * 2.0 + mod(row, 2.0) * 0.5), floor(vcoord * 4.0)));
    albedo = mortar ? base * 1.35 : base * (0.9 + bh * 0.18);
  } else albedo *= 1.0 + jit * 0.06;
  bevel = mix(0.92, 1.0, smoothstep(0.0, 0.05, edge));
} else if (m == 21) { // stonework: ashlar on vertical faces / mottled natural stone
  if (aux == 1) {
    float n = vnoise(vWPos.xz * 2.3 + vWPos.y * 1.7) - 0.5;
    albedo *= 1.0 + n * 0.16 + jit * 0.08;
    bevel = mix(0.86, 1.0, smoothstep(0.0, 0.07, edge));
  } else if (aux == 2) { // soil strata in the cut-away: soft, sediment-like
    vec2 q = isVert ? vec2(hcoord, vWPos.y) : vWPos.xz;
    float n = vnoise(q * vec2(0.9, 3.0)) - 0.5;
    float fine = hash12(floor(q * 4.0)) - 0.5;
    albedo *= 1.0 + n * 0.12 + fine * 0.05;
  } else if (isVert) {
    float row = floor(fv * 2.0);
    float bu = fract(hcoord + mod(row, 2.0) * 0.5);
    float bv = fract(fv * 2.0);
    bool joint = bv < 0.06 || bu < 0.03;
    albedo = joint ? base * 0.82 : base * (0.96 + 0.08 * hash12(vec2(floor(hcoord + mod(row, 2.0) * 0.5), floor(vcoord * 2.0))));
  } else albedo *= 1.0 + jit * 0.05;
} else if (m == 14) { // roof tiles / awnings
  if (aux == 1) { // striped awning
    float s = isVert ? fract(hcoord * 2.0) : fract((an.x > 0.5 ? vWPos.z : vWPos.x) * 2.0);
    albedo = s < 0.5 ? base : ${hexVec(C.trimWhite)};
  } else {
    float course = isTop ? fract(vWPos.x * 3.0 + vWPos.z * 3.0 * 0.0) : fract(fv * 3.0);
    albedo = base * (1.0 + jit * 0.08) * (course < 0.14 ? 0.82 : 1.0);
    float n = hash12(floor(vWPos.xz * 3.0 + vWPos.y * 7.0)) - 0.5;
    albedo *= 1.0 + n * 0.08;
  }
  bevel = mix(0.88, 1.0, smoothstep(0.0, 0.05, edge));
} else if (m == 16) { // planks
  float p = aux == 1 ? fract(vWPos.x * 3.0 + (an.x > 0.5 ? 0.0 : 0.0)) : fract(vcoord * 4.0);
  float pl = aux == 1 ? floor(vWPos.x * 3.0) : floor(vcoord * 4.0);
  albedo = base * (0.9 + 0.2 * hash12(vec2(pl, cell.z + cell.x))) * (p < 0.1 ? 0.75 : 1.0);
} else if (m == 8) { // foliage hedge / flower beds
  vec3 g = floor(vWPos * 5.0);
  float n = hash13(g);
  albedo = base * (0.78 + n * 0.42);
  if (aux > 0 && isTop && n > 0.62) {
    albedo = aux == 1 ? ${hexVec(C.flowerRed)} : aux == 2 ? ${hexVec(C.flowerYellow)} : ${hexVec(C.flowerPink)};
  }
  bevel = mix(0.85, 1.0, smoothstep(0.0, 0.08, edge));
  snowMask = isTop ? 0.8 : 0.0;
} else if (m == 12) { // crops
  if (isTop) {
    float rowc = fract(vWPos.z * 3.0);
    float n = hash12(floor(vWPos.xz * vec2(6.0, 3.0))) - 0.5;
    if (aux == 2) albedo = base * (rowc < 0.4 ? 0.8 : 1.05) * (1.0 + n * 0.1);
    else albedo = rowc < 0.32 ? ${hexVec(C.cropSoil)} * 0.9 : base * (1.0 + n * 0.22);
  } else albedo = base * 0.85;
} else if (m == 9 || m == 13) { // fences / railings (cut-out)
  if (kind == 2 && isVert) {
    float h = hcoord;
    if (m == 9) {
      bool picket = fract(h * 4.0 + 0.5) > 0.22 && fract(h * 4.0 + 0.5) < 0.78;
      bool rail = abs(fv - 0.25) < 0.06 || abs(fv - 0.58) < 0.06;
      if (!picket && !rail) discard;
    } else {
      bool bal = abs(fract(h * 5.0) - 0.5) < 0.12;
      bool rail = fv > 0.8 || fv < 0.1;
      if (!bal && !rail) discard;
      metal = 0.2; rough = 0.5;
    }
  }
  albedo = base * (1.0 + jit * 0.05);
  snowMask = 0.0;
} else if (m == 11) { // clock face (3x3 cells)
  if (isVert) {
    float ox = float(aux - (aux / 3) * 3) - 1.0;
    float oy = float(aux / 3) - 1.0;
    vec2 p = vec2(fu + ox, fv + oy) - 0.5;
    float r = length(p);
    vec3 stone = ${hexVec(C.wallStone)};
    vec3 ink = ${hexVec(0x2f2a26)};
    albedo = stone;
    if (r < 1.38) {
      albedo = base;
      if (r > 1.2) albedo = ${hexVec(C.gold)};
      float ang = atan(p.x, p.y);
      float tick = abs(fract(ang / 6.28318 * 12.0 + 0.5) - 0.5);
      if (r > 0.98 && r < 1.14 && tick < 0.06) albedo = ink;
      float hours = uTimeOfDay * 24.0;
      float ha = mod(hours, 12.0) / 12.0 * 6.28318;
      float ma = fract(hours) * 6.28318;
      float dh = segDist(p, vec2(0.0), vec2(sin(ha), cos(ha)) * 0.62);
      float dm = segDist(p, vec2(0.0), vec2(sin(ma), cos(ma)) * 0.95);
      if (dh < 0.07 || dm < 0.045 || r < 0.08) albedo = ink;
      else emit = ${hexVec(0xfff1d0)} * uNight * 0.9;
    }
    rough = 0.6;
  } else albedo = ${hexVec(C.wallStone)};
} else if (m == 19) { // solar
  vec2 q = fract(vWPos.xz * 3.0);
  albedo = (q.x < 0.08 || q.y < 0.08) ? ${hexVec(C.metal)} : base;
  rough = 0.2; metal = 0.3;
}

albedo *= bevel;
// baked ambient occlusion (0..3) — strong, soft-curved
float ao = vAO / 3.0;
float aoF = mix(0.42, 1.0, ao * ao * (3.0 - 2.0 * ao) * 0.6 + ao * 0.4);
albedo *= aoF;
// snow cover on upward faces
if (uSnow > 0.001 && snowMask > 0.0) {
  float sn = smoothstep(0.0, 1.0, uSnow * snowMask * (0.85 + 0.3 * hash12(floor(vWPos.xz * 4.0))));
  albedo = mix(albedo, ${hexVec(0xf1f4f7)} * aoF, sn);
  emit *= 1.0 - sn * 0.5;
}
// wet surfaces darken
albedo *= 1.0 - uWet * (isTop ? 0.22 : 0.08);
diffuseColor.rgb = albedo;
`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
roughnessFactor = rough;`,
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `#include <metalnessmap_fragment>
metalnessFactor = metal;`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
totalEmissiveRadiance += emit;`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
reflectedLight.indirectDiffuse *= mix(0.7, 1.0, ao);
{
  vec2 cq = vWPos.xz * 0.014 + uCloudOff;
  float cn = vnoise(cq) * 0.65 + vnoise(cq * 2.3 + 7.0) * 0.35;
  float cs = 1.0 - uCloud * smoothstep(0.5, 0.72, cn);
  reflectedLight.directDiffuse *= cs;
  reflectedLight.directSpecular *= cs;
}`,
      );
  };
  mat.customProgramCacheKey = () => (inst ? 'voxel-inst-v1' : 'voxel-v1');
  return mat;
}
