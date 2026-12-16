// =====================================================================
// VAULT - the treasure chamber behind gate 8, where the story ends: the explorer lifts the golden gem
// from a stone lotus. Built with area 9 (js/world/chambers.js buildExit) and disposed with it.
// Fully enclosed (no sky): jade stone walls with gold ornament, a coffered ceiling, carved pillars,
// two braziers, turquoise lotus pools, guardians, a carved mandala on the back wall, and the golden
// gem floating over a lotus on a stepped plinth.
//
// Light: no new lights (adding one recompiles every shader in the scene mid-play). The warm light is
// baked into vertex colours (brazier and gem pools), flames and the gem glow with additive halos, and a
// warm environment map (same PMREM size as the sky's, so no shader change) replaces the sky's inside.
// The explorer's hands and scarf catch the gem's light through an additive overlay on the sprite.
//
// Vault-local frame: the gate's door plane at z = 0, floor y = 0, x right, -z forward into the vault.
// =====================================================================
import * as THREE from '../vendor/three/three.module.min.js';
import { Builder, rbox, xf, paint, contactAO, lathe, disposeTree } from './geo.js';
import * as K from './kit.js';
import * as FX from './fx.js';
import * as TX from './textures.js';
import { uniforms } from './materials.js';
import { waterSurfaceMaterial } from './water.js';
import { SPRITES } from '../content/sprites.js';
import { rng, clamp, lerp, smooth, easeOut, TAU } from '../core/util.js';

/** layout (vault-local metres) */
export const VAULT = {
  hw: 6.0, zf: -2.55, zb: -18.0, H: 7.2, floorY: 0.04,   // inner faces: side walls at x = ±hw, front zf, back zb; ceiling height H
  pedZ: -10.6, gemY: 2.36, heldS: 0.5,                               // the plinth centre and the resting gem
  stopZ: -8.0,                                           // the explorer stops here, before the plinth
  brX: 2.5, brZ: -9.6,                                  // braziers
  pillarX: 5.35, pillarZ: [-5.64, -8.73, -11.82, -14.91],
  pool: { x0: 3.15, x1: 4.75, z0: -3.6, z1: -12.8, y: 0.26 },
  stair: { z0: -13.4, z1: -15.0, w: 2.6, top: 1.0 },
  mandala: { y: 3.9, r: 2.45 },
};
const V = VAULT;

// palette (vertex tints over the shared stone materials)
const JADE = 0x74baa9, JADE_DK = 0x3a6c62, JADE_LT = 0x92cdbb, CARVE = 0x86c3b0, WARM = 0xe9d8b4, GOLD = 0xffffff, GOLD_DK = 0xc9ab84;

// ---------------------------------------------------------------- baked light
const LIGHTS = [
  { p: [-V.brX, 1.7, V.brZ], c: [1.0, 0.58, 0.26], r: 7.5, k: 1.35 },
  { p: [V.brX, 1.7, V.brZ], c: [1.0, 0.58, 0.26], r: 7.5, k: 1.35 },
  { p: [0, V.gemY, V.pedZ], c: [1.0, 0.8, 0.36], r: 7.5, k: 1.2 },
  { p: [0, V.mandala.y, V.zb + 0.8], c: [1.0, 0.76, 0.38], r: 4.6, k: 0.6 },
  { p: [0, 3.0, -1.0], c: [1.0, 0.86, 0.68], r: 6.5, k: 0.45 },       // light spilling in through the gate
];
const _P = new THREE.Vector3(), _N = new THREE.Vector3(), _L = new THREE.Vector3();
/** multiply vertex colours by a warm light field: soft ambient, falling into shade up high, plus point pools */
function bake(g, amb = 0.5) {
  const p = g.attributes.position, n = g.attributes.normal, c = g.attributes.color;
  for (let i = 0; i < p.count; i++) {
    _P.fromBufferAttribute(p, i); if (n) _N.fromBufferAttribute(n, i); else _N.set(0, 1, 0);
    const a = amb * (1 - 0.3 * smooth((_P.y - 3.2) / 4.2));
    let r = a, gg = a, b = a * 1.04;
    for (const l of LIGHTS) {
      _L.set(l.p[0] - _P.x, l.p[1] - _P.y, l.p[2] - _P.z); const d = _L.length(); if (d >= l.r) continue;
      _L.divideScalar(d || 1);
      const f = (1 - d / l.r) ** 2 * l.k * clamp((_N.dot(_L) + 0.4) / 1.4, 0, 1);
      r += l.c[0] * f; gg += l.c[1] * f; b += l.c[2] * f;
    }
    c.setXYZ(i, c.getX(i) * r, c.getY(i) * gg, c.getZ(i) * b);
  }
  return g;
}
/** paint, contact-shade and light a local-space piece, then add it to the builder */
function put(b, key, g, col, { ao = true, gy = 0, light = true, tone = 1 } = {}) {
  paint(g, col);
  if (tone !== 1) { const c = g.attributes.color; for (let i = 0; i < c.count; i++) c.setXYZ(i, c.getX(i) * tone, c.getY(i) * tone, c.getZ(i) * tone); }
  if (ao) contactAO(g, gy, 0.9, 0.5);
  if (light) bake(g);
  return b.add(key, g);
}
const box = (w, h, d, x, y, z, r = 0.03, seg = 1) => xf(rbox(w, h, d, r, seg), [x, y, z]);

// ---------------------------------------------------------------- pieces
/** a lotus petal pointing along +z from the origin: tapered ellipsoid, tip curling up */
function petalGeo(len, wid, thick, curl, ws = 14, hs = 8) {   // ws x hs: the petal's segments (fewer for small or distant petals)
  const g = new THREE.SphereGeometry(0.5, ws, hs), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), u = z + 0.5;
    const taper = 1 - Math.pow(u, 2.2) * 0.78;
    p.setXYZ(i, x * wid * taper, y * thick + curl * u * u, u * len);
  }
  g.computeVertexNormals();
  return g;
}
/** a ring of n petals around the origin, base at radius r0, tilted up by tilt */
function petalRing(n, r0, tilt, size, phase = 0) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = (i + phase) / n * TAU, g = petalGeo(...size);
    g.rotateX(-tilt); g.translate(0, 0, r0); g.rotateY(a);
    out.push(g);
  }
  return out;
}

/** the golden gem: an elongated faceted bipyramid (kite facets above and below a thin girdle) */
const CUT = [[0, 0.5, 0], [0.5, 0.25, 0.5], [1, 0.035, 0], [1, -0.035, 0], [0.5, -0.27, 0.5], [0, -0.5, 0]];
export function goldGemGeo(R = 0.22, H = 0.66, sides = 8) {
  const ring = (k) => { const [rr, y, rot] = CUT[k]; return Array.from({ length: sides }, (_, j) => { const a = (j + rot) / sides * TAU; return new THREE.Vector3(Math.cos(a) * rr * R, y * H, Math.sin(a) * rr * R); }); };
  const rings = CUT.map((_, k) => ring(k));
  const shade = (y) => { const f = y / H; return Math.abs(f) < 0.04 ? 0.7 : 0.72 + 0.45 * clamp(f + 0.5, 0, 1); };
  const pos = [], nrm = [], col = [], N = new THREE.Vector3(), E1 = new THREE.Vector3(), E2 = new THREE.Vector3(), C = new THREE.Vector3();
  const tri = (a, b, c) => {
    E1.subVectors(b, a); E2.subVectors(c, a); N.crossVectors(E1, E2).normalize();
    C.copy(a).add(b).add(c).divideScalar(3);
    if (N.dot(C) < 0) { const t = b; b = c; c = t; N.negate(); }
    for (const v of [a, b, c]) { pos.push(v.x, v.y, v.z); nrm.push(N.x, N.y, N.z); const s = shade(v.y); col.push(s, s, s); }
  };
  for (let k = 0; k < rings.length - 1; k++) {
    const A = rings[k], B = rings[k + 1], ra = CUT[k][0], rb = CUT[k + 1][0];
    for (let j = 0; j < sides; j++) {
      const j2 = (j + 1) % sides;
      if (ra === 0) tri(A[0], B[j], B[j2]);
      else if (rb === 0) tri(A[j], A[j2], B[0]);
      else if (CUT[k][2] === CUT[k + 1][2]) { tri(A[j], A[j2], B[j2]); tri(A[j], B[j2], B[j]); }
      else if (CUT[k + 1][2] > CUT[k][2]) { tri(A[j], A[j2], B[j]); tri(B[j], A[j2], B[j2]); }
      else { tri(A[j], B[j2], B[j]); tri(A[j], A[j2], B[j2]); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeBoundingSphere();
  return g;
}

/** warm gold crystal: clear-coated facets, a glint that runs over the cuts as it turns, a glowing rim; uBoost flares it */
function goldGemMaterial() {
  const m = new THREE.MeshPhysicalMaterial({ color: 0xffa800, vertexColors: true, roughness: 0.14, metalness: 0.3, clearcoat: 0.6, clearcoatRoughness: 0.08,
    emissive: 0xff7800, emissiveIntensity: 0.42, envMapIntensity: 1.0, flatShading: true });
  const boost = { value: 0 };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uniforms.uTime; sh.uniforms.uBoost = boost;
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uTime; uniform float uBoost;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float gTw = pow(0.5 + 0.5 * sin(dot(normal, vec3(12.9, 78.2, 37.7)) * 3.0 + uTime * 1.9), 14.0);
        float gFr = pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 2.0);
        totalEmissiveRadiance += vec3(1.0, 0.84, 0.48) * gTw * 0.75;
        totalEmissiveRadiance += emissive * (0.22 + 1.15 * gFr) + vec3(1.0, 0.6, 0.12) * uBoost;`);
  };
  m.customProgramCacheKey = () => 'vault-gem-v2';
  m.userData.boost = boost; m.userData.owned = true;
  return m;
}

/** brazier flame: a licking teardrop of scrolling noise (additive, faces the camera) */
function flameMaterial(seed) {
  const m = new THREE.ShaderMaterial({
    uniforms: { uTime: uniforms.uTime, uNoise: { value: TX.noiseTex() }, uSeed: { value: seed } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float uTime; uniform sampler2D uNoise; uniform float uSeed; varying vec2 vUv;
      void main(){
        vec2 uv = vUv;
        float n = texture2D(uNoise, vec2(uv.x * 0.8 + uSeed, uv.y * 0.6 - uTime * 0.85)).g * 0.62 + texture2D(uNoise, vec2(uv.x * 1.9 - uSeed, uv.y * 1.4 - uTime * 1.7)).b * 0.38;
        float x = (uv.x - 0.5) * 2.0 + (n - 0.5) * 0.55 * uv.y;
        float w = mix(0.9, 0.06, pow(clamp(uv.y, 0.0, 1.0), 0.85));
        float shape = 1.0 - smoothstep(w * 0.45, w, abs(x));
        float h = uv.y + (n - 0.5) * 0.5;
        float body = shape * (1.0 - smoothstep(0.45, 0.95, h)) * smoothstep(0.0, 0.1, uv.y);
        vec3 col = mix(vec3(0.95, 0.22, 0.03), vec3(1.0, 0.6, 0.14), smoothstep(0.15, 0.6, body));
        col = mix(col, vec3(1.0, 0.86, 0.5), smoothstep(0.7, 1.0, body) * (1.0 - uv.y * 0.9));
        gl_FragColor = vec4(col * 0.92, clamp(body * 1.15, 0.0, 1.0));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  m.userData.owned = true;
  return m;
}

/** additive glow sprite (fog off so glows stay bright in the haze) */
function glowMat(color, opacity, map = TX.blob()) {
  const m = new THREE.SpriteMaterial({ map, color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  m.userData.owned = true;
  return m;
}

/** canvas textures for the gem: soft rays and a four-point glint */
function raysTexture() {
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d');
  g.translate(S / 2, S / 2);
  const R = rng(41);
  for (let i = 0; i < 18; i++) {
    const a = i / 18 * TAU + R.range(-0.08, 0.08), len = S * R.range(0.3, 0.5), w = R.range(0.04, 0.09);
    const gr = g.createLinearGradient(0, 0, Math.cos(a) * len, Math.sin(a) * len);
    gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(a - w) * len, Math.sin(a - w) * len); g.lineTo(Math.cos(a + w) * len, Math.sin(a + w) * len); g.closePath(); g.fill();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.NoColorSpace; return t;
}
function glintTexture() {
  const S = 128, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d');
  const gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.12, 'rgba(255,255,255,0.5)'); gr.addColorStop(0.4, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, S, S);
  g.fillStyle = 'rgba(255,255,255,0.95)';
  for (const [w, h] of [[3, S * 0.48], [S * 0.48, 3]]) { g.beginPath(); g.ellipse(S / 2, S / 2, w, h, 0, 0, TAU); g.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.NoColorSpace; return t;
}

/** the gem's light on the explorer sprite: a warm band travelling from the raised hands over the shoulders and
 *  scarf, plus a glow kept on the palm (additive overlay drawn on the sprite's own pixels) */
function sweepMaterial(tex) {
  const m = new THREE.ShaderMaterial({
    uniforms: { map: { value: tex }, uOff: { value: new THREE.Vector2() }, uRep: { value: new THREE.Vector2(1, 1) }, uBand: { value: -1 }, uGlow: { value: 0 }, uCol: { value: new THREE.Color(0xffbf55) } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D map; uniform vec2 uOff; uniform vec2 uRep; uniform float uBand; uniform float uGlow; uniform vec3 uCol; varying vec2 vUv;
      void main(){
        vec4 s = texture2D(map, vUv * uRep + uOff);
        if (s.a < 0.5) discard;
        vec2 p = vec2(vUv.x * 0.546, vUv.y), a = vec2(0.86 * 0.546, 0.83), b = vec2(0.3 * 0.546, 0.57);
        float d = dot(p - a, normalize(b - a)) / length(b - a);
        float band = exp(-pow((d - uBand) * 4.2, 2.0)) * smoothstep(0.5, 0.66, vUv.y);   // hands, arms, scarf: not the trousers
        float palm = exp(-pow(length(p - a) * 3.6, 2.0));
        float lum = dot(s.rgb, vec3(0.3, 0.59, 0.11));
        gl_FragColor = vec4(uCol * (band * 0.6 + palm * uGlow) * (0.4 + lum), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,   // drawn on the sprite's own plane: no z-fighting
  });
  m.userData.owned = true;
  return m;
}

/** a warm interior environment (dark jade, a gold glow ahead, two brazier glows) as a PMREM at the sky's size */
function vaultEnvironment(renderer, fwd, right) {
  const pm = new THREE.PMREMGenerator(renderer), scene = new THREE.Scene();
  const geo = new THREE.SphereGeometry(10, 48, 24), p = geo.attributes.position, v = new THREE.Vector3(), col = [];
  const spots = [
    { d: fwd.clone().addScaledVector(new THREE.Vector3(0, 1, 0), 0.15).normalize(), c: [2.6, 1.9, 0.8], k: 7 },
    { d: right.clone().multiplyScalar(0.8).addScaledVector(fwd, 0.4).add(new THREE.Vector3(0, 0.2, 0)).normalize(), c: [2.2, 1.1, 0.42], k: 6 },
    { d: right.clone().multiplyScalar(-0.8).addScaledVector(fwd, 0.4).add(new THREE.Vector3(0, 0.2, 0)).normalize(), c: [2.2, 1.1, 0.42], k: 6 },
    { d: fwd.clone().negate().addScaledVector(new THREE.Vector3(0, 1, 0), 0.2).normalize(), c: [0.7, 0.6, 0.48], k: 5 },
  ];
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    const up = v.y;
    let r = lerp(0.2, 0.15, clamp(up, 0, 1)), g = lerp(0.17, 0.2, clamp(up, 0, 1)), b = lerp(0.1, 0.16, clamp(up, 0, 1));
    if (up < 0) { const k = Math.min(1, -up * 2.5); r = lerp(r, 0.12, k); g = lerp(g, 0.1, k); b = lerp(b, 0.07, k); }
    for (const s of spots) { const f = Math.pow(Math.max(0, v.dot(s.d)), s.k); r += s.c[0] * f; g += s.c[1] * f; b += s.c[2] * f; }
    col.push(r, g, b);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide });
  scene.add(new THREE.Mesh(geo, mat));
  const rt = pm.fromScene(scene, 0.02);
  geo.dispose(); mat.dispose(); pm.dispose();
  return rt;
}

// =====================================================================
export class Vault {
  /** ctx: the world build context (route, mats, renderer, explorer); S: gate 8's door plane */
  constructor(ctx, S) {
    this.route = ctx.route; this.S = S; this.layout = VAULT;
    const g = this.group = new THREE.Group(); g.name = 'vault';
    ctx.route.place(g, S, 0, 0); g.updateMatrixWorld(true);
    this.owned = []; this.textures = [];
    this.greenMat = new THREE.MeshStandardMaterial({ color: 0x24b06c, emissive: 0x10804a, emissiveIntensity: 0.55, roughness: 0.22, metalness: 0.25, flatShading: true });
    // polished gold for the ornament (the shared bronze is aged and oxidised)
    this.goldMat = new THREE.MeshStandardMaterial({ color: 0xffcf6a, metalness: 0.62, roughness: 0.33, vertexColors: true, envMapIntensity: 1.5 });
    this.owned.push(this.greenMat, this.goldMat);
    const mats = { ...ctx.mats, gemGreen: this.greenMat, gold: this.goldMat };
    const b = new Builder();
    this._shell(b); this._ceiling(b); this._pillars(b); this._backWall(b); this._pedestal(b); this._braziers(b); this._pools(b); this._guardians(b);
    const keys = {}; for (const k of b.parts.keys()) keys[k] = false; // nothing casts: the vault is out of the sun
    this.static = b.build(mats, { shadows: keys }); this.disposables = b.disposables;
    g.add(this.static);
    this._flames(); this._water(); this._gem();
    this.motes = FX.motes({ center: new THREE.Vector3(0, 0.4, V.pedZ + 1.5), area: [8, 4.6, 10], count: 70, color: 0xffd486, size: 0.05 });
    this.motes.object.material.fog = false; g.add(this.motes.object);
    // the warm interior light (swapped in by enter())
    const f = ctx.route.frame(S, {});
    this.env = ctx.renderer ? vaultEnvironment(ctx.renderer, f.fwd.clone(), f.right.clone()) : null;
    // the explorer's sprite overlay (hands and scarf catch the gem light)
    this.explorer = ctx.explorer || null;
    this.sweep = null;
    const spr = this.explorer && this.explorer.sprite;
    if (spr) {
      this.sweep = new THREE.Mesh(spr.mesh.geometry, sweepMaterial(spr.tex));
      this.sweep.renderOrder = 4; this.sweep.visible = false; this.sweep.frustumCulled = false;
      spr.mesh.add(this.sweep);
    }
    this.gemP = 0; this.held = false; this.boost = 0; this.time = 0;
    this._v = new THREE.Vector3(); this._w = new THREE.Vector3();
  }

  /** vault-local point -> world */
  local(x, y, z, out = new THREE.Vector3()) { return this.group.localToWorld(out.set(x, y, z)); }

  // ------------------------------------------------------------------ build
  _shell(b) {
    const { hw, zf, zb, H } = V, L = zf - zb, zc = (zf + zb) / 2, R = rng(907);
    // floor slab (mossy paving) and the threshold under the door
    put(b, 'paving', new THREE.PlaneGeometry(2 * hw + 0.2, L + 0.9, 30, 40).rotateX(-Math.PI / 2).translate(0, V.floorY, zc + 0.35), 0xdcd8c2, { ao: false });
    // massive shell: front wall around the door opening, side walls, back wall (dark jade mortar behind the ashlar)
    const T = 0.8, top = H + 1.5;
    put(b, 'stoneDark', box(hw + 0.8 - 3.3, top + 0.3, 0.6, -(3.3 + (hw + 0.8 - 3.3) / 2), top / 2 - 0.15, zf + 0.3), JADE_DK, { light: false });
    put(b, 'stoneDark', box(hw + 0.8 - 3.3, top + 0.3, 0.6, 3.3 + (hw + 0.8 - 3.3) / 2, top / 2 - 0.15, zf + 0.3), JADE_DK, { light: false });
    put(b, 'stoneDark', box(6.6, top - 6.2, 0.6, 0, 6.2 + (top - 6.2) / 2, zf + 0.3), JADE_DK, { light: false });
    for (const sx of [-1, 1]) put(b, 'stoneDark', box(T, top + 0.3, L + 1.4, sx * (hw + T / 2), top / 2 - 0.15, zc), JADE_DK, { tone: 0.8 });
    put(b, 'stoneDark', box(2 * hw + 1.6, top + 0.3, T, 0, top / 2 - 0.15, zb - T / 2), JADE_DK, { tone: 0.8 });
    // side walls: dado, ashlar field, carved bays with gold medallions, frieze, cornice
    for (const sx of [-1, 1]) {
      const x = sx * hw;
      for (let k = 0; k < 5; k++) {
        const za = zf + (zb - zf) * k / 5, zz = za + (zb - zf) / 10, l = (zf - zb) / 5 + 0.002;
        put(b, 'stoneDark', box(0.22, 0.9, l, x - sx * 0.11, 0.45, zz, 0.04), JADE_DK);
        put(b, 'gold', box(0.07, 0.07, l, x - sx * 0.24, 0.94, zz, 0.02), GOLD, { ao: false });
        put(b, 'gold', box(0.07, 0.06, l, x - sx * 0.26, 5.33, zz, 0.02), GOLD, { ao: false });
        put(b, 'carve', box(0.2, 1.0, l, x - sx * 0.1, 5.86, zz), CARVE, { ao: false });
        put(b, 'gold', box(0.07, 0.06, l, x - sx * 0.24, 6.39, zz, 0.02), GOLD, { ao: false });
        put(b, 'stoneClean', box(0.38, 0.36, l, x - sx * 0.19, 6.6, zz, 0.04), JADE, { ao: false });
        put(b, 'stoneClean', box(0.6, 0.45, l, x - sx * 0.3, 6.98, zz, 0.04), JADE, { ao: false, tone: 0.9 });
      }
      for (let y = 0.98, row = 0; y < 5.3; row++) {
        const rh = 0.72; let z = zf, first = row % 2 ? 0.6 : 0;
        while (z > zb + 0.05) {
          const bw = Math.min(z - zb, first || R.range(0.95, 1.6)), t = R.range(0.84, 1.08); first = 0;
          put(b, 'stoneClean', box(0.12, rh - 0.04, bw - 0.04, x - sx * 0.06, y + rh / 2, z - bw / 2), JADE, { tone: t, gy: 0.9 });
          z -= bw;
        }
        y += rh;
      }
      for (const zc2 of [-4.1, -7.18, -10.27, -13.36, -16.45]) {
        const pw = zc2 === -16.45 ? 1.9 : 2.2;
        put(b, 'carve', box(0.1, 3.0, pw, x - sx * 0.17, 3.05, zc2), CARVE, { gy: 0.9 });
        for (const [dy, dz, w, h] of [[1.53, 0, 0.07, pw + 0.14], [-1.53, 0, 0.07, pw + 0.14], [0, pw / 2 + 0.035, 3.0, 0.07], [0, -pw / 2 - 0.035, 3.0, 0.07]]) put(b, 'gold', box(0.06, w, h, x - sx * 0.23, 3.05 + dy, zc2 + dz, 0.015), GOLD, { ao: false });
        this._medallion(b, (g) => { g.rotateY(-sx * Math.PI / 2); g.translate(x - sx * 0.22, 3.05, zc2); return g; });
      }
    }
  }

  /** a diamond medallion: gold frame, jade field, a green gem; local z+ faces out of the wall */
  _medallion(b, place, s = 1) {
    const ring = new THREE.TorusGeometry(0.42 * s, 0.05 * s, 4, 4);
    put(b, 'gold', place(ring), GOLD, { ao: false });
    put(b, 'carve', place(new THREE.CylinderGeometry(0.4 * s, 0.4 * s, 0.06, 4).rotateX(Math.PI / 2)), JADE_DK, { ao: false });
    put(b, 'gemGreen', place(goldGemGeo(0.13 * s, 0.2 * s, 6).rotateX(Math.PI / 2).scale(1, 1.4, 0.5).translate(0, 0, 0.04)), 0xffffff, { ao: false, light: false });
  }

  _ceiling(b) {
    const { hw, zf, zb, H } = V, L = zf - zb, zc = (zf + zb) / 2, D = 0.9; // coffers are D deep: beams from H up to the slab
    put(b, 'stoneDark', box(2 * hw + 1.6, 0.6, L + 1.4, 0, H + D + 0.3, zc), JADE_DK, { ao: false, tone: 0.7 });
    const xs = [-hw, -3, 0, 3, hw], zs = Array.from({ length: 6 }, (_, k) => zf + (zb - zf) * k / 5);
    for (const x of xs) for (let k = 0; k < 5; k++) {
      const z = (zs[k] + zs[k + 1]) / 2, len = zs[k] - zs[k + 1];
      put(b, 'carve', box(0.46, D, len, x, H + D / 2, z), CARVE, { ao: false, tone: 0.85 });
      put(b, 'gold', box(0.2, 0.03, len, x, H, z, 0.01), GOLD_DK, { ao: false });
    }
    for (const z of zs) for (let i = 0; i < 4; i++) {
      const x = (xs[i] + xs[i + 1]) / 2, len = xs[i + 1] - xs[i];
      put(b, 'carve', box(len, D, 0.46, x, H + D / 2, z), CARVE, { ao: false, tone: 0.85 });
      put(b, 'gold', box(len, 0.03, 0.2, x, H, z, 0.01), GOLD_DK, { ao: false });
    }
    for (let i = 0; i < xs.length - 1; i++) for (let k = 0; k < zs.length - 1; k++) {
      const x0 = xs[i] + 0.23, x1 = xs[i + 1] - 0.23, z0 = zs[k] - 0.23, z1 = zs[k + 1] + 0.23, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0, d = z0 - z1;
      // two frames stepping up into the coffer, a gold rosette on the panel
      for (const [ins, y, hh, key, col] of [[0.0, H + 0.42, 0.24, 'stoneClean', JADE_LT], [0.24, H + 0.66, 0.24, 'carve', CARVE]]) {
        const fw = 0.24, ww = w - 2 * ins, dd = d - 2 * ins;
        put(b, key, box(ww, hh, fw, cx, y, z0 - ins - fw / 2, 0.02), col, { ao: false, tone: 0.9 });
        put(b, key, box(ww, hh, fw, cx, y, z1 + ins + fw / 2, 0.02), col, { ao: false, tone: 0.9 });
        put(b, key, box(fw, hh, dd - 2 * fw, x0 + ins + fw / 2, y, cz, 0.02), col, { ao: false, tone: 0.9 });
        put(b, key, box(fw, hh, dd - 2 * fw, x1 - ins - fw / 2, y, cz, 0.02), col, { ao: false, tone: 0.9 });
      }
      put(b, 'gold', xf(lathe([[0.001, 0], [0.34, 0], [0.3, -0.06], [0.14, -0.12], [0.001, -0.16]], 16), [cx, H + D - 0.01, cz]), GOLD, { ao: false });
      petalRing(8, 0.12, -0.25, [0.32, 0.16, 0.05, 0, 8, 5]).forEach((pg) => put(b, 'gold', pg.translate(cx, H + D - 0.05, cz), GOLD_DK, { ao: false }));
    }
  }

  _pillars(b) {
    for (const sx of [-1, 1]) for (const z of V.pillarZ) {
      const x = sx * V.pillarX;
      put(b, 'stoneDark', box(1.08, 0.5, 1.08, x, 0.25, z, 0.05, 2), JADE_DK);
      put(b, 'stoneClean', xf(lathe([[0.52, 0], [0.54, 0.08], [0.47, 0.18], [0.42, 0.3]], 20), [x, 0.5, z]), JADE, { gy: 0.5 });
      put(b, 'stoneClean', xf(lathe([[0.4, 0], [0.38, 2.0], [0.36, 4.4]], 20), [x, 0.8, z]), JADE, { gy: 0.5 });
      put(b, 'carve', xf(new THREE.CylinderGeometry(0.41, 0.41, 0.62, 20, 2), [x, 2.9, z]), CARVE);
      for (const y of [0.82, 2.57, 3.23, 5.18]) put(b, 'gold', xf(new THREE.TorusGeometry(0.4, 0.045, 6, 24).rotateX(Math.PI / 2), [x, y, z]), GOLD, { ao: false });
      put(b, 'carve', xf(lathe([[0.38, 0], [0.44, 0.18], [0.54, 0.42], [0.6, 0.6], [0.001, 0.6]], 20), [x, 5.2, z]), CARVE, { ao: false });
      put(b, 'gold', box(1.32, 0.08, 1.32, x, 5.84, z, 0.02), GOLD, { ao: false });
      put(b, 'stoneClean', box(1.4, 0.3, 1.4, x, 6.01, z, 0.04), JADE, { ao: false });
      put(b, 'carve', box(0.95, 1.06, 0.95, x, 6.68, z, 0.04), CARVE, { ao: false });
    }
  }

  _backWall(b) {
    const { hw, zb } = V, R = rng(313), S = V.stair;
    put(b, 'stoneDark', box(2 * hw, 0.9, 0.22, 0, 0.45, zb + 0.11, 0.04), JADE_DK);
    put(b, 'gold', box(2 * hw, 0.07, 0.07, 0, 0.94, zb + 0.24, 0.02), GOLD, { ao: false });
    for (let y = 0.98, row = 0; y < 5.3; row++) {
      const rh = 0.72; let x = -hw - (row % 2) * 0.6;
      while (x < hw - 0.05) {
        const bw = Math.min(hw - x, R.range(0.95, 1.6)), t = R.range(0.84, 1.08);
        if (x + bw > -hw + 0.02) put(b, 'stoneClean', box(bw - 0.04, rh - 0.04, 0.12, Math.max(x, -hw) + (Math.min(x + bw, hw) - Math.max(x, -hw)) / 2, y + rh / 2, zb + 0.06), JADE, { tone: t, gy: 0.9 });
        x += bw;
      }
      y += rh;
    }
    put(b, 'gold', box(2 * hw, 0.06, 0.07, 0, 5.33, zb + 0.26, 0.02), GOLD, { ao: false });
    put(b, 'carve', box(2 * hw, 1.0, 0.2, 0, 5.86, zb + 0.1), CARVE, { ao: false });
    put(b, 'gold', box(2 * hw, 0.06, 0.07, 0, 6.39, zb + 0.24, 0.02), GOLD, { ao: false });
    put(b, 'stoneClean', box(2 * hw, 0.36, 0.38, 0, 6.6, zb + 0.19, 0.04), JADE, { ao: false });
    put(b, 'stoneClean', box(2 * hw, 0.45, 0.6, 0, 6.98, zb + 0.3, 0.04), JADE, { ao: false, tone: 0.9 });
    // carved field behind the mandala, pilasters with gold fillets either side
    put(b, 'carve', box(6.0, 5.4, 0.1, 0, S.top + 2.75, zb + 0.17), CARVE, { gy: S.top });
    for (const sx of [-1, 1]) {
      put(b, 'carve', box(0.7, 5.4, 0.3, sx * 3.35, S.top + 2.7, zb + 0.15), CARVE, { gy: S.top });
      put(b, 'gold', box(0.08, 5.4, 0.06, sx * 3.0, S.top + 2.7, zb + 0.33, 0.015), GOLD, { ao: false });
      put(b, 'gold', box(0.08, 5.4, 0.06, sx * 3.7, S.top + 2.7, zb + 0.33, 0.015), GOLD, { ao: false });
      // side bays: a medallion on the ashlar
      this._medallion(b, (g) => g.translate(sx * 4.85, 3.2, zb + 0.13), 1.1);
    }
    // platform and stairs up to the mandala (mossy treads)
    put(b, 'stoneClean', box(7.0, S.top, S.z1 - zb + 0.02, 0, S.top / 2, (S.z1 + zb) / 2, 0.04), JADE_LT, { tone: 0.85 });
    put(b, 'stoneClean', box(7.1, 0.08, S.z1 - zb + 0.1, 0, S.top + 0.04, (S.z1 + zb) / 2, 0.03), WARM, { ao: false, tone: 0.85 });
    const n = 5, tz = (S.z0 - S.z1) / n, ty = S.top / n;
    for (let i = 0; i < n; i++) put(b, 'stoneClean', box(2 * S.w, ty * (i + 1), tz + 0.02, 0, ty * (i + 1) / 2, S.z0 - tz * (i + 0.5), 0.025), WARM, { tone: 0.8, gy: 0 });
    for (const sx of [-1, 1]) {
      for (let i = 0; i < n; i++) put(b, 'stoneClean', box(0.36, ty * (i + 1) + 0.5, tz + 0.02, sx * (S.w + 0.18), (ty * (i + 1) + 0.5) / 2, S.z0 - tz * (i + 0.5), 0.03), JADE_LT, { tone: 0.8 });
      put(b, 'stoneClean', box(0.5, 0.9, 0.5, sx * (S.w + 0.18), 0.45, S.z0 + 0.15, 0.04), JADE_LT, { tone: 0.85 });
      put(b, 'gold', xf(K.finialGeo(0.5, 0.16), [sx * (S.w + 0.18), 0.9, S.z0 + 0.15]), GOLD, { ao: false });
    }
    this._mandala(b);
  }

  /** the carved medallion on the back wall: jade disc, gold rings and spokes, a lotus of gold petals, green gem inlays */
  _mandala(b) {
    const { y: cy, r: R } = V.mandala, z = V.zb + 0.22;
    const at = (g, dz = 0) => g.translate(0, cy, z + dz);
    const disc = (r, d, dz, key, col, seg = 64) => put(b, key, at(new THREE.CylinderGeometry(r, r, d, seg, 1).rotateX(Math.PI / 2), dz), col, { ao: false });
    const ring = (r, t, dz, col = GOLD) => put(b, 'gold', at(new THREE.TorusGeometry(r, t, 8, 72), dz), col, { ao: false });
    disc(R + 0.12, 0.16, 0, 'carve', JADE_DK);
    disc(R - 0.1, 0.1, 0.08, 'carve', CARVE);
    ring(R, 0.11, 0.12); ring(R - 0.42, 0.06, 0.14); ring(1.12, 0.07, 0.16); ring(0.55, 0.05, 0.2);
    disc(1.1, 0.1, 0.13, 'carve', JADE);
    // gold lotus petals between the rings, low relief
    for (let i = 0; i < 16; i++) {
      const a = i / 16 * TAU, g = petalGeo(0.72, 0.34, 0.08, 0);
      g.rotateX(-Math.PI / 2); g.translate(0, 0, 0); g.rotateZ(a - Math.PI / 2); g.translate(Math.cos(a) * 1.18, Math.sin(a) * 1.18, 0);
      put(b, 'gold', at(g, 0.17), i % 2 ? GOLD_DK : GOLD, { ao: false });
    }
    // spokes (a cross) and the boss
    for (let k = 0; k < 4; k++) {
      const a = k / 4 * TAU, len = R - 1.12, g = rbox(len, 0.22, 0.08, 0.03).translate(1.12 + len / 2, 0, 0).rotateZ(a);
      put(b, 'gold', at(g, 0.2), GOLD, { ao: false });
    }
    put(b, 'gold', at(lathe([[0.001, 0.22], [0.2, 0.18], [0.36, 0.06], [0.42, 0], [0.001, 0]], 24).rotateX(Math.PI / 2), 0.18), GOLD, { ao: false });
    // green gems: four large on the outer ring at the spokes, eight small on the inner ring
    for (let k = 0; k < 4; k++) {
      const a = k / 4 * TAU;
      put(b, 'gold', at(new THREE.TorusGeometry(0.2, 0.045, 4, 4).translate(Math.cos(a) * R, Math.sin(a) * R, 0), 0.22), GOLD, { ao: false });
      put(b, 'gemGreen', at(goldGemGeo(0.17, 0.26, 6).rotateX(Math.PI / 2).scale(1, 1, 0.55).translate(Math.cos(a) * R, Math.sin(a) * R, 0), 0.26), 0xffffff, { ao: false, light: false });
    }
    for (let k = 0; k < 8; k++) {
      const a = (k + 0.5) / 8 * TAU;
      put(b, 'gemGreen', at(goldGemGeo(0.08, 0.13, 6).rotateX(Math.PI / 2).scale(1, 1, 0.5).translate(Math.cos(a) * (R - 0.42), Math.sin(a) * (R - 0.42), 0), 0.2), 0xffffff, { ao: false, light: false });
    }
  }

  _pedestal(b) {
    const z = V.pedZ;
    // stepped plinth (moss on the treads)
    [[3.4, 0, 0.22], [2.8, 0.22, 0.22], [2.2, 0.44, 0.22]].forEach(([w, y, h], i) => put(b, 'stoneClean', box(w, h, w, 0, y + h / 2, z, 0.04, 2), i ? WARM : JADE_LT, { tone: 1.15 - i * 0.04 }));
    // octagonal carved base with gold bands and a gold medallion facing the gate
    put(b, 'carve', xf(new THREE.CylinderGeometry(0.92, 1.0, 0.78, 8, 2), [0, 0.66 + 0.39, z], [0, Math.PI / 8, 0]), WARM, { gy: 0.66, tone: 1.2 });
    for (const y of [0.7, 1.4]) put(b, 'gold', xf(new THREE.CylinderGeometry(1.0, 1.0, 0.06, 8), [0, y, z], [0, Math.PI / 8, 0]), GOLD, { ao: false });
    for (let k = 0; k < 4; k++) {
      const a = k / 4 * TAU, place = (g) => { g.translate(0, 0, 0.9); g.rotateY(a); g.translate(0, 1.05, z); return g; };
      put(b, 'gold', place(new THREE.TorusGeometry(0.2, 0.04, 4, 4)), GOLD, { ao: false });
      put(b, 'gemGreen', place(goldGemGeo(0.1, 0.16, 6).rotateX(Math.PI / 2).scale(1, 1.2, 0.5)), 0xffffff, { ao: false, light: false });
    }
    put(b, 'stoneClean', xf(new THREE.CylinderGeometry(1.08, 1.04, 0.14, 8), [0, 1.51, z], [0, Math.PI / 8, 0]), WARM, { ao: false });
    // the stone lotus: two rings of petals and a gold seed pod
    const y0 = 1.58;
    petalRing(10, 0.2, 0.5, [0.66, 0.36, 0.08, 0.16]).forEach((g) => put(b, 'ivory', g.translate(0, y0, z), 0xf0d6a4, { ao: false }));
    petalRing(8, 0.12, 0.95, [0.5, 0.3, 0.07, 0.12], 0.5).forEach((g) => put(b, 'ivory', g.translate(0, y0 + 0.04, z), 0xf7e2b6, { ao: false }));
    put(b, 'gold', xf(lathe([[0.001, 0.2], [0.2, 0.17], [0.24, 0.08], [0.14, 0], [0.001, 0]], 16), [0, y0, z]), GOLD, { ao: false });
  }

  _braziers(b) {
    for (const sx of [-1, 1]) {
      const x = sx * V.brX, z = V.brZ;
      put(b, 'stoneDark', box(0.66, 0.24, 0.66, x, 0.12, z, 0.04), JADE_DK);
      put(b, 'carve', xf(lathe([[0.26, 0], [0.22, 0.12], [0.13, 0.3], [0.12, 0.62], [0.2, 0.78], [0.12, 0.84]], 12), [x, 0.24, z]), CARVE, { gy: 0.24 });
      put(b, 'gold', xf(lathe([[0.1, 0], [0.3, 0.12], [0.42, 0.26], [0.45, 0.34], [0.4, 0.33], [0.001, 0.2]], 20), [x, 1.06, z]), GOLD, { ao: false });
      put(b, 'stoneDark', xf(new THREE.CylinderGeometry(0.36, 0.3, 0.06, 16), [x, 1.36, z]), 0x2a1a10, { ao: false, light: false });
    }
  }

  _pools(b) {
    const P = V.pool, rim = 0.25, R = rng(77);
    for (const sx of [-1, 1]) {
      const xa = sx * P.x0, xb = sx * P.x1, xc = (xa + xb) / 2, w = Math.abs(xb - xa), zc = (P.z0 + P.z1) / 2, d = P.z0 - P.z1;
      for (const [x, z, ww, dd] of [[xa - sx * rim / 2, zc, rim, d + 2 * rim], [xb + sx * rim / 2, zc, rim, d + 2 * rim], [xc, P.z0 + rim / 2, w, rim], [xc, P.z1 - rim / 2, w, rim]]) {
        put(b, 'stoneClean', box(ww, 0.36, dd, x, 0.18, z, 0.04), JADE_LT, { tone: 0.95 });
      }
      put(b, 'stoneDark', box(w, 0.04, d, xc, 0.08, zc, 0.01), 0x15302a, { ao: false, light: false });
      // lily pads and lotus flowers
      for (let i = 0; i < 9; i++) {
        const x = xc + R.range(-w / 2 + 0.25, w / 2 - 0.25), z = R.range(P.z1 + 0.4, P.z0 - 0.4), r = R.range(0.14, 0.24);
        put(b, 'foliageStill', new THREE.CircleGeometry(r, 14, 0.4, TAU - 0.4).rotateX(-Math.PI / 2).rotateY(R.range(0, TAU)).translate(x, P.y + 0.012, z), 0x4f8f3c, { ao: false, tone: R.range(0.8, 1.1) });
        if (i % 2 === 0) {
          petalRing(8, 0.02, 0.85, [0.13, 0.075, 0.025, 0.03, 8, 5]).forEach((g) => put(b, 'foliageStill', g.translate(x, P.y + 0.03, z), 0xf6b2c4, { ao: false }));
          petalRing(6, 0.01, 1.2, [0.1, 0.06, 0.02, 0.03, 8, 5], 0.5).forEach((g) => put(b, 'foliageStill', g.translate(x, P.y + 0.04, z), 0xfff0f4, { ao: false }));
          put(b, 'foliageStill', new THREE.SphereGeometry(0.03, 8, 6).translate(x, P.y + 0.07, z), 0xffd34a, { ao: false, light: false });
        }
      }
    }
  }

  _guardians(b) {
    for (const sx of [-1, 1]) {
      const gb = new Builder(), m = new THREE.Matrix4().compose(new THREE.Vector3(sx * 3.9, 0, -14.3), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI - sx * 0.5), new THREE.Vector3(1, 1, 1));
      K.guardian(gb, m, { h: 2.3, pose: sx > 0 ? 1 : 0 });
      for (const [key, list] of gb.parts) for (const g of list) {
        const c = g.attributes.color; for (let i = 0; i < c.count; i++) c.setXYZ(i, c.getX(i) * 0.86, c.getY(i) * 0.96, c.getZ(i) * 0.9);
        b.add(key === 'stone' ? 'stoneClean' : key, bake(g));
      }
    }
  }

  // ------------------------------------------------------------------ live parts
  _flames() {
    this.flames = [];
    const halo = glowMat(0xff8a2a, 0.36), haze = glowMat(0xff7a1e, 0.15);
    this.owned.push(halo, haze);
    for (const sx of [-1, 1]) {
      const g = new THREE.Group(); g.position.set(sx * V.brX, 1.34, V.brZ); this.group.add(g);
      const planes = [0, 1].map((k) => {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(0.78 - k * 0.2, 1.15 - k * 0.3).translate(k ? 0.05 : -0.02, 0.5 - k * 0.12, 0), flameMaterial(sx * 3.1 + k * 7.3));
        m.renderOrder = 6; m.frustumCulled = false; g.add(m); this.owned.push(m.material); return m;
      });
      const h1 = new THREE.Sprite(halo); h1.position.y = 0.42; h1.renderOrder = 5; g.add(h1);
      const h2 = new THREE.Sprite(haze); h2.position.y = 0.5; h2.scale.setScalar(4.6); h2.renderOrder = 5; g.add(h2);
      this.flames.push({ g, planes, h1, h2, ph: sx * 1.7 });
    }
  }

  _water() {
    const P = V.pool, f = this.route.frame(this.S, {});
    const sun = new THREE.Vector3(0, 1, 0).addScaledVector(f.fwd, 0.55).normalize();
    this.waterMat = waterSurfaceMaterial({ deep: 0x0a4844, shallow: 0x2cb2a1, flow: [0.02, 0.05], sunDir: [sun.x, sun.y, sun.z] });
    this.waterMat.uniforms.uSky.value.set(0x8a6a3c);
    this.waterMat.userData.owned = true; this.owned.push(this.waterMat);
    for (const sx of [-1, 1]) {
      const w = P.x1 - P.x0, d = P.z0 - P.z1;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), this.waterMat);
      m.position.set(sx * (P.x0 + w / 2), P.y, (P.z0 + P.z1) / 2); m.renderOrder = 1; this.group.add(m);
    }
  }

  _gem() {
    const G = this.gem = new THREE.Group();
    this.home = new THREE.Vector3(0, V.gemY, V.pedZ);
    G.position.copy(this.home); this.group.add(G);
    this.gemMat = goldGemMaterial(); this.owned.push(this.gemMat);
    this.spin = new THREE.Group(); G.add(this.spin);
    this.gemMesh = new THREE.Mesh(goldGemGeo(0.22, 0.66, 8), this.gemMat); this.spin.add(this.gemMesh);
    const rays = raysTexture(), glint = glintTexture(); this.textures.push(rays, glint);
    const mk = (mat, s, order = 7) => { const sp = new THREE.Sprite(mat); sp.scale.setScalar(s); sp.renderOrder = order; G.add(sp); this.owned.push(mat); return sp; };
    this.haze = mk(glowMat(0xff9a26, 0.2), 3.6, 5);
    this.rays = mk(glowMat(0xffc860, 0.32, rays), 2.3, 6);
    this.halo = mk(glowMat(0xffa01a, 0.38), 1.5, 8);
    this.core = mk(glowMat(0xffc24a, 0.35), 0.42, 9);
    this.glints = [[0.16, 0.24, 0.05], [-0.13, -0.1, 0.06], [0.06, -0.3, 0.04]].map(([x, y, z], i) => { const s = mk(glowMat(0xfff4d0, 0.9, glint), 0.3, 10); s.position.set(x, y, z); s.userData.ph = i * 2.1; return s; });
    this.flare = mk(glowMat(0xffd27a, 0.0, glint), 1.2, 11);
  }

  // ------------------------------------------------------------------ the ending
  /** swap the warm interior light in (call once the player is inside) */
  enter(scene) {
    if (this.entered || !this.env || !scene) return;
    this.entered = true; this.scene = scene; this.prevEnv = scene.environment;
    scene.environment = this.env.texture;
  }
  leave() {
    if (!this.entered) return;
    this.entered = false;
    if (this.scene && this.scene.environment === (this.env && this.env.texture)) this.scene.environment = this.prevEnv;
  }

  /** world point where the gem rests in the explorer's raised hands (sprite frame backReach), for camera at cam */
  handPoint(cam, out = new THREE.Vector3()) {
    const ex = this.explorer; if (!ex) return out.copy(this.local(0.3, 1.8, V.stopZ, out));
    const p = ex.root.position, k = 1.68 / SPRITES.figureH;
    const cx = cam.x - p.x, cz = cam.z - p.z, l = Math.hypot(cx, cz) || 1;
    // billboard right axis (faces the camera about Y); the open hands meet at cell (162, 54) of the 194 x 355 frame,
    // the gem floats a hand's width above them (its centre: half the held gem's height plus a small gap)
    const rx = cz / l, rz = -cx / l, hx = (162 - SPRITES.cellW / 2) * k, hy = (SPRITES.cellH - 54 - SPRITES.baseline) * k;
    return out.set(p.x + rx * hx + cx / l * 0.08, p.y + hy + V.heldS * 0.33 + 0.03, p.z + rz * hx + cz / l * 0.08);
  }

  /** p: 0 = floating over the lotus .. 1 = in the hands at world point hand. Rises, then arcs over to the hands. */
  gemTo(p, hand) {
    this.gemP = p; this.held = p >= 1;
    if (p <= 0) { this.gem.position.copy(this.home); this.gem.scale.setScalar(1); return; }
    const to = this.group.worldToLocal(this._v.copy(hand));
    const rise = smooth(p / 0.22), u = easeOut(clamp((p - 0.12) / 0.88, 0, 1));
    const a = this._w.copy(this.home).setY(this.home.y + 0.3 * rise);
    const c = a.clone().lerp(to, 0.5).setY(Math.max(a.y, to.y) + 0.45);
    const q = 1 - u;
    this.gem.position.set(q * q * a.x + 2 * q * u * c.x + u * u * to.x, q * q * a.y + 2 * q * u * c.y + u * u * to.y, q * q * a.z + 2 * q * u * c.z + u * u * to.z);
    this.gem.scale.setScalar(lerp(1, V.heldS, u));
  }

  /** the gem's light on the explorer: band 0..1 runs from the hands over the scarf; glow keeps the palm lit */
  light(band, glow, boost) {
    this.boost = boost;
    if (!this.sweep) return;
    const spr = this.explorer.sprite, u = this.sweep.material.uniforms;
    this.sweep.visible = glow > 0.001 || (band > -0.5 && band < 1.6);
    u.uBand.value = band; u.uGlow.value = glow;
    u.uOff.value.copy(spr.tex.offset); u.uRep.value.copy(spr.tex.repeat);
  }

  update(t, dt) {
    this.time = t;
    if (!this._cam) { let s = this.group; while (s.parent) s = s.parent; this._cam = s.userData && s.userData.camera; }
    const cam = this._cam;
    // flames face the camera about Y and flicker
    for (const f of this.flames) {
      if (cam) { f.g.getWorldPosition(this._v); const yaw = Math.atan2(cam.position.x - this._v.x, cam.position.z - this._v.z) - this.group.rotation.y; f.planes.forEach((m, k) => { m.rotation.y = yaw + k * 0.35; }); }
      const fl = 1 + Math.sin(t * 13 + f.ph) * 0.07 + Math.sin(t * 7.3 + f.ph * 2) * 0.05 + Math.sin(t * 21 + f.ph) * 0.03;
      f.h1.scale.setScalar(1.9 * fl); f.h2.scale.setScalar(4.6 * (0.96 + (fl - 1) * 0.6));
      f.planes[0].scale.set(1, fl, 1); f.planes[1].scale.set(1, 2 - fl, 1);
    }
    // the gem: slow turn and bob while resting; turns faster in flight; holds in the hands
    const flying = this.gemP > 0 && !this.held;
    this.spin.rotation.y += dt * (flying ? 3.2 : 0.7);
    this.spin.position.y = this.gemP > 0 ? Math.sin(t * 2.2) * 0.015 : Math.sin(t * 1.4) * 0.05;
    this.rays.material.rotation = t * 0.12;
    const pulse = 1 + Math.sin(t * 2.3) * 0.05 + this.boost * 0.35;
    this.halo.scale.setScalar(1.5 * pulse); this.core.scale.setScalar(0.42 * pulse); this.haze.scale.setScalar(3.6 * (1 + this.boost * 0.25));
    this.glints.forEach((s) => { const k = Math.max(0, Math.sin(t * 1.7 + s.userData.ph)); s.scale.setScalar(0.04 + Math.pow(k, 6) * 0.34); });
    this.flare.material.opacity = this.boost * 0.7; this.flare.scale.setScalar(0.7 + this.boost * 0.9); this.flare.material.rotation = t * 0.3;
    this.gemMat.userData.boost.value = this.boost * 0.9;
    this.motes.update(t);
  }

  dispose() {
    this.leave();
    if (this.env) { this.env.dispose(); this.env = null; }
    if (this.sweep) { this.sweep.removeFromParent(); this.sweep.material.dispose(); this.sweep = null; }
    if (this.explorer && this.explorer.sprite) this.explorer.sprite.setClip('walk');
    this.motes.dispose();
    this.disposables.forEach((g) => g.dispose());
    disposeTree(this.group);
    this.owned.forEach((m) => m.dispose());
    this.textures.forEach((t) => t.dispose());
  }
}
