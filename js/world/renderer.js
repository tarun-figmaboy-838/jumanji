// =====================================================================
// RENDERER - WebGL renderer, scene, camera, sky, sun and fog; per-scene light presets that blend
// as the player moves; vertical lens shift for framing gates; adaptive pixel ratio.
// =====================================================================
import * as THREE from '../vendor/three/three.module.min.js';
import { clamp, damp, lerp } from '../core/util.js';

/** Light presets: sun direction (world, toward the sun), colours, fog. Keys match chamber scene ids. */
export const PRESETS = {
  // evening: a low warm sun, golden-orange horizon, deep blue zenith. Each chamber keeps its own light direction.
  // c2..c8 are the enclosed temple halls: a steep warm key from above-behind (the roof casts no shadow), warm
  // bounce from the torchlit stone (hemi ground lights the coffered ceiling), short warm-dark fog.
  ridge: { sun: [-0.35, 0.22, -0.9], sunC: 0xffb36b, sunI: 2.7, sky: 0x9fb2d4, gnd: 0x2e3a24, hemiI: 1.22, fog: 0xe2b08c, near: 50, far: 360, top: 0x2b4886, hor: 0xffb47a, exp: 1.22 },
  c1: { sun: [-0.6, 0.28, -0.75], sunC: 0xffbb78, sunI: 2.7, sky: 0xa6b6d2, gnd: 0x34402a, hemiI: 1.22, fog: 0xd8ae8e, near: 26, far: 200, top: 0x30508c, hor: 0xffbc84, exp: 1.22 },
  c2: { sun: [0.3, 0.82, 0.48], sunC: 0xffc286, sunI: 1.3, sky: 0xd0a272, gnd: 0xbaa892, hemiI: 1.5, fog: 0x4c3628, near: 14, far: 90, top: 0x3a5888, hor: 0xf4b888, exp: 1.3 },
  c3: { sun: [0.4, 0.8, 0.45], sunC: 0xffbe84, sunI: 1.25, sky: 0xc89e78, gnd: 0xb0a492, hemiI: 1.45, fog: 0x3e342e, near: 16, far: 100, top: 0x2d4a88, hor: 0xffa868, exp: 1.3 },
  c4: { sun: [-0.35, 0.82, 0.45], sunC: 0xffc080, sunI: 1.3, sky: 0xd2a476, gnd: 0xb8a690, hemiI: 1.5, fog: 0x4e3826, near: 14, far: 90, top: 0x33528e, hor: 0xffb27a, exp: 1.3 },
  c5: { sun: [0.2, 0.85, 0.5], sunC: 0xffca86, sunI: 1.45, sky: 0xd8ac78, gnd: 0xbcaa92, hemiI: 1.55, fog: 0x56402a, near: 18, far: 110, top: 0x2e4f90, hor: 0xffc188, exp: 1.28 },
  c6: { sun: [0.1, 0.85, 0.5], sunC: 0xffcc96, sunI: 1.2, sky: 0xc2a07e, gnd: 0xa8a496, hemiI: 1.5, fog: 0x34403a, near: 14, far: 95, top: 0x3a598a, hor: 0xf0c098, exp: 1.32 },
  c7: { sun: [0.35, 0.82, 0.45], sunC: 0xffbf82, sunI: 1.3, sky: 0xc8a27a, gnd: 0xb2a492, hemiI: 1.5, fog: 0x3e3a32, near: 16, far: 100, top: 0x2f4f8a, hor: 0xffae78, exp: 1.3 },
  c8: { sun: [0.05, 0.85, 0.52], sunC: 0xffb87a, sunI: 1.4, sky: 0xd6a478, gnd: 0xbca690, hemiI: 1.55, fog: 0x553a2c, near: 18, far: 110, top: 0x394a8a, hor: 0xff9c64, exp: 1.28 },
  // the treasure vault behind gate 8: enclosed, no sun; warm interior light from above, a dark warm haze in depth
  exit: { sun: [0.15, 0.9, 0.4], sunC: 0xffb978, sunI: 0.25, sky: 0xf3dcc0, gnd: 0x26372e, hemiI: 1.2, fog: 0x2a1b0e, near: 16, far: 70, top: 0x1e2c30, hor: 0x6b4a2c, exp: 1.12 },
};

const SKY_VS = `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = modelViewMatrix*vec4(position,1.0); gl_Position = projectionMatrix*p; gl_Position.z = gl_Position.w; }`;
const SKY_FS = `
uniform vec3 uTop; uniform vec3 uHor; uniform vec3 uFog; uniform vec3 uSunDir; uniform vec3 uSunC; uniform float uTime;
varying vec3 vDir;
float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y); }
float fbm(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++){ s += a * n2(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; } return s; }
void main(){
  vec3 d = normalize(vDir);
  float h = d.y, hh = clamp(h, 0.0, 1.0);
  vec3 sd = normalize(uSunDir);
  float s = max(dot(d, sd), 0.0);
  // evening gradient: warm horizon, a rose band, deep blue zenith
  vec3 rose = mix(uHor, uTop, 0.45) + vec3(0.10, 0.015, 0.05);
  vec3 col = mix(uHor, rose, smoothstep(0.0, 0.2, hh));
  col = mix(col, uTop, smoothstep(0.14, 0.72, hh));
  col += uSunC * (pow(s, 5.0) * 0.32 + pow(s, 48.0) * 0.55) * (1.0 - hh * 0.55);
  // drifting clouds on a high plane, lit from the low sun
  if (h > 0.0) {
    vec2 uv = d.xz / (h + 0.09) * 1.3 + vec2(uTime * 0.004, uTime * 0.0016);
    float c = fbm(uv * 0.85);
    float cov = smoothstep(0.44, 0.76, c) * smoothstep(0.0, 0.14, h);
    float lit = clamp(pow(s, 3.0) * 1.5 + (1.0 - hh) * 0.4, 0.0, 1.0);
    vec3 shade = mix(vec3(0.42, 0.36, 0.48), uTop * 0.7 + vec3(0.18, 0.12, 0.16), 0.5);
    vec3 cc = mix(shade, uSunC * 1.2 + vec3(0.16, 0.08, 0.05), lit);
    cc += uSunC * pow(s, 10.0) * (1.0 - smoothstep(0.55, 0.8, c)) * 0.9;
    col = mix(col, cc, cov * 0.88);
  }
  col += uSunC * smoothstep(0.99935, 0.99975, s) * 5.0;
  col = mix(col, uFog, smoothstep(0.05, -0.10, h));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class World3D {
  constructor(canvas) {
    const coarse = matchMedia('(pointer: coarse)').matches;
    this.mobile = coarse && Math.min(screen.width, screen.height) < 900;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', stencil: false });
    const r = this.renderer;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.0;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.localClippingEnabled = false;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.05, 1400);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);
    this.lensShift = 0;

    // lights
    this.hemi = new THREE.HemisphereLight(0xcfe8e0, 0x3a5a2c, 1.0);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xffe2b0, 2.6);
    this.sun.castShadow = true;
    const sc = this.sun.shadow.camera;
    sc.left = -26; sc.right = 26; sc.top = 26; sc.bottom = -26; sc.near = 1; sc.far = 160;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.035;
    this.sun.shadow.mapSize.set(this.mobile ? 1024 : 2048, this.mobile ? 1024 : 2048);
    this.scene.add(this.sun, this.sun.target);
    this.sunFocus = new THREE.Vector3();

    // sky + fog
    this.skyU = { uTop: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uFog: { value: new THREE.Color() }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunC: { value: new THREE.Color() }, uTime: { value: 0 } };
    const skyMat = new THREE.ShaderMaterial({ uniforms: this.skyU, vertexShader: SKY_VS, fragmentShader: SKY_FS, side: THREE.BackSide, depthWrite: false, fog: false });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(1000, 32, 16), skyMat);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -10;
    this.scene.add(this.sky);
    this.scene.fog = new THREE.Fog(0xbcd8cf, 40, 300);

    // current light state, blended toward targets
    this.cur = this._presetState(PRESETS.ridge);
    this.target = this._presetState(PRESETS.ridge);
    this._applyLight();

    // adaptive quality
    this.dprCap = Math.min(window.devicePixelRatio || 1, this.mobile ? 2 : 2);
    this.dpr = Math.min(this.dprCap, this.mobile ? 1.5 : 2);
    this.dprFloor = this.mobile ? 0.75 : 1;
    this.frameMs = 16.7;
    this.slowFor = 0; this.fastFor = 0;
    this.fps = 60;
    this.width = 1; this.height = 1;
    this.onResize = null;
    this.resize();
    addEventListener('resize', () => this.resize());
  }

  _presetState(p) {
    return {
      sun: new THREE.Vector3(...p.sun).normalize(), sunC: new THREE.Color(p.sunC), sunI: p.sunI,
      sky: new THREE.Color(p.sky), gnd: new THREE.Color(p.gnd), hemiI: p.hemiI,
      fog: new THREE.Color(p.fog), near: p.near, far: p.far, top: new THREE.Color(p.top), hor: new THREE.Color(p.hor), exp: p.exp,
    };
  }

  /** blend lights toward a preset id (or instantly when snap) */
  setPreset(id, snap = false) {
    const p = PRESETS[id] || PRESETS.c1;
    this.target = this._presetState(p);
    this.presetId = id;
    if (snap) { this.cur = this._presetState(p); this._applyLight(); }
  }

  /** blend between two presets by w (0..1): used across doorways */
  blendPresets(a, b, w) {
    const A = this._presetState(PRESETS[a] || PRESETS.c1), B = this._presetState(PRESETS[b] || PRESETS.c1);
    const t = this.target;
    t.sun.copy(A.sun).lerp(B.sun, w).normalize(); t.sunC.copy(A.sunC).lerp(B.sunC, w); t.sunI = lerp(A.sunI, B.sunI, w);
    t.sky.copy(A.sky).lerp(B.sky, w); t.gnd.copy(A.gnd).lerp(B.gnd, w); t.hemiI = lerp(A.hemiI, B.hemiI, w);
    t.fog.copy(A.fog).lerp(B.fog, w); t.near = lerp(A.near, B.near, w); t.far = lerp(A.far, B.far, w);
    t.top.copy(A.top).lerp(B.top, w); t.hor.copy(A.hor).lerp(B.hor, w); t.exp = lerp(A.exp, B.exp, w);
  }

  _applyLight() {
    const c = this.cur;
    this.sun.color.copy(c.sunC); this.sun.intensity = c.sunI;
    this.hemi.color.copy(c.sky); this.hemi.groundColor.copy(c.gnd); this.hemi.intensity = c.hemiI;
    this.scene.fog.color.copy(c.fog); this.scene.fog.near = c.near; this.scene.fog.far = c.far;
    this.skyU.uTop.value.copy(c.top); this.skyU.uHor.value.copy(c.hor); this.skyU.uFog.value.copy(c.fog);
    this.skyU.uSunDir.value.copy(c.sun); this.skyU.uSunC.value.copy(c.sunC).multiplyScalar(0.9);
    this.renderer.toneMappingExposure = c.exp;
  }

  updateLight(dt) {
    const c = this.cur, t = this.target, k = 1 - Math.exp(-1.8 * dt);
    c.sun.lerp(t.sun, k).normalize(); c.sunC.lerp(t.sunC, k); c.sunI = lerp(c.sunI, t.sunI, k);
    c.sky.lerp(t.sky, k); c.gnd.lerp(t.gnd, k); c.hemiI = lerp(c.hemiI, t.hemiI, k);
    c.fog.lerp(t.fog, k); c.near = lerp(c.near, t.near, k); c.far = lerp(c.far, t.far, k);
    c.top.lerp(t.top, k); c.hor.lerp(t.hor, k); c.exp = lerp(c.exp, t.exp, k);
    this._applyLight();
    // sun shadow follows a point ahead of the camera, snapped to texels to avoid shimmering
    const cam = this.camera, f = this.sunFocus;
    cam.getWorldDirection(f).multiplyScalar(12).add(cam.position);
    const step = 52 / this.sun.shadow.mapSize.x;
    f.x = Math.round(f.x / step) * step; f.z = Math.round(f.z / step) * step; f.y = Math.round(f.y / step) * step;
    this.sun.target.position.copy(f);
    this.sun.position.copy(c.sun).multiplyScalar(70).add(f);
    this.sky.position.copy(cam.position);
    this.skyU.uTime.value += dt;
  }

  resize() {
    const w = Math.max(1, innerWidth), h = Math.max(1, innerHeight);
    this.width = w; this.height = h;
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setSize(w, h, false);
    const a = w / h;
    this.camera.aspect = a;
    // keep a horizontal field of view near 84 deg on wide screens, widen vertically on tall ones
    const hf = 84 * Math.PI / 180;
    const vf = 2 * Math.atan(Math.tan(hf / 2) / a) * 180 / Math.PI;
    this.camera.fov = clamp(vf, 50, 74);
    this.applyProjection();
    if (this.onResize) this.onResize(w, h);
  }

  /** projection with vertical lens shift (keeps vertical lines vertical while framing gates) */
  applyProjection() {
    this.camera.updateProjectionMatrix();
    this.camera.projectionMatrix.elements[9] = this.lensShift;
    this.camera.projectionMatrixInverse.copy(this.camera.projectionMatrix).invert();
  }

  setLensShift(k) {
    if (Math.abs(k - this.lensShift) < 1e-5) return;
    this.lensShift = k;
    this.applyProjection();
  }

  /** adaptive pixel ratio: measured frame time drives the resolution, never the diagrams (DOM) */
  adapt(dtReal) {
    const ms = dtReal * 1000;
    this.frameMs = this.frameMs * 0.92 + ms * 0.08;
    this.fps = 1000 / this.frameMs;
    if (this.frameMs > 21.5) { this.slowFor += dtReal; this.fastFor = 0; } else if (this.frameMs < 14.5) { this.fastFor += dtReal; this.slowFor = 0; } else { this.slowFor = 0; this.fastFor = 0; }
    if (this.slowFor > 1.5 && this.dpr > this.dprFloor) { this.dpr = Math.max(this.dprFloor, this.dpr - 0.25); this.slowFor = 0; this.resize(); }
    else if (this.fastFor > 5 && this.dpr < this.dprCap) { this.dpr = Math.min(this.dprCap, this.dpr + 0.25); this.fastFor = 0; this.resize(); }
  }

  render() { this.renderer.render(this.scene, this.camera); }
}

export { THREE };
