// =====================================================================
// VAULT FX - the live light of the treasure vault (js/world/vault.js), each family in ONE draw call:
//   GlowBatch  camera-facing additive glows (or flat floor pools) from a 2x2 atlas, rebuilt every frame
//   Beams      the eight crystals' light beams shooting into the golden gem (instanced soft cylinders)
//   Shaft      the light shaft from the lantern sun down onto the plinth (soft additive cone)
//   Dust       gold dust drifting in the hall, swirling up the shaft once it shines (GPU-animated points)
//   Flames     the temple's own torch flames (temple.js torchMaterial), each torch ignited on its own
// All time-based (uTime from the world clock); nothing here allocates per frame.
// =====================================================================
import * as THREE from '../vendor/three/three.module.min.js';
import { uniforms } from './materials.js';
import { rng, TAU } from '../core/util.js';

/** the glow atlas: 2x2 cells of white light on black, drawn once per vault (owned and disposed by it).
 *  0 soft blob, 1 four-point glint, 2 thin ring, 3 soft rays */
export function glowAtlas() {
  const S = 512, C = S / 2, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, S, S);
  const R = C * 0.46; // content stays inside its cell (mipmaps never bleed into a neighbour)
  const cell = (i, draw) => { g.save(); g.translate((i % 2) * C + C / 2, Math.floor(i / 2) * C + C / 2); draw(); g.restore(); };
  const radial = (stops) => { const gr = g.createRadialGradient(0, 0, 0, 0, 0, R); stops.forEach(([o, a]) => gr.addColorStop(o, `rgba(255,255,255,${a})`)); return gr; };
  cell(0, () => { g.fillStyle = radial([[0, 1], [0.2, 0.62], [0.5, 0.2], [1, 0]]); g.fillRect(-R, -R, 2 * R, 2 * R); });
  cell(1, () => {
    g.fillStyle = radial([[0, 1], [0.1, 0.55], [0.32, 0.08], [1, 0]]); g.fillRect(-R, -R, 2 * R, 2 * R);
    g.globalCompositeOperation = 'lighter';
    for (const [w, h] of [[R * 0.05, R], [R, R * 0.05]]) {
      const gr = g.createRadialGradient(0, 0, 0, 0, 0, Math.max(w, h)); gr.addColorStop(0, 'rgba(255,255,255,0.95)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.beginPath(); g.ellipse(0, 0, w, h, 0, 0, TAU); g.fill();
    }
  });
  cell(2, () => { g.fillStyle = radial([[0, 0], [0.62, 0], [0.8, 0.85], [0.86, 1], [0.93, 0.35], [1, 0]]); g.fillRect(-R, -R, 2 * R, 2 * R); });
  cell(3, () => {
    const r = rng(41); g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 16; i++) {
      const a = i / 16 * TAU + r.range(-0.07, 0.07), len = R * r.range(0.62, 1), w = r.range(0.035, 0.07);
      const gr = g.createLinearGradient(0, 0, Math.cos(a) * len, Math.sin(a) * len);
      gr.addColorStop(0, 'rgba(255,255,255,0.85)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(a - w) * len, Math.sin(a - w) * len); g.lineTo(Math.cos(a + w) * len, Math.sin(a + w) * len); g.closePath(); g.fill();
    }
  });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.NoColorSpace; t.anisotropy = 1;
  return t;
}
export const CELL = { blob: 0, glint: 1, ring: 2, rays: 3 };

// ---------------------------------------------------------------- glow batch
const GLOW_VS = `
attribute vec3 iPos; attribute vec3 iCol; attribute vec3 iMisc; // misc: size (m), rotation, atlas cell
varying vec2 vUv; varying vec3 vCol;
void main(){
  float c = cos(iMisc.y), s = sin(iMisc.y);
  vec2 q = mat2(c, s, -s, c) * position.xy * iMisc.x;
  #ifdef FLAT
    vec4 mv = modelViewMatrix * vec4(iPos + vec3(q.x, 0.0, q.y), 1.0);
  #else
    vec4 mv = modelViewMatrix * vec4(iPos, 1.0);
    mv.xy += q;
  #endif
  gl_Position = projectionMatrix * mv;
  vUv = (uv + vec2(mod(iMisc.z, 2.0), 1.0 - floor(iMisc.z / 2.0))) * 0.5;
  vCol = iCol;
}`;
const GLOW_FS = `
uniform sampler2D map; varying vec2 vUv; varying vec3 vCol;
void main(){
  gl_FragColor = vec4(vCol * texture2D(map, vUv).r, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class GlowBatch {
  /** max: instances; map: glowAtlas(); flat: lie on the floor (local xz) instead of facing the camera */
  constructor(max, map, { flat = false, order = 9 } = {}) {
    const quad = new THREE.PlaneGeometry(1, 1), g = this.geo = new THREE.InstancedBufferGeometry();
    g.index = quad.index; g.setAttribute('position', quad.attributes.position); g.setAttribute('uv', quad.attributes.uv);
    this.max = max; this.n = 0;
    this.pos = new Float32Array(max * 3); this.col = new Float32Array(max * 3); this.misc = new Float32Array(max * 3);
    this.aPos = new THREE.InstancedBufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.aCol = new THREE.InstancedBufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage);
    this.aMisc = new THREE.InstancedBufferAttribute(this.misc, 3).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('iPos', this.aPos); g.setAttribute('iCol', this.aCol); g.setAttribute('iMisc', this.aMisc);
    g.instanceCount = 0;
    this.mat = new THREE.ShaderMaterial({ uniforms: { map: { value: map } }, vertexShader: GLOW_VS, fragmentShader: GLOW_FS, defines: flat ? { FLAT: '' } : {},
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    this.mesh = new THREE.Mesh(g, this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = order;
  }
  begin() { this.n = 0; }
  /** one glow at local (x, y, z): colour (linear, times intensity), size in metres, rotation, atlas cell */
  add(x, y, z, r, g, b, size, rot = 0, cell = 0) {
    if (this.n >= this.max || size <= 1e-4 || r + g + b <= 1e-4) return;
    const i = this.n++ * 3;
    this.pos[i] = x; this.pos[i + 1] = y; this.pos[i + 2] = z;
    this.col[i] = r; this.col[i + 1] = g; this.col[i + 2] = b;
    this.misc[i] = size; this.misc[i + 1] = rot; this.misc[i + 2] = cell;
  }
  /** add with a THREE.Color times k */
  addC(p, c, k, size, rot = 0, cell = 0) { this.add(p.x, p.y, p.z, c.r * k, c.g * k, c.b * k, size, rot, cell); }
  end() {
    this.geo.instanceCount = this.n;
    for (const a of [this.aPos, this.aCol, this.aMisc]) { a.clearUpdateRanges(); a.addUpdateRange(0, Math.max(1, this.n) * 3); a.needsUpdate = true; }
  }
  dispose() { this.geo.dispose(); this.mat.dispose(); }
}

// ---------------------------------------------------------------- beams
const BEAM_VS = `
attribute vec3 color;                                  // r: beam index / 8, g: 1 = the wide soft glow
uniform float uProg[8]; uniform float uAmp[8]; uniform vec3 uCol[8];
varying float vY; varying float vP; varying float vA; varying vec3 vC; varying vec3 vN; varying vec3 vV;
void main(){
  int i = int(color.r * 8.0 + 0.5);
  vY = uv.x; vP = uProg[i]; vA = uAmp[i] * (color.g > 0.5 ? 0.35 : 1.5); vC = uCol[i];
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal); vV = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;
const BEAM_FS = `
uniform float uTime; varying float vY; varying float vP; varying float vA; varying vec3 vC; varying vec3 vN; varying vec3 vV;
void main(){
  float f = abs(dot(normalize(vN), normalize(vV)));
  float body = smoothstep(vP, vP - 0.05, vY) * smoothstep(0.0, 0.05, vY) * smoothstep(1.0, 0.94, vY);
  float head = exp(-pow((vY - vP) * 18.0, 2.0)) * step(0.001, vP) * (1.0 - step(0.999, vP));
  float pulse = 0.7 + 0.3 * sin(vY * 30.0 - uTime * 9.0);
  vec3 c = vC * vA * f * f * (body * pulse + head * 2.6);
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** the crystals' light: an arc of each crystal's colour rising from it and falling into the gem (a thin bright core
 *  and a soft glow per beam), all merged into one mesh; per-beam head position, brightness and colour are uniforms */
export class Beams {
  /** list: [{ a: from, b: to, lift: metres the arc rises above the chord, c: THREE.Color }] (max 8), local points */
  constructor(list, merge) {
    const parts = [];
    list.forEach((L, i) => {
      const ctrl = L.a.clone().lerp(L.b, 0.5); ctrl.y += L.lift;
      const curve = new THREE.QuadraticBezierCurve3(L.a, ctrl, L.b);
      [[0.018, 0], [0.06, 1]].forEach(([w, layer]) => {
        const g = new THREE.TubeGeometry(curve, 40, w, 6, false), n = g.attributes.position.count, col = new Float32Array(n * 3);
        for (let k = 0; k < n; k++) { col[k * 3] = i / 8; col[k * 3 + 1] = layer; }
        g.setAttribute('color', new THREE.BufferAttribute(col, 3)); parts.push(g);
      });
    });
    this.geo = merge(parts); parts.forEach((g) => g.dispose());
    this.n = list.length;
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uTime: uniforms.uTime, uProg: { value: new Array(8).fill(0) }, uAmp: { value: new Array(8).fill(0) }, uCol: { value: Array.from({ length: 8 }, (_, i) => (list[i] ? list[i].c.clone() : new THREE.Color())) } },
      vertexShader: BEAM_VS, fragmentShader: BEAM_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    this.mesh = new THREE.Mesh(this.geo, this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 8;
  }
  /** beam i: head 0..1 (travelling from the crystal into the gem) and brightness */
  state(i, prog, amp) { this.mat.uniforms.uProg.value[i] = prog; this.mat.uniforms.uAmp.value[i] = amp; }
  commit() { this.mesh.visible = this.mat.uniforms.uAmp.value.some((a) => a > 1e-3); }
  dispose() { this.geo.dispose(); this.mat.dispose(); }
}

// ---------------------------------------------------------------- light shaft
const SHAFT_VS = `
varying float vY; varying vec3 vN; varying vec3 vV; varying float vA;
void main(){
  vY = position.y + 0.5; vA = atan(position.x, position.z);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal); vV = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;
const SHAFT_FS = `
uniform float uTime; uniform float uReach; uniform float uAmp; uniform vec3 uCol;
varying float vY; varying vec3 vN; varying vec3 vV; varying float vA;
void main(){
  float f = abs(dot(normalize(vN), normalize(vV)));
  float soft = pow(f, 1.6);
  float reach = smoothstep(1.0 - uReach - 0.12, 1.0 - uReach + 0.02, vY);          // descends from the top (vY = 1)
  float fade = smoothstep(0.0, 0.3, vY) * (0.55 + 0.45 * vY);
  float streak = 0.82 + 0.18 * sin(vA * 7.0 + uTime * 0.5) * sin(vA * 3.0 - uTime * 0.33 + vY * 2.0);
  gl_FragColor = vec4(uCol * uAmp * soft * reach * fade * streak, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Shaft {
  /** top / bottom: local points; rTop, rBot: radii */
  constructor(top, bottom, rTop, rBot, color) {
    const H = top.y - bottom.y;
    this.geo = new THREE.CylinderGeometry(rTop, rBot, 1, 28, 1, true);   // unit height (the shader's 0..1), scaled to H
    this.mat = new THREE.ShaderMaterial({ uniforms: { uTime: uniforms.uTime, uReach: { value: 0 }, uAmp: { value: 0 }, uCol: { value: new THREE.Color(color) } },
      vertexShader: SHAFT_VS, fragmentShader: SHAFT_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    this.mesh = new THREE.Mesh(this.geo, this.mat); this.mesh.position.set(bottom.x, bottom.y + H / 2, bottom.z); this.mesh.scale.y = H; this.mesh.renderOrder = 7; this.mesh.frustumCulled = false;
  }
  set(reach, amp) { this.mat.uniforms.uReach.value = reach; this.mat.uniforms.uAmp.value = amp; this.mesh.visible = amp > 1e-3 && reach > 1e-3; }
  dispose() { this.geo.dispose(); this.mat.dispose(); }
}

// ---------------------------------------------------------------- gold dust
const DUST_VS = `
uniform float uTime; uniform float uScale; uniform float uSize; uniform float uSwirl; uniform vec3 uAxis; uniform float uAxisH;
attribute vec4 aRnd; varying float vTw;
void main(){
  vec3 p = position;
  float t = uTime * (0.5 + aRnd.x * 0.5);
  p.x += sin(t * 0.35 + aRnd.y * 6.283) * 0.55;
  p.z += cos(t * 0.3 + aRnd.z * 6.283) * 0.55;
  p.y += sin(t * 0.22 + aRnd.w * 6.283) * 0.35;
  if (aRnd.w < 0.4) {                                   // these motes join the swirl up the light shaft
    float a = aRnd.y * 6.283 + uTime * (0.45 + aRnd.x * 0.5);
    float r = 0.35 + aRnd.z * 1.0;
    float h = fract(aRnd.x + uTime * (0.03 + aRnd.y * 0.04));
    vec3 q = uAxis + vec3(cos(a) * r * (1.0 - h * 0.4), h * uAxisH, sin(a) * r * (1.0 - h * 0.4));
    p = mix(p, q, uSwirl * smoothstep(0.0, 0.12, h) * smoothstep(1.0, 0.85, h));
  }
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vTw = 0.55 + 0.45 * sin(uTime * (2.0 + aRnd.z * 3.0) + aRnd.y * 40.0);
  gl_PointSize = uSize * (0.6 + aRnd.x * 0.8) * uScale / max(0.3, -mv.z);
  gl_Position = projectionMatrix * mv;
}`;
const DUST_FS = `
uniform vec3 uCol; uniform float uAmp; varying float vTw;
void main(){
  vec2 d = gl_PointCoord - 0.5; float r = dot(d, d) * 4.0;
  float a = exp(-r * 3.2) * (1.0 - smoothstep(0.7, 1.0, r));
  gl_FragColor = vec4(uCol * uAmp * vTw * a, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Dust {
  /** n motes in the local box [x0..x1, y0..y1, z0..z1]; axis: the shaft's foot (local), axisH: its height */
  constructor(n, box, axis, axisH, color) {
    const R = rng(73), pos = new Float32Array(n * 3), rnd = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = R.range(box[0], box[1]); pos[i * 3 + 1] = R.range(box[2], box[3]); pos[i * 3 + 2] = R.range(box[4], box[5]);
      for (let k = 0; k < 4; k++) rnd[i * 4 + k] = R();
    }
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); this.geo.setAttribute('aRnd', new THREE.BufferAttribute(rnd, 4));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uTime: uniforms.uTime, uScale: { value: 400 }, uSize: { value: 0.045 }, uSwirl: { value: 0 }, uAxis: { value: axis.clone() }, uAxisH: { value: axisH }, uCol: { value: new THREE.Color(color) }, uAmp: { value: 0.5 } },
      vertexShader: DUST_VS, fragmentShader: DUST_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    this.mesh = new THREE.Points(this.geo, this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 9;
  }
  set(scale, amp, swirl) { const u = this.mat.uniforms; u.uScale.value = scale; u.uAmp.value = amp; u.uSwirl.value = swirl; }
  dispose() { this.geo.dispose(); this.mat.dispose(); }
}

// ---------------------------------------------------------------- torch flames
/** the temple's own living flames (js/world/temple.js torchMaterial: the same flames, halos and wall glows as
 *  chambers 2..8), one draw call for the whole vault, each torch lit on its own (set(i, k, grow): 0 = out).
 *  list: [{ p: Vector3, size, wall: { c, right, up } | null }]. The material is the temple's shared one: never
 *  disposed here. */
export class Flames {
  constructor(list, material) {
    const pos = [], corner = [], info = [], idx = [];
    this.slots = [];
    const vert = (p, cx, cy, inf) => { pos.push(p.x, p.y, p.z); corner.push(cx, cy); info.push(...inf); };
    const quad4 = (pts, inf) => { const b = pos.length / 3; pts.forEach(([p, cx, cy]) => vert(p, cx, cy, inf)); idx.push(b, b + 1, b + 2, b, b + 2, b + 3); };
    const C4 = [[-1, -1], [1, -1], [1, 1], [-1, 1]], q = new THREE.Vector3();
    list.forEach((f, i) => {
      const v0 = pos.length / 3, ph = (i * 2.399) % TAU;
      quad4(C4.map(([cx, cy]) => [f.p, cx, cy]), [f.size, 0, ph, 1.0]);                                   // the flame
      const hp = f.p.clone(); hp.y += f.size * 0.55;
      quad4(C4.map(([cx, cy]) => [hp, cx, cy]), [f.size * 2.6, 1, ph, 0.85]);                            // its halo
      if (f.wall) {                                                                                          // warm glow on the wall behind
        const { c, right, up } = f.wall;
        quad4(C4.map(([cx, cy]) => [q.copy(c).addScaledVector(right, cx * 1.5).addScaledVector(up, cy * 1.9).clone(), cx, cy]), [1, 2, ph, 1.0]);
      }
      this.slots.push([v0, pos.length / 3]);
    });
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    this.geo.setAttribute('aCorner', new THREE.Float32BufferAttribute(corner, 2));
    this.info = new THREE.Float32BufferAttribute(info, 4); this.info.setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute('aInfo', this.info); this.base = Float32Array.from(info);
    this.geo.setIndex(idx); this.geo.computeBoundingSphere();
    this.mesh = new THREE.Mesh(this.geo, material); this.mesh.frustumCulled = false; this.mesh.renderOrder = 6;
  }
  /** torch i: k = brightness (0 out .. 1 burning, more = a flare), grow = flame size factor */
  set(i, k, grow = 1) {
    const [a, b] = this.slots[i], d = this.info.array, B = this.base;
    for (let v = a; v < b; v++) { d[v * 4] = B[v * 4] * (B[v * 4 + 1] > 1.5 ? 1 : grow); d[v * 4 + 3] = B[v * 4 + 3] * k; }
  }
  commit() { this.info.needsUpdate = true; }
  dispose() { this.geo.dispose(); }
}
