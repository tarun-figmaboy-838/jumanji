// =====================================================================
// GATE - one chamber gate: portal + door mechanism (mechanisms.js) + the lock tablet that carries the
// question plaques and the three bronze targets. Sequence on solve: latch -> tablet sinks -> opening.
// Gate-local frame: x right, y up, door face at z = 0, player approaches from +z.
// =====================================================================
import * as THREE from '../vendor/three/three.module.min.js';
import { rbox, xf, paint, contactAO, merge } from './geo.js';
import { buildMechanism, fixCapUV, naga } from './mechanisms.js';
import { godDecor } from './godDecor.js';
import { templeKeys } from './temple.js';
import { drawChoice } from '../ui/diagrams.js';
import * as TX from './textures.js';
import { clamp, easeInOut, easeOut, easeIn, spring } from '../core/util.js';

const seg = (t, a, b) => clamp((t - a) / (b - a), 0, 1);
/** kept for the loader API (the door is built from geometry and clean materials) */
export function setGateArt() {}
const CRYSTAL = 0x17a596, CRYSTAL_E = 0x0a4743;
/** crystal stone: ONE clean colour (deep teal), crisp flat facets shaded by the slab's vertex tones,
 *  a light clearcoat; no rainbow, no iridescence, no sparkle, no texture grain */
function crystalMat(shine = false) {
  const m = new THREE.MeshPhysicalMaterial({ color: CRYSTAL, vertexColors: true, roughness: 0.16, metalness: 0,
    clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 1.0, emissive: CRYSTAL_E, emissiveIntensity: 0.5 });
  if (shine) { // a bright diagonal band that sweeps across the button now and then (game-button idle)
    const u = { uShine: { value: -9 }, uShineK: { value: 0 } }; m.userData.shine = u;
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, u);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vCard;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvCard = position.xy;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vCard; uniform float uShine; uniform float uShineK;')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\nfloat sb = (vCard.x + vCard.y * 0.55) - uShine; totalEmissiveRadiance += vec3(1.0, 0.97, 0.86) * uShineK * (exp(-sb * sb / 0.006) * 0.9 + exp(-pow(sb - 0.16, 2.0) / 0.0015) * 0.45);');
    };
    m.customProgramCacheKey = () => 'cardShine';
  }
  return m;
}
/** each god's gem: the answer crystals take it (one colour per gate, never rainbow); ink outline and screen tint */
const THEME = [
  { gem: 0x2f9be8, dark: 0x08304d, screen: 0x0d2f45 }, // 1 azure     - the Serpent King
  { gem: 0xe9a21b, dark: 0x4a2a02, screen: 0x3f2a0c }, // 2 topaz     - the Sun King
  { gem: 0x336ee6, dark: 0x0a1c4d, screen: 0x13254f }, // 3 sapphire  - the Moon Queen
  { gem: 0xde7a28, dark: 0x4a2206, screen: 0x3f220d }, // 4 amber     - the Lion Guardian
  { gem: 0x4b3fd9, dark: 0x170f4d, screen: 0x1b1747 }, // 5 indigo    - the Stone Giant
  { gem: 0xf2b81c, dark: 0x4a3302, screen: 0x3f2e0a }, // 6 citrine   - the Eagle Guardian
  { gem: 0x2bb6df, dark: 0x063448, screen: 0x0c3a4a }, // 7 aquamarine - the River Queen
  { gem: 0x9449e0, dark: 0x2a0b4f, screen: 0x2a1447 }, // 8 amethyst  - the Tiger King
];
/** a cut gem from a convex outline (metres, any winding): back, girdle wall, sloped crown facets up to a flat
 *  table; flat-shaded so each facet catches the light (vertex tones: table bright, crown mid, girdle dark) */
function facetGem(outline, { back = 0.05, crown = 0.08, bevel = 0.1 } = {}) {
  let P = outline.map((q) => [q[0], q[1]]);
  const area = P.reduce((a, q, i) => { const r = P[(i + 1) % P.length]; return a + q[0] * r[1] - r[0] * q[1]; }, 0);
  if (area < 0) P = P.reverse();
  const n = P.length, N = P.map((q, i) => { const r = P[(i + 1) % n], dx = r[0] - q[0], dy = r[1] - q[1], l = Math.hypot(dx, dy) || 1; return [-dy / l, dx / l]; });
  const I = P.map((q, i) => { const a = N[(i + n - 1) % n], b = N[i], k = bevel / (1 + a[0] * b[0] + a[1] * b[1]); return [q[0] + (a[0] + b[0]) * k, q[1] + (a[1] + b[1]) * k]; });
  const C = P.reduce((c, q) => [c[0] + q[0] / n, c[1] + q[1] / n], [0, 0]);
  const pos = [], col = [];
  const v = (q, z, k) => { pos.push(q[0], q[1], z); col.push(k, k, k); };
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    v(P[i], -back, 0.5); v(P[j], -back, 0.5); v(P[j], 0, 0.68); v(P[i], -back, 0.5); v(P[j], 0, 0.68); v(P[i], 0, 0.68); // girdle
    v(P[i], 0, 0.8); v(P[j], 0, 0.8); v(I[j], crown, 0.98); v(P[i], 0, 0.8); v(I[j], crown, 0.98); v(I[i], crown, 0.98); // crown facet
    v(C, crown, 1.12); v(I[i], crown, 1.12); v(I[j], crown, 1.12); // table
    v(C, -back, 0.4); v(P[j], -back, 0.4); v(P[i], -back, 0.4); // back
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}
/** a convex polygon (metres) offset inward by d (negative: outward), CCW */
function offsetPoly(outline, d) {
  let P = outline.map((q) => [q[0], q[1]]);
  const area = P.reduce((a, q, i) => { const r = P[(i + 1) % P.length]; return a + q[0] * r[1] - r[0] * q[1]; }, 0);
  if (area < 0) P = P.reverse();
  const n = P.length, N = P.map((q, i) => { const r = P[(i + 1) % n], dx = r[0] - q[0], dy = r[1] - q[1], l = Math.hypot(dx, dy) || 1; return [-dy / l, dx / l]; });
  return P.map((q, i) => { const a = N[(i + n - 1) % n], b = N[i], k = d / (1 + a[0] * b[0] + a[1] * b[1]); return [q[0] + (a[0] + b[0]) * k, q[1] + (a[1] + b[1]) * k]; });
}
const shapeOf = (pts, hole) => { const sh = new THREE.Shape(pts.map((q) => new THREE.Vector2(q[0], q[1]))); if (hole) sh.holes.push(new THREE.Path(hole.map((q) => new THREE.Vector2(q[0], q[1])).reverse())); return sh; };
/** a clear flat 2D answer shape: solid gem colour with a soft top light, a crisp ivory outline and a thin dark
 *  edge (reads like a clean game sprite, no bevels); returns the group, the fill mesh and its material */
function flatShape(pts, theme, own, { line = 0.05, edge = 0.024 } = {}) {
  const g = new THREE.Group();
  const inner = offsetPoly(pts, line), outer = offsetPoly(pts, -edge), base = offsetPoly(pts, 0);
  const fg = new THREE.ShapeGeometry(shapeOf(inner)), pa = fg.attributes.position;
  let y0 = Infinity, y1 = -Infinity; for (let i = 0; i < pa.count; i++) { y0 = Math.min(y0, pa.getY(i)); y1 = Math.max(y1, pa.getY(i)); }
  const col = new Float32Array(pa.count * 3);
  for (let i = 0; i < pa.count; i++) { const u = (pa.getY(i) - y0) / Math.max(1e-3, y1 - y0), k = 0.82 + 0.34 * u; col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = k; }
  fg.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mat = own(new THREE.MeshBasicMaterial({ color: theme.gem, vertexColors: true, side: THREE.DoubleSide }));
  mat.userData.baseC = mat.color.clone();
  const fill = new THREE.Mesh(fg, mat); fill.position.z = 0.012; g.add(fill);
  const ivory = own(new THREE.MeshBasicMaterial({ color: 0xfff4d8, side: THREE.DoubleSide }));
  g.add(new THREE.Mesh(new THREE.ShapeGeometry(shapeOf(base, inner)), ivory).translateZ(0.01));
  const dark = own(new THREE.MeshBasicMaterial({ color: theme.dark, side: THREE.DoubleSide }));
  g.add(new THREE.Mesh(new THREE.ShapeGeometry(shapeOf(outer)), dark));
  return { g, fill, mat };
}
/** rounded rectangle outline (CCW), centre cx, cy */
function roundRect(w, h, r, cx = 0, cy = 0, seg = 7) {
  r = Math.min(r, w / 2, h / 2); const P = [];
  const C = [[w / 2 - r, -h / 2 + r, -Math.PI / 2], [w / 2 - r, h / 2 - r, 0], [-w / 2 + r, h / 2 - r, Math.PI / 2], [-w / 2 + r, -h / 2 + r, Math.PI]];
  for (const [x, y, a0] of C) for (let k = 0; k <= seg; k++) { const a = a0 + (k / seg) * (Math.PI / 2); P.push([cx + x + Math.cos(a) * r, cy + y + Math.sin(a) * r]); }
  return P;
}
/** a chunky 2D game button for value answers: a dark outline, a deeper-coloured lip under the face (the
 *  button's thickness), the jewel-coloured face with a light inner rim, a gloss band and a sparkle.
 *  Flat layers only (no bevels or lighting). Returns the group, the face group (it presses down onto the
 *  lip), the face mesh and its material, the face centre and size. */
function gameButton(W, H, theme, own) {
  const g = new THREE.Group(), face = new THREE.Group();
  const lip = Math.min(0.11, H * 0.14), fh = H - lip, r = Math.min(0.24, fh * 0.34), fy = lip / 2, edge = 0.04;
  const basic = (c, o = {}) => own(new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide, ...o }));
  const layer = (pts, mat, z, hole) => { const m = new THREE.Mesh(new THREE.ShapeGeometry(shapeOf(pts, hole)), mat); m.position.z = z; return m; };
  const gem = new THREE.Color(theme.gem);
  g.add(layer(offsetPoly(roundRect(W, H, r), -edge), basic(theme.dark), 0)); // outline round face + lip
  g.add(layer(roundRect(W, fh, r, 0, -fy), basic(gem.clone().multiplyScalar(0.58)), 0.006)); // lip
  // the face: jewel colour, lighter at the top
  const fg = new THREE.ShapeGeometry(shapeOf(roundRect(W, fh, r, 0, fy))), pa = fg.attributes.position, col = new Float32Array(pa.count * 3);
  for (let i = 0; i < pa.count; i++) { const u = (pa.getY(i) - (fy - fh / 2)) / fh, k = 0.86 + 0.3 * u; col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = k; }
  fg.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mat = basic(theme.gem, { vertexColors: true }); mat.userData.baseC = mat.color.clone();
  const fill = new THREE.Mesh(fg, mat); fill.position.z = 0.012; face.add(fill);
  const rimO = roundRect(W, fh, r, 0, fy), rimI = offsetPoly(rimO, 0.035);
  face.add(layer(rimO, basic(gem.clone().lerp(new THREE.Color(0xffffff), 0.5)), 0.016, rimI)); // light inner rim
  const gw = W - 0.2, gh = fh * 0.36; // gloss band across the upper face
  face.add(layer(roundRect(gw, gh, Math.min(r * 0.75, gh / 2), 0, fy + fh / 2 - 0.07 - gh / 2), basic(0xffffff, { transparent: true, opacity: 0.2, depthWrite: false }), 0.02));
  const sp = basic(0xffffff, { transparent: true, opacity: 0.92, depthWrite: false }); // sparkle, top left
  const sx = -W / 2 + r * 0.8 + 0.03, sy = fy + fh / 2 - r * 0.62 - 0.02;
  face.add(new THREE.Mesh(new THREE.CircleGeometry(0.05, 16), sp).translateX(sx).translateY(sy).translateZ(0.024));
  face.add(new THREE.Mesh(new THREE.CircleGeometry(0.026, 12), sp).translateX(sx + 0.1).translateY(sy + 0.035).translateZ(0.024));
  g.add(face);
  return { g, face, fill, mat, cy: fy, fw: W, fh, lip };
}
/** the gem material: one jewel colour, faceted, clear-coated; optional idle light sweep */
function gemMat(theme, shine = false) {
  const m = crystalMat(shine);
  m.color.setHex(theme.gem); m.flatShading = true; m.roughness = 0.1; m.clearcoatRoughness = 0.04; m.envMapIntensity = 1.25;
  m.emissive.setHex(theme.gem).multiplyScalar(0.3); m.emissiveIntensity = 0.65;
  m.userData.baseE = m.emissive.clone();
  return m;
}
const REDUCED = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
/** each gate's gatekeeper god (Figma AI art) and its mouth in the image: uv centre x, y (y up), half width, widest opening */
const GODS = [
  [0.500, 0.393, 0.042, 0.046], // 1 the Serpent King
  [0.505, 0.438, 0.046, 0.046], // 2 the Sun King
  [0.502, 0.442, 0.033, 0.038], // 3 the Moon Queen
  [0.500, 0.495, 0.056, 0.046], // 4 the Lion Guardian
  [0.500, 0.475, 0.050, 0.044], // 5 the Stone Giant
  [0.500, 0.466, 0.032, 0.040], // 6 the Eagle Guardian
  [0.500, 0.417, 0.033, 0.038], // 7 the River Queen
  [0.500, 0.435, 0.056, 0.046], // 8 the Tiger King
];
/** the floating answer crystals of the value gates (Figma AI art, tools/process_crystals.py): one jewel colour
 *  per gate, never red or green (those read as wrong / right) */
const CRYSTAL_TEX = [];
function crystalTexture(i, glow = false) {
  if (i < 2 || i > 7) return null;
  const key = i + (glow ? 8 : 0);
  if (!CRYSTAL_TEX[key]) {
    const t = new THREE.TextureLoader().load(`assets/images/crystals/crystal${i + 1}${glow ? '_glow' : ''}.webp`, () => { const w = t.userData.wait || []; t.userData.wait = null; w.forEach((f) => f()); });
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; CRYSTAL_TEX[key] = t;
  }
  return CRYSTAL_TEX[key];
}
/** run f now if the texture's image is in, else once it loads */
function whenLoaded(tex, f) { if (tex.image && tex.image.width) f(); else (tex.userData.wait || (tex.userData.wait = [])).push(f); }
/** the gate's question banner and diagram frame (Figma AI art, tools/process_panels.py), drawn 9-slice */
const PANEL_TEX = {};
function panelTexture(name, index) {
  const key = name + index;   // each god's colours (tools/process_panels.py): enamel and gems in his gem, gold kept
  if (!PANEL_TEX[key]) { const t = new THREE.TextureLoader().load(`assets/images/ui/panel_${name}_${index + 1}.webp`); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; PANEL_TEX[key] = t; }
  return PANEL_TEX[key];
}
/** a slow sweep of light across a panel's gold and enamel (additive, the panel's own pixels as the mask); every ~4.5 s */
function shineMat(tex, w) {
  return new THREE.ShaderMaterial({
    uniforms: { map: { value: tex }, uT: { value: 0 }, uW: { value: w }, uK: { value: 0 } },
    vertexShader: 'varying vec2 vUv; varying vec2 vP; void main(){ vUv = uv; vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D map; uniform float uT; uniform float uW; uniform float uK; varying vec2 vUv; varying vec2 vP;
      void main(){
        vec4 s = texture2D(map, vUv);
        float x = (vP.x + vP.y * 0.55) / uW, ph = fract(uT * 0.22) * 2.0 - 1.0;
        float b = exp(-pow((x - ph) * 7.0, 2.0)) * smoothstep(0.02, 0.5, s.a);
        float lum = max(s.r, max(s.g, s.b));
        gl_FragColor = vec4(vec3(1.0, 0.92, 0.72) * b * (0.2 + 0.8 * lum) * 0.55 * uK, 1.0);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
}
/** a 9-slice plane: w x h metres; corners l/r/t/b metres keep the art's uv insets ul/ur/vt/vb (fractions) */
function nineSlice(w, h, [l, r, t, b], [ul, ur, vt, vb]) {
  const X = [-w / 2, -w / 2 + l, w / 2 - r, w / 2], Y = [h / 2, h / 2 - t, -h / 2 + b, -h / 2];
  const U = [0, ul, 1 - ur, 1], V = [1, 1 - vt, vb, 0], pos = [], uv = [], idx = [];
  for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) { pos.push(X[i], Y[j], 0); uv.push(U[i], V[j]); }
  for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) { const a = j * 4 + i; idx.push(a, a + 4, a + 1, a + 1, a + 4, a + 5); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  return g;
}
const CRYSTAL_ASPECT = 0.47;
/** the god's arrival: a shaft of light (soft-edged, brightest at its foot), a ray burst and a gold mote */
let BEAM_TEX = null, RAYS_TEX = null, MOTE_TEX = null;
function beamTex() {
  return BEAM_TEX || (BEAM_TEX = canvasTex(64, 256, (g, w, h) => {
    const gx = g.createLinearGradient(0, 0, w, 0); gx.addColorStop(0, 'rgba(255,236,190,0)'); gx.addColorStop(0.35, 'rgba(255,236,190,0.55)'); gx.addColorStop(0.5, 'rgba(255,250,230,1)'); gx.addColorStop(0.65, 'rgba(255,236,190,0.55)'); gx.addColorStop(1, 'rgba(255,236,190,0)');
    g.fillStyle = gx; g.fillRect(0, 0, w, h);
    g.globalCompositeOperation = 'destination-in';
    const gy = g.createLinearGradient(0, 0, 0, h); gy.addColorStop(0, 'rgba(0,0,0,0)'); gy.addColorStop(0.25, 'rgba(0,0,0,0.6)'); gy.addColorStop(0.92, 'rgba(0,0,0,1)'); gy.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gy; g.fillRect(0, 0, w, h);
  }));
}
function raysTex() {
  return RAYS_TEX || (RAYS_TEX = canvasTex(256, 256, (g, w, h) => {
    g.translate(w / 2, h / 2);
    for (let i = 0; i < 16; i++) {
      g.rotate(Math.PI * 2 / 16); const L = (i % 2 ? 0.34 : 0.48) * w, gr = g.createLinearGradient(0, 0, L, 0);
      gr.addColorStop(0, 'rgba(255,240,200,0.9)'); gr.addColorStop(1, 'rgba(255,200,110,0)');
      g.fillStyle = gr; g.beginPath(); g.moveTo(0, -3); g.lineTo(L, 0); g.lineTo(0, 3); g.closePath(); g.fill();
    }
    const c = g.createRadialGradient(0, 0, 0, 0, 0, w * 0.2); c.addColorStop(0, 'rgba(255,250,235,1)'); c.addColorStop(1, 'rgba(255,220,150,0)');
    g.fillStyle = c; g.fillRect(-w / 2, -h / 2, w, h);
  }));
}
function moteTex() {
  return MOTE_TEX || (MOTE_TEX = canvasTex(32, 32, (g, w, h) => { const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2); gr.addColorStop(0, 'rgba(255,255,240,1)'); gr.addColorStop(0.3, 'rgba(255,220,140,0.8)'); gr.addColorStop(1, 'rgba(255,180,60,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); }));
}
/** the god's rune circle: rings, rune ticks and diamonds (gold, drawn once) */
let SIGIL_TEX = null;
function sigilTex() {
  return SIGIL_TEX || (SIGIL_TEX = canvasTex(256, 256, (g, w) => {
    const c = w / 2; g.translate(c, c); g.strokeStyle = 'rgba(255,230,170,0.95)'; g.fillStyle = 'rgba(255,230,170,0.95)';
    const ring = (r, lw) => { g.lineWidth = lw; g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.stroke(); };
    ring(122, 3); ring(112, 1.5); ring(80, 2); ring(74, 1);
    for (let i = 0; i < 36; i++) { const a = i * Math.PI / 18; g.lineWidth = i % 3 ? 1.5 : 3; g.beginPath(); g.moveTo(Math.cos(a) * 112, Math.sin(a) * 112); g.lineTo(Math.cos(a) * (i % 3 ? 104 : 96), Math.sin(a) * (i % 3 ? 104 : 96)); g.stroke(); }
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 + Math.PI / 8; g.save(); g.rotate(a); g.translate(0, -93); g.beginPath(); g.moveTo(0, -7); g.lineTo(5, 0); g.lineTo(0, 7); g.lineTo(-5, 0); g.closePath(); g.fill(); g.restore(); }
    for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; g.lineWidth = 1.2; g.beginPath(); g.moveTo(Math.cos(a) * 74, Math.sin(a) * 74); g.lineTo(Math.cos(a + 2 * Math.PI / 3) * 74, Math.sin(a + 2 * Math.PI / 3) * 74); g.stroke(); }
  }));
}
/** ease out with a small overshoot (a pop) */
const backOut = (x, k = 1.7) => (x <= 0 ? 0 : x >= 1 ? 1 : 1 + (k + 1) * Math.pow(x - 1, 3) + k * Math.pow(x - 1, 2));
/** the arrival timeline (seconds from present()): the god, then the question, the board and the answers one by one */
const ASK = { god: 0.5, ask: 2.8, banner: 6.15, board: 6.45, opt: 6.75, step: 0.24, dur: 0.6 };   // with the 6.1 s arrival shot (game.js DRONE_T): he comes on the whole door, the camera is close as he speaks, the board and answers come once it is back at rest
const ASK_QUICK = { god: 0, ask: 0.05, banner: 0.05, board: 0.12, opt: 0.2, step: 0.1, dur: 0.32 }; // the plaques are about this tall for their width; the mesh takes the true ratio on load
const GOD_TEX = [];
function godTexture(i) {
  if (!GOD_TEX[i]) { const t = new THREE.TextureLoader().load(`assets/images/gods/god${i + 1}.webp`); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; GOD_TEX[i] = t; }
  return GOD_TEX[i];
}
/** the god sprite: lit like the scene, and a talking mouth: below the mouth line the jaw drops (the chin
 *  stretches, no tear at the corners) and the gap shows a dark mouth with a hint of tongue */
function godMat(tex, mouth) {
  const m = new THREE.MeshStandardMaterial({ map: tex, transparent: true, alphaTest: 0.03, depthWrite: false, roughness: 0.6, metalness: 0.05, emissive: 0xffffff, emissiveIntensity: 0.34 });
  const u = { uOpen: { value: 0 }, uMouth: { value: new THREE.Vector4(...mouth) }, uReveal: { value: 1 }, uEdge: { value: new THREE.Color(0xffd88a) } };
  m.userData.god = u;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uOpen; uniform vec4 uMouth; uniform float uReveal; uniform vec3 uEdge; vec3 godCol; float gEdge;')
      .replace('#include <map_fragment>', `
        vec2 guv = vMapUv; float gap = 0.0, depthK = 0.0;
        {
          float dx = (guv.x - uMouth.x) / uMouth.z, shape = clamp(1.0 - dx * dx, 0.0, 1.0);
          float o = uOpen * uMouth.w * sqrt(shape), below = uMouth.y - guv.y, jaw = uMouth.z * 2.4;
          if (o > 0.0004 && below > -0.003 && below < o + jaw) {
            gap = smoothstep(-0.0025, 0.0015, below) * (1.0 - smoothstep(o - 0.0035, o, below));
            depthK = clamp(below / o, 0.0, 1.0);
            if (below > o - 0.0035) guv.y += o * (1.0 - smoothstep(0.0, jaw, below - o));
          }
        }
        // taking form: revealed from the crown down, a bright line of light at the edge
        float rv = vMapUv.y - (1.0 - uReveal * 1.2);
        if (rv < 0.0) discard;
        gEdge = exp(-rv * rv * 900.0) * step(uReveal, 0.999);
        vec4 sampledDiffuseColor = texture2D(map, guv);
        vec3 inner = mix(vec3(0.13, 0.025, 0.02), vec3(0.45, 0.12, 0.1), smoothstep(0.5, 1.0, depthK));
        sampledDiffuseColor = mix(sampledDiffuseColor, vec4(inner, 1.0), gap);
        godCol = sampledDiffuseColor.rgb;
        diffuseColor *= sampledDiffuseColor;`)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance *= godCol; totalEmissiveRadiance += uEdge * gEdge * 2.2 * sampledDiffuseColor.a;');
  };
  m.customProgramCacheKey = () => 'godTalk';
  return m;
}
export const TABLET = { z: 0.7, front: 0.85, w: 7.2, y0: 0.15, y1: 4.65 }; // a big door: fills a 16:9 view
const ARCH = { spring: 4.25, apex: 5.45 }; // the door panel's arched top (crowned by the gatekeeper's face)

let GLOSS = null, FLAME = null, HALO = null;
const canvasTex = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; };
/** shared materials (not owned per gate): soft gloss band, flame and its halo */
function glossMat() { // the candy highlight: a rounded pill, bright at its top edge, fading down
  if (!GLOSS) GLOSS = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.62,
    map: canvasTex(256, 96, (g, w, h) => {
      const r = h * 0.48; g.beginPath(); g.moveTo(r, 2); g.lineTo(w - r, 2); g.quadraticCurveTo(w - 2, 2, w - 2, r); g.lineTo(w - 2, h - 2); g.lineTo(2, h - 2); g.lineTo(2, r); g.quadraticCurveTo(2, 2, r, 2); g.closePath();
      const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, 'rgba(235,255,250,0.85)'); gr.addColorStop(0.45, 'rgba(190,250,238,0.32)'); gr.addColorStop(1, 'rgba(120,230,215,0)');
      g.fillStyle = gr; g.fill();
    }) });
  return GLOSS;
}
function flameMat() {
  if (!FLAME) FLAME = new THREE.SpriteMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    map: canvasTex(64, 128, (g, w, h) => {
      const gr = g.createRadialGradient(w / 2, h * 0.72, 2, w / 2, h * 0.62, h * 0.5);
      gr.addColorStop(0, 'rgba(255,250,215,1)'); gr.addColorStop(0.25, 'rgba(255,205,90,0.95)'); gr.addColorStop(0.6, 'rgba(255,120,30,0.55)'); gr.addColorStop(1, 'rgba(255,60,0,0)');
      g.fillStyle = gr; g.beginPath(); g.moveTo(w / 2, 2); g.bezierCurveTo(w * 0.95, h * 0.45, w * 0.9, h * 0.95, w / 2, h - 2); g.bezierCurveTo(w * 0.1, h * 0.95, w * 0.05, h * 0.45, w / 2, 2); g.fill();
    }) });
  return FLAME;
}
function haloMat() {
  if (!HALO) HALO = new THREE.SpriteMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.55,
    map: canvasTex(64, 64, (g, w, h) => { const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2); gr.addColorStop(0, 'rgba(255,190,90,0.7)'); gr.addColorStop(1, 'rgba(255,120,30,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); }) });
  return HALO;
}
export const UI_RECT = { x0: -3.65, x1: 3.65, y0: 0.3, y1: 5.25 }; // banner crest to the answer cards

/** plaque and target layout (tablet-local, metres), after the puzzle-door concept: a jade question
 *  banner, then ivory cards in brass frames. The answer cards themselves are the targets (hit the triangle
 *  or the value): `discs` mirrors them (centre, half size) for aiming, keyboard buttons and the demo. */
export function tabletLayout(layout) {
  const asTargets = (choices) => choices.map((c) => ({ x: c.cx, y: c.cy, r: Math.min(c.w, c.h) / 2, bw: c.w, bh: c.h }));
  const X = [-2.4, 0, 2.4], question = { cx: 0, cy: 3.98, w: 5.0, h: 0.62 }, seal = { x: 0, y: 4.96, z: 0.27 };
  if (layout === 'triple') {
    // hanging crystals and their labels: each card runs from just under the beam (3.42) down to 0.56, and the
    // three cards meet edge to edge (diagrams.js keeps 0.06 inside each, so shapes and labels stay 0.12 apart); the
    // outer edge (3.21) stays inside the door's inner edge (3.6) on screen even with the crystals' 0.34 m lift toward
    // the camera (up to x1.085 bigger) and their idle sway (+-0.08 at the tip)
    const choices = [-2.14, 0, 2.14].map((x) => ({ cx: x, cy: 1.91, w: 2.14, h: 2.7 }));
    return { question, diagram: null, choices, discs: asTargets(choices), seal };
  }
  // the board runs from under the banner (frame top 3.55) down to 1.33; the value crystals float below it (their
  // visible tops stay under 1.32 at the top of their bob, their bottoms above 0.3: on screen at every aspect)
  const choices = X.map((x) => ({ cx: x, cy: 0.82, w: 1.7, h: 1.3 }));
  return { question, diagram: { cx: 0, cy: 2.44, w: 5.2, h: 2.0 }, choices, discs: asTargets(choices), seal };
}

export class Gate {
  /**
   * @param {object} o route, s (door plane), level, index (0..7), mats, builder (chamber Builder)
   */
  constructor({ route, s, level, index, mats, builder }) {
    this.s = s; this.level = level; this.index = index;
    this.group = new THREE.Group();
    route.place(this.group, s);
    this.group.updateMatrixWorld(true);
    const m = this.group.matrixWorld.clone();
    this.door = new THREE.Group();
    this.group.add(this.door);
    // the portal, door leaves and roofs use the temple's clean dressed stone (no moss, no mottled ruin stone)
    const clean = { ...mats, stone: mats.tStone, stoneDark: mats.tDark, stoneClean: mats.tClean, carve: mats.tCarve };
    const cb = templeKeys(builder);
    this.mech = buildMechanism(level.opening, { b: cb, m, mats: clean, door: this.door, sealTex: TX.emblemTexture, index });
    this.mech.update(0);
    this._owned = [];
    this._buildTablet(clean, cb, m);
    this.presentT = null; this.presented = false; this._applyReveal(-99);   // the door stands plain until the player arrives
    this.phase = 'closed'; this.u = 0; this.cueIdx = 0; this.onCue = null;
    this.door.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  }

  _buildTablet(mats, b, m) {
    const L = this.layout = tabletLayout(this.level.layout);
    this.theme = THEME[this.index] || THEME[0];
    const T = this.tablet = new THREE.Group();
    T.position.z = TABLET.z;
    this.group.add(T);
    const H = TABLET.y1 - TABLET.y0, cy = (TABLET.y0 + TABLET.y1) / 2;
    const add = (g, mat, shadow = true) => { if (!g.attributes.color) paint(g, 0xffffff); const o = new THREE.Mesh(g, mat); o.castShadow = shadow; o.receiveShadow = true; T.add(o); return o; };
    const fz = 0.15;
    this.plaques = {};
    const st = TX.stone();
    const fine = (t, r = 2.6) => { const c = t.clone(); c.wrapS = c.wrapT = THREE.RepeatWrapping; c.repeat.set(r, r); c.needsUpdate = true; this._owned.push(c); return c; };
    const own = (m) => { this._owned.push(m); return m; };
    // aged brass (#D89C45), deep jade (#0A2826), carved dark stone: the door's materials (clean, no grain on the UI faces)
    const brass = own(new THREE.MeshStandardMaterial({ color: 0xe8a94e, metalness: 0.6, roughness: 0.3, emissive: 0x3a2406, emissiveIntensity: 1 }));
    const jade = own(new THREE.MeshStandardMaterial({ color: 0x13453f, roughness: 0.42, metalness: 0.05, emissive: 0x06201c, emissiveIntensity: 1 }));
    const doorStone = own(new THREE.MeshStandardMaterial({ color: 0x3e352b, roughness: 0.8, metalness: 0, emissive: 0x0c0a07, emissiveIntensity: 1 })); // clean carved stone: no noise texture
    /** rounded rectangle (shape or hole path) */
    const rr = (w, h, r, cx = 0, cy = 0, p = new THREE.Shape()) => {
      const x = cx - w / 2, y = cy - h / 2;
      p.moveTo(x + r, y); p.lineTo(x + w - r, y); p.quadraticCurveTo(x + w, y, x + w, y + r); p.lineTo(x + w, y + h - r); p.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
      p.lineTo(x + r, y + h); p.quadraticCurveTo(x, y + h, x, y + h - r); p.lineTo(x, y + r); p.quadraticCurveTo(x, y, x + r, y); return p;
    };
    /** the door panel outline: straight sides and a rounded arch rising to an apex */
    const arch = (w, y0, y1, apex, p = new THREE.Shape()) => { p.moveTo(-w / 2, y0); p.lineTo(w / 2, y0); p.lineTo(w / 2, y1); p.quadraticCurveTo(w / 2, apex, 0, apex); p.quadraticCurveTo(-w / 2, apex, -w / 2, y1); p.lineTo(-w / 2, y0); return p; };
    const ext = (shape, depth, bevel, z) => new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 10 }).translate(0, 0, z);
    /** a chunky bevelled gold frame whose bevel laps over the edge of what it holds, with jewels at the corners */
    const frame = (r, t = 0.055, rad = 0.12, z = fz + 0.08) => {
      const sh = rr(r.w + 2 * t, r.h + 2 * t, rad + t, r.cx, r.cy); sh.holes.push(rr(r.w, r.h, rad, r.cx, r.cy, new THREE.Path()));
      add(ext(sh, 0.04, 0.02, z), brass, false);
    };
    /** a pillowy rounded crystal (game-button shape): extruded rounded rect with a soft deep bevel, shaded
     *  lighter at the top and darker at the bottom through vertex tones; one colour, no rainbow */
    const gem = (w, h, rad = 0.12) => {
      const g = ext(rr(w - 0.12, h - 0.12, Math.max(0.02, rad - 0.06)), 0.06, 0.06, 0);
      const p = g.attributes.position, c = new Float32Array(p.count * 3);
      for (let i = 0; i < p.count; i++) { const u = (p.getY(i) + h / 2) / h, k = 0.6 + u * 0.55 + Math.max(0, p.getZ(i) - 0.08) * 1.4; c[i * 3] = c[i * 3 + 1] = c[i * 3 + 2] = k; }
      g.setAttribute('color', new THREE.BufferAttribute(c, 3));
      return g;
    };
    /** a soft top gloss on a crystal (light, not texture): additive, cached gradient */
    const gloss = (w, h) => { const gh = Math.min(h * 0.34, 0.5); const g = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.16, gh).translate(0, h / 2 - 0.07 - gh / 2, 0.126), glossMat()); g.renderOrder = 3; return g; };
    // the carved door panel: arched, bevelled, rimmed in gold (replaces the flat slab - no hard cut-out edge)
    add(ext(arch(TABLET.w, TABLET.y0, ARCH.spring, ARCH.apex), 0.2, 0.05, -0.1), doorStone);
    { const rim = arch(TABLET.w + 0.2, TABLET.y0, ARCH.spring, ARCH.apex + 0.12); rim.holes.push(arch(TABLET.w - 0.12, TABLET.y0 + 0.02, ARCH.spring, ARCH.apex - 0.1, new THREE.Path()));
      add(ext(rim, 0.05, 0.025, fz - 0.03), brass, false); }
    if (this.index === 0) { // the snake door: two nagas frame the arch, heads meeting beside the gatekeeper's crown
      const W2 = TABLET.w / 2 + 0.06;
      for (const sx of [-1, 1]) {
        const n = naga(sx, { R0: 0.15, z: fz + 0.06, path: [[W2, 0.35], [W2 + 0.06, 1.3], [W2 - 0.05, 2.3], [W2 + 0.05, 3.3], [W2, 4.2], [W2 - 0.3, 4.95], [W2 - 0.85, 5.3], [1.32, 5.38]] });
        n.traverse((o) => { if (o.material && o.material.userData.owned) this._owned.push(o.material); });
        T.add(n);
      }
    }
    { const deco = godDecor(this.index, { fz, TABLET, ARCH, mats, brass, own }); if (deco) T.add(deco); } // each door themed to its god
    // the question banner: a jade plaque in a gold rim with gem end caps (art, 9-slice: the caps never stretch)
    const q = L.question, panelMat = (name) => own(new THREE.MeshBasicMaterial({ map: panelTexture(name, this.index), transparent: true, alphaTest: 0.02, toneMapped: false }));
    // the panels' magic: a light sweep over each, and its gems twinkling (each god's own colour)
    this.shines = []; this.twinkles = [];
    const shine = (m, w) => { const sm = own(shineMat(m.material.map, w)); const o = new THREE.Mesh(m.geometry, sm); o.position.z = 0.003; o.renderOrder = m.renderOrder + 1; m.add(o); this.shines.push(sm); };
    const twinkleMat = own(new THREE.SpriteMaterial({ map: moteTex(), color: new THREE.Color(this.theme.gem).lerp(new THREE.Color(0xffffff), 0.55), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    const twinkle = (parent, x, y, sz) => { const sp = new THREE.Sprite(twinkleMat.clone()); own(sp.material); sp.position.set(x, y, 0.01); sp.renderOrder = 7; sp.userData = { sz, ph: this.twinkles.length * 2.17 + this.index }; parent.add(sp); this.twinkles.push(sp); };
    { const bh = q.h + 0.34, bw = q.w + 0.8, cap = bh * 0.85;
      const m = new THREE.Mesh(nineSlice(bw, bh, [cap, cap, 0, 0], [0.172, 0.172, 0, 0]), panelMat('banner')); m.position.set(q.cx, q.cy, fz + 0.075); m.renderOrder = 2; T.add(m); this.banner = m;
      shine(m, bw); for (const sx of [-1, 1]) twinkle(m, sx * (bw / 2 - cap * 0.23), 0, 0.42); }
    void jade;
    this.plaques.question = { ...q, z: fz + 0.095 };
    // the diagram: one clean crystal (exact vector ink), gold frame - not a target
    if (L.diagram) { // the figure: a recessed display, deep jade, not a button (only the three cards are tapped)
      const r = L.diagram, n0 = T.children.length;
      add(ext(rr(r.w + 0.26, r.h + 0.26, 0.24, r.cx, r.cy), 0.03, 0, fz - 0.06), this._outlineMat || (this._outlineMat = own(new THREE.MeshStandardMaterial({ color: 0x170d04, roughness: 0.7 }))), false);
      const screen = own(new THREE.MeshStandardMaterial({ color: this.theme.screen, roughness: 0.55, metalness: 0.05, emissive: new THREE.Color(this.theme.dark).multiplyScalar(0.55), emissiveIntensity: 1 }));
      add(ext(rr(r.w, r.h, 0.12, r.cx, r.cy), 0.04, 0, fz - 0.02), screen, false);
      const sh = new THREE.Mesh(new THREE.PlaneGeometry(r.w - 0.06, 0.22).translate(r.cx, r.cy + r.h / 2 - 0.13, fz + 0.022), this._innerShadow || (this._innerShadow = own(new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, map: canvasTex(4, 64, (g, w, h) => { const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, 'rgba(0,10,8,0.6)'); gr.addColorStop(1, 'rgba(0,10,8,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); }) }))));
      sh.renderOrder = 2; T.add(sh);
      // the gold frame with gem corners (art, 9-slice, hollow centre: the god's screen colour shows through)
      { const c = 0.36, bw = r.w + 0.22, bh = r.h + 0.22;
        const m = new THREE.Mesh(nineSlice(bw, bh, [c, c, c * 0.965, c * 0.965], [0.113, 0.113, 0.175, 0.176]), panelMat('board')); m.position.set(r.cx, r.cy, fz + 0.08); m.renderOrder = 3; T.add(m);
        shine(m, bw); for (const sx of [-1, 1]) for (const sy of [-1, 1]) twinkle(m, sx * (bw / 2 - c * 0.07), sy * (bh / 2 - c * 0.07), 0.34); }
      this.plaques.diagram = { ...r, z: fz + 0.06 };
      // everything of the board in one group about its centre, so it can pop in on arrival
      const bg = this.boardGrp = new THREE.Group(), inner = new THREE.Group(); bg.position.set(r.cx, r.cy, fz); inner.position.set(-r.cx, -r.cy, -fz); bg.add(inner);
      T.children.slice(n0).forEach((o) => inner.add(o)); T.add(bg);
    }
    // The answers. Shape answers (triangles) are cut crystals in their true shape, hanging on gold chains from a
    // bronze beam: a hit swings them back. Value answers are glowing crystal tokens floating in front of the
    // door, bobbing gently. Labels are the DOM overlay, carried with each crystal (plaque.obj).
    const shapes = this.level.choices.every((c) => c.tri || c.angles);
    const chainMat = brass, BEAM_Y = 3.42, PZ = fz + 0.34;
    if (shapes) {
      const rod = [new THREE.CylinderGeometry(0.05, 0.05, TABLET.w - 0.3, 16).rotateZ(Math.PI / 2).translate(0, BEAM_Y, PZ)];
      for (const sx of [-1, 1]) { rod.push(new THREE.SphereGeometry(0.1, 16, 12).translate(sx * (TABLET.w / 2 - 0.12), BEAM_Y, PZ)); rod.push(xf(rbox(0.12, 0.14, PZ - fz + 0.05, 0.03), [sx * (TABLET.w / 2 - 0.12), BEAM_Y, (PZ + fz) / 2])); }
      const rg = merge(rod.map((g) => { paint(g, 0xffffff); return g; })); rod.forEach((g) => g.dispose());
      this.rod = add(rg, brass);
    }
    this.discs = L.discs.map((d, i) => {
      const c = this.level.choices[i], th = this.theme;
      // where a crystal shatters, a soft round glow lingers on the door (radial falloff: no hard square edge)
      const glowMat = own(new THREE.MeshBasicMaterial({ color: 0xffc860, map: haloMat().map, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
      const gs = Math.min(d.bw, d.bh) * 1.1;
      const glow = new THREE.Mesh(new THREE.PlaneGeometry(gs, gs).translate(d.x, d.y, fz + 0.03), glowMat); glow.renderOrder = 4; T.add(glow);
      const pivot = new THREE.Group(), grp = new THREE.Group(); let mat;
      pivot.add(grp); T.add(pivot);
      let block, kind, plaque;
      if (shapes) {
        kind = 'hang';
        pivot.position.set(d.x, BEAM_Y, PZ);
        // the crystal in the exact shape the labels are laid out for (same layout as the overlay svg)
        const svg = drawChoice(c, d.bw, d.bh, i, { bare: true, set: this.level.choices }), p = svg.tri || [];
        const ly = d.y - BEAM_Y, raw = p.map((q) => [q[0] / 100 - d.bw / 2, ly + d.bh / 2 - q[1] / 100]);
        const ax = raw[raw.map((q) => q[1]).indexOf(Math.max(...raw.map((q) => q[1])))][0]; // hang it straight down from its apex
        pivot.position.x = d.x + ax;
        const pts = raw.map((q) => [q[0] - ax, q[1]]), apex = [0, Math.max(...pts.map((q) => q[1]))];
        const side = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]), per = side(pts[0], pts[1]) + side(pts[1], pts[2]) + side(pts[2], pts[0]);
        const ar = Math.abs((pts[1][0] - pts[0][0]) * (pts[2][1] - pts[0][1]) - (pts[2][0] - pts[0][0]) * (pts[1][1] - pts[0][1])) / 2;
        void ar; void per;
        const fs = flatShape(pts, th, own); block = fs.fill; mat = fs.mat; grp.add(fs.g);
        // a gold cap on the apex and the chain up to the beam (it stays when the crystal shatters)
        const links = [], top = 0, len = top - apex[1], nL = Math.max(2, Math.round(len / 0.075));
        for (let k = 0; k < nL; k++) { const tg = new THREE.TorusGeometry(0.04, 0.011, 6, 12); if (k % 2) tg.rotateY(Math.PI / 2); tg.translate(0, top - (k + 0.5) * (len / nL), -0.02); links.push(tg); }
        const ch = merge(links.map((g) => { paint(g, 0xffffff); return g; })); links.forEach((g) => g.dispose());
        pivot.add(new THREE.Mesh(ch, chainMat));
        const cap = new THREE.SphereGeometry(0.055, 12, 8).translate(apex[0], apex[1], 0.02); paint(cap, 0xffffff); grp.add(new THREE.Mesh(cap, chainMat));
        plaque = { cx: -ax, cy: ly, w: d.bw, h: d.bh, z: 0.03, obj: pivot, bare: true };
        d.ax = ax;
      } else {
        kind = 'float';
        pivot.position.set(d.x, d.y, PZ);
        const tex = crystalTexture(this.index);
        let fs;
        if (tex) { // a glowing cut crystal plaque (image), full-bright and untouched by tone mapping
          const w = Math.min(d.bw + 0.2, 1.95), h = w * CRYSTAL_ASPECT;
          const cm = own(new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.02, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }));
          cm.userData.baseC = cm.color.clone();
          const plate = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), cm); plate.scale.set(w, h, 1); plate.position.z = 0.012; plate.renderOrder = 3;
          whenLoaded(tex, () => { plate.scale.y = w * tex.image.height / tex.image.width; });
          const face = new THREE.Group(); face.add(plate);
          // its glow: the crystal's own silhouette, blurred, in the gem colour, breathing behind it
          const gt = crystalTexture(this.index, true);
          const gm = own(new THREE.MeshBasicMaterial({ map: gt, color: new THREE.Color(th.gem).lerp(new THREE.Color(0xffffff), 0.15), transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
          const glowP = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), gm); glowP.scale.set(w * 1.225, h * 1.5, 1); glowP.position.z = -0.02; glowP.renderOrder = 2;
          whenLoaded(gt, () => { glowP.scale.set(w * gt.image.width * 2 / 640, w * gt.image.height * 2 / 640, 1); });
          fs = { g: face, face, fill: plate, mat: cm, cy: 0, fw: w * 0.76, fh: h * 0.66, lip: 0, w, h, glow: glowP };
        } else { const w = Math.min(d.bw, 1.5), h = Math.min(d.bh, 0.9); fs = gameButton(w, h, th, own); fs.w = w; fs.h = h; fs.fw = w - 0.18; fs.fh -= 0.08; }
        block = fs.fill; mat = fs.mat; grp.add(fs.g); d.face = fs.face; d.lip = fs.lip;
        const w = fs.w, h = fs.h; d.fw = w; d.fh = h;
        // a glow of its own colour behind it (the crystal's blurred silhouette; a soft sprite for the fallback button)
        let halo = fs.glow;
        if (halo) { grp.add(halo); d.haloBase = 0.78; d.haloAmp = 0.16; }
        else { halo = new THREE.Sprite(own(new THREE.SpriteMaterial({ map: haloMat().map, color: th.gem, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.4 }))); halo.scale.set(w * 1.5, h * 2.6, 1); halo.position.z = -0.08; halo.renderOrder = 1; pivot.add(halo); }
        plaque = { cx: 0, cy: fs.cy, w: fs.fw, h: fs.fh, z: 0.03, obj: fs.face };
        d.halo = halo;
      }
      this.plaques['choice' + i] = plaque;
      const proxy = new THREE.Mesh(new THREE.PlaneGeometry(d.bw + 0.1, d.bh + 0.1).translate(kind === 'hang' ? -d.ax : 0, kind === 'hang' ? d.y - BEAM_Y : 0, 0.12), new THREE.MeshBasicMaterial({ visible: false }));
      if (kind === 'float') proxy.geometry = new THREE.PlaneGeometry(d.fw + 0.16, d.fh + 0.24).translate(0, 0, 0.12);
      proxy.userData = { kind: 'disc', index: i, gate: this };
      pivot.add(proxy);
      return { ...d, kind, pivot, halo: d.halo, haloBase: d.haloBase ?? 0.34, haloAmp: d.haloAmp ?? 0.1, face: d.face, lip: d.lip, ph: i * 1.9 + this.index, grp, disc: block, mat, proxy, glowMat, px: 0, pv: 0, wob: 0, wobT: 0, glow: 0, glowC: new THREE.Color(), locked: false, broken: false };
    });
    // standing torches either side of the door: bronze pole and bowl, flickering flame (no real light)
    this.flames = [];
    for (const sx of [-1, 1]) {
      const tg = new THREE.Group(); tg.position.set(sx * (TABLET.w / 2 + 0.58), 0, TABLET.z + 0.6); this.group.add(tg);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.085, 2.3, 12).translate(0, 1.15, 0), brass);
      const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.32, 0.12, 16).translate(0, 0.06, 0), brass);
      const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.12, 0.24, 18, 1, true).translate(0, 2.42, 0), brass); bowl.material.side = THREE.DoubleSide;
      const lip = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.035, 8, 24).rotateX(Math.PI / 2).translate(0, 2.54, 0), brass);
      [pole, foot, bowl, lip].forEach((o) => { o.castShadow = true; tg.add(o); });
      const fl = new THREE.Sprite(flameMat()); fl.scale.set(0.5, 0.85, 1); fl.position.set(0, 2.92, 0); tg.add(fl);
      const halo = new THREE.Sprite(haloMat()); halo.scale.set(1.9, 1.9, 1); halo.position.set(0, 2.85, -0.05); tg.add(halo);
      this.flames.push({ fl, halo, ph: sx * 1.7 + this.index });
    }
    // the gatekeeper god: a friendly carved face crowns the arch and his hands hold out the question banner.
    // His eyes glow and his mouth moves while the gate waits for an answer (he asks the question).
    this._god(T, own, fz, q);
    // non-target surfaces of the tablet (taps here only clink)
    this.surfaceProxy = new THREE.Mesh(new THREE.PlaneGeometry(TABLET.w, H).translate(0, cy, fz + 0.06), new THREE.MeshBasicMaterial({ visible: false }));
    this.surfaceProxy.userData = { kind: 'surface', gate: this };
    T.add(this.surfaceProxy);
    // seal socket + this gate's seal medallion
    const S = L.seal;
    const sz = S.z ?? 0;
    this.sealMat = new THREE.MeshStandardMaterial({ map: TX.emblemTexture(this.index), emissiveMap: TX.emblemTexture(this.index), emissive: 0xffc070, emissiveIntensity: 0, metalness: 0.7, roughness: 0.45, color: 0x8a7050 });
    this._owned.push(this.sealMat);
    const sg = new THREE.CylinderGeometry(0.17, 0.17, 0.05, 32).rotateX(Math.PI / 2); fixCapUV17(sg);
    this.seal = new THREE.Mesh(sg, this.sealMat); this.seal.position.set(S.x, S.y, fz + 0.03 + sz); this.seal.visible = false; T.add(this.seal); // the god crowns the arch now
    // latch bolts reaching into the jambs
    this.bolts = [-1, 1].map((sx) => { const o = add(new THREE.CylinderGeometry(0.11, 0.11, 0.9, 16).rotateZ(Math.PI / 2), mats.bronzeMove); o.position.set(sx * (TABLET.w / 2 + 0.25), 2.4, 0); o.userData.sx = sx; return o; });
    // floor slot (static)
    const slot = rbox(TABLET.w + 0.5, 0.2, 0.62, 0.04); xf(slot, [0, 0.0, TABLET.z]); contactAO(slot, -0.1, 0.2, 0.6); slot.applyMatrix4(m); b.add('stoneDark', slot);
    this.slotDark = new THREE.Mesh(new THREE.PlaneGeometry(TABLET.w + 0.1, 0.32).rotateX(-Math.PI / 2).translate(0, 0.105, TABLET.z), mats.dark);
    this.group.add(this.slotDark);
  }

  /** the gatekeeper god (Figma AI art, one per gate) rises from behind the question banner and asks it:
   *  his mouth moves while the question is spoken (this.talking, set by the game) */
  _god(T, own, fz, q) {
    const S = 1.62, cy = q.cy + q.h / 2 - 0.12 + S / 2;
    this.godMat = own(godMat(godTexture(this.index), GODS[this.index]));
    this.god = new THREE.Mesh(new THREE.PlaneGeometry(S, S), this.godMat);
    this.god.position.set(0, cy, fz + 0.05); this.god.renderOrder = 2; this.godY = cy; T.add(this.god);
    // a soft golden aura behind him that swells while he speaks
    this.auraMat = own(new THREE.SpriteMaterial({ map: haloMat().map, color: 0xffd890, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.35 }));
    this.aura = new THREE.Sprite(this.auraMat); this.aura.scale.setScalar(S * 1.35); this.aura.position.set(0, cy + 0.08, fz + 0.046); this.aura.renderOrder = 1; T.add(this.aura);
    this.godOpen = 0; this.talking = false; this.godVis = 1; this.godRise = 0;
    // his arrival: a shaft of light from above, a ray burst as he takes form, gold motes spiralling round him
    const fx = this.askFx = new THREE.Group(); fx.position.set(0, cy, fz + 0.12); T.add(fx);
    const beamM = own(new THREE.MeshBasicMaterial({ map: beamTex(), color: 0xffe2a8, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    this.beam = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 5.2).translate(0, -2.6, 0), beamM); this.beam.position.y = 4.65; this.beam.renderOrder = 5; fx.add(this.beam); // grows down from above
    const burstM = own(new THREE.SpriteMaterial({ map: raysTex(), color: 0xffe0a0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    this.burst = new THREE.Sprite(burstM); this.burst.renderOrder = 6; fx.add(this.burst);
    const N = 28, pos = new Float32Array(N * 3), col = new Float32Array(N * 3), gem = new THREE.Color(this.theme.gem), gold = new THREE.Color(0xffd27a);
    for (let i = 0; i < N; i++) { const c = i % 3 ? gold : gem.clone().lerp(new THREE.Color(0xffffff), 0.25); col.set([c.r, c.g, c.b], i * 3); }
    const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); pg.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.motes = new THREE.Points(pg, own(new THREE.PointsMaterial({ map: moteTex(), size: 0.16, vertexColors: true, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })));
    this.motes.renderOrder = 6; this.motes.frustumCulled = false; fx.add(this.motes);
    this.moteSeed = Array.from({ length: N }, (_, i) => ({ a: i * 2.399, r: 0.55 + (i * 0.137 % 1) * 0.55, y: -0.9 + (i * 0.311 % 1) * 1.2, sp: 1.2 + (i * 0.53 % 1) * 1.1 }));
    // his rune circle opens behind him and keeps turning, faint, while he waits for the answer
    const sigM = own(new THREE.MeshBasicMaterial({ map: sigilTex(), color: new THREE.Color(this.theme.gem).lerp(new THREE.Color(0xffe2a0), 0.55), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    this.sigil = new THREE.Mesh(new THREE.PlaneGeometry(S * 1.75, S * 1.75), sigM); this.sigil.position.set(0, cy + 0.05, fz + 0.03); this.sigil.renderOrder = 1; T.add(this.sigil);
  }

  /** raycast targets for the gate: disc proxies first, then the tablet surface */
  targets() { return this.phase === 'closed' ? [...this.discs.filter((d) => !d.broken).map((d) => d.proxy), this.surfaceProxy] : []; }

  /** world corners of a plaque (for the DOM overlay) */
  plaqueCorners(id, out = []) {
    const p = this.plaques[id]; if (!p) return null;
    this.tablet.updateMatrixWorld(true);
    const M = p.obj ? p.obj.matrixWorld : this.tablet.matrixWorld;
    const pts = [[p.cx - p.w / 2, p.cy + p.h / 2], [p.cx + p.w / 2, p.cy + p.h / 2], [p.cx + p.w / 2, p.cy - p.h / 2], [p.cx - p.w / 2, p.cy - p.h / 2]];
    pts.forEach(([x, y], i) => { out[i] = (out[i] || new THREE.Vector3()).set(x, y, p.z).applyMatrix4(M); });
    return out;
  }
  discWorld(i, out = new THREE.Vector3()) {
    const d = this.discs[i];
    return out.set(d.x, d.y, 0.3).applyMatrix4(this.tablet.matrixWorld);
  }
  /** world point of the framing rect corners */
  framePoint(x, y, out = new THREE.Vector3()) { return out.set(x, y, TABLET.front).applyMatrix4(this.group.matrixWorld); }

  press(i, strength = 1) { const d = this.discs[i]; d.pv -= 1.9 * strength; }
  /** the correct card cracks apart and the gold light in its niche shows (shards spawned by the game) */
  breakBlock(i, lit = true) { const d = this.discs[i]; if (d.broken) return; d.broken = true; d.grp.visible = false; d.glowT = 0; d.lit = lit; }
  /** back to the question after the trap: the stones whole again (keepBroken: the wrong ones stay shattered) */
  resetBlocks(keepBroken = false) {
    for (const d of this.discs) { if (keepBroken && d.broken) continue; d.broken = false; d.grp.visible = true; d.glowT = 0; d.glowMat.opacity = 0; d.glow = 0; d.wob = 0; d.locked = false; d.px = d.pv = 0; d.grp.rotation.y = 0; d.grp.position.x = 0; }
    this._asked = false;
  }
  wrong(i) { const d = this.discs[i]; d.wob = 1; d.wobT = 0; d.glow = 1; d.glowC.set(0xe8a33a); }
  demoPress(i) { const d = this.discs[i]; d.pv -= 1.6; d.glow = 0.5; d.glowC.set(0xfff0d0); }
  correct(i) { const d = this.discs[i]; d.locked = true; d.glow = 1.2; d.glowC.set(0xffd27a); }

  /** begin the unlock sequence; onCue(name, opts) is called for sound cues */
  unlock(onCue) { this.phase = 'unlocking'; this.u = 0; this.cueIdx = 0; this.onCue = onCue; this._cues = [[0, 'latch'], [0.62, 'heavy', { seconds: 1.15, weight: 0.55 }], [1.8, 'opening', { index: this.index }], ...this.mech.cues.map(([t, n, o]) => [t + 1.8, n, o])].sort((a, b) => a[0] - b[0]); }

  get openT() { return this.u - 1.8; }
  get clear() { return this.phase !== 'closed' && this.openT >= this.mech.clearAt; }
  get done() { return this.phase === 'open'; }

  /** jump to fully open (skip / tests) */
  finishOpen() { this.phase = 'unlocking'; this.u = 1.8 + this.mech.duration + 0.01; this.cueIdx = 99; this.update(0, 0); }

  /** the arrival: the door stands plain, then the god comes in a shaft of light and asks, then the board and the
   *  answers appear one by one. quick: the short version (reduced motion). onCue(name, i) is called at
   *  'god' (he takes form), 'ask' (start the question), 'banner', 'board', 'option' (i), 'done' (all shown) */
  present({ quick = false, onCue = null } = {}) {
    this.clearT = null;
    this.presentT = 0; this.presentDone = false; this.presented = true; this.onAsk = onCue;
    this.askQuick = quick || REDUCED; const tl = this.askTL = this.askQuick ? ASK_QUICK : ASK;
    this._askCues = [[tl.god + (this.askQuick ? 0 : 0.35), 'god'], [tl.ask, 'ask'], [tl.banner + 0.2, 'banner'], ...(this.boardGrp ? [[tl.board + 0.2, 'board']] : []),
      ...this.discs.map((d, i) => [tl.opt + i * tl.step + tl.dur * 0.45, 'option', i]), [this._askEnd(), 'done']];
    this._askCue = 0;
    this._applyReveal(0);
  }
  _askEnd() { const tl = this.askTL || ASK; return tl.opt + (this.discs.length - 1) * tl.step + tl.dur; }
  get asking() { return this.presentT != null && this.presentT < this._askEnd(); }
  /** skip to the end of the arrival: the cues not yet fired fire now, in order */
  finishPresent() { if (this.presentT == null || this.presentDone) return; this.presentT = this._askEnd() + 2.6; this._stepPresent(0); }
  /** back to the plain door (a replay) */
  unpresent() { this.presentT = null; this.presentDone = false; this.presented = false; this.onAsk = null; this.clearT = null; this._applyReveal(-99); }
  /** the right answer has broken: the question banner rolls up to its centre, the board and the other crystals
   *  shrink away (0.4 s, eased in; quick: at once). A new presentation brings them back */
  clearAsk(quick = false) { this.clearT = quick ? 1 : 0; }
  _stepClear(dt) {
    if (this.clearT < 1) this.clearT = Math.min(1, this.clearT + dt / 0.4);
    const p = this.clearT, c = 1 - p * p, on = c > 0.001, s = Math.max(1e-3, c);
    if (this.banner) { this.banner.visible = on; this.banner.scale.set(s, Math.max(1e-3, 0.4 + 0.6 * c), 1); }
    if (this.boardGrp) { this.boardGrp.visible = on; this.boardGrp.scale.setScalar(Math.max(1e-3, 0.6 + 0.4 * c) * (on ? 1 : 0) || 1e-3); }
    if (this.rod) { this.rod.visible = on; this.rod.scale.x = s; }
    (this.discs || []).forEach((d) => { if (!d.broken) { d.pivot.visible = on; d.pivot.scale.setScalar(s); } });
  }
  _stepPresent(dt) {
    this.presentT += dt;
    const T = this.presentT;
    while (this._askCue < this._askCues.length && T >= this._askCues[this._askCue][0]) { const [, n, i] = this._askCues[this._askCue++]; if (this.onAsk) this.onAsk(n, i); }
    this._applyReveal(T);
    if (T >= this._askEnd() + 2.6) this.presentDone = true;   // the light has faded too
  }
  _applyReveal(T) {
    const tl = this.askTL || ASK, q = this.askQuick, cl = (x) => clamp(x, 0, 1);
    // the god: the shaft of light lands; gold motes spiral in; his rune circle opens; he takes form from the crown
    // down (a bright edge of light running over him); at the touch a burst of rays and the motes fly out; the light fades
    if (this.god) {
      const g0 = tl.god, rev = q ? cl((T - g0) / 0.3) : cl((T - g0 - 0.5) / 1.1), ee = easeOut(rev);
      this.godVis = ee; this.god.visible = this.aura.visible = rev > 0;
      this.godMat.opacity = q ? ee : 1; this.godMat.userData.god.uReveal.value = q ? 1 : rev;
      this.godRise = q ? 0 : (1 - ee) * 0.3;
      this.god.scale.setScalar(Math.max(1e-3, q ? 1 : 0.92 + 0.08 * backOut(rev, 1.4)));
      this.godMat.emissiveIntensity = 0.34 + (q ? 0 : 0.45 * Math.sin(Math.PI * cl((T - g0 - 1.1) / 0.8)));
      const sg = q ? cl((T - g0) / 0.3) : cl((T - g0 - 0.2) / 0.8);
      this.sigil.visible = sg > 0; this.sigilK = sg;
      this.sigil.scale.setScalar(Math.max(1e-3, q ? 1 : backOut(sg, 1.3)));
      const fxOn = !q && T >= g0 && T < this._askEnd() + 2.6;
      this.askFx.visible = fxOn;
      if (fxOn) {
        const d = cl((T - g0) / 0.5), fade = cl((T - g0 - 1.0) / 1.1);
        this.beam.material.opacity = 0.8 * easeOut(d) * (1 - fade) * (1 - fade); this.beam.scale.y = Math.max(1e-3, easeOut(d));
        this.beam.scale.x = 1 + 0.3 * Math.sin(Math.PI * cl((T - g0 - 0.4) / 1.2));
        const b = (T - g0 - 1.15) / 0.9; this.burst.visible = b > 0 && b < 1;
        if (this.burst.visible) { this.burst.scale.setScalar(0.6 + 3.6 * easeOut(b)); this.burst.material.opacity = Math.pow(1 - b, 2); this.burst.material.rotation = b * 0.7; }
        const mt = T - g0, mo = cl(mt / 0.3) * (1 - cl((mt - 2.6) / 0.8)); this.motes.material.opacity = mo;
        if (mo > 0) {
          const P = this.motes.geometry.attributes.position, inT = 1.15;
          this.moteSeed.forEach((m, i) => {
            const a = m.a + mt * m.sp * 1.6;
            const r = mt < inT ? (m.r + 0.9) * (1 - 0.75 * easeOut(mt / inT)) : (m.r + 0.9) * 0.25 + (mt - inT) * 1.5 * (0.6 + m.r * 0.5);   // in, then out at the touch
            const y = mt < inT ? m.y * 1.4 * (1 - easeOut(mt / inT)) : m.y * 0.3 + (mt - inT) * 0.5;
            P.setXYZ(i, Math.cos(a) * r, y, Math.sin(a) * r * 0.35);
          });
          P.needsUpdate = true;
        }
      }
    }
    // the question banner unrolls from its centre; the board pops in
    if (this.banner) { const p = cl((T - tl.banner) / (q ? 0.25 : 0.5)); this.banner.visible = p > 0; this.banner.scale.set(Math.max(1e-3, backOut(p, 1.2)), Math.max(1e-3, Math.min(1, 0.4 + p * 1.5)), 1); this.banner.material.opacity = Math.min(1, p * 2); }
    if (this.boardGrp) { const p = cl((T - tl.board) / (q ? 0.25 : 0.45)); this.boardGrp.visible = p > 0; this.boardGrp.scale.setScalar(Math.max(1e-3, 0.6 + 0.4 * backOut(p))); }
    // the answers: the beam slides out, then each crystal grows down its chain / rises into its float, one by one
    if (this.rod) { const p = cl((T - tl.opt + 0.2) / 0.4); this.rod.visible = p > 0; this.rod.scale.x = Math.max(1e-3, easeOut(p)); }
    (this.discs || []).forEach((d, i) => {
      const p = cl((T - tl.opt - i * tl.step) / tl.dur);
      d.pivot.visible = p > 0; d.pivot.scale.setScalar(Math.max(1e-3, backOut(p)));
      d.rise = d.kind === 'float' ? -(1 - easeOut(p)) * 0.5 : 0;
    });
  }

  update(dt, time) {
    if (this.presentT != null && !this.presentDone) this._stepPresent(dt);
    if (this.clearT != null) this._stepClear(dt);
    // the panels: the light sweep and the gems' twinkle (reduced motion: a steady soft sparkle, no sweep)
    { const t = time || 0;
      for (const sm of this.shines || []) { sm.uniforms.uT.value = t + this.index * 0.7; sm.uniforms.uK.value = REDUCED ? 0 : 1; }
      for (const sp of this.twinkles || []) { const k = REDUCED ? 0.35 : Math.pow(Math.max(0, Math.sin(t * 1.4 + sp.userData.ph)), 6); sp.scale.setScalar(sp.userData.sz * (0.35 + 0.9 * k)); sp.material.opacity = 0.25 + 0.75 * k; } }
    // the gatekeepers' eyes glow while the gate waits for an answer; the asker's palm glows toward the question
    if (this.god) {
      const t = time || 0, talking = this.talking && this.phase === 'closed';
      // speech-like: ~5 syllables a second, varied in size, with short pauses between phrases
      const syl = Math.pow(Math.max(0, Math.sin(t * 31)), 0.7), amp = 0.5 + 0.5 * Math.abs(Math.sin(t * 3.3 + Math.sin(t * 1.1))), pause = clamp((Math.sin(t * 1.7) + 0.8) / 0.5, 0, 1);
      const want = talking ? syl * amp * pause : 0;
      this.godOpen += (want - this.godOpen) * Math.min(1, dt * 24);
      this.godMat.userData.god.uOpen.value = this.godOpen;
      this.talkK = (this.talkK || 0) + ((talking ? 1 : 0) - (this.talkK || 0)) * Math.min(1, dt * 4);
      this.auraMat.opacity = (0.3 + this.talkK * (0.22 + 0.08 * Math.sin(t * 6))) * this.godVis;
      if (this.sigil && this.sigil.visible) { const k = this.sigilK || 0, settle = this.presentT == null ? 1 : clamp((this.presentT - (this.askTL || ASK).god - 1.4) / 1.2, 0, 1); this.sigil.rotation.z = REDUCED ? 0 : t * 0.25; this.sigil.material.opacity = k * (0.95 - 0.7 * settle) + this.talkK * 0.12; }
      this.god.position.y = this.godY + this.godRise + (REDUCED ? 0 : Math.sin(t * 1.4 + this.index) * 0.012 + this.talkK * Math.sin(t * 9) * 0.004);
    }
    // torch flames: a lively flicker (scale only)
    for (const f of this.flames || []) {
      const t = (time || 0) * 8 + f.ph, k = 1 + Math.sin(t) * 0.07 + Math.sin(t * 2.7 + 1.3) * 0.05 + Math.sin(t * 5.1) * 0.03;
      f.fl.scale.set(0.5 * (1.04 - (k - 1) * 0.6), 0.85 * k, 1); f.halo.scale.setScalar(1.9 * (0.96 + (k - 1) * 0.5));
    }
    // disc physics: press travel + rebound, wobble, glow
    for (const d of this.discs) {
      const tt = time || 0, step = Math.min(dt, 1 / 30);
      if (d.kind === 'hang') { // a pendulum: a hit swings the bottom back toward the door; a slow idle sway
        if (dt > 0) { [d.px, d.pv] = spring(d.px, d.pv, 0, 24, 2.2, step); d.px = clamp(d.px, -0.45, 0.45); }
        d.pivot.rotation.x = -d.px * 1.15;
        d.pivot.rotation.z = REDUCED ? 0 : Math.sin(tt * 1.15 + d.ph) * 0.028;
      } else { // floating: bob and drift; a hit pushes it back and it springs forward
        const target = d.locked ? -0.05 : 0;
        if (dt > 0) { [d.px, d.pv] = spring(d.px, d.pv, target, 380, 16, step); d.px = clamp(d.px, -0.12, 0.04); }
        d.pivot.position.y = d.y + (d.rise || 0) + (REDUCED ? 0 : Math.sin(tt * 1.6 + d.ph) * 0.05);
        d.pivot.position.z = 0.15 + 0.34 + d.px;
        d.pivot.rotation.z = REDUCED ? 0 : Math.sin(tt * 1.1 + d.ph) * 0.025;
        if (d.face) d.face.position.y = -d.lip * 0.75 * clamp(-d.px / 0.08, 0, 1); // a hit presses the face down onto its lip
        if (d.halo) d.halo.material.opacity = d.broken ? 0 : Math.min(1, d.haloBase + (REDUCED ? 0 : d.haloAmp * Math.sin(tt * 2.2 + d.ph)) + d.glow * 0.3);
      }
      if (d.wob > 0) { d.wobT += dt; d.wob = Math.max(0, 1 - d.wobT / 0.7); const w = Math.sin(d.wobT * 34) * d.wob; d.grp.rotation.y = w * 0.09; d.grp.position.x = w * 0.025; }
      const sh = d.mat.userData.shine;
      if (sh) { // every few seconds a light sweep runs across the crystals, left to right
        const cyc = (tt + 0.22 * d.x) % 4.2, on = this.inviting && this.phase === 'closed' && !d.broken && !REDUCED && cyc < 0.75;
        const span = d.bw / 2 + d.bh * 0.3 + 0.3; sh.uShine.value = -span + (cyc / 0.75) * 2 * span; sh.uShineK.value = on ? 1 : 0;
      }
      d.glow = Math.max(d.locked ? 0.3 : 0, d.glow - dt * 1.6);
      // a warm breathing glow on the blocks while the gate waits for an answer; hit colour on top
      const breathe = this.inviting && this.phase === 'closed' && !d.broken ? 0.5 + 0.5 * Math.sin((time || 0) * 2.6 + d.x * 1.3) : 0;
      d.inv = (d.inv || 0) + (breathe - (d.inv || 0)) * Math.min(1, dt * 6);
      // all three equally bright until feedback: only a faint breath while waiting (never washing the ink out)
      if (d.mat.emissive) { d.mat.emissive.copy(d.mat.userData.baseE).lerp(d.glowC, Math.min(1, d.glow)); d.mat.emissiveIntensity = 0.65 + d.inv * 0.12 + d.glow * 0.5; }
      else d.mat.color.copy(d.mat.userData.baseC).lerp(d.glowC, Math.min(1, d.glow) * 0.55).multiplyScalar(1 + d.inv * 0.06); // flat shapes: the hit colour washes over the fill
      if (d.broken && d.lit !== false) { d.glowT = Math.min(1, (d.glowT || 0) + dt / 0.5); d.glowMat.opacity = d.glowT * (0.55 + 0.1 * Math.sin((time || 0) * 4)); }
    }
    if (this.phase === 'unlocking') {
      this.u += dt;
      const u = this.u;
      while (this._cues && this.cueIdx < this._cues.length && this._cues[this.cueIdx][0] <= u) { const c = this._cues[this.cueIdx++]; if (this.onCue) this.onCue(c[1], c[2] || {}); }
      this.bolts.forEach((o) => { o.position.x = o.userData.sx * (TABLET.w / 2 + 0.25 - easeOut(seg(u, 0.05, 0.35)) * 0.5); });
      this.sealMat.emissiveIntensity = easeOut(seg(u, 0, 0.5)) * 1.8;
      this.tablet.position.y = -easeInOut(seg(u, 0.62, 1.75)) * (ARCH.apex + 0.6);
      this.tablet.visible = u < 1.8;
      this.mech.update(u - 1.8);
      if (u - 1.8 >= this.mech.duration) this.phase = 'open';
    } else if (this.phase === 'open') {
      this.tablet.visible = false;
    }
    void time;
  }

  dispose() {
    this._owned.forEach((m) => m.dispose());
    this.group.traverse((o) => { if (o.geometry && !o.isSprite) o.geometry.dispose(); if (o.material && o.material.userData && o.material.userData.owned) o.material.dispose(); });
  }
}

/** small deterministic generator for the masonry layout */
function rngLocal(seed) { let x = seed >>> 0 || 1; return () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return ((x >>> 0) % 100000) / 100000; }; }

function fixCapUV17(g) {
  const p = g.attributes.position, uv = g.attributes.uv, n = g.attributes.normal;
  for (let i = 0; i < p.count; i++) if (Math.abs(n.getZ(i)) > 0.9) uv.setXY(i, p.getX(i) / 0.34 + 0.5, p.getY(i) / 0.34 + 0.5);
}
void fixCapUV; void easeIn;
