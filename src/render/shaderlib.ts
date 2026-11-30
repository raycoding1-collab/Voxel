import { Color, Vector2 } from 'three';
/** Shared GLSL snippets. */
export const GLSL_HASH = /* glsl */ `
float hash13(vec3 p3) {
  p3 = fract(p3 * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash12(i), b = hash12(i + vec2(1.0, 0.0));
  float c = hash12(i + vec2(0.0, 1.0)), d = hash12(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
vec3 srgb2lin(vec3 c) { return pow(c, vec3(2.2)); }
`;

/** Uniforms shared by every material that reacts to time/weather. */
export interface EnvUniforms {
  uTime: { value: number };
  uTimeOfDay: { value: number };
  uNight: { value: number };
  uWindowLit: { value: number };
  uSnow: { value: number };
  uWet: { value: number };
  uWind: { value: number };
  uSeason: { value: number };
  uSkyTint: { value: import('three').Color };
  uCloud: { value: number };
  uCloudOff: { value: import('three').Vector2 };
}

export function createEnvUniforms(): EnvUniforms {
  return {
    uTime: { value: 0 },
    uTimeOfDay: { value: 0.3 },
    uNight: { value: 0 },
    uWindowLit: { value: 0 },
    uSnow: { value: 0 },
    uWet: { value: 0 },
    uWind: { value: 0.3 },
    uSeason: { value: 0 },
    uSkyTint: { value: new Color(0.6, 0.72, 0.85) },
    uCloud: { value: 0.3 },
    uCloudOff: { value: new Vector2() },
  };
}
