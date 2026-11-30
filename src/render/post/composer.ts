import * as THREE from 'three';

const FS_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

function fsMaterial(frag: string, uniforms: Record<string, THREE.IUniform>, blending: THREE.Blending = THREE.NoBlending) {
  return new THREE.ShaderMaterial({ vertexShader: FS_VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false, blending, glslVersion: null });
}

export interface PostSettings {
  bloom: number;
  bloomThreshold: number;
  dof: number;
  focusDist: number;
  tilt: number;
  exposure: number;
  saturation: number;
  vignette: number;
  grain: number;
  warmth: number;
}

/**
 * Diorama look: HDR scene → mip-chain bloom → depth + tilt DOF (half res) →
 * ACES + grade + vignette + grain.
 */
export class PostFX {
  private sceneRT: THREE.WebGLRenderTarget;
  private dofRT: THREE.WebGLRenderTarget;
  private bloomRTs: THREE.WebGLRenderTarget[] = [];
  private scene = new THREE.Scene();
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private quad: THREE.Mesh;
  private prefilter: THREE.ShaderMaterial;
  private down: THREE.ShaderMaterial;
  private up: THREE.ShaderMaterial;
  private dofMat: THREE.ShaderMaterial;
  private final: THREE.ShaderMaterial;
  enabled = true;
  readonly settings: PostSettings = {
    bloom: 0.55, bloomThreshold: 1.0, dof: 1, focusDist: 80, tilt: 0.55, exposure: 1, saturation: 1.12, vignette: 0.32, grain: 0.025, warmth: 0.04,
  };

  private hdr: boolean;

  constructor(private renderer: THREE.WebGLRenderer, w: number, h: number, opts: { samples?: number; bloomLevels?: number; dofTaps?: number } = {}) {
    // HDR targets need colour-buffer-float support (missing on some older phones): fall back to 8-bit
    const ext = renderer.extensions;
    this.hdr = ext.has('EXT_color_buffer_float') || ext.has('EXT_color_buffer_half_float');
    const type = this.hdr ? THREE.HalfFloatType : THREE.UnsignedByteType;
    const dt = new THREE.DepthTexture(w, h);
    dt.type = THREE.UnsignedIntType;
    this.sceneRT = new THREE.WebGLRenderTarget(w, h, { type, samples: opts.samples ?? 4, depthTexture: dt, depthBuffer: true });
    this.dofRT = new THREE.WebGLRenderTarget(Math.ceil(w / 2), Math.ceil(h / 2), { type, depthBuffer: false });
    if (!this.hdr) this.settings.bloomThreshold = 0.82;
    const levels = opts.bloomLevels ?? 6;
    const taps = opts.dofTaps ?? 28;
    for (let i = 0; i < levels; i++) {
      const rt = new THREE.WebGLRenderTarget(Math.max(1, w >> (i + 1)), Math.max(1, h >> (i + 1)), { type, depthBuffer: false });
      rt.texture.minFilter = rt.texture.magFilter = THREE.LinearFilter;
      this.bloomRTs.push(rt);
    }
    const tri = new THREE.BufferGeometry();
    tri.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.quad = new THREE.Mesh(tri);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);

    this.prefilter = fsMaterial(/* glsl */ `
      uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uThreshold;
      varying vec2 vUv;
      void main() {
        vec3 c = vec3(0.0);
        c += texture2D(tSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb;
        c += texture2D(tSrc, vUv + uTexel * vec2( 1.0, -1.0)).rgb;
        c += texture2D(tSrc, vUv + uTexel * vec2(-1.0,  1.0)).rgb;
        c += texture2D(tSrc, vUv + uTexel * vec2( 1.0,  1.0)).rgb;
        c *= 0.25;
        float l = max(c.r, max(c.g, c.b));
        float knee = uThreshold * 0.6;
        float soft = clamp(l - uThreshold + knee, 0.0, 2.0 * knee);
        soft = soft * soft / (4.0 * knee + 1e-4);
        float contrib = max(soft, l - uThreshold) / max(l, 1e-4);
        gl_FragColor = vec4(min(c * contrib, vec3(40.0)), 1.0);
      }`, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 1 } });
    this.down = fsMaterial(/* glsl */ `
      uniform sampler2D tSrc; uniform vec2 uTexel;
      varying vec2 vUv;
      void main() {
        vec3 c = texture2D(tSrc, vUv).rgb * 4.0;
        c += texture2D(tSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb;
        c += texture2D(tSrc, vUv + uTexel * vec2( 1.0, -1.0)).rgb;
        c += texture2D(tSrc, vUv + uTexel * vec2(-1.0,  1.0)).rgb;
        c += texture2D(tSrc, vUv + uTexel * vec2( 1.0,  1.0)).rgb;
        gl_FragColor = vec4(c / 8.0, 1.0);
      }`, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() } });
    this.up = fsMaterial(/* glsl */ `
      uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uWeight;
      varying vec2 vUv;
      void main() {
        vec3 c = vec3(0.0);
        c += texture2D(tSrc, vUv + uTexel * vec2(-1.0, 0.0)).rgb * 2.0;
        c += texture2D(tSrc, vUv + uTexel * vec2( 1.0, 0.0)).rgb * 2.0;
        c += texture2D(tSrc, vUv + uTexel * vec2(0.0, -1.0)).rgb * 2.0;
        c += texture2D(tSrc, vUv + uTexel * vec2(0.0,  1.0)).rgb * 2.0;
        c += texture2D(tSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb;
        c += texture2D(tSrc, vUv + uTexel * vec2( 1.0, -1.0)).rgb;
        c += texture2D(tSrc, vUv + uTexel * vec2(-1.0,  1.0)).rgb;
        c += texture2D(tSrc, vUv + uTexel * vec2( 1.0,  1.0)).rgb;
        gl_FragColor = vec4(c / 12.0 * uWeight, 1.0);
      }`, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uWeight: { value: 1 } }, THREE.AdditiveBlending);

    this.dofMat = fsMaterial(/* glsl */ `
      uniform sampler2D tColor; uniform sampler2D tDepth; uniform vec2 uTexel;
      uniform float uNear; uniform float uFar; uniform float uFocus; uniform float uAmount; uniform float uTilt;
      varying vec2 vUv;
      float linDepth(float d) { float z = d * 2.0 - 1.0; return (2.0 * uNear * uFar) / (uFar + uNear - z * (uFar - uNear)); }
      float coc(vec2 uv) {
        float d = linDepth(texture2D(tDepth, uv).r);
        float c = abs(d - uFocus) / (d + uFocus) * 2.6;
        float band = smoothstep(0.18, 0.95, abs(uv.y - 0.5) * 2.0) * uTilt;
        return clamp(max(c, band) * uAmount, 0.0, 1.0);
      }
      void main() {
        float c0 = coc(vUv);
        vec3 acc = texture2D(tColor, vUv).rgb;
        float wsum = 1.0;
        float r = c0 * 9.0;
        const float GA = 2.39996323;
        for (int i = 1; i < ${taps}; i++) {
          float fi = float(i);
          float rr = sqrt(fi / ${taps}.0) * r;
          vec2 o = vec2(cos(fi * GA), sin(fi * GA)) * rr * uTexel;
          vec2 uv = vUv + o;
          float cs = coc(uv);
          float w = smoothstep(0.0, 1.0, cs * 9.0 + 0.5 - rr * 0.0) ;
          w = max(w, 0.15);
          acc += texture2D(tColor, uv).rgb * w;
          wsum += w;
        }
        gl_FragColor = vec4(acc / wsum, c0);
      }`, {
      tColor: { value: null }, tDepth: { value: null }, uTexel: { value: new THREE.Vector2() },
      uNear: { value: 0.5 }, uFar: { value: 6000 }, uFocus: { value: 80 }, uAmount: { value: 1 }, uTilt: { value: 0.5 },
    });

    this.final = fsMaterial(/* glsl */ `
      uniform sampler2D tColor; uniform sampler2D tDof; uniform sampler2D tBloom;
      uniform float uBloom; uniform float uExposure; uniform float uSat; uniform float uVig; uniform float uGrain; uniform float uTime; uniform float uWarm;
      uniform vec2 uRes;
      varying vec2 vUv;
      vec3 aces(vec3 x) {
        const float a = 2.51; const float b = 0.03; const float c = 2.43; const float d = 0.59; const float e = 0.14;
        return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
      }
      float h12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
      void main() {
        vec3 sharp = texture2D(tColor, vUv).rgb;
        vec4 blur = texture2D(tDof, vUv);
        float m = smoothstep(0.08, 0.6, blur.a);
        vec3 c = mix(sharp, blur.rgb, m);
        c += texture2D(tBloom, vUv).rgb * uBloom;
        c *= uExposure;
        c = aces(c * 0.92);
        // grade: gentle warmth in highlights, cool shadows, a touch more saturation
        float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
        c += vec3(uWarm, uWarm * 0.35, -uWarm * 0.6) * smoothstep(0.35, 1.0, l);
        c += vec3(-0.012, 0.0, 0.02) * (1.0 - smoothstep(0.0, 0.35, l));
        c = mix(vec3(l), c, uSat);
        // vignette
        vec2 q = vUv - 0.5;
        q.x *= uRes.x / uRes.y;
        c *= 1.0 - uVig * smoothstep(0.35, 1.05, length(q));
        // linear → sRGB
        c = pow(max(c, 0.0), vec3(1.0 / 2.2));
        c += (h12(vUv * uRes + fract(uTime) * 91.7) - 0.5) * uGrain;
        gl_FragColor = vec4(c, 1.0);
      }`, {
      tColor: { value: null }, tDof: { value: null }, tBloom: { value: null }, uBloom: { value: 0.5 }, uExposure: { value: 1 },
      uSat: { value: 1.1 }, uVig: { value: 0.3 }, uGrain: { value: 0.02 }, uTime: { value: 0 }, uRes: { value: new THREE.Vector2(w, h) }, uWarm: { value: 0.03 },
    });
  }

  dispose() {
    for (const rt of [this.sceneRT, this.dofRT, ...this.bloomRTs]) { rt.depthTexture?.dispose(); rt.dispose(); }
    for (const m of [this.prefilter, this.down, this.up, this.dofMat, this.final]) m.dispose();
    this.quad.geometry.dispose();
  }

  setSize(w: number, h: number) {
    this.sceneRT.setSize(w, h);
    this.dofRT.setSize(Math.ceil(w / 2), Math.ceil(h / 2));
    this.bloomRTs.forEach((rt, i) => rt.setSize(Math.max(1, w >> (i + 1)), Math.max(1, h >> (i + 1))));
    (this.final.uniforms.uRes.value as THREE.Vector2).set(w, h);
  }

  private pass(mat: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null, clear = true) {
    this.quad.material = mat;
    this.renderer.setRenderTarget(target);
    if (clear) this.renderer.clear();
    this.renderer.render(this.scene, this.cam);
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, time: number) {
    const r = this.renderer;
    if (!this.enabled) {
      r.setRenderTarget(null);
      r.render(scene, camera);
      return;
    }
    const st = this.settings;
    const prevTM = r.toneMapping;
    r.toneMapping = THREE.NoToneMapping;
    r.setRenderTarget(this.sceneRT);
    r.clear();
    r.render(scene, camera);
    const autoClear = r.autoClear;
    r.autoClear = false;
    // bloom chain
    const b = this.bloomRTs;
    this.prefilter.uniforms.tSrc.value = this.sceneRT.texture;
    (this.prefilter.uniforms.uTexel.value as THREE.Vector2).set(1 / this.sceneRT.width, 1 / this.sceneRT.height);
    this.prefilter.uniforms.uThreshold.value = st.bloomThreshold;
    this.pass(this.prefilter, b[0]);
    for (let i = 1; i < b.length; i++) {
      this.down.uniforms.tSrc.value = b[i - 1].texture;
      (this.down.uniforms.uTexel.value as THREE.Vector2).set(1 / b[i - 1].width, 1 / b[i - 1].height);
      this.pass(this.down, b[i]);
    }
    for (let i = b.length - 1; i > 0; i--) {
      this.up.uniforms.tSrc.value = b[i].texture;
      (this.up.uniforms.uTexel.value as THREE.Vector2).set(1 / b[i].width, 1 / b[i].height);
      this.up.uniforms.uWeight.value = 1.0;
      this.pass(this.up, b[i - 1], false);
    }
    // depth of field (half res)
    const dm = this.dofMat.uniforms;
    dm.tColor.value = this.sceneRT.texture;
    dm.tDepth.value = this.sceneRT.depthTexture;
    (dm.uTexel.value as THREE.Vector2).set(1 / this.sceneRT.width, 1 / this.sceneRT.height);
    dm.uNear.value = camera.near;
    dm.uFar.value = camera.far;
    dm.uFocus.value = st.focusDist;
    dm.uAmount.value = st.dof;
    dm.uTilt.value = st.tilt;
    this.pass(this.dofMat, this.dofRT);
    // final
    const fu = this.final.uniforms;
    fu.tColor.value = this.sceneRT.texture;
    fu.tDof.value = this.dofRT.texture;
    fu.tBloom.value = b[0].texture;
    fu.uBloom.value = st.bloom;
    fu.uExposure.value = st.exposure;
    fu.uSat.value = st.saturation;
    fu.uVig.value = st.vignette;
    fu.uGrain.value = st.grain;
    fu.uWarm.value = st.warmth;
    fu.uTime.value = time;
    this.pass(this.final, null);
    r.autoClear = autoClear;
    r.toneMapping = prevTM;
  }
}
