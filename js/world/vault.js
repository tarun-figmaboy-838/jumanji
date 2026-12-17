// =====================================================================
// VAULT - the treasury of the eight gods behind gate 8, where the story ends. Built with area 9
// (js/world/chambers.js buildExit) and disposed with it.
//
// The last hall of the same temple as chambers 2..8: carved sandstone and brick, a coffered roof of heavy beams,
// engaged pillars with bronze sconces and living flames, ivory and deep jade with brass and gold, ferns and vines
// creeping in. It is the gods' treasury: each god keeps a carved niche with his face (the gate art), a banner in
// his gate colour with his symbol, and a lamp pillar carrying his crystal. Gold everywhere - coin heaps and gold
// symbol coins, open chests spilling coins and jewels, urns, goblets, crowns, gem clusters, relics on pedestals -
// and at the back the shrine of the eight symbols, guarded by two golden statues. In the middle the golden gem
// floats over a golden lotus, under a corbelled lantern with a gold sun in its crown.
//
// The ending (driven by game.js finaleCam through plan() / stage()):
//   the hall sleeps in the dark  ->  the torches ignite pair by pair from the door to the shrine, a wave of warm
//   light running ahead of them  ->  the eight crystals light one by one (a rising chime each), each god's niche
//   and symbol glowing with it, each crystal shooting a beam of its colour into the gem  ->  the gem awakens: a
//   shaft of gold falls from the lantern sun, the lotus opens, gold dust swirls up the shaft  ->  the gem rises and
//   flies into the explorer's raised hands with the eight colours orbiting it  ->  a burst of light and sparkles,
//   the treasure glitters, the explorer stands in a pool of gold.
// Reduced motion: the end state, calm (no wave, beams, burst or swirl).
//
// Light: no new lights (adding one recompiles every shader mid-play). Torchlight is baked into vertex colours,
// everything that shines is additive (js/world/vaultFx.js: one draw call per family), and every surface carries a
// 'reveal' uniform set (the wave, a dim level, a flash): the temple's own materials are cloned with it added.
//
// Vault-local frame: the gate's door plane at z = 0, floor y = 0, x right, -z forward into the vault.
// =====================================================================
import * as THREE from '../vendor/three/three.module.min.js';
import { Builder, rbox, xf, paint, contactAO, lathe, merge, disposeTree } from './geo.js';
import { uniforms } from './materials.js';
import { rosetteGeo, torchMaterial } from './temple.js';
import * as K from './kit.js';
import { species } from './flora.js';
import { EMBLEMS } from '../content/emblems.js';
import { SPRITES } from '../content/sprites.js';
import { rng, clamp, lerp, smooth, smoother, easeOut, backOut, TAU } from '../core/util.js';
import { glowAtlas, CELL, GlowBatch, Beams, Shaft, Dust, Flames } from './vaultFx.js';

/** layout (vault-local metres) */
export const VAULT = {
  hw: 6.5, zf: -2.55, zb: -18.6, H: 7.0, floorY: 0.04,                 // inner faces: side walls x = ±hw, front zf, back zb; roof underside H
  pedZ: -10.6, gemY: 2.36, heldS: 0.5,                                 // the plinth centre and the resting gem
  stopZ: -8.0,                                                         // the explorer stops here, before the plinth
  pillarZ: [-5.76, -8.97, -12.18, -15.39],                             // engaged pillars on both walls (a sconce on each)
  ring: { r: 3.9, y: 2.88, a0: -112.5, a1: 112.5 },                     // the eight lamp pillars with the crystals, an arc behind the plinth
  dais: { z: -16.4, step: 0.18 },                                      // three steps across the back
  lantern: { a: 2.1, rise: 0.55, inset: 0.36 },                        // the corbelled lantern over the plinth (half width, step rise, step inset)
  shrine: { x: 2.55, top: 5.39 }, mandala: { y: 3.3, r: 1.68 },        // the shrine of the eight symbols on the back wall
  sunY: 8.63,                                                          // the gold sun in the lantern's crown
};
const V = VAULT;

/** the eight gods' jewel colours, in gate order (js/world/gate.js THEME): one colour per crystal, never rainbow */
const JEWELS = [0x2f9be8, 0xe9a21b, 0x336ee6, 0xde7a28, 0x4b3fd9, 0xf2b81c, 0x2bb6df, 0x9449e0];
const WHITE = 0xffffff, WOOD = 0xb07a52;
const DAIS_TOP = V.dais.step * 3;
const gyAt = (z) => (z < V.dais.z ? DAIS_TOP : V.floorY);

// ---------------------------------------------------------------- baked torchlight
const ring = (k) => { const a = (V.ring.a0 + (V.ring.a1 - V.ring.a0) * k / 7) * Math.PI / 180; return [Math.sin(a) * V.ring.r, V.pedZ - Math.cos(a) * V.ring.r]; };
const WARM = [1.0, 0.6, 0.28], GOLDL = [1.0, 0.78, 0.42];
const SCONCE_X = V.hw - 0.56 - 0.47, SCONCE_Y = 2.95;
const BRAZIERS = [[-2.65, -4.35], [2.65, -4.35]];
const BACK_SCONCES = [-5.25, 5.25];
const LIGHTS = [
  ...[-1, 1].flatMap((sx) => V.pillarZ.map((z) => ({ p: [sx * SCONCE_X, SCONCE_Y, z], c: WARM, r: 6.2, k: 0.95 }))),
  ...BRAZIERS.map(([x, z]) => ({ p: [x, 2.05, z], c: WARM, r: 5.6, k: 0.95 })),
  ...BACK_SCONCES.map((x) => ({ p: [x, DAIS_TOP + 3.0, V.zb + 1.0], c: WARM, r: 5.2, k: 0.9 })),
  { p: [0, 2.4, V.pedZ], c: GOLDL, r: 7.5, k: 0.85 },                            // the gem over the lotus
  { p: [0, 8.0, V.pedZ], c: GOLDL, r: 5.0, k: 0.8 },                             // the lantern's gold sun
  { p: [0, V.mandala.y, V.zb + 1.3], c: GOLDL, r: 5.0, k: 0.75 },                // the shrine
  { p: [0, 3.2, -1.0], c: [1.0, 0.86, 0.68], r: 6.0, k: 0.35 },                  // spill through the door
  { p: [-5.3, 1.1, -17.6], c: GOLDL, r: 3.2, k: 0.5 }, { p: [5.3, 1.1, -17.6], c: GOLDL, r: 3.2, k: 0.5 },   // the gold heaps
];
const _P = new THREE.Vector3(), _N = new THREE.Vector3(), _L = new THREE.Vector3();
/** the torchlight at point P with normal N, on top of an ambient level -> out [r, g, b] (the temple's bake) */
function lightAt(P, N, amb, out) {
  let r = amb, g = amb, b = amb;
  for (const l of LIGHTS) {
    _L.set(l.p[0] - P.x, l.p[1] - P.y, l.p[2] - P.z); const d = _L.length(); if (d >= l.r) continue;
    _L.divideScalar(d || 1);
    const f = (1 - d / l.r) ** 2 * l.k * (0.35 + 0.65 * clamp(N.dot(_L), 0, 1));
    r += l.c[0] * f; g += l.c[1] * f; b += l.c[2] * f;
  }
  out[0] = Math.min(2.3, r); out[1] = Math.min(2.3, g); out[2] = Math.min(2.3, b); return out;
}
const _o = [0, 0, 0];
function bake(g, amb = 0.92) {
  const p = g.attributes.position, n = g.attributes.normal, c = g.attributes.color;
  for (let i = 0; i < p.count; i++) {
    _P.fromBufferAttribute(p, i); if (n) _N.fromBufferAttribute(n, i); else _N.set(0, 1, 0);
    lightAt(_P, _N, amb, _o);
    c.setXYZ(i, c.getX(i) * _o[0], c.getY(i) * _o[1], c.getZ(i) * _o[2]);
  }
  return g;
}
/** paint, contact-shade and light a vault-local piece, then add it to the builder */
function put(b, key, g, col = WHITE, { ao = true, gy = 0, light = true, tone = 1, amb = 0.92, keep = false } = {}) {
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!keep || !g.attributes.color) paint(g, col);
  if (tone !== 1) { const c = g.attributes.color; for (let i = 0; i < c.count; i++) c.setXYZ(i, c.getX(i) * tone, c.getY(i) * tone, c.getZ(i) * tone); }
  if (ao) contactAO(g, gy, 0.8, 0.55);
  if (light) bake(g, amb);
  return b.add(key, g);
}
const pbox = (w, h, d, x, y, z, sw = 1, sh = 1, sd = 1) => new THREE.BoxGeometry(w, h, d, sw, sh, sd).translate(x, y, z);
const bev = (w, h, d, x, y, z, r = 0.025) => xf(rbox(w, h, d, r, 1), [x, y, z]);
const M4 = (x, y, z, yaw = 0, s = 1) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(s, s, s));
/** a frame on a wall: side walls sx = ±1 at depth z (+z out of the wall, toward the hall), or the back wall (sx = 0, at x) */
const wallM = (sx, z, out = 0, y = 0, x = 0) => (sx ? M4(sx * (V.hw - out), y, z, sx > 0 ? -Math.PI / 2 : Math.PI / 2) : M4(x, y, V.zb + out, 0));

// ---------------------------------------------------------------- pieces
/** a lotus petal pointing along +z from the origin: tapered ellipsoid, tip curling up */
function petalGeo(len, wid, thick, curl, ws = 14, hs = 8) {
  const g = new THREE.SphereGeometry(0.5, ws, hs), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), u = z + 0.5;
    const taper = 1 - Math.pow(u, 2.2) * 0.78;
    p.setXYZ(i, x * wid * taper, y * thick + curl * u * u, u * len);
  }
  g.computeVertexNormals();
  return g;
}

/** a faceted bipyramid gem (kite facets above and below a thin girdle), facet tones in vertex colours */
const CUT = [[0, 0.5, 0], [0.5, 0.25, 0.5], [1, 0.035, 0], [1, -0.035, 0], [0.5, -0.27, 0.5], [0, -0.5, 0]];
export function goldGemGeo(R = 0.22, H = 0.66, sides = 8) {
  const ringPts = (k) => { const [rr, y, rot] = CUT[k]; return Array.from({ length: sides }, (_, j) => { const a = (j + rot) / sides * TAU; return new THREE.Vector3(Math.cos(a) * rr * R, y * H, Math.sin(a) * rr * R); }); };
  const rings = CUT.map((_, k) => ringPts(k));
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

/** the eight symbols as gold coins (the gold symbol coin each gate awards): 4 x 2 atlas cells, engraved jade ink */
function emblemAtlas() {
  const S = 256, c = document.createElement('canvas'); c.width = S * 4; c.height = S * 2;
  const g = c.getContext('2d');
  EMBLEMS.forEach((d, i) => {
    g.save(); g.translate((i % 4) * S, Math.floor(i / 4) * S);
    const gr = g.createRadialGradient(S * 0.4, S * 0.34, 8, S / 2, S / 2, S / 2);
    gr.addColorStop(0, '#ffe9ad'); gr.addColorStop(0.5, '#efb653'); gr.addColorStop(1, '#9a611f');
    g.fillStyle = gr; g.beginPath(); g.arc(S / 2, S / 2, S / 2 - 6, 0, TAU); g.fill();
    g.strokeStyle = 'rgba(92,52,14,.6)'; g.lineWidth = 7; g.beginPath(); g.arc(S / 2, S / 2, S / 2 - 22, 0, TAU); g.stroke();
    g.strokeStyle = 'rgba(255,240,196,.55)'; g.lineWidth = 3; g.beginPath(); g.arc(S / 2, S / 2, S / 2 - 12, 0, TAU); g.stroke();
    g.translate(S * 0.18, S * 0.18); g.scale(S * 0.64 / 24, S * 0.64 / 24);
    const p = new Path2D(d); g.lineCap = 'round'; g.lineJoin = 'round';
    g.strokeStyle = 'rgba(255,244,210,.6)'; g.lineWidth = 2.5; g.translate(0.13, 0.13); g.stroke(p);
    g.translate(-0.26, -0.26); g.strokeStyle = '#0A2826'; g.lineWidth = 1.9; g.stroke(p);
    g.restore();
  });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

/** a disc facing +z with uv in atlas cell k (4 x 2 cells) */
function cellDisc(r, k, seg = 24) {
  const g = new THREE.CircleGeometry(r, seg), uv = g.attributes.uv, u0 = (k % 4) / 4, v0 = 1 - (Math.floor(k / 4) + 1) / 2;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) / 4, v0 + uv.getY(i) / 2);
  return g;
}
/** a square facing +z with uv in atlas cell k (4 x 2 cells) */
function cellQuad(s, k) {
  const g = new THREE.PlaneGeometry(s, s), uv = g.attributes.uv, u0 = (k % 4) / 4, v0 = 1 - (Math.floor(k / 4) + 1) / 2;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) / 4, v0 + uv.getY(i) / 2);
  return g;
}

// ---------------------------------------------------------------- materials
/** the reveal (the light wave from the door, the dim sleep level, the landing flash), added to a standard material.
 *  bandK: how brightly the wave front runs over it; self: baked colour shown unlit */
function addReveal(m, U, bandK, self) {
  const own = { uBandK: { value: bandK }, uSelf: { value: self } };
  const prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey;
  m.onBeforeCompile = (sh, r) => {
    prev.call(m, sh, r);
    Object.assign(sh.uniforms, U, own);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vVW;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 vwp = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          vwp = instanceMatrix * vwp;
        #endif
        vVW = (modelMatrix * vwp).xyz;`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
        varying vec3 vVW; uniform float uWake; uniform float uDim; uniform float uBandOn; uniform float uFlash; uniform vec3 uOrigin; uniform vec3 uFwd; uniform float uBandK; uniform float uSelf;`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * uSelf;')
      .replace('#include <opaque_fragment>', `
        float vd = dot(vVW - uOrigin, uFwd);
        float lit = 1.0 - smoothstep(uWake - 3.0, uWake + 0.4, vd);
        float band = exp(-pow((vd - uWake) * 0.85, 2.0)) * uBandOn;
        outgoingLight = outgoingLight * mix(uDim, 1.0, lit) * (1.0 + uFlash) + diffuseColor.rgb * vec3(1.0, 0.72, 0.38) * band * uBandK;
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => prevKey.call(m) + '|vault-reveal-2';
  m.userData.owned = true;
  return m;
}
/** the temple's shared material (triplanar stone, brick, bronze...), cloned for the vault with the reveal added */
function wrap(base, U, bandK, self) {
  const m = base.clone();
  m.defines = { ...(base.defines || {}) };
  m.onBeforeCompile = base.onBeforeCompile; m.customProgramCacheKey = base.customProgramCacheKey;
  return addReveal(m, U, bandK, self);
}
const std = (o) => new THREE.MeshStandardMaterial({ vertexColors: true, ...o });

/** the crystals (and the shrine's jewels, the orbiting shards, the treasure's jewels): one jewel colour each
 *  (instance colour), clear facets, asleep until lit (per-instance aLit: 0 asleep, 1 alight, more = a flare) */
function crystalMat(env) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.12, metalness: 0.12, flatShading: true, envMap: env, envMapIntensity: 1.1 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uniforms.uTime;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aLit; varying float vLit;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLit = aLit;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uTime; varying float vLit;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float cFr = pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 2.0);
        float cTw = pow(0.5 + 0.5 * sin(dot(normal, vec3(12.9, 78.2, 37.7)) * 3.0 + uTime * 2.1), 12.0);
        vec3 jc = vColor.rgb;
        totalEmissiveRadiance += jc * (0.07 + 0.85 * vLit) + jc * cFr * (0.15 + 0.9 * vLit) + mix(jc, vec3(1.0), 0.6) * cTw * 0.55 * vLit;`);
  };
  m.customProgramCacheKey = () => 'vault-crystal-1';
  m.userData.owned = true;
  return m;
}

/** warm gold crystal: clear-coated facets, a glint that runs over the cuts as it turns, a glowing rim; uBoost flares it */
function goldGemMaterial(env) {
  const m = new THREE.MeshPhysicalMaterial({ color: 0xffa800, vertexColors: true, roughness: 0.14, metalness: 0.3, clearcoat: 0.6, clearcoatRoughness: 0.08,
    emissive: 0xff7800, emissiveIntensity: 0.42, envMap: env, envMapIntensity: 0.5, flatShading: true });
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

/** the gem's light on the explorer sprite: a warm band travelling from the raised hands down the arms to the
 *  shoulders, plus a glow kept on the palms (additive overlay drawn on the sprite's own pixels). The points come from
 *  the art (SPRITES.reachHand, beltY: cell pixels), in cell uv with x scaled by the cell's aspect */
function sweepMaterial(tex) {
  const S = SPRITES, asp = S.cellW / S.cellH, [hx, hy] = S.reachHand || [S.cellW / 2, 40];
  const a = new THREE.Vector2(hx / S.cellW * asp, 1 - hy / S.cellH);                          // between the raised hands
  const b = new THREE.Vector2(0.5 * asp, 1 - (hy + S.figureH * 0.36) / S.cellH);               // across the shoulders
  const belt = 1 - (S.beltY || S.cellH * 0.55) / S.cellH;
  const m = new THREE.ShaderMaterial({
    uniforms: { map: { value: tex }, uOff: { value: new THREE.Vector2() }, uRep: { value: new THREE.Vector2(1, 1) }, uBand: { value: -1 }, uGlow: { value: 0 }, uCol: { value: new THREE.Color(0xffbf55) },
      uA: { value: a }, uB: { value: b }, uAsp: { value: asp }, uBelt: { value: belt } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D map; uniform vec2 uOff; uniform vec2 uRep; uniform float uBand; uniform float uGlow; uniform vec3 uCol; uniform vec2 uA; uniform vec2 uB; uniform float uAsp; uniform float uBelt; varying vec2 vUv;
      void main(){
        vec4 s = texture2D(map, vUv * uRep + uOff);
        if (s.a < 0.5) discard;
        vec2 p = vec2(vUv.x * uAsp, vUv.y), a = uA, b = uB;
        float d = dot(p - a, normalize(b - a)) / length(b - a);
        float band = exp(-pow((d - uBand) * 4.2, 2.0)) * smoothstep(uBelt, uBelt + 0.1, vUv.y);   // hands, arms, shoulders: not the trousers
        float palm = exp(-pow(length(vec2((p.x - a.x) * 0.75, (p.y - a.y) * 1.4)) * 5.5, 2.0)); // both raised palms (they stand apart)
        float lum = dot(s.rgb, vec3(0.3, 0.59, 0.11));
        gl_FragColor = vec4(uCol * (band * 0.24 + palm * uGlow * 0.36) * (0.3 + lum), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,   // drawn on the sprite's own plane: no z-fighting
  });
  m.userData.owned = true;
  return m;
}

/** the hall as an environment for the gold, the crystals and the gem (warm torchlit stone, a gold glow ahead from the
 *  shrine and above from the lantern, torches either side) as a PMREM at the sky's size */
function vaultEnvironment(renderer, fwd, right) {
  const pm = new THREE.PMREMGenerator(renderer), scene = new THREE.Scene(), UP = new THREE.Vector3(0, 1, 0);
  const geo = new THREE.SphereGeometry(10, 48, 24), p = geo.attributes.position, v = new THREE.Vector3(), col = [];
  const spots = [
    { d: fwd.clone().addScaledVector(UP, 0.25).normalize(), c: [2.4, 1.6, 0.6], k: 6 },
    { d: UP.clone(), c: [1.8, 1.3, 0.6], k: 8 },
    { d: right.clone().multiplyScalar(0.85).addScaledVector(fwd, 0.3).addScaledVector(UP, 0.2).normalize(), c: [2.0, 1.0, 0.36], k: 5 },
    { d: right.clone().multiplyScalar(-0.85).addScaledVector(fwd, 0.3).addScaledVector(UP, 0.2).normalize(), c: [2.0, 1.0, 0.36], k: 5 },
    { d: fwd.clone().negate().addScaledVector(UP, 0.2).normalize(), c: [0.9, 0.7, 0.45], k: 4 },
  ];
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    const up = clamp(v.y, 0, 1);
    let r = lerp(0.36, 0.16, up), g = lerp(0.26, 0.12, up), b = lerp(0.16, 0.08, up);
    if (v.y < 0) { const k = Math.min(1, -v.y * 2.2); r = lerp(r, 0.52, k); g = lerp(g, 0.4, k); b = lerp(b, 0.26, k); }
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
    this.owned = []; this.textures = []; this.fxs = []; this.disposed = false;
    const f = ctx.route.frame(S, {});
    this.env = ctx.renderer ? vaultEnvironment(ctx.renderer, f.fwd.clone(), f.right.clone()) : null;
    const env = this.env ? this.env.texture : null;
    // the reveal: shared by every stone, metal and cloth surface (world-space wave measured from the door, into the hall)
    const U = this.U = { uWake: { value: -2 }, uDim: { value: 0.16 }, uBandOn: { value: 0 }, uFlash: { value: 0 },
      uOrigin: { value: this.local(0, 0, 0) }, uFwd: { value: this.local(0, 0, -1).sub(this.local(0, 0, 0)).normalize() } };
    const T = ctx.mats;
    const M = this.mats = {
      brick: wrap(T.brick, U, 0.3, 0.02), tStone: wrap(T.tStone, U, 0.3, 0.02), tClean: wrap(T.tClean, U, 0.3, 0.02), tCarve: wrap(T.tCarve, U, 0.3, 0.02),
      tDark: wrap(T.tDark, U, 0.25, 0.02), tFloor: wrap(T.tFloor, U, 0.3, 0.02), bronze: wrap(T.bronze, U, 0.8, 0.02), wood: wrap(T.woodDark, U, 0.3, 0.02),
      gold: addReveal(std({ color: 0xe0a03e, roughness: 0.28, metalness: 0.95, envMap: env, envMapIntensity: 1.15 }), U, 1.4, 0.04),
      jade: addReveal(std({ color: 0x17645a, roughness: 0.3, metalness: 0.05, envMap: env, envMapIntensity: 0.9, emissive: 0x06201c }), U, 0.3, 0.04),
      cloth: addReveal(std({ color: 0xffffff, roughness: 0.82, metalness: 0, side: THREE.DoubleSide, envMap: env, envMapIntensity: 0.4 }), U, 0.3, 0.05),
    };
    Object.values(M).forEach((m) => this.owned.push(m));
    const b = this.b = new Builder();
    this.coins = []; this.glints = []; this.chestGlows = []; this.jewelSpots = []; this.emblems = []; this.busts = []; this.flameList = []; this.flora = { vine: [], fern: [], grass: [] };
    this.nicheGlow = []; this.R = rng(808);
    this._shell(); this._roof(); this._lanternSun(); this._pillars(); this._niches(); this._backWall(); this._floor(); this._plinth(); this._stands(); this._treasure();
    const keys = {}; for (const k of b.parts.keys()) keys[k] = false; // nothing casts: the vault is out of the sun
    this.static = b.build(M, { shadows: keys }); this.disposables = b.disposables;
    g.add(this.static);
    this._coinMesh(); this._sun(); this._crystals(); this._lotus(); this._gem(); this._art(ctx); this._plants(ctx); this._fx();
    // the explorer's sprite overlay (hands and arms catch the gem light)
    this.explorer = ctx.explorer || null;
    this.sweep = null;
    const spr = this.explorer && this.explorer.sprite;
    if (spr) {
      this.sweep = new THREE.Mesh(spr.mesh.geometry, sweepMaterial(spr.tex));
      this.sweep.renderOrder = 4; this.sweep.visible = false; this.sweep.frustumCulled = false;
      spr.mesh.add(this.sweep);
    }
    this.gemP = 0; this.held = false; this.boost = 0; this.time = 0; this._renderer = ctx.renderer || null;
    this.st = -1; this.cut = false; this.P = null; this.burstO = null;
    this._v = new THREE.Vector3(); this._w = new THREE.Vector3(); this._c = new THREE.Color();
  }

  /** vault-local point -> world */
  local(x, y, z, out = new THREE.Vector3()) { return this.group.localToWorld(out.set(x, y, z)); }
  /** add a piece (vault-local, or through matrix m) */
  add(key, g, m = null, col = WHITE, opts = {}) {
    if (m != null && !m.isMatrix4) { opts = col && typeof col === 'object' && !col.isColor ? col : opts; col = m; m = null; }   // add(key, g, col, opts)
    if (m) g.applyMatrix4(m); return put(this.b, key, g, col, opts);
  }
  /** a flame at vault-local p: its torch lights as the wave passes depth -p.z (wall: the warm glow behind it) */
  flame(p, size, wallM = null) {
    let wall = null;
    if (wallM) { const c = new THREE.Vector3(0, 0.35, 0.04).applyMatrix4(wallM).setY(p.y + 0.35); wall = { c, right: new THREE.Vector3(1, 0, 0).transformDirection(wallM), up: new THREE.Vector3(0, 1, 0) }; c.addScaledVector(new THREE.Vector3(0, 0, 1).transformDirection(wallM), 0.0); }
    this.flameList.push({ p: p.clone(), size, wall });
  }

  // ------------------------------------------------------------------ build: walls (carved sandstone and brick)
  _shell() {
    const { hw, zf, zb, H } = V, L = zf - zb, zc = (zf + zb) / 2, T = 0.9, top = H + 0.75, A = (k, g, c, o) => this.add(k, g, null, c, o);
    // the massive outer shell behind the inner faces (never seen; keeps the vault sealed)
    for (const sx of [-1, 1]) A('tDark', pbox(T, top + 0.6, L + 2 * T, sx * (hw + 0.03 + T / 2), (top - 0.6) / 2, zc), WHITE, { light: false, ao: false });
    A('tDark', pbox(2 * hw + 2 * T, top + 0.6, T, 0, (top - 0.6) / 2, zb - 0.03 - T / 2), WHITE, { light: false, ao: false });
    for (const sx of [-1, 1]) A('brick', pbox(hw + T - 3.3, top, 0.6, sx * (3.3 + (hw + T - 3.3) / 2), top / 2, zf + 0.33), WHITE, { light: false, ao: false });
    A('brick', pbox(6.6, top - 6.2, 0.6, 0, 6.2 + (top - 6.2) / 2, zf + 0.33), WHITE, { light: false, ao: false });
    // inner faces, finely gridded so the torchlight pools read: side walls, back wall, the front wall around the door
    for (const sx of [-1, 1]) A('brick', new THREE.PlaneGeometry(L, H + 0.1, 30, 14).rotateY(-sx * Math.PI / 2).translate(sx * hw, (H + 0.1) / 2, zc), WHITE, { gy: 0 });
    A('brick', new THREE.PlaneGeometry(2 * hw, H + 0.1, 26, 14).translate(0, (H + 0.1) / 2, zb), WHITE, { gy: DAIS_TOP });
    for (const sx of [-1, 1]) A('brick', new THREE.PlaneGeometry(hw - 3.3, H + 0.1, 5, 10).rotateY(Math.PI).translate(sx * (3.3 + (hw - 3.3) / 2), (H + 0.1) / 2, zf), WHITE);
    A('brick', new THREE.PlaneGeometry(6.6, H + 0.1 - 6.2, 6, 1).rotateY(Math.PI).translate(0, 6.2 + (H + 0.1 - 6.2) / 2, zf), WHITE, { ao: false });
    // the door's carved frame (seen on the way in)
    for (const sx of [-1, 1]) A('tCarve', bev(0.55, 6.2, 0.32, sx * 3.58, 3.1, zf - 0.16), WHITE);
    // the temple's wall bands: dark base course, a carved frieze with gold fillets, the cornice and its edge beam
    for (const sx of [-1, 1]) {
      A('tDark', pbox(0.24, 0.62, L, sx * (hw - 0.12), 0.26, zc, 1, 1, 16), WHITE, { gy: 0 });
      A('tCarve', pbox(0.14, 0.56, L, sx * (hw - 0.07), 5.12, zc, 1, 1, 20), WHITE, { ao: false });
      for (const y of [4.82, 5.42]) A('gold', bev(0.06, 0.05, L, sx * (hw - 0.15), y, zc, 0.012), WHITE, { ao: false });
      A('tCarve', pbox(0.95, 0.27, L, sx * (hw - 0.475), H - 0.885, zc, 2, 1, 20), WHITE, { ao: false });
      A('gold', bev(0.05, 0.05, L, sx * (hw - 0.975), H - 1.0, zc, 0.012), WHITE, { ao: false });
      A('tStone', pbox(0.8, 0.8, L, sx * (hw - 0.4), H - 0.35, zc, 2, 2, 20), WHITE, { ao: false });
    }
    // the back wall's bands either side of the shrine, the cornice and edge beam right across
    for (const sx of [-1, 1]) {
      const w = hw - 3.2, cx = sx * (3.2 + w / 2);
      A('tCarve', pbox(w, 0.56, 0.14, cx, 5.12, zb + 0.07, 4, 1, 1), WHITE, { ao: false });
      for (const y of [4.82, 5.42]) A('gold', bev(w, 0.05, 0.06, cx, y, zb + 0.15, 0.012), WHITE, { ao: false });
    }
    A('tCarve', pbox(2 * hw, 0.27, 0.95, 0, H - 0.885, zb + 0.475, 12, 1, 2), WHITE, { ao: false });
    A('tStone', pbox(2 * hw, 0.8, 0.8, 0, H - 0.35, zb + 0.4, 12, 2, 2), WHITE, { ao: false });
    // the front wall's cornice beside the door and the edge beam over it
    for (const sx of [-1, 1]) A('tCarve', pbox(hw - 3.4, 0.27, 0.95, sx * (3.4 + (hw - 3.4) / 2), H - 0.885, zf - 0.475, 3, 1, 1), WHITE, { ao: false });
    A('tStone', pbox(2 * hw, 0.8, 0.8, 0, H - 0.35, zf - 0.4, 12, 2, 1), WHITE, { ao: false });
  }

  /** the coffered roof (as chambers 2..8): a slab on heavy cross beams over the pillars, two long beams, lotus
   *  medallions in the coffers, and over the plinth a corbelled lantern rising in three carved steps */
  _roof() {
    const { hw, zf, zb, H } = V, L = zf - zb, zc = (zf + zb) / 2, La = V.lantern, z0 = V.pedZ + La.a, z1 = V.pedZ - La.a, A = (k, g, c, o) => this.add(k, g, null, c, o);
    const slab = (x0, x1, za, zz) => A('tStone', pbox(x1 - x0, 0.75, za - zz, (x0 + x1) / 2, H + 0.375, (za + zz) / 2, Math.max(1, Math.round((x1 - x0) / 1.2)), 1, Math.max(1, Math.round((za - zz) / 1.2))), WHITE, { ao: false });
    slab(-hw, hw, zf, z0); slab(-hw, hw, z1, zb); slab(-hw, -La.a, z0, z1); slab(La.a, hw, z0, z1);
    for (const x of [-2.45, 2.45]) A('tClean', pbox(0.48, 0.46, L, x, H - 0.21, zc, 1, 1, 16), WHITE, { ao: false });
    const ends = [zf, ...V.pillarZ, zb];
    for (const z of V.pillarZ) {
      A('tStone', bev(2 * hw, 0.75, 0.85, 0, H - 0.375, z, 0.04), WHITE, { ao: false });
      A('tCarve', bev(2 * hw - 1.6, 0.1, 0.5, 0, H - 0.8, z, 0.02), WHITE, { ao: false });
      A('gold', bev(2 * hw - 1.7, 0.035, 0.52, 0, H - 0.86, z, 0.01), WHITE, { ao: false });
    }
    for (let i = 0; i < ends.length - 1; i++) {
      const s = ends[i], nx = ends[i + 1], mid = (s + nx) / 2, lant = mid < z0 && mid > z1;
      if (!lant) A('tClean', bev(2 * hw, 0.42, 0.5, 0, H - 0.21, mid, 0.03), WHITE, { ao: false });
      for (const zm of [(s + mid) / 2, (mid + nx) / 2]) for (const x of [-4.45, 0, 4.45]) {
        if (Math.abs(x) < La.a + 0.4 && zm < z0 + 0.4 && zm > z1 - 0.4) continue;
        A('tCarve', xf(rosetteGeo(0.42, 8), [x, H - 0.01, zm], [Math.PI / 2, 0, 0]), WHITE, { ao: false });
      }
    }
    // the lantern: three corbelled rings stepping in (carved faces, a gold edge on each), a slab on top
    for (let i = 0; i < 3; i++) {
      const ai = La.a - La.inset * i, an = ai - La.inset, ao = La.a + 0.4, y0 = H + La.rise * i, y1 = y0 + La.rise, yc = (y0 + y1) / 2, z = V.pedZ;
      for (const s of [-1, 1]) {
        A('tCarve', pbox(2 * ao, La.rise, ao - an, 0, yc, z + s * (an + ao) / 2, 6, 1, 2), WHITE, { ao: false, amb: 0.85 });
        A('tCarve', pbox(ao - an, La.rise, 2 * an, s * (an + ao) / 2, yc, z, 2, 1, 6), WHITE, { ao: false, amb: 0.85 });
        A('gold', bev(2 * an + 0.06, 0.05, 0.05, 0, y0 + 0.03, z + s * (an + 0.01), 0.012), WHITE, { ao: false });
        A('gold', bev(0.05, 0.05, 2 * an + 0.06, s * (an + 0.01), y0 + 0.03, z, 0.012), WHITE, { ao: false });
      }
    }
    const aT = La.a - 3 * La.inset + 0.4;
    A('tCarve', pbox(2 * aT, 0.4, 2 * aT, 0, H + 3 * La.rise + 0.2, V.pedZ, 3, 1, 3), WHITE, { ao: false, amb: 0.85 });
  }

  /** the gold sun in the lantern's crown (a ring and rays around a disc that shines when the shaft falls) */
  _lanternSun() {
    const y = V.sunY, z = V.pedZ;
    this.add('gold', xf(new THREE.TorusGeometry(0.86, 0.06, 6, 40).rotateX(Math.PI / 2), [0, y, z]), WHITE, { ao: false, light: false, tone: 1.1 });
    for (let i = 0; i < 12; i++) {
      const a = (i + 0.5) / 12 * TAU, len = i % 2 ? 0.0 : 0.0, w = 0.09, r0 = 0.62, c = Math.cos(a), s = Math.sin(a);
      void len;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute([c * r0 - s * w, 0, s * r0 + c * w, c * 0.98, 0.02, s * 0.98, c * r0 + s * w, 0, s * r0 - c * w], 3));
      g.computeVertexNormals(); if (g.attributes.normal.getY(0) > 0) g.setIndex([0, 2, 1]);
      g.computeVertexNormals();
      this.add('gold', g.translate(0, y - 0.005, z), WHITE, { ao: false, light: false });
    }
  }

  // ------------------------------------------------------------------ build: pillars, banners, niches
  /** engaged pillars (as the temple's): dark plinth, dressed shaft, carved bands, a stepped capital under the beam,
   *  a bronze sconce with a living flame, and the god's banner hanging down its face */
  _pillars() {
    const capY = V.H - 0.75, hs = capY - 0.65 - 0.7;
    V.pillarZ.forEach((z, j) => {
      for (const sx of [-1, 1]) {
        const m = wallM(sx, z), A = (k, g, c, o) => this.add(k, g, m.clone ? m : m, c, o);
        A('tDark', bev(1.3, 0.5, 0.85, 0, 0.25, 0.42, 0.04));
        A('tStone', bev(1.14, 0.22, 0.72, 0, 0.61, 0.36));
        A('tStone', bev(0.96, hs, 0.56, 0, 0.7 + hs / 2, 0.28, 0.04));
        A('tCarve', bev(1.02, 0.46, 0.62, 0, 1.45, 0.31));
        A('tCarve', bev(1.02, 0.4, 0.62, 0, capY - 1.3, 0.31));
        A('tCarve', bev(1.16, 0.3, 0.76, 0, capY - 0.5, 0.38));
        A('gold', bev(1.18, 0.045, 0.78, 0, capY - 0.66, 0.39, 0.012), WHITE, { ao: false });
        A('tStone', bev(1.32, 0.36, 0.98, 0, capY - 0.18, 0.49, 0.04));
        // the bronze sconce and its flame
        const sm = wallM(sx, z, 0.56, 2.75);
        this.add('tCarve', bev(0.44, 0.66, 0.07, 0, -0.12, 0.035, 0.02), sm);
        this.add('bronze', bev(0.07, 0.07, 0.46, 0, -0.06, 0.27, 0.02), sm);
        this.add('bronze', xf(rbox(0.05, 0.42, 0.05, 0.015, 1), [0, -0.27, 0.19], [-0.75, 0, 0]), sm);
        this.add('bronze', xf(lathe([[0.001, -0.13], [0.07, -0.13], [0.1, -0.06], [0.18, 0.04], [0.23, 0.11], [0.2, 0.13], [0.001, 0.08]], 12), [0, 0, 0.47]), sm);
        this.add('bronze', xf(new THREE.TorusGeometry(0.2, 0.025, 6, 16).rotateX(Math.PI / 2), [0, 0.1, 0.47]), sm);
        this.flame(new THREE.Vector3(0, 0.2, 0.47).applyMatrix4(sm), 0.42, wallM(sx, z, 0.0, 2.75));
        // the god's banner on its face: gold rod, cloth in his colour with gold edges, a swallowtail, his symbol
        this._banner(m, sx < 0 ? j : 7 - j);
      }
    });
  }
  _banner(m, k) {
    const w = 0.8, y0 = 3.35, y1 = 5.5, zf = 0.6, col = new THREE.Color(JEWELS[k]).multiplyScalar(0.78);
    const s = new THREE.Shape(); s.moveTo(-w / 2, y1); s.lineTo(w / 2, y1); s.lineTo(w / 2, y0); s.lineTo(0, y0 + 0.28); s.lineTo(-w / 2, y0); s.lineTo(-w / 2, y1);
    const cloth = new THREE.ShapeGeometry(s, 1), p = cloth.attributes.position;
    // a soft hang: a little bulge and a sway frozen in the cloth
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), u = (y1 - y) / (y1 - y0); p.setZ(i, zf + 0.04 * Math.sin(u * Math.PI) + 0.03 * u * Math.cos(x * 5)); }
    cloth.computeVertexNormals();
    this.add('cloth', cloth, m, col, { ao: false });
    this.add('gold', xf(new THREE.CylinderGeometry(0.03, 0.03, w + 0.16, 8).rotateZ(Math.PI / 2), [0, y1 + 0.02, zf + 0.02]), m, WHITE, { ao: false });
    for (const sx of [-1, 1]) this.add('gold', new THREE.SphereGeometry(0.05, 8, 6).translate(sx * (w / 2 + 0.09), y1 + 0.02, zf + 0.02), m, WHITE, { ao: false });
    for (const sx of [-1, 1]) this.add('gold', bev(0.045, y1 - y0 - 0.05, 0.012, sx * (w / 2 - 0.05), (y0 + y1) / 2 + 0.02, zf + 0.055, 0.005), m, WHITE, { ao: false });
    this.add('gold', bev(w - 0.06, 0.04, 0.012, 0, y0 + 0.55, zf + 0.06, 0.005), m, WHITE, { ao: false });
    this.add('gold', xf(new THREE.TorusGeometry(0.215, 0.02, 5, 28), [0, 4.62, zf + 0.07]), m, WHITE, { ao: false });
    this.emblems.push({ m: m.clone().multiply(M4(0, 4.62, zf + 0.075)), r: 0.205, k });
  }

  /** the gods' niches (as the temple's guardian niches): a dark recess with the god's face (the gate art) in a gold
   *  arch, a carved lintel with finials, his symbol coin on the sill, and treasure heaped at his feet */
  _niches() {
    const ends = [...V.pillarZ, V.zb];
    for (let j = 0; j < 4; j++) {
      const zc = (ends[j] + ends[j + 1]) / 2;
      for (const sx of [-1, 1]) {
        const k = sx < 0 ? j : 7 - j, gy = gyAt(zc), m = wallM(sx, zc, 0, gy), A = (key, g, c = WHITE, o = {}) => this.add(key, g, m, c, { gy, ...o });
        A('tDark', bev(1.55, 3.0, 0.08, 0, 2.0, 0.04), WHITE, { tone: 0.55 });
        for (const u of [-1, 1]) A('tStone', bev(0.3, 3.55, 0.62, u * 0.92, 1.775, 0.31));
        A('tDark', bev(1.62, 0.45, 0.8, 0, 0.225, 0.4));
        A('gold', bev(1.64, 0.04, 0.04, 0, 0.45, 0.8, 0.01), WHITE, { ao: false });
        A('tCarve', bev(2.2, 0.42, 0.74, 0, 3.76, 0.37));
        A('gold', bev(2.22, 0.04, 0.04, 0, 3.56, 0.75, 0.01), WHITE, { ao: false });
        A('tStone', bev(1.84, 0.3, 0.62, 0, 4.12, 0.31));
        A('gold', xf(K.finialGeo(0.62, 0.16), [0, 4.27, 0.31]), WHITE, { ao: false });
        for (const u of [-1, 1]) A('tStone', xf(K.finialGeo(0.4, 0.11), [u * 0.7, 4.27, 0.31]), WHITE, { ao: false });
        // the gold arch around the god's face, and his face
        A('gold', new THREE.TorusGeometry(0.66, 0.035, 5, 24, Math.PI).translate(0, 2.75, 0.12), WHITE, { ao: false });
        for (const u of [-1, 1]) A('gold', pbox(0.06, 2.2, 0.06, u * 0.66, 1.65, 0.12), WHITE, { ao: false });
        this.busts.push({ m: m.clone().multiply(M4(0, 2.2, 0.16)), s: 1.26, k });
        this.nicheGlow.push({ p: new THREE.Vector3(0, 2.3, 0.3).applyMatrix4(m), k });
        // his symbol coin on the sill
        A('gold', xf(new THREE.CylinderGeometry(0.17, 0.17, 0.03, 24).rotateX(Math.PI / 2), [0, 0.225, 0.81]), WHITE, { ao: false });
        this.emblems.push({ m: m.clone().multiply(M4(0, 0.225, 0.827)), r: 0.155, k });
        // treasure at his feet
        const at = (x, z) => new THREE.Vector3(x, 0, z).applyMatrix4(m);
        const h0 = at(-0.42, 1.25), h1 = at(0.5, 1.2);
        this.heap(h0.x, gy, h0.z, 0.5, 0.26, 18);
        this.symbolCoin(at(-0.42, 1.62).setY(gy + 0.14), (sx > 0 ? -Math.PI / 2 : Math.PI / 2), -0.5, k);
        if (j % 2 === 0) this.goblet(h1.x, gy, h1.z, 1.0); else this.cluster(h1.x, gy, h1.z, (k + 3) % 8, 0.9);
      }
    }
  }

  // ------------------------------------------------------------------ build: the back wall (the shrine of the eight symbols)
  _backWall() {
    const { hw, zb } = V, D = V.dais, top = DAIS_TOP, Sh = V.shrine, Mn = V.mandala, A = (k, g, c = WHITE, o = {}) => this.add(k, g, null, c, o);
    for (let i = 0; i < 3; i++) {
      const h = D.step * (i + 1), z0 = D.z - 0.4 * i, d = z0 - zb;
      A('tStone', pbox(2 * hw, h, d, 0, h / 2, (z0 + zb) / 2, 12, 1, 3), WHITE, { gy: 0 });
      A('gold', bev(2 * hw, 0.035, 0.05, 0, h - 0.01, z0 + 0.012, 0.012), WHITE, { ao: false });
    }
    // the shrine: a carved base, two pillars with gold rings, capitals, the lintel with a gold sun, a stepped crest
    const zs = zb + 0.55;
    A('tDark', bev(6.4, 0.45, 1.0, 0, top + 0.225, zb + 0.5), WHITE, { gy: top });
    for (const sx of [-1, 1]) {
      const x = sx * Sh.x, ph = Sh.top - (top + 0.45);
      A('tStone', bev(0.78, ph, 0.78, x, top + 0.45 + ph / 2, zs, 0.04), WHITE, { gy: top });
      for (const y of [top + 1.1, Sh.top - 0.55]) A('tCarve', bev(0.88, 0.36, 0.88, x, y, zs));
      for (const y of [top + 1.32, Sh.top - 0.77]) A('gold', bev(0.9, 0.05, 0.9, x, y, zs, 0.012), WHITE, { ao: false });
      A('tCarve', xf(rosetteGeo(0.28, 8), [x, (top + Sh.top) / 2 + 0.2, zs + 0.39]), WHITE, { ao: false });
      A('tCarve', bev(1.06, 0.4, 1.0, x, Sh.top + 0.2, zs));
    }
    A('tCarve', bev(6.6, 0.6, 1.08, 0, Sh.top + 0.7, zb + 0.54));
    for (const y of [Sh.top + 0.42, Sh.top + 0.98]) A('gold', bev(6.62, 0.05, 0.05, 0, y, zb + 1.09, 0.012), WHITE, { ao: false });
    A('gold', xf(rosetteGeo(0.36, 10), [0, Sh.top + 0.7, zb + 1.08]), WHITE, { ao: false });
    A('tStone', bev(4.6, 0.32, 0.98, 0, Sh.top + 1.16, zb + 0.49));
    // inside: a dark recess, a gold arch over the mandala of the eight symbols around a deep jade disc
    A('tDark', bev(4.4, Sh.top - top - 0.45, 0.06, 0, (Sh.top + top + 0.45) / 2, zb + 0.04), WHITE, { tone: 0.6, ao: false });
    A('gold', new THREE.TorusGeometry(2.02, 0.07, 6, 48, Math.PI).translate(0, Mn.y, zb + 0.22), WHITE, { ao: false });
    for (const sx of [-1, 1]) A('gold', pbox(0.12, Mn.y - top - 0.45, 0.1, sx * 2.02, (Mn.y + top + 0.45) / 2, zb + 0.22), WHITE, { ao: false });
    const cy = Mn.y, zc = zb + 0.1, at = (gg, dz = 0) => gg.translate(0, cy, zc + dz);
    A('tCarve', at(new THREE.RingGeometry(1.05, Mn.r, 64, 2), 0.02), WHITE, { ao: false, tone: 0.9 });
    A('jade', at(new THREE.CylinderGeometry(1.06, 1.06, 0.06, 48, 1).rotateX(Math.PI / 2), 0.03), WHITE, { ao: false });
    A('gold', at(new THREE.TorusGeometry(1.06, 0.05, 6, 64), 0.07), WHITE, { ao: false });
    A('gold', at(new THREE.TorusGeometry(Mn.r, 0.08, 8, 72), 0.06), WHITE, { ao: false });
    A('gold', at(new THREE.TorusGeometry(0.62, 0.025, 5, 48), 0.07), WHITE, { ao: false, tone: 0.9 });
    for (let i = 0; i < 8; i++) {
      // petals between the symbols, the symbol coins, and the jewels on the outer ring (crystals)
      const a = Math.PI / 2 - (i + 0.5) / 8 * TAU, gg = petalGeo(0.5, 0.2, 0.05, 0, 10, 5);
      gg.rotateX(-Math.PI / 2); gg.rotateZ(a - Math.PI / 2); gg.translate(Math.cos(a) * 1.12, Math.sin(a) * 1.12, 0);
      A('gold', at(gg, 0.06), WHITE, { ao: false });
      const e = Math.PI / 2 - i / 8 * TAU;
      A('gold', at(new THREE.CylinderGeometry(0.175, 0.175, 0.03, 24).rotateX(Math.PI / 2).translate(Math.cos(e) * 1.36, Math.sin(e) * 1.36, 0), 0.05), WHITE, { ao: false });
      this.emblems.push({ m: M4(Math.cos(e) * 1.36, cy + Math.sin(e) * 1.36, zc + 0.067), r: 0.16, k: i });
      A('gold', at(new THREE.TorusGeometry(0.15, 0.035, 5, 16).translate(Math.cos(e) * Mn.r, Math.sin(e) * Mn.r, 0), 0.12), WHITE, { ao: false });
    }
    // the golden guardians either side of the shrine (the temple's guardian figure, cast in gold), facing the door
    const gold = { add: (key, g) => { bake(g); return this.b.add({ stone: 'gold', stoneDark: 'tDark', carve: 'tCarve' }[key] || key, g); } };
    for (const sx of [-1, 1]) K.guardian(gold, M4(sx * 4.05, top, zb + 1.55, Math.PI, 1), { h: 2.05, pose: sx > 0 ? 1 : 0 });
    // sconces either side on the back wall
    for (const x of BACK_SCONCES) {
      const sm = wallM(0, 0, 0, top + 2.8, x);
      this.add('tCarve', bev(0.44, 0.66, 0.07, 0, -0.12, 0.035, 0.02), sm);
      this.add('bronze', bev(0.07, 0.07, 0.46, 0, -0.06, 0.27, 0.02), sm);
      this.add('bronze', xf(rbox(0.05, 0.42, 0.05, 0.015, 1), [0, -0.27, 0.19], [-0.75, 0, 0]), sm);
      this.add('bronze', xf(lathe([[0.001, -0.13], [0.07, -0.13], [0.1, -0.06], [0.18, 0.04], [0.23, 0.11], [0.2, 0.13], [0.001, 0.08]], 12), [0, 0, 0.47]), sm);
      this.flame(new THREE.Vector3(0, 0.2, 0.47).applyMatrix4(sm), 0.42, wallM(0, 0, 0, top + 2.8, x));
    }
  }

  /** the floor: the temple's flagstones, a clean aisle from the door edged in gold, a dark ring under the lamp pillars */
  _floor() {
    const { hw, zf, zb } = V, y = V.floorY, L = zf - zb, zc = (zf + zb) / 2, pz = V.pedZ, A = (k, g, c = WHITE, o = {}) => this.add(k, g, null, c, o);
    A('tFloor', new THREE.PlaneGeometry(2 * hw, L + 0.4, 26, 34).rotateX(-Math.PI / 2).translate(0, y, zc + 0.2), WHITE, { ao: false, amb: 1.3 });
    const r0 = 3.45, r1 = 4.35, zRun = pz + r1;
    A('tClean', new THREE.PlaneGeometry(2.1, zf - zRun + 0.2, 2, 8).rotateX(-Math.PI / 2).translate(0, y + 0.004, (zf + zRun - 0.2) / 2), WHITE, { ao: false });
    for (const sx of [-1, 1]) A('gold', pbox(0.06, 0.012, zf - zRun + 0.05, sx * 1.08, y + 0.007, (zf + zRun) / 2), WHITE, { ao: false });
    A('tDark', new THREE.RingGeometry(r0, r1, 96, 2).rotateX(-Math.PI / 2).translate(0, y + 0.005, pz), WHITE, { ao: false });
    for (const [a, c] of [[r1, r1 + 0.06], [r0 - 0.06, r0]]) A('gold', new THREE.RingGeometry(a, c, 96, 1).rotateX(-Math.PI / 2).translate(0, y + 0.008, pz), WHITE, { ao: false });
  }

  /** the plinth: two round steps ringed in gold, an ivory octagon inlaid with jade, a carved top, the lotus's seed pod */
  _plinth() {
    const z = V.pedZ, A = (k, g, c = WHITE, o = {}) => this.add(k, g, null, c, o);
    A('tClean', xf(new THREE.CylinderGeometry(2.25, 2.3, 0.2, 56, 1), [0, 0.1, z]));
    A('gold', xf(new THREE.TorusGeometry(2.25, 0.03, 5, 72).rotateX(Math.PI / 2), [0, 0.2, z]), WHITE, { ao: false });
    A('tStone', xf(new THREE.CylinderGeometry(1.75, 1.8, 0.2, 48, 1), [0, 0.3, z]), WHITE, { gy: 0.2 });
    A('gold', xf(new THREE.TorusGeometry(1.75, 0.03, 5, 64).rotateX(Math.PI / 2), [0, 0.4, z]), WHITE, { ao: false });
    A('tClean', xf(new THREE.CylinderGeometry(0.82, 0.92, 0.98, 8, 3), [0, 0.89, z], [0, Math.PI / 8, 0]), WHITE, { gy: 0.4 });
    for (let i = 0; i < 8; i++) {
      const a = i / 8 * TAU, r = 0.84;
      A('jade', xf(rbox(0.42, 0.5, 0.03, 0.01, 1), [Math.sin(a) * r, 0.9, z + Math.cos(a) * r], [0.1, a, 0]), WHITE, { ao: false });
    }
    for (const yy of [0.5, 1.3]) A('gold', xf(new THREE.CylinderGeometry(yy > 1 ? 0.87 : 0.95, yy > 1 ? 0.87 : 0.95, 0.06, 8), [0, yy, z], [0, Math.PI / 8, 0]), WHITE, { ao: false });
    A('tCarve', xf(new THREE.CylinderGeometry(1.02, 0.96, 0.14, 8), [0, 1.45, z], [0, Math.PI / 8, 0]), WHITE, { ao: false });
    A('gold', xf(new THREE.CylinderGeometry(1.04, 1.04, 0.035, 8), [0, 1.53, z], [0, Math.PI / 8, 0]), WHITE, { ao: false });
    A('gold', xf(lathe([[0.001, 0], [0.14, 0], [0.24, 0.08], [0.2, 0.17], [0.001, 0.2]], 16), [0, 1.55, z]), WHITE, { ao: false });
  }

  /** the eight lamp pillars: an ivory shaft with a jade panel and the god's gold symbol coin, a carved cap and a
   *  gold lotus cup (the crystal floats above it); each faces the plinth */
  _stands() {
    for (let k = 0; k < 8; k++) {
      const [x, z] = ring(k), m = M4(x, 0, z, Math.atan2(-x, V.pedZ - z)), A = (key, g, c = WHITE, o = {}) => this.add(key, g, m, c, o);
      A('tDark', bev(0.68, 0.24, 0.68, 0, V.floorY + 0.12, 0, 0.03));
      A('tClean', bev(0.42, 1.92, 0.42, 0, 0.24 + 0.96, 0, 0.02));
      A('jade', bev(0.32, 0.64, 0.03, 0, 1.36, 0.215, 0.01), WHITE, { ao: false });
      A('gold', xf(new THREE.TorusGeometry(0.13, 0.018, 5, 24), [0, 1.36, 0.235]), WHITE, { ao: false });
      this.emblems.push({ m: m.clone().multiply(M4(0, 1.36, 0.234)), r: 0.12, k });
      A('gold', bev(0.46, 0.04, 0.46, 0, 2.15, 0, 0.01), WHITE, { ao: false });
      A('tCarve', bev(0.54, 0.16, 0.54, 0, 2.25, 0, 0.02));
      A('gold', xf(lathe([[0.04, 0], [0.13, 0.04], [0.21, 0.12], [0.23, 0.16], [0.19, 0.15], [0.001, 0.08]], 16), [0, 2.33, 0]), WHITE, { ao: false });
    }
  }

  // ------------------------------------------------------------------ build: the treasure
  /** a heap of gold: a gold mound covered in coins (instanced), a few spilled around, glints */
  heap(x, y0, z, r, h, n) {
    const R = this.R, prof = (t) => h * Math.pow(Math.max(0, 1 - t * t), 1.6);
    const pts = []; for (let i = 0; i <= 8; i++) { const t = i / 8; pts.push([Math.max(0.001, r * (1 - t)), prof(1 - t)]); }
    this.add('gold', xf(lathe(pts, 18), [x, y0, z]), WHITE, { ao: false, tone: 0.82 });
    for (let i = 0; i < n; i++) {
      const t = Math.sqrt(R()) * 0.98, a = R() * TAU, rr = t * r, yy = prof(t), dh = (prof(Math.min(1, t + 0.02)) - prof(Math.max(0, t - 0.02))) / (0.04 * r);
      const nrm = new THREE.Vector3(-Math.cos(a) * dh, 1, -Math.sin(a) * dh).normalize();
      this.coins.push({ p: new THREE.Vector3(x + Math.cos(a) * rr, y0 + yy + 0.006, z + Math.sin(a) * rr), n: nrm.applyAxisAngle(new THREE.Vector3(R() - 0.5, 0, R() - 0.5).normalize(), R.range(0, 0.5)), yaw: R() * TAU });
      if (i % 6 === 0) this.glints.push({ p: new THREE.Vector3(x + Math.cos(a) * rr, y0 + yy + 0.04, z + Math.sin(a) * rr), w: R.range(0.8, 2.2), ph: R() * TAU, s: R.range(0.16, 0.3) });
    }
    for (let i = 0; i < Math.round(n * 0.2); i++) {
      const a = R() * TAU, rr = r * R.range(1.02, 1.5);
      this.coins.push({ p: new THREE.Vector3(x + Math.cos(a) * rr, y0 + 0.008, z + Math.sin(a) * rr), n: new THREE.Vector3(R() - 0.5, 4, R() - 0.5).normalize(), yaw: R() * TAU });
    }
  }
  /** a big gold symbol coin (god k) standing at p, turned to yaw, leaning back by tilt */
  symbolCoin(p, yaw, tilt, k, r = 0.16) {
    const m = new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt, yaw, 0, 'YXZ')), new THREE.Vector3(1, 1, 1));
    this.add('gold', new THREE.CylinderGeometry(r, r, 0.03, 24).rotateX(Math.PI / 2), m, WHITE, { ao: false });
    this.emblems.push({ m: m.clone().multiply(M4(0, 0, 0.017)), r: r * 0.92, k });
  }
  goblet(x, y0, z, s) {
    this.add('gold', xf(lathe([[0.001, 0], [0.08, 0], [0.085, 0.015], [0.025, 0.035], [0.018, 0.12], [0.035, 0.14], [0.08, 0.17], [0.095, 0.27], [0.088, 0.275], [0.07, 0.19], [0.001, 0.18]], 14), [x, y0, z], [0, 0, 0], [s, s, s]), WHITE, { ao: false });
    this.glints.push({ p: new THREE.Vector3(x, y0 + 0.27 * s, z), w: this.R.range(0.8, 1.6), ph: this.R() * TAU, s: 0.2 });
  }
  urn(x, y0, z, s, key = 'gold') {
    this.add(key, xf(lathe([[0.001, 0], [0.18, 0], [0.2, 0.04], [0.12, 0.12], [0.2, 0.3], [0.3, 0.52], [0.28, 0.72], [0.16, 0.86], [0.13, 0.96], [0.2, 1.04], [0.17, 1.07], [0.001, 1.0]], 18), [x, y0, z], [0, 0, 0], [s, s, s]), WHITE, { ao: false, gy: y0 });
  }
  /** a jewel at p (crystal instance, colour index c, size s, lying at an angle) */
  jewel(p, c, s, rx = 0, rz = 0, lit = 0.3) { this.jewelSpots.push({ p: p.clone(), c, s, e: new THREE.Euler(rx, this.R() * TAU, rz), lit }); }
  /** a cluster of crystals of one colour growing from a dark stone */
  cluster(x, y0, z, c, s) {
    this.add('tDark', xf(new THREE.IcosahedronGeometry(0.2, 0), [x, y0 + 0.06, z], [0.3, 0.5, 0], [s * 1.2, s * 0.5, s]), WHITE, { ao: false });
    const R = this.R;
    for (let i = 0; i < 4; i++) {
      const a = i / 4 * TAU + R.range(-0.3, 0.3), lean = i ? R.range(0.35, 0.6) : 0.05, sz = s * (i ? R.range(0.55, 0.75) : 1.0);
      this.jewel(new THREE.Vector3(x + Math.cos(a) * 0.08 * (i ? 1 : 0) * s, y0 + 0.12 * s + 0.15 * sz, z + Math.sin(a) * 0.08 * (i ? 1 : 0) * s), c, sz * 0.55, Math.sin(a) * lean, -Math.cos(a) * lean, 0.45);
    }
  }
  crown(x, y, z, s, c) {
    this.add('gold', xf(new THREE.CylinderGeometry(0.2, 0.18, 0.12, 20, 1, true), [x, y + 0.06 * s, z], [0, 0, 0], [s, s, s]), WHITE, { ao: false });
    this.add('gold', xf(new THREE.CylinderGeometry(0.17, 0.17, 0.11, 20, 1, true), [x, y + 0.06 * s, z], [0, 0, 0], [s, s, s]), WHITE, { ao: false, tone: 0.7 });
    for (let i = 0; i < 6; i++) {
      const a = i / 6 * TAU;
      this.add('gold', xf(new THREE.ConeGeometry(0.055, 0.16, 4), [x + Math.cos(a) * 0.19 * s, y + 0.19 * s, z + Math.sin(a) * 0.19 * s], [0, 0, 0], [s, s, s]), WHITE, { ao: false });
      this.add('gold', new THREE.SphereGeometry(0.022 * s, 6, 4).translate(x + Math.cos(a) * 0.19 * s, y + 0.28 * s, z + Math.sin(a) * 0.19 * s), null, WHITE, { ao: false });
    }
    for (let i = 0; i < 3; i++) { const a = Math.PI / 2 + (i - 1) * 0.7; this.jewel(new THREE.Vector3(x + Math.cos(a) * 0.205 * s, y + 0.07 * s, z + Math.sin(a) * 0.205 * s), c, 0.16 * s, Math.PI / 2, 0, 0.5); }
    this.glints.push({ p: new THREE.Vector3(x, y + 0.25 * s, z), w: 1.3, ph: this.R() * TAU, s: 0.28 });
  }
  /** an open chest: dark wood banded in gold, the lid thrown back, heaped with coins spilling down the front, jewels on top */
  chest(x, y0, z, yaw, jewels = [1, 7, 2]) {
    const R = this.R, m = M4(x, y0, z, yaw), A = (key, g, c = WHITE, o = {}) => this.add(key, g, m, c, { gy: y0, ...o });
    A('wood', bev(0.92, 0.46, 0.58, 0, 0.23, 0, 0.03), WOOD);
    for (const dx of [-0.32, 0, 0.32]) A('gold', pbox(0.07, 0.48, 0.6, dx, 0.24, 0), WHITE, { ao: false });
    A('gold', pbox(0.95, 0.05, 0.61, 0, 0.45, 0), WHITE, { ao: false });
    A('gold', pbox(0.14, 0.14, 0.03, 0, 0.36, 0.3), WHITE, { ao: false });
    const open = (g) => g.translate(0, 0, 0.29).rotateX(-1.95).translate(0, 0.47, -0.29);   // hinged at the back edge
    A('wood', open(new THREE.CylinderGeometry(0.29, 0.29, 0.92, 14, 1, false, 0, Math.PI).rotateZ(Math.PI / 2)), WOOD, { ao: false, tone: 0.9 });
    A('wood', open(pbox(0.92, 0.03, 0.58, 0, 0.015, 0)), WOOD, { ao: false, tone: 0.6 });
    for (const dx of [-0.32, 0.32]) A('gold', open(new THREE.CylinderGeometry(0.305, 0.305, 0.07, 14, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).translate(dx, 0, 0)), WHITE, { ao: false });
    A('gold', xf(lathe([[0.001, 0], [0.4, 0], [0.34, 0.05], [0.2, 0.13], [0.001, 0.17]], 14), [0, 0.42, 0], [0, 0, 0], [1.1, 1, 0.68]), WHITE, { ao: false, tone: 0.85 });
    this.chestGlows.push(new THREE.Vector3(0, 0.62, 0.02).applyMatrix4(m));
    for (let i = 0; i < 10; i++) this.coins.push({ p: new THREE.Vector3(R.range(-0.36, 0.36), R.range(0.52, 0.6), R.range(-0.2, 0.2)).applyMatrix4(m), n: new THREE.Vector3(R() - 0.5, 2, R() - 0.5).normalize(), yaw: R() * TAU });
    // the spill: coins down the front and fanning on the floor
    for (let i = 0; i < 26; i++) {
      const u = R(), sx = R.range(-0.3, 0.3) * (1 + u), fz = 0.3 + u * 0.55, fy = Math.max(0.008, 0.47 * (1 - u * 1.6));
      this.coins.push({ p: new THREE.Vector3(sx, fy, fz).applyMatrix4(m), n: new THREE.Vector3(R() - 0.5, 1.2 + u * 3, R() - 0.5 + (u < 0.6 ? 1 : 0)).normalize().transformDirection(m), yaw: R() * TAU });
    }
    jewels.forEach((c, i) => this.jewel(new THREE.Vector3((i - 1) * 0.24, 0.6, R.range(-0.08, 0.08)).applyMatrix4(m), c, 0.2, 1.2, R.range(-0.5, 0.5), 0.45));
    this.glints.push({ p: new THREE.Vector3(0, 0.64, 0).applyMatrix4(m), w: 1.1, ph: R() * TAU, s: 0.3 });
  }
  /** a relic on an ivory pedestal with a jade panel */
  relic(x, z, kind) {
    const m = M4(x, 0, z, Math.atan2(-x, -2 - z) * 0.4), A = (key, g, c = WHITE, o = {}) => this.add(key, g, m, c, o);
    A('tDark', bev(0.7, 0.22, 0.7, 0, V.floorY + 0.11, 0, 0.03));
    A('tClean', bev(0.52, 0.92, 0.52, 0, 0.22 + 0.46, 0, 0.02));
    A('jade', bev(0.36, 0.5, 0.03, 0, 0.68, 0.265, 0.01), WHITE, { ao: false });
    A('gold', bev(0.4, 0.035, 0.035, 0, 0.95, 0.27, 0.01), WHITE, { ao: false });
    A('tCarve', bev(0.64, 0.14, 0.64, 0, 1.21, 0, 0.02));
    const top = new THREE.Vector3(0, 1.28, 0).applyMatrix4(m);
    if (kind === 'crown') {
      A('cloth', xf(rbox(0.44, 0.1, 0.44, 0.04, 1), [0, 1.33, 0]), new THREE.Color(JEWELS[4]).multiplyScalar(0.7), { ao: false });
      this.crown(top.x, top.y + 0.1, top.z, 1.05, 7);
    } else {
      this.goblet(top.x - 0.12, top.y, top.z, 1.15);
      this.cluster(top.x + 0.14, top.y, top.z + 0.05, 6, 0.75);
    }
  }
  /** a bronze brazier with a living flame (as the temple's) */
  brazier(x, z, h = 1.35) {
    this.add('tDark', bev(0.7, 0.24, 0.7, x, 0.12 + V.floorY, z, 0.04), null, WHITE, { gy: 0 });
    this.add('bronze', xf(lathe([[0.16, 0], [0.09, 0.15], [0.07, h * 0.75], [0.12, h * 0.8], [0.06, h * 0.86], [0.3, h], [0.36, h + 0.12], [0.001, h + 0.04]], 12), [x, 0.24 + V.floorY, z]), null, WHITE, { ao: false });
    this.flame(new THREE.Vector3(x, h + 0.62, z), 0.44);
  }

  _treasure() {
    const top = DAIS_TOP;
    // the dais: great heaps in the back corners, chests before the shrine, urns, a crown, gem clusters, symbol coins
    this.heap(-5.3, top, -17.65, 1.1, 0.58, 72); this.heap(5.3, top, -17.7, 1.05, 0.55, 68);
    this.crown(-5.3, top + 0.55, -17.65, 1.2, 4);
    this.cluster(5.3, top + 0.5, -17.7, 7, 1.3);
    this.chest(-2.75, top, -16.95, 0.12, [7, 1, 2]); this.chest(2.8, top, -16.95, -0.15, [6, 5, 4]);
    this.urn(-6.05, top, -16.7, 0.95); this.urn(6.05, top, -16.75, 0.88);
    this.goblet(-1.35, top, -16.6, 1.1); this.goblet(1.4, top, -16.62, 1.0);
    this.heap(-0.75, top, -16.75, 0.32, 0.14, 8); this.heap(0.8, top, -16.75, 0.3, 0.13, 8);
    for (let k = 0; k < 8; k++) { const sx = k < 4 ? -1 : 1, i = k % 4; this.symbolCoin(new THREE.Vector3(sx * (4.45 + i * 0.28), top + 0.2 + 0.05 * (i % 2), -16.75 - 0.18 * (i % 2)), sx * 0.25, -0.42, k, 0.15); }
    // the hall: heaps along the walls between the niches, chests facing the plinth, urns, relics by the aisle
    this.chest(-5.0, 0, -10.6, Math.PI / 2 - 0.12, [0, 3, 5]); this.chest(5.0, 0, -10.75, -Math.PI / 2 + 0.1, [2, 6, 7]);
    this.heap(-5.15, 0, -13.9, 0.75, 0.38, 30); this.heap(5.1, 0, -13.85, 0.72, 0.36, 28);
    this.heap(-5.2, 0, -7.35, 0.6, 0.3, 20); this.heap(5.2, 0, -7.3, 0.55, 0.28, 18);
    this.urn(-5.65, 0, -4.35, 0.85, 'bronze'); this.urn(5.65, 0, -4.35, 0.85, 'bronze');
    this.heap(-4.95, 0, -4.1, 0.45, 0.22, 12); this.heap(4.95, 0, -4.05, 0.42, 0.2, 12);
    this.relic(-3.25, -6.6, 'crown'); this.relic(3.25, -6.6, 'cup');
    for (const [x, z] of BRAZIERS) this.brazier(x, z);
  }

  // ------------------------------------------------------------------ live parts
  _coinMesh() {
    const geo = paint(new THREE.CylinderGeometry(0.05, 0.05, 0.012, 10, 1), 0xffffff), N = this.coins.length;
    const mesh = this.coinMesh = new THREE.InstancedMesh(geo, this.mats.gold, N);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), qy = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0), c = new THREE.Color(), R = rng(11);
    this.coins.forEach((co, i) => {
      q.setFromUnitVectors(up, co.n).multiply(qy.setFromAxisAngle(up, co.yaw));
      mesh.setMatrixAt(i, m.compose(co.p, q, s));
      lightAt(co.p, co.n, 0.9, _o); const t = R.range(0.85, 1.1);
      mesh.setColorAt(i, c.setRGB(_o[0] * t, _o[1] * t, _o[2] * t));
    });
    mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.matrixAutoUpdate = false; mesh.computeBoundingSphere();
    this.group.add(mesh); this.coinGeo = geo;
  }

  _sun() {
    this.sunMat = new THREE.MeshBasicMaterial({ color: 0x000000, fog: false }); this.owned.push(this.sunMat);
    this.sunDisc = new THREE.Mesh(new THREE.CircleGeometry(0.8, 40).rotateX(Math.PI / 2).translate(0, V.sunY - 0.01, V.pedZ), this.sunMat);
    this.group.add(this.sunDisc);
  }

  /** one instanced mesh: the eight crystals, the shrine's eight jewels, the eight orbiting shards, the treasure's jewels */
  _crystals() {
    const geo = this.crystalGeo = goldGemGeo(0.17, 0.56, 6), nJ = this.jewelSpots.length, n = 24 + nJ;
    const lit = this.crystalLit = new Float32Array(n);
    geo.setAttribute('aLit', new THREE.InstancedBufferAttribute(lit, 1).setUsage(THREE.DynamicDrawUsage));
    this.crystalMat = crystalMat(this.env ? this.env.texture : null); this.owned.push(this.crystalMat);
    const mesh = this.crystalMesh = new THREE.InstancedMesh(geo, this.crystalMat, n);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.frustumCulled = false;
    this.jewels = JEWELS.map((h) => new THREE.Color(h));
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), Mn = V.mandala;
    this.stand = [];
    for (let k = 0; k < 8; k++) {
      const [x, z] = ring(k); this.stand.push(new THREE.Vector3(x, V.ring.y, z));
      mesh.setColorAt(k, this.jewels[k]);
      // the shrine's jewels on the mandala's outer ring (god k at his symbol, clockwise from the top), flat to the wall
      const a = Math.PI / 2 - k / 8 * TAU;
      q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
      mesh.setMatrixAt(8 + k, m.compose(new THREE.Vector3(Math.cos(a) * Mn.r, Mn.y + Math.sin(a) * Mn.r, V.zb + 0.24), q, s.set(0.7, 0.32, 0.7)));
      mesh.setColorAt(8 + k, this.jewels[k]);
      mesh.setColorAt(16 + k, this.jewels[k]);
      mesh.setMatrixAt(16 + k, m.makeScale(0, 0, 0));
    }
    // the treasure's jewels (crowns, chests, clusters): still, softly lit
    this.jewelSpots.forEach((j, i) => {
      mesh.setMatrixAt(24 + i, m.compose(j.p, q.setFromEuler(j.e), s.setScalar(j.s)));
      mesh.setColorAt(24 + i, this.jewels[j.c]); lit[24 + i] = j.lit;
    });
    mesh.instanceColor.needsUpdate = true;
    this.group.add(mesh);
  }

  /** the golden lotus: eighteen petals (one instanced mesh) that open as the gem awakens */
  _lotus() {
    const geo = this.petalGeo = paint(petalGeo(0.64, 0.36, 0.07, 0.14, 12, 6), 0xffffff);
    const mesh = this.lotus = new THREE.InstancedMesh(geo, this.mats.gold, 18);
    mesh.position.set(0, 1.57, V.pedZ); mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.frustumCulled = false;
    const c = new THREE.Color();
    for (let i = 0; i < 18; i++) { const inner = i >= 10; lightAt(_P.set(0, 1.9, V.pedZ), _N.set(0, 1, 0.3).normalize(), 0.85, _o); const t = inner ? 1.0 : 0.85; mesh.setColorAt(i, c.setRGB(_o[0] * t, _o[1] * t, _o[2] * t * (inner ? 0.9 : 1.05))); }
    mesh.instanceColor.needsUpdate = true;
    this.lotusOpen = -1; this._setLotus(0);
    this.group.add(mesh);
  }
  _setLotus(k) {
    if (Math.abs(k - this.lotusOpen) < 1e-4) return;
    this.lotusOpen = k;
    const m = new THREE.Matrix4(), rx = new THREE.Matrix4(), t = new THREE.Matrix4(), ry = new THREE.Matrix4(), s = new THREE.Matrix4();
    for (let i = 0; i < 18; i++) {
      const inner = i >= 10, n = inner ? 8 : 10, j = inner ? i - 10 : i, a = (j + (inner ? 0.5 : 0)) / n * TAU;
      const tilt = inner ? lerp(1.5, 0.62, k) : lerp(1.32, 0.12, k), sc = inner ? 0.78 : 1.0;
      m.copy(ry.makeRotationY(a)).multiply(t.makeTranslation(0, 0, inner ? 0.1 : 0.19)).multiply(rx.makeRotationX(-tilt)).multiply(s.makeScale(sc, sc, sc));
      this.lotus.setMatrixAt(i, m);
    }
    this.lotus.instanceMatrix.needsUpdate = true;
  }

  _gem() {
    const G = this.gem = new THREE.Group();
    this.home = new THREE.Vector3(0, V.gemY, V.pedZ);
    G.position.copy(this.home); this.group.add(G);
    this.gemMat = goldGemMaterial(this.env ? this.env.texture : null); this.owned.push(this.gemMat);
    this.spin = new THREE.Group(); G.add(this.spin);
    this.gemMesh = new THREE.Mesh(goldGemGeo(0.22, 0.66, 8), this.gemMat); this.spin.add(this.gemMesh);
    this.gemGlints = [[0.16, 0.24, 0.05], [-0.13, -0.1, 0.06], [0.06, -0.3, 0.04]].map(([x, y, z], i) => ({ o: new THREE.Vector3(x, y, z), ph: i * 2.1 }));
  }

  /** the gods' faces (the gate art, js/world/gate.js) in one atlas, and the gold symbol coins in another: one mesh each */
  _art() {
    const env = this.env ? this.env.texture : null;
    // the symbol coins
    const eTex = emblemAtlas(); this.textures.push(eTex);
    const eMat = addReveal(std({ map: eTex, metalness: 0.7, roughness: 0.32, envMap: env, envMapIntensity: 1.1, alphaTest: 0.5 }), this.U, 1.2, 0.06);
    this.owned.push(eMat);
    const eg = this.emblems.map(({ m, r, k }) => { const g = cellDisc(r, k).applyMatrix4(m); paint(g, WHITE); bake(g, 1.0); return g; });
    this.emblemMesh = new THREE.Mesh(merge(eg), eMat); eg.forEach((g) => g.dispose());
    this.emblemMesh.matrixAutoUpdate = false; this.group.add(this.emblemMesh);
    // the gods' faces: drawn into the atlas as the images arrive (already cached by the gates)
    const C = 256, cv = document.createElement('canvas'); cv.width = C * 4; cv.height = C * 2;
    const gTex = this.godTex = new THREE.CanvasTexture(cv); gTex.colorSpace = THREE.SRGBColorSpace; gTex.anisotropy = 4; this.textures.push(gTex);
    const cx = cv.getContext('2d');
    for (let k = 0; k < 8; k++) {
      const img = new Image();
      img.onload = () => { if (this.disposed) return; cx.drawImage(img, (k % 4) * C, Math.floor(k / 4) * C, C, C); gTex.needsUpdate = true; };
      img.src = `assets/images/gods/god${k + 1}.webp`;
    }
    const gMat = addReveal(std({ map: gTex, roughness: 0.6, metalness: 0, alphaTest: 0.5, emissive: 0xffffff, emissiveMap: gTex, emissiveIntensity: 0.16, envMap: env, envMapIntensity: 0.3 }), this.U, 0.2, 0.04);
    this.owned.push(gMat);
    const bg = this.busts.map(({ m, s, k }) => { const g = cellQuad(s, k).applyMatrix4(m); paint(g, WHITE); bake(g, 1.0); return g; });
    this.bustMesh = new THREE.Mesh(merge(bg), gMat); bg.forEach((g) => g.dispose());
    this.bustMesh.matrixAutoUpdate = false; this.group.add(this.bustMesh);
  }

  /** ferns and grass at the wall foot, vines down from the cornice: the jungle creeping into the sealed treasury */
  _plants(ctx) {
    const leaf = ctx.mats && ctx.mats.leafStill; if (!leaf) return;
    this.leafMat = wrap(leaf, this.U, 0.1, 0.02); this.owned.push(this.leafMat);
    const R = rng(97), mm = new THREE.Matrix4(), Q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), c = new THREE.Color();
    const place = [];
    for (const sx of [-1, 1]) {
      for (const z of [-3.2, -5.0, -16.3, -18.0]) place.push(['fern', sx * R.range(5.75, 6.15), V.floorY + (z < V.dais.z ? DAIS_TOP - V.floorY : 0), z, R.range(0.42, 0.58)]);
      for (const z of [-3.6, -6.5, -9.6, -14.6]) place.push(['grass', sx * R.range(5.8, 6.2), V.floorY, z, R.range(0.6, 0.85)]);
      for (const z of [-4.9, -6.6, -11.4, -16.2]) place.push(['vine', sx * (V.hw - 0.3), V.H - 1.0, z + R.range(-0.2, 0.2), R.range(0.36, 0.5)]);
    }
    this.plantMeshes = [];
    for (const name of ['fern', 'grass', 'vine']) {
      const list = place.filter((p) => p[0] === name); if (!list.length) continue;
      const sp = species(name), part = sp.parts.find((p) => p.key === 'leaf'); if (!part) continue;
      const geo = part.geo.clone();   // the species geometry is shared with the chambers: the vault owns a copy
      const mesh = new THREE.InstancedMesh(geo, this.leafMat, list.length);
      list.forEach(([, x, y, z, s], i) => {
        Q.setFromAxisAngle(Y, name === 'vine' ? (x > 0 ? -Math.PI / 2 : Math.PI / 2) : R.range(0, TAU));
        mesh.setMatrixAt(i, mm.compose(_P.set(x, y, z), Q, new THREE.Vector3(s, s, s)));
        lightAt(_P.set(x, y + 0.4, z), _N.set(-Math.sign(x), 0.5, 0).normalize(), 0.85, _o);
        mesh.setColorAt(i, c.setRGB(_o[0] * 0.85, _o[1] * 0.85, _o[2] * 0.85));
      });
      mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor.needsUpdate = true; mesh.computeBoundingSphere();
      this.group.add(mesh); this.plantMeshes.push(mesh);
    }
  }

  _fx() {
    const atlas = this.atlas = glowAtlas(); this.textures.push(atlas);
    this.glow = new GlowBatch(280, atlas, { order: 9 });
    this.pools = new GlowBatch(24, atlas, { flat: true, order: 2 });
    this.beams = new Beams(this.stand.map((a, k) => ({ a, b: this.home, lift: 0.85 + 0.85 * Math.sin((k + 0.5) / 8 * Math.PI), c: this.jewels[k] })), merge);
    this.beams.commit();
    this.shaft = new Shaft(new THREE.Vector3(0, V.sunY - 0.05, V.pedZ), new THREE.Vector3(0, 1.4, V.pedZ), 0.5, 0.95, 0xffc45c);
    this.dust = new Dust(190, [-V.hw + 0.6, V.hw - 0.6, 0.3, 6.5, V.zb + 1, V.zf - 0.6], new THREE.Vector3(0, 1.4, V.pedZ), 7.2, 0xffd27a);
    // the torches (the temple's flames), lit in order of depth as the wave runs in
    this.flames = new Flames(this.flameList, torchMaterial());
    this.flameZ = this.flameList.map((f) => f.p.z);
    for (let i = 0; i < this.flameList.length; i++) this.flames.set(i, 0); this.flames.commit();
    this.fxs.push(this.glow, this.pools, this.beams, this.shaft, this.dust, this.flames);
    for (const f of this.fxs) this.group.add(f.mesh);
    // sparkle directions for the landing burst (a fountain, mostly up and out)
    const R = rng(5150);
    this.sparks = Array.from({ length: 44 }, () => {
      const a = R() * TAU, up = R.range(-0.15, 1), l = Math.sqrt(Math.max(0, 1 - up * up));
      return { d: new THREE.Vector3(Math.cos(a) * l, up, Math.sin(a) * l), v: R.range(1.2, 3.2), life: R.range(0.9, 1.7), s: R.range(0.1, 0.22), ph: R() * TAU, hot: R() < 0.3 };
    });
    this.C = { warm: new THREE.Color(1.0, 0.56, 0.2), lamp: new THREE.Color(1.0, 0.72, 0.36), gold: new THREE.Color(1.0, 0.76, 0.32), white: new THREE.Color(1.0, 0.93, 0.78),
      haze: new THREE.Color(0xff9a26), rays: new THREE.Color(0xffc860), halo: new THREE.Color(0xffa01a), core: new THREE.Color(0xffc24a), glint: new THREE.Color(0xfff4d0), flare: new THREE.Color(0xffd27a) };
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

  /** the ending's beats in seconds on the finale clock (walkT: when the explorer reaches the plinth). game.js uses
   *  lift / fly / land / hold for the gem and the card, and c0 / dc for the crystals' chimes */
  plan(walkT) {
    const P = this.P = { wave: 0.45, waveDur: 2.9, c0: 2.3, dc: clamp((walkT - 4.2) / 7, 0.36, 0.48), beam: 0.38 };
    P.awake = Math.max(P.c0 + 7 * P.dc + P.beam + 0.25, walkT - 0.9);
    P.shaftDur = 0.9;
    P.lotus = P.awake + 0.3; P.lotusDur = 1.3;
    P.lift = Math.max(walkT + 0.7, P.lotus + 0.8); P.fly = 1.8; P.land = P.lift + P.fly; P.hold = 2.3;
    return P;
  }
  /** the ending at finale time t (stateless: every effect is a function of t). cut: reduced motion, the calm end state */
  stage(t, cut = false) {
    if (!this.P) this.plan(7);
    this.st = t; this.cut = cut;
  }

  /** world point where the gem rests in the explorer's raised hands (sprite frame backReach), for camera at cam */
  handPoint(cam, out = new THREE.Vector3()) {
    const ex = this.explorer; if (!ex) return out.copy(this.local(0.3, 1.8, V.stopZ, out));
    const p = ex.root.position, k = (SPRITES.heightM || 1.68) / SPRITES.figureH, [hpx, hpy] = SPRITES.reachHand || [162, 54];
    const cx = cam.x - p.x, cz = cam.z - p.z, l = Math.hypot(cx, cz) || 1;
    // billboard right axis (faces the camera about Y); the raised open hands stand either side of cell point
    // reachHand (from the art), the gem floats between and just above the palms
    const rx = cz / l, rz = -cx / l, hx = (hpx - SPRITES.cellW / 2) * k, hy = (SPRITES.cellH - hpy - SPRITES.baseline) * k;
    return out.set(p.x + rx * hx + cx / l * 0.08, p.y + hy + V.heldS * 0.3 + 0.02, p.z + rz * hx + cz / l * 0.08);
  }

  /** p: 0 = floating over the lotus .. 1 = in the hands at world point hand. Rises out of the lotus, then arcs over */
  gemTo(p, hand) {
    this.gemP = p; this.held = p >= 1;
    if (p <= 0) { this.gem.position.copy(this.home); this.gem.scale.setScalar(1); return; }
    const to = this.group.worldToLocal(this._v.copy(hand));
    const rise = smooth(p / 0.25), u = easeOut(clamp((p - 0.14) / 0.86, 0, 1));
    const a = this._w.copy(this.home).setY(this.home.y + 0.45 * rise);
    const cx = (a.x + to.x) / 2, cy = Math.max(a.y, to.y) + 0.55, cz = (a.z + to.z) / 2;
    const q = 1 - u;
    this.gem.position.set(q * q * a.x + 2 * q * u * cx + u * u * to.x, q * q * a.y + 2 * q * u * cy + u * u * to.y, q * q * a.z + 2 * q * u * cz + u * u * to.z);
    this.gem.scale.setScalar(lerp(1, V.heldS, u));
  }

  /** the gem's light on the explorer: band 0..1 runs from the hands over the arms; glow keeps the palms lit */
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
    const cam = this._cam, P = this.P || this.plan(7), ft = this.st, on = ft >= 0, cut = this.cut, C = this.C;
    const age = (t0) => (on ? ft - t0 : -1);
    // ---- the reveal: the wave from the door (depth in metres into the hall), its bright front, the landing flash
    const wave = cut ? 1 : on ? easeOut(clamp(age(P.wave) / P.waveDur, 0, 1)) : 0, depth = lerp(-2, 23, wave);
    const burst = !cut && on ? age(P.land) : -1;
    const awakeA = age(P.awake), awakeF = !cut && awakeA >= 0 ? Math.exp(-awakeA * 2.2) : 0;
    const flash = (burst >= 0 ? Math.exp(-burst * 2.4) * 0.55 : 0) + awakeF * 0.18;
    this.U.uWake.value = depth;
    this.U.uBandOn.value = cut ? 0 : smooth(wave * 10) * (1 - smooth((wave - 0.7) / 0.3));
    this.U.uFlash.value = flash;
    const room = cut ? 1 : 0.34 + 0.66 * wave;   // glows that belong to the hall follow its light
    // ---- the crystals: asleep (dim, slow) .. alight in turn (pop, flare, beam) .. orbiting shards around the gem
    const m = this._m || (this._m = new THREE.Matrix4()), q = this._q || (this._q = new THREE.Quaternion()), sv = this._sv || (this._sv = new THREE.Vector3()), pv = this._pv || (this._pv = new THREE.Vector3());
    const UPV = this._up || (this._up = new THREE.Vector3(0, 1, 0)), lit = this.crystalLit, gp = this.gem.position;
    const gs = this.gem.scale.x, lift = age(P.lift), Mn = V.mandala;
    let nLit = 0;
    this.glow.begin(); this.pools.begin();
    for (let k = 0; k < 8; k++) {
      const tk = cut ? 9 : age(P.c0 + k * P.dc), L = cut ? 1 : smooth(tk / 0.3), pop = tk >= 0 && tk < 0.6 ? backOut(tk / 0.6, 2.2) : 1, fl = tk >= 0 ? Math.exp(-tk * 3.5) : 0;
      nLit += L;
      const st = this.stand[k], bob = Math.sin(t * 1.3 + k * 0.8) * 0.05;
      q.setFromAxisAngle(UPV, t * (0.35 + 0.5 * L) + k);
      const sc = (0.86 + 0.14 * L) * (tk >= 0 && tk < 0.6 ? lerp(0.8, 1, pop) : 1);
      this.crystalMesh.setMatrixAt(k, m.compose(pv.set(st.x, st.y + bob, st.z), q, sv.set(sc, sc, sc)));
      lit[k] = L * (1 + 1.4 * fl + flash * 1.2);
      lit[8 + k] = L * (0.9 + fl + flash);
      const jc = this.jewels[k];
      // glows: halo and glint at the crystal, an ignition ring, a pool of its colour on the floor
      this.glow.addC(pv, jc, 0.08 + 0.5 * L + 0.9 * fl, 1.0 + 0.35 * L + 0.6 * fl, 0, CELL.blob);
      this.glow.addC(pv, jc, (0.5 + 0.6 * fl) * L, 0.42 + 0.3 * fl, t * 0.4 + k, CELL.glint);
      if (fl > 0.02) this.glow.addC(pv, jc, 1.3 * fl, 0.4 + 2.2 * easeOut(tk / 0.6), 0, CELL.ring);
      this.pools.add(st.x, V.floorY + 0.03, st.z, jc.r * 0.3 * L, jc.g * 0.3 * L, jc.b * 0.3 * L, 2.0, 0, CELL.blob);
      // the god wakes with his crystal: a glow of his colour behind his face, his jewel and symbol on the shrine
      const ng = this.nicheGlow.find((n) => n.k === k);
      if (ng) this.glow.add(ng.p.x, ng.p.y, ng.p.z, jc.r * (0.32 * L + 0.7 * fl), jc.g * (0.32 * L + 0.7 * fl), jc.b * (0.32 * L + 0.7 * fl), 2.0 + 0.6 * fl, 0, CELL.blob);
      const a = Math.PI / 2 - k / 8 * TAU;
      this.glow.add(Math.cos(a) * Mn.r, Mn.y + Math.sin(a) * Mn.r, V.zb + 0.4, jc.r * 0.45 * L, jc.g * 0.45 * L, jc.b * 0.45 * L, 0.6 + 0.5 * fl, 0, CELL.blob);
      if (fl > 0.02) this.glow.add(Math.cos(a) * 1.36, Mn.y + Math.sin(a) * 1.36, V.zb + 0.3, 0.9 * fl, 0.75 * fl, 0.45 * fl, 0.6, t, CELL.glint);
      // the beam: its head travels from the crystal into the gem; all pulse as the gem awakens; gone once it lifts
      const bp = cut ? 0 : clamp(tk / P.beam, 0, 1), ba = cut ? 0 : (tk >= 0 ? 1 : 0) * (1 + 0.8 * awakeF) * (1 - smooth(lift / 0.45));
      this.beams.state(k, bp, ba);
      // the shard: once its beam has delivered, a small crystal of the same colour circles the gem
      const into = smooth((ft - (P.land - 0.4 - k * 0.02)) / 0.4), sh = cut ? 0 : smooth((tk - P.beam) / 0.35) * (1 - into), spd = 1.1 + 2.5 * into;
      if (sh > 0.001) {
        const oa = t * spd + k / 8 * TAU, orR = lerp(0.5, 0.32, smooth(lift / P.fly)) * (0.6 + 0.4 * sh);
        const oy = Math.sin(oa) * orR * 0.35;
        pv.set(gp.x + Math.cos(oa) * orR, gp.y + oy, gp.z + Math.sin(oa) * orR);
        q.setFromAxisAngle(UPV, t * 2 + k);
        const ss = 0.16 * sh;
        this.crystalMesh.setMatrixAt(16 + k, m.compose(pv, q, sv.set(ss, ss, ss)));
        lit[16 + k] = 1 + flash;
        this.glow.addC(pv, jc, 0.3 * sh, 0.2, 0, CELL.blob);
      } else this.crystalMesh.setMatrixAt(16 + k, m.makeScale(0, 0, 0));
    }
    this.crystalMesh.instanceMatrix.needsUpdate = true; this.crystalMesh.geometry.attributes.aLit.needsUpdate = true;
    this.beams.commit();
    // ---- the lotus opens; the shaft falls from the lantern sun; the dust swirls up it
    this._setLotus(cut ? 1 : smoother(age(P.lotus) / P.lotusDur));
    const shR = cut ? 1 : smooth(awakeA / P.shaftDur), shA = cut ? 0.14 : (awakeA >= 0 ? 0.36 + 0.4 * awakeF : 0) * (1 - 0.72 * smooth(lift / 1.3));   // its work done once the gem lifts
    this.shaft.set(shR, shA);
    this.sunMat.color.copy(C.gold).multiplyScalar(0.2 + 2.2 * shR * (0.7 + 0.3 * shA) + 0.2 * wave);
    const H = (this._renderer && this._renderer.domElement.height) || 720, pxScale = cam ? H / (2 * Math.tan(cam.fov * Math.PI / 360)) : 600;
    this.dust.set(pxScale, (0.35 + 0.5 * wave) * (cut ? 0.6 : 1) + flash * 0.6, cut ? 0 : shR);
    // ---- the torches ignite as the wave passes them (a flare as each catches); the shrine warms; treasure glitters
    for (let i = 0; i < this.flameZ.length; i++) {
      const dz = depth + this.flameZ[i], ig = cut ? 1 : smooth(dz / 0.6), ia = cut ? 9 : dz / 2.2, pf = ia > 0 && ia < 0.5 ? Math.exp(-ia * 7) : 0;
      this.flames.set(i, ig * (1 + 0.5 * pf), 0.35 + 0.65 * ig + 0.2 * pf);
      if (pf > 0.02) { const p = this.flameList[i].p; this.glow.add(p.x, p.y + 0.25, p.z, 0.6 * pf, 0.36 * pf, 0.16 * pf, 1.1, 0, CELL.blob); }
    }
    this.flames.commit();
    const back = cut ? 1 : smooth((depth - 15.5) / 3);
    this.glow.add(0, Mn.y, V.zb + 0.5, C.gold.r * (0.08 + 0.14 * back + 0.45 * awakeF), C.gold.g * (0.08 + 0.14 * back + 0.45 * awakeF), C.gold.b * (0.08 + 0.14 * back + 0.45 * awakeF), 5.2, 0, CELL.blob);
    this.glow.add(0, Mn.y, V.zb + 0.55, C.gold.r * 0.16 * back, C.gold.g * 0.16 * back, C.gold.b * 0.16 * back, 4.6, t * 0.05, CELL.rays);
    for (const p of this.chestGlows) this.glow.add(p.x, p.y, p.z, C.gold.r * 0.3 * room, C.gold.g * 0.3 * room, C.gold.b * 0.3 * room, 1.1, 0, CELL.blob);
    const twk = cut ? 0.4 : 1;
    for (const g of this.glints) {
      const k = Math.pow(Math.max(0, Math.sin(t * g.w * twk + g.ph)), 14) * (0.9 + flash * 4) * room + (burst >= 0 && burst < 1 ? Math.exp(-burst * 3) * 0.8 : 0);
      if (k > 0.01) this.glow.add(g.p.x, g.p.y, g.p.z, C.white.r * k, C.white.g * k, C.white.b * k, g.s * (0.7 + 0.5 * k), g.ph + t * 0.3, CELL.glint);
    }
    // the lantern sun and the plinth's pool of light
    this.glow.add(0, V.sunY - 0.15, V.pedZ, C.gold.r * (0.12 + 0.9 * shR), C.gold.g * (0.12 + 0.9 * shR), C.gold.b * (0.12 + 0.9 * shR), 2.4 + shR, 0, CELL.blob);
    this.glow.add(0, V.sunY - 0.2, V.pedZ, C.gold.r * 0.5 * shR, C.gold.g * 0.5 * shR, C.gold.b * 0.5 * shR, 3.8, t * 0.08, CELL.rays);
    const pool = 0.16 + 0.5 * shR * (burst >= 0 ? 1 - 0.4 * smooth(burst) : 1);
    this.pools.add(0, V.floorY + 0.02, V.pedZ, C.gold.r * pool, C.gold.g * pool, C.gold.b * pool, 6.2, 0, CELL.blob);
    // ---- the gem: slow turn and bob while resting, faster in flight; glows (brighter with every crystal lit)
    const flying = this.gemP > 0 && !this.held;
    this.spin.rotation.y += dt * (flying ? 3.2 : 0.7);
    this.spin.position.y = this.gemP > 0 ? Math.sin(t * 2.2) * 0.015 : Math.sin(t * 1.4) * 0.05;
    const wake = 0.6 + 0.4 * nLit / 8 + 0.6 * awakeF, boost = this.boost;
    const pulse = 1 + Math.sin(t * 2.3) * 0.05 + boost * 0.35;
    pv.copy(gp); pv.y += this.spin.position.y * gs;
    this.glow.addC(pv, C.haze, 0.2 * wake, 3.6 * gs * (1 + boost * 0.25), 0, CELL.blob);
    this.glow.addC(pv, C.rays, 0.3 * wake * (1 + boost), 2.3 * gs * (1 + boost * 0.4), t * 0.12, CELL.rays);
    this.glow.addC(pv, C.halo, 0.38 * wake, 1.5 * gs * pulse, 0, CELL.blob);
    this.glow.addC(pv, C.core, 0.35 * wake, 0.42 * gs * pulse, 0, CELL.blob);
    for (const g of this.gemGlints) {
      const k = Math.max(0, Math.sin(t * 1.7 + g.ph));
      this.glow.add(pv.x + g.o.x * gs, pv.y + g.o.y * gs, pv.z + g.o.z * gs, C.glint.r * 0.9, C.glint.g * 0.9, C.glint.b * 0.9, (0.04 + Math.pow(k, 6) * 0.34) * gs, g.ph, CELL.glint);
    }
    this.glow.addC(pv, C.flare, boost * 0.7, (0.7 + boost * 0.9) * gs, t * 0.3, CELL.glint);
    this.gemMat.userData.boost.value = boost * 0.9 + awakeF * 0.25;
    // ---- the landing burst: two rings, a flash and a starburst, a fountain of sparkles, the explorer's pool of gold
    if (burst >= 0 && !this.burstO) this.burstO = gp.clone();
    if (burst < 0) this.burstO = null;
    if (burst >= 0 && burst < 2.2) {
      const o = this.burstO;
      for (const [d0, s1, k0] of [[0, 4.2, 1.7], [0.14, 2.6, 1.2]]) {
        const u = (burst - d0) / 0.8; if (u < 0 || u > 1) continue;
        const k = k0 * (1 - u) ** 2;
        this.glow.add(o.x, o.y, o.z, C.white.r * k, C.white.g * k, C.white.b * k, 0.3 + s1 * easeOut(u), 0, CELL.ring);
      }
      const fk = Math.exp(-burst * 3.5) * 1.8, rk = Math.exp(-burst * 2.2) * 1.3;
      this.glow.add(o.x, o.y, o.z, C.white.r * fk, C.white.g * fk, C.white.b * fk, 3.2 * (1 - Math.exp(-burst * 10)), 0, CELL.blob);
      this.glow.add(o.x, o.y, o.z, C.gold.r * rk, C.gold.g * rk, C.gold.b * rk, 0.6 + 3.6 * easeOut(burst / 0.55), burst * 0.7, CELL.rays);
      for (const s of this.sparks) {
        const u = burst / s.life; if (u >= 1) continue;
        const dd = s.v * (1 - Math.exp(-2.6 * burst)) / 2.6, fall = 0.35 * burst * burst;
        const k = (1 - u) * (1 - u) * (0.7 + 0.3 * Math.sin(t * 20 + s.ph)), c = s.hot ? C.white : C.gold;
        this.glow.add(o.x + s.d.x * dd, o.y + s.d.y * dd - fall, o.z + s.d.z * dd, c.r * k * 1.6, c.g * k * 1.6, c.b * k * 1.6, s.s * 1.5, s.ph + burst * 3, CELL.glint);
      }
    }
    const heroPool = cut ? 1 : on ? smooth((age(P.land) + 0.3) / 0.7) : 0;
    if (heroPool > 0 && this.explorer) {
      const p = this.group.worldToLocal(this._v.copy(this.explorer.root.position));
      const k = 0.42 * heroPool * (1 + flash);
      this.pools.add(p.x, V.floorY + 0.025, p.z, C.gold.r * k, C.gold.g * k, C.gold.b * k, 3.2, 0, CELL.blob);
    }
    this.glow.end(); this.pools.end();
  }

  dispose() {
    this.disposed = true;
    this.leave();
    if (this.env) { this.env.dispose(); this.env = null; }
    if (this.sweep) { this.sweep.removeFromParent(); this.sweep.material.dispose(); this.sweep = null; }
    if (this.explorer && this.explorer.sprite) this.explorer.sprite.setClip('walk');
    this.fxs.forEach((f) => { f.mesh.removeFromParent(); f.dispose(); });   // (the flames' material is the temple's: kept)
    this.disposables.forEach((g) => g.dispose());
    this.coinMesh.dispose(); this.crystalMesh.dispose(); this.lotus.dispose();
    (this.plantMeshes || []).forEach((m) => m.dispose());
    disposeTree(this.group);
    this.owned.forEach((m) => m.dispose());
    this.textures.forEach((t) => t.dispose());
  }
}
