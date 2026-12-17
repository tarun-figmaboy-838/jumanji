// =====================================================================
// GUARDIANS - the mythic guardian beasts of the sanctuary (original designs in the spirit of the beasts that
// flank ancient temple doors): carved pale stone with gold trim and single-colour gem eyes. Each chamber's
// beasts take the gem colour of that chamber's gate (never red or green, never white).
//  - statues: a beast seated on its haunches on a carved plinth (lion-griffin, griffin, sphinx, chimera);
//  - busts: the same beast's head, chest and paws coming out of a wall medallion, wings carved on the wall.
// Draw calls: one area = one beast kind. All statues of an area are ONE InstancedMesh per material (stone,
// gold, gem), all busts likewise, and every glowing eye of the area is one instanced additive billboard
// (<= 7 draw calls per area). Pieces outside the view are culled per instance: the visible ones are packed to
// the front of the instance buffers every frame (a handful of matrices).
// Motion lives in the vertex shader (no per-vertex CPU work): each vertex carries its part (body that
// breathes, head, left / right wing, tail), the part's pivot and a weight; each instance carries its head yaw
// and pitch (turned toward the player on the CPU), a phase and a motion amount. Time comes from the shared
// uTime uniform. prefers-reduced-motion: a static pose and a steady glow.
// Local frame of a beast: x right, y up, it looks along +z. Statues: y = 0 is the plinth top. Busts: the wall
// face is z = 0 (+z out of the wall toward the path).
// =====================================================================
import * as THREE from '../vendor/three/three.module.min.js';
import { rbox, xf, lathe, tube } from './geo.js';
import { uniforms } from './materials.js';
import { clamp, lerp, damp, TAU } from '../core/util.js';

const REDUCED = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
/** each gate's gem colour (as js/world/gate.js THEME): area k takes gate k-1's */
export const GEMS = [0x2f9be8, 0xe9a21b, 0x336ee6, 0xde7a28, 0x4b3fd9, 0xf2b81c, 0x2bb6df, 0x9449e0];
/** the beast of each area 1..8 (one family: pale stone, gold, gem eyes) */
export const AREA_KIND = [null, 'lionGriffin', 'griffin', 'sphinx', 'chimera', 'lionGriffin', 'griffin', 'sphinx', 'chimera'];
const P_STATIC = 0, P_BODY = 1, P_HEAD = 2, P_WING_L = 3, P_WING_R = 4, P_TAIL = 5;
const STONE = 0xf0e5cc, GOLD = 0xe9b85e;

// ------------------------------------------------------------------ materials (shared by every area, never disposed)
const ANIM = `
attribute float aPart; attribute vec3 aPiv; attribute float aW; attribute vec4 iAnim;
uniform float uTime;
mat3 pbRotY(float a) { float c = cos(a), s = sin(a); return mat3(c, 0., -s, 0., 1., 0., s, 0., c); }
mat3 pbRotX(float a) { float c = cos(a), s = sin(a); return mat3(1., 0., 0., 0., c, s, 0., -s, c); }
mat3 pbRotZ(float a) { float c = cos(a), s = sin(a); return mat3(c, s, 0., -s, c, 0., 0., 0., 1.); }
// pose of this vertex: rotation R and scale S about aPiv, then lift L (iAnim: head yaw, head pitch, phase, motion)
void pbPose(out mat3 R, out vec3 S, out vec3 L) {
  float mo = iAnim.w, t = uTime + iAnim.z * 37.0, br = (0.5 + 0.5 * sin(t * 1.35)) * mo;
  int p = int(aPart + 0.5);
  R = mat3(1.0); S = vec3(1.0); L = vec3(0.0);
  if (p == 1) { float k = br * aW; S = vec3(1.0 + 0.06 * k, 1.0 + 0.035 * k, 1.0 + 0.07 * k); }
  else if (p == 2) { R = pbRotY(iAnim.x) * pbRotX(iAnim.y + sin(t * 0.8) * 0.07 * mo) * pbRotZ(sin(t * 0.53) * 0.05 * mo); L = vec3(0.0, 0.03 * br, 0.014 * br); }
  else if (p == 3 || p == 4) {
    float sd = p == 3 ? -1.0 : 1.0, sw = 0.5 + 0.5 * sin(t * 0.9 + 0.8), a = (sw * sw * 0.32 + 0.02) * mo * aW;   // a slow, proud spread of the wings
    R = pbRotZ(-sd * a) * pbRotY(-sd * a * 0.5); L = vec3(0.0, 0.012 * br, 0.0);
  }
  else if (p == 5) { R = pbRotY(sin(t * 1.1) * 0.5 * mo * aW) * pbRotX(sin(t * 0.7) * 0.12 * mo * aW); }
}`;
function animate(mat, key) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uniforms.uTime;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + ANIM)
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n{ mat3 R; vec3 S, L; pbPose(R, S, L); objectNormal = R * objectNormal; }')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n{ mat3 R; vec3 S, L; pbPose(R, S, L); transformed = R * ((transformed - aPiv) * S) + aPiv + L; }');
  };
  mat.customProgramCacheKey = () => 'pbGuardian-' + key;
  return mat;
}
let MATS = null;
const GEM_MATS = new Map(), GLOW_MATS = new Map();
function mats(shared) {
  if (MATS) return MATS;
  const env = shared && shared.tStone ? shared.tStone.envMap : null; // the warm temple probe (the sky probe would tint the stone)
  MATS = {
    stone: animate(new THREE.MeshStandardMaterial({ color: STONE, roughness: 0.62, metalness: 0, vertexColors: true, envMap: env, envMapIntensity: 0.6, emissive: 0x231b0f, emissiveIntensity: 1 }), 'stone'),
    gold: animate(new THREE.MeshStandardMaterial({ color: GOLD, roughness: 0.3, metalness: 0.75, vertexColors: true, envMap: env, envMapIntensity: 1.2, emissive: 0x5a3c10, emissiveIntensity: 1 }), 'gold'),
    depth: animate(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), 'depth'),
  };
  return MATS;
}
function gemMat(c) {
  if (!GEM_MATS.has(c)) GEM_MATS.set(c, animate(new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.8, roughness: 0.18, metalness: 0.1, flatShading: true }), 'gem'));
  return GEM_MATS.get(c);
}
/** soft round glow in the gem colour, always facing the camera, pulled a little toward it (clear of the brow) */
function glowMat(c) {
  if (!GLOW_MATS.has(c)) GLOW_MATS.set(c, new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(c) } },
    vertexShader: `attribute float iGlow; varying vec2 vUv; varying float vA;
      void main() {
        vec4 c = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float sz = length(instanceMatrix[0].xyz);
        c.xyz += normalize(-c.xyz) * min(0.14, sz * 0.7);
        c.xy += position.xy * sz;
        gl_Position = projectionMatrix * c; vUv = uv; vA = iGlow;
      }`,
    fragmentShader: `uniform vec3 uColor; varying vec2 vUv; varying float vA;
      void main() {
        float d = length(vUv - 0.5) * 2.0, halo = pow(max(0.0, 1.0 - d), 2.6), core = pow(max(0.0, 1.0 - d * 2.4), 2.0);
        gl_FragColor = vec4(uColor * (halo * 0.7 + core * 0.85) * vA, 1.0);
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false,
  }));
  return GLOW_MATS.get(c);
}

// ------------------------------------------------------------------ geometry kit
const _m = new THREE.Matrix4(), _v = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
const mat4 = (p = [0, 0, 0], r = [0, 0, 0], s = 1) => new THREE.Matrix4().compose(new THREE.Vector3(...p), new THREE.Quaternion().setFromEuler(new THREE.Euler(...r)), new THREE.Vector3(s, s, s));
/** flip triangle winding (after a mirroring matrix) */
function flip(g) {
  if (g.index) { const a = g.index.array; for (let i = 0; i < a.length; i += 3) { const t = a[i + 1]; a[i + 1] = a[i + 2]; a[i + 2] = t; } return g; }
  for (const k in g.attributes) { const at = g.attributes[k], n = at.itemSize, a = at.array; for (let i = 0; i < at.count; i += 3) for (let j = 0; j < n; j++) { const t = a[(i + 1) * n + j]; a[(i + 1) * n + j] = a[(i + 2) * n + j]; a[(i + 2) * n + j] = t; } }
  return g;
}
/** an ellipsoid (it remembers its volume: the contact shading darkens other parts where they meet it) */
function ell(c, r, rot = 0, ws = 14, hs = 10) {
  const E = Array.isArray(rot) ? rot : [0, 0, 0], S = Array.isArray(r) ? r : [r, r, r];
  const g = xf(new THREE.SphereGeometry(1, ws, hs), c, E, S);
  g.userData.blob = new THREE.Matrix4().compose(new THREE.Vector3(...c), new THREE.Quaternion().setFromEuler(new THREE.Euler(...E)), new THREE.Vector3(...S));
  return g;
}
/** a tapered tube along points (its volume is remembered as a few spheres) */
function limb(pts, r0, r1, seg = 10, radial = 10) {
  const g = tube(pts, r0, seg, radial, (t) => lerp(1, r1 / r0, t)), cv = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
  g.userData.spheres = [0, 0.25, 0.5, 0.75, 1].map((t) => { const p = cv.getPoint(t); return [p.x, p.y, p.z, lerp(r0, r1, t)]; });
  return g;
}

/** collects tagged pieces per material; the current state (matrix, part, pivot, weight) applies to each add */
class Kit {
  constructor(q = 1) { this.q = q; this.stone = []; this.gold = []; this.gem = []; this.eyes = []; this.blobs = []; this.pid = 0; this.set({}); }
  set({ M = null, part = P_STATIC, piv = [0, 0, 0], w = 1 }) { this.M = M; this.part = part; this.piv = new THREE.Vector3(...piv); this.w = w; return this; }
  n(k) { return Math.max(5, Math.round(k * this.q)); }
  add(key, g, tone = 1, w = this.w) {
    const pid = g.userData.pid = this.pid++, M = this.M, ms = M ? Math.cbrt(Math.abs(M.determinant())) : 1;
    if (g.userData.blob) { const bm = M ? M.clone().multiply(g.userData.blob) : g.userData.blob.clone(), sc = new THREE.Vector3(); bm.decompose(new THREE.Vector3(), new THREE.Quaternion(), sc); this.blobs.push({ inv: bm.clone().invert(), pid, c: new THREE.Vector3().setFromMatrixPosition(bm), R: Math.max(sc.x, sc.y, sc.z) }); }
    for (const [x, y, z, r] of g.userData.spheres || []) { const c = new THREE.Vector3(x, y, z); if (M) c.applyMatrix4(M); this.blobs.push({ inv: new THREE.Matrix4().compose(c, new THREE.Quaternion(), new THREE.Vector3(r * ms, r * ms, r * ms)).invert(), pid, c, R: r * ms }); }
    if (M) { g.applyMatrix4(M); if (M.determinant() < 0) flip(g); }
    if (!g.attributes.normal) g.computeVertexNormals();
    if (g.attributes.uv) g.deleteAttribute('uv');
    const n = g.attributes.position.count, col = new Float32Array(n * 3).fill(tone), part = new Float32Array(n).fill(this.part), piv = new Float32Array(n * 3), aw = new Float32Array(n);
    for (let i = 0; i < n; i++) { piv[i * 3] = this.piv.x; piv[i * 3 + 1] = this.piv.y; piv[i * 3 + 2] = this.piv.z; aw[i] = typeof w === 'function' ? w(i, g) : w; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('aPart', new THREE.BufferAttribute(part, 1));
    g.setAttribute('aPiv', new THREE.BufferAttribute(piv, 3)); g.setAttribute('aW', new THREE.BufferAttribute(aw, 1));
    this[key].push(g); return g;
  }
  /** contact shading: darken every vertex that lies close outside another part's volume (creases where the
   *  legs meet the chest, between the mane locks, round the eyes); computed once per template */
  occlude(list, strength = 0.42, reach = 1.5) {
    const v = new THREE.Vector3();
    for (const g of list) {
      g.computeBoundingSphere(); const bs = g.boundingSphere, pid = g.userData.pid;
      const near = this.blobs.filter((b) => b.pid !== pid && b.c.distanceTo(bs.center) < b.R * reach + bs.radius);
      if (!near.length) continue;
      const p = g.attributes.position, c = g.attributes.color;
      for (let i = 0; i < p.count; i++) {
        let occ = 0;
        for (const b of near) { v.fromBufferAttribute(p, i).applyMatrix4(b.inv); const d = v.length(); if (d < reach) { const t = clamp((reach - d) / (reach - 1), 0, 1); occ += t * t * (3 - 2 * t); } }
        const k = 1 - strength * Math.min(1, occ * 0.75);
        c.setXYZ(i, c.getX(i) * k, c.getY(i) * k, c.getZ(i) * k);
      }
    }
  }
  /** a cut gem eye (and its glow anchor) at c, radius r, in the current frame */
  eye(c, r) {
    const g = xf(new THREE.IcosahedronGeometry(r, 1), c, [0, 0, 0], [1, 0.82, 0.62]);
    const p = new THREE.Vector3(c[0], c[1], c[2] + r * 0.4); if (this.M) p.applyMatrix4(this.M);
    this.eyes.push(p); this.add('gem', g);
  }
}
const ATTR = { position: 3, normal: 3, color: 3, aPart: 1, aPiv: 3, aW: 1 };
function mergeT(list) {
  if (!list.length) return null;
  let nv = 0, ni = 0;
  for (const g of list) { nv += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count; }
  const arr = {}; for (const k in ATTR) arr[k] = new Float32Array(nv * ATTR[k]);
  const idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
  let vo = 0, io = 0;
  for (const g of list) {
    const n = g.attributes.position.count;
    for (const k in ATTR) { const a = g.attributes[k]; for (let i = 0; i < n; i++) for (let j = 0; j < ATTR[k]; j++) arr[k][(vo + i) * ATTR[k] + j] = a.getComponent(i, j); }
    if (g.index) { const ix = g.index.array; for (let i = 0; i < ix.length; i++) idx[io + i] = ix[i] + vo; io += ix.length; } else { for (let i = 0; i < n; i++) idx[io + i] = vo + i; io += n; }
    vo += n; g.dispose();
  }
  const out = new THREE.BufferGeometry();
  for (const k in ATTR) out.setAttribute(k, new THREE.BufferAttribute(arr[k], ATTR[k]));
  out.setIndex(new THREE.BufferAttribute(idx, 1)); out.computeBoundingSphere();
  return out;
}
/** baked shading: crevices where the beast meets its plinth / the wall, down-facing surfaces, the plinth foot */
function shade(g, { floor = null, wall = false } = {}) {
  const p = g.attributes.position, c = g.attributes.color, nm = g.attributes.normal, part = g.attributes.aPart;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i); let k = 0.84 + 0.16 * clamp(nm.getY(i) * 0.5 + 0.5, 0, 1);
    if (wall) k *= lerp(0.62, 1, clamp(p.getZ(i) / 0.3, 0, 1));
    else if (part.getX(i) > 0.5) k *= lerp(0.7, 1, clamp(y / 0.28, 0, 1));
    else if (floor !== null) k *= lerp(0.58, 1, clamp((y - floor) / 0.45, 0, 1));
    c.setXYZ(i, c.getX(i) * k, c.getY(i) * k, c.getZ(i) * k);
  }
}

// ------------------------------------------------------------------ the beasts' parts
/** a wing outline: the leading edge from the root up to the curled tip (u forward, v up), then the trailing
 *  edge back down as a row of rounded feather tips */
function wingOutline(lead, trail, feathers, depth) {
  const curve = new THREE.CatmullRomCurve3(trail.map(([u, v]) => new THREE.Vector3(u, v, 0)));
  const pts = lead.map(([u, v]) => new THREE.Vector2(u, v)), cen = new THREE.Vector3(0.02, 0.62, 0), d = new THREE.Vector3();
  const at = (t, inset) => { const p = curve.getPoint(clamp(t, 0, 1)); d.copy(cen).sub(p).normalize(); return new THREE.Vector2(p.x + d.x * inset, p.y + d.y * inset); };
  for (let i = 0; i < feathers; i++) {
    const t0 = i / feathers, t1 = (i + 1) / feathers;
    pts.push(at((t0 + t1) / 2 - 0.12 / feathers, depth * 0.55), at((t0 + t1) / 2, depth)); // the notch between two feathers
    for (const [dt, ins] of [[-0.3, depth * 0.3], [-0.12, depth * 0.06], [0, 0]]) if (t1 + dt / feathers < 1 || dt === 0) pts.push(at(t1 + dt / feathers, ins)); // a rounded feather tip
  }
  return new THREE.Shape(pts);
}
const WING = {
  main: [[[0.08, 0], [0.13, 0.28], [0.1, 0.56], [0.02, 0.84], [-0.04, 1.06], [0, 1.24], [0.1, 1.38], [0.22, 1.46]],
    [[0.22, 1.46], [0.06, 1.38], [-0.14, 1.23], [-0.34, 1.0], [-0.48, 0.74], [-0.54, 0.46], [-0.47, 0.2], [-0.28, 0.01], [-0.06, -0.06]], 8, 0.14],
  mid: [[[0.1, 0.42], [0.08, 0.7], [0.0, 0.98], [-0.02, 1.16], [0.06, 1.32], [0.16, 1.4]],
    [[0.16, 1.4], [0.0, 1.3], [-0.18, 1.12], [-0.31, 0.88], [-0.33, 0.62], [-0.2, 0.44], [0.04, 0.38]], 6, 0.09],
  top: [[[0.07, 0.86], [0.02, 1.06], [0.04, 1.24], [0.12, 1.36]],
    [[0.12, 1.36], [-0.03, 1.27], [-0.15, 1.1], [-0.16, 0.92], [-0.04, 0.82], [0.07, 0.84]], 5, 0.05],
};
/** a carved folded wing in its own frame: root at the origin, in the z-y plane (u -> z, v -> y), thickness along x;
 *  feather layers stand proud on the outer side (sd = -1 left, 1 right) */
function wing(k, sd, gold = true) {
  const layers = [['main', 0.075, 0], ['mid', 0.04, 0.05], ['top', 0.035, 0.085]];
  for (const [name, th, off] of layers) {
    const [lead, trail, n, bump] = WING[name];
    const g = new THREE.ExtrudeGeometry(wingOutline(lead, trail, n, bump), { depth: th, bevelEnabled: true, bevelThickness: 0.018, bevelSize: 0.016, bevelSegments: 1, curveSegments: 1 });
    // shape x -> z, shape y -> y, extrusion -> -x (a rotation), centred, pushed outward by off
    g.applyMatrix4(new THREE.Matrix4().set(0, 0, -1, th / 2 + sd * off, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1));
    k.add('stone', g, name === 'main' ? 0.97 : name === 'mid' ? 0.93 : 0.9, 1);
  }
  if (gold) k.add('gold', limb(WING.main[0].map(([u, v]) => [sd * 0.05, v, u + 0.035]), 0.026, 0.014, 18, 6), 1, 1);
}

/** lion head in head-local space (pivot at the top of the neck, face toward +z) */
function lionHead(k, { mane = 1, ears = true, diadem = false, bust = false } = {}) {
  const n = (x) => k.n(x);
  k.add('stone', ell([0, 0.25, 0.06], [0.2, 0.2, 0.21], 0, n(16), n(12)));
  k.add('stone', ell([0, 0.31, 0.17], [0.16, 0.085, 0.12], [0.3, 0, 0], n(12), n(8)));
  for (const sd of [-1, 1]) {
    k.add('stone', ell([sd * 0.1, 0.15, 0.2], [0.11, 0.1, 0.11], 0, n(12), n(8)));
    k.add('stone', ell([sd * 0.084, 0.292, 0.285], [0.062, 0.022, 0.034], [0, 0, -sd * 0.3], n(10), n(6)), 0.96);
    k.eye([sd * 0.082, 0.245, 0.292], 0.034);
    if (ears) k.add('stone', ell([sd * 0.15, 0.42, 0.04], [0.06, 0.075, 0.03], [0, 0, -sd * 0.5], n(10), n(6)), 0.92);
  }
  for (const sd of [-1, 1]) k.add('stone', ell([sd * 0.055, 0.12, 0.31], [0.07, 0.065, 0.075], 0, n(12), n(8)));  // whisker pads
  k.add('stone', ell([0, 0.225, 0.29], [0.058, 0.08, 0.07], [-0.5, 0, 0], n(10), n(6)));
  k.add('stone', ell([0, 0.17, 0.375], [0.065, 0.04, 0.034], 0, n(10), n(6)), 0.8);
  k.add('stone', ell([0, 0.05, 0.25], [0.075, 0.045, 0.075], 0, n(10), n(6)), 0.9);
  // the mane: rings of carved flame-shaped locks swirling out from the face, and a full mass behind
  maneLocks(k, [[12, 0.18, 0.3, 0.15, 0.085, 0.074, 0.2, 0.97, 0], [14, 0.24, 0.41, 0.06, -0.05, 0.084, 0.22, 0.92, 0.5], ...(bust ? [] : [[12, 0.2, 0.37, -0.06, -0.18, 0.08, 0.22, 0.87, 0.25]])], mane);
  k.add('stone', ell([0, 0.15, -0.07], [0.3 * mane, 0.35 * mane, 0.24], 0, n(16), n(12)), 0.86);
  if (diadem) { // a gold band across the brow, with a round boss
    k.add('gold', new THREE.TorusGeometry(0.2, 0.017, 6, n(20), Math.PI * 0.9).rotateZ(Math.PI * 0.05).rotateX(-0.25).translate(0, 0.27, 0.07));
    k.add('gold', ell([0, 0.45, 0.2], [0.035, 0.035, 0.022], [0.3, 0, 0], 8, 6));
  }
}
/** carved flame locks: rows of [count, base radius, tip radius, base z, tip z, thickness, curl, tone, phase] */
function maneLocks(k, rows, mane = 1, cy = 0.2) {
  for (const [cnt, r0, r1, z0, z1, th, curl, tone, ph] of rows) {
    for (let i = 0; i < cnt; i++) {
      const a = (i + ph) / cnt * TAU + Math.PI / 2, b = a + curl, am = a + curl * 0.35, R0 = r0 * mane, R1 = r1 * mane, Rm = (R0 + R1) / 2 + 0.03;
      const p0 = [Math.cos(a) * R0, cy + Math.sin(a) * R0 * 1.05, z0], p1 = [Math.cos(am) * Rm, cy + Math.sin(am) * Rm * 1.05, (z0 + z1) / 2 + 0.025], p2 = [Math.cos(b) * R1, cy + Math.sin(b) * R1 * 1.05, z1];
      k.add('stone', limb([p0, p1, p2], th * Math.sqrt(mane), th * 0.22, k.n(5), k.n(6)), tone);
    }
  }
}
/** eagle head of the griffin: gold hooked beak, heavy brows, tall ears, a forehead knob and a feather ruff */
function griffinHead(k) {
  const n = (x) => k.n(x);
  k.add('stone', ell([0, 0.26, 0.05], [0.17, 0.18, 0.2], 0, n(16), n(12)));
  k.add('stone', ell([0, 0.2, 0.14], [0.13, 0.13, 0.13], 0, n(12), n(8)));
  for (const sd of [-1, 1]) {
    k.add('stone', ell([sd * 0.074, 0.312, 0.19], [0.072, 0.03, 0.06], [0, 0, -sd * 0.38], n(10), n(6)), 0.95);
    k.eye([sd * 0.078, 0.268, 0.205], 0.033);
    k.add('stone', limb([[sd * 0.09, 0.36, 0.0], [sd * 0.12, 0.48, -0.04], [sd * 0.11, 0.6, -0.08]], 0.048, 0.008, 6, 8), 0.93);
  }
  k.add('gold', ell([0, 0.25, 0.21], [0.072, 0.066, 0.045], 0, n(10), n(6)));
  k.add('gold', limb([[0, 0.255, 0.22], [0, 0.255, 0.3], [0, 0.215, 0.365], [0, 0.15, 0.37], [0, 0.125, 0.345]], 0.072, 0.012, 14, 10));
  k.add('gold', limb([[0, 0.16, 0.22], [0, 0.145, 0.28], [0, 0.14, 0.31]], 0.04, 0.012, 8, 8));
  for (let j = -1; j <= 1; j++) k.add('stone', limb([[j * 0.03, 0.38, 0.06], [j * 0.07, 0.5, -0.02], [j * 0.1, 0.56, -0.14]], 0.04, 0.012, 6, 7), 0.94); // a plume on the crown
  k.add('gold', ell([0, 0.42, 0.11], [0.04, 0.045, 0.035], 0, 8, 6));
  maneLocks(k, [[12, 0.16, 0.3, 0.0, -0.1, 0.055, -0.22, 0.9, 0], [14, 0.2, 0.36, -0.08, -0.2, 0.06, -0.22, 0.85, 0.5]], 1, 0.21);
}
/** sphinx: a calm feline face under a striped headdress with gold bands and a gold brow band */
function sphinxHead(k) {
  const n = (x) => k.n(x);
  lionHeadFace(k);
  k.add('stone', ell([0, 0.3, 0.02], [0.235, 0.2, 0.22], 0, n(16), n(12)), 0.93);       // the headdress crown
  for (const sd of [-1, 1]) {
    k.add('stone', xf(rbox(0.12, 0.44, 0.22, 0.05, 1), [sd * 0.2, 0.08, 0.04], [0, 0, sd * 0.16]), 0.93);  // side flaps
    k.add('stone', xf(rbox(0.1, 0.4, 0.06, 0.03, 1), [sd * 0.17, -0.16, 0.2], [0.15, 0, sd * 0.05]), 0.93); // lappets
    for (let j = 0; j < 4; j++) k.add('gold', xf(rbox(0.13, 0.024, 0.235, 0.01, 1), [sd * (0.205 + 0.012 * j), 0.24 - j * 0.11, 0.04], [0, 0, sd * 0.16]));
    for (let j = 0; j < 3; j++) k.add('gold', xf(rbox(0.11, 0.022, 0.075, 0.008, 1), [sd * 0.17, -0.04 - j * 0.11, 0.2 + j * 0.016], [0.15, 0, sd * 0.05]));
  }
  k.add('gold', new THREE.TorusGeometry(0.205, 0.02, 6, n(24), Math.PI).rotateX(-0.18).translate(0, 0.3, 0.04));
  k.add('gold', ell([0, 0.41, 0.24], [0.04, 0.045, 0.025], [0.2, 0, 0], 8, 6));
}
/** the face of the sphinx (a lion face without its mane) */
function lionHeadFace(k) {
  const n = (x) => k.n(x);
  k.add('stone', ell([0, 0.25, 0.08], [0.18, 0.19, 0.19], 0, n(14), n(10)));
  for (const sd of [-1, 1]) {
    k.add('stone', ell([sd * 0.09, 0.15, 0.2], [0.1, 0.095, 0.1], 0, n(12), n(8)));
    k.add('stone', ell([sd * 0.08, 0.29, 0.272], [0.058, 0.02, 0.03], [0, 0, -sd * 0.25], n(10), n(6)), 0.96);
    k.eye([sd * 0.078, 0.245, 0.28], 0.032);
  }
  k.add('stone', ell([0, 0.13, 0.28], [0.092, 0.075, 0.095], 0, n(12), n(8)));
  k.add('stone', ell([0, 0.22, 0.28], [0.045, 0.07, 0.06], [-0.5, 0, 0], n(10), n(6)));
  k.add('stone', ell([0, 0.17, 0.36], [0.046, 0.032, 0.028], 0, n(10), n(6)), 0.82);
  k.add('stone', ell([0, 0.055, 0.24], [0.068, 0.042, 0.07], 0, n(10), n(6)), 0.9);
}
const HEADS = { lionGriffin: (k, o) => lionHead(k, { diadem: true, ...o }), griffin: griffinHead, sphinx: sphinxHead, chimera: (k, o) => lionHead(k, { mane: 1.18, ...o }) };
const KINDS = {
  lionGriffin: { wings: true, talons: false, tail: 'lion' },
  griffin: { wings: true, talons: true, tail: 'lion' },
  sphinx: { wings: true, talons: false, tail: 'lion' },
  chimera: { wings: false, talons: false, tail: 'serpent' },
};

/** a paw at c (toes forward); talons: gold claws */
function paw(k, c, talons, s = 1) {
  const n = (x) => k.n(x);
  k.add('stone', ell(c, [0.1 * s, 0.07 * s, 0.14 * s], 0, n(12), n(8)));
  for (const dx of [-0.065, 0, 0.065]) {
    const t = [c[0] + dx * s, c[1] - 0.018 * s, c[2] + 0.12 * s];
    k.add('stone', ell(t, [0.038 * s, 0.04 * s, 0.045 * s], 0, 8, 6), 0.95);
    if (talons) k.add('gold', new THREE.ConeGeometry(0.018 * s, 0.07 * s, 6).rotateX(Math.PI / 2 + 0.5).translate(t[0], t[1] - 0.01 * s, t[2] + 0.05 * s));
  }
}

// ------------------------------------------------------------------ statue and bust templates
/** a seated beast on a carved plinth (plinth top at y = 0, the plinth runs 1.2 m below its foot) */
function buildStatue(kind, { plinth = 0.85, q = 1 } = {}) {
  const K = KINDS[kind], k = new Kit(q), n = (x) => k.n(x);
  const W = 1.22, D = 1.82, zc = -0.12, Hp = plinth;
  // plinth: cap, gold fillet, die with a gold-framed panel and rosette, gold fillet, foot (sunk below the floor)
  k.add('stone', xf(rbox(W, 0.12, D, 0.03, 1), [0, -0.06, zc]), 0.9);
  k.add('gold', xf(rbox(W - 0.08, 0.045, D - 0.08, 0.012, 1), [0, -0.14, zc]));
  const dh = Hp - 0.4; k.add('stone', xf(rbox(W - 0.16, dh, D - 0.16, 0.03, 1), [0, -0.16 - dh / 2, zc]), 0.82);
  const pf = zc + (D - 0.16) / 2, py = -0.16 - dh / 2, pw = W - 0.42, ph = Math.max(0.12, dh - 0.16);
  for (const sy of [-1, 1]) k.add('gold', xf(rbox(pw + 0.05, 0.028, 0.02, 0.008, 1), [0, py + sy * ph / 2, pf + 0.008]));
  for (const sx of [-1, 1]) k.add('gold', xf(rbox(0.028, ph, 0.02, 0.008, 1), [sx * pw / 2, py, pf + 0.008]));
  k.add('gold', new THREE.CylinderGeometry(0.06, 0.06, 0.03, n(16)).rotateX(Math.PI / 2).translate(0, py, pf + 0.012));
  k.add('gold', xf(rbox(W - 0.08, 0.045, D - 0.08, 0.012, 1), [0, -Hp + 0.215, zc]));
  k.add('stone', xf(rbox(W + 0.08, 1.4, D + 0.08, 0.03, 1), [0, -Hp + 0.19 - 0.7, zc]), 0.86);
  // the body (breathes: chest most, haunches a little; scaled about the belly)
  k.set({ part: P_BODY, piv: [0, 0.55, -0.12] });
  k.add('stone', ell([0, 0.36, -0.3], [0.36, 0.36, 0.42], 0, n(18), n(12)), 1, 0.3);
  for (const sd of [-1, 1]) {
    k.add('stone', ell([sd * 0.25, 0.33, -0.12], [0.15, 0.3, 0.4], [0.35, 0, 0], n(14), n(10)), 1, 0.2);
    k.add('stone', ell([sd * 0.27, 0.07, 0.17], [0.1, 0.075, 0.24], 0, n(12), n(8)), 1, 0);
  }
  k.add('stone', ell([0, 0.62, -0.08], [0.3, 0.34, 0.34], 0, n(16), n(12)), 1, 0.6);
  k.add('stone', ell([0, 0.95, 0.02], [0.29, 0.46, 0.3], [0.22, 0, 0], n(18), n(12)), 1, 1);
  k.add('stone', ell([0, 1.0, 0.18], [0.24, 0.3, 0.2], 0, n(16), n(12)), 1, 1);
  for (const sd of [-1, 1]) k.add('stone', ell([sd * 0.11, 1.03, 0.25], [0.13, 0.19, 0.11], [0.1, 0, -sd * 0.15], n(12), n(10)), 1, 1);
  for (const sd of [-1, 1]) k.add('stone', ell([sd * 0.17, 1.0, 0.1], [0.13, 0.22, 0.16], 0, n(12), n(10)), 1, 0.8);
  k.add('stone', limb([[0, 1.2, 0.06], [0, 1.42, 0.14], [0, 1.6, 0.18]], 0.19, 0.16, n(8), n(14)), 1, 0.5);
  // collar: a gold torc with a gem medallion on the chest
  k.add('gold', new THREE.TorusGeometry(0.205, 0.03, 8, n(28)).rotateX(Math.PI / 2 - 0.45).translate(0, 1.33, 0.11), 1, 0.6);
  k.add('gold', new THREE.CylinderGeometry(0.07, 0.07, 0.03, n(16)).rotateX(Math.PI / 2 - 0.25).translate(0, 1.2, 0.33), 1, 1);
  k.add('gem', xf(new THREE.IcosahedronGeometry(0.04, 0), [0, 1.2, 0.352], [0.2, 0, 0], [1, 1, 0.55]), 1, 1);
  // front legs and paws (static: they hold the pose)
  k.set({ part: P_STATIC });
  for (const sd of [-1, 1]) {
    k.add('stone', limb([[sd * 0.18, 0.95, 0.16], [sd * 0.19, 0.55, 0.26], [sd * 0.18, 0.14, 0.33]], 0.1, 0.072, n(10), n(10)));
    k.add('stone', ell([sd * 0.19, 0.6, 0.25], [0.1, 0.16, 0.1], 0, n(10), n(8)));
    paw(k, [sd * 0.18, 0.07, 0.42], K.talons);
  }
  // tail
  if (K.tail === 'lion') {
    const pts = [[0, 0.2, -0.68], [0.22, 0.08, -0.8], [0.43, 0.07, -0.58], [0.47, 0.08, -0.25], [0.43, 0.1, 0.0]];
    k.set({ part: P_TAIL, piv: pts[2] });
    const seg = n(14);
    k.add('stone', limb(pts, 0.055, 0.036, seg, 8), 1, (i, g) => { const ring = Math.floor(i / 9); return 0.55 * clamp((ring / seg - 0.5) / 0.5, 0, 1) ** 1.5; });
    k.add('gold', xf(lathe([[0.001, 0], [0.05, 0.04], [0.055, 0.1], [0.03, 0.16], [0.001, 0.2]], 10), [0.42, 0.1, 0.02], [Math.PI / 2, 0, 0.15]), 1, 0.55);
  } else { // the chimera's serpent tail rises over its back and looks forward
    const pts = [[0, 0.3, -0.66], [0.02, 0.55, -0.94], [0.08, 0.95, -0.98], [0.13, 1.25, -0.82], [0.14, 1.38, -0.62]];
    k.set({ part: P_TAIL, piv: pts[0] });
    const seg = n(16), w = (i) => (Math.floor(i / 11) / seg) ** 1.6;
    k.add('stone', limb(pts, 0.075, 0.05, seg, 10), 1, w);
    for (let j = 1; j < 5; j++) { const t = j / 5, c = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))).getPoint(t); k.add('gold', new THREE.TorusGeometry(0.072 - 0.012 * t, 0.012, 5, 16).rotateX(Math.PI / 2 - 0.9 * t).translate(c.x, c.y, c.z), 1, t ** 1.6); }
    const hc = [0.14, 1.4, -0.56];
    k.add('stone', ell(hc, [0.07, 0.06, 0.11], [-0.15, 0, 0], 12, 8), 1, 1);
    k.add('stone', ell([hc[0], hc[1] - 0.015, hc[2] + 0.08], [0.05, 0.035, 0.06], 0, 10, 6), 1, 1);
    k.add('gold', ell([hc[0], hc[1] + 0.05, hc[2] - 0.01], [0.025, 0.03, 0.06], 0, 8, 6), 1, 1);
    for (const sd of [-1, 1]) k.add('gem', xf(new THREE.IcosahedronGeometry(0.016, 0), [hc[0] + sd * 0.045, hc[1] + 0.02, hc[2] + 0.06]), 1, 1);
  }
  // wings (folded up behind the shoulders, the tips curling forward over the head)
  if (K.wings) {
    for (const sd of [-1, 1]) {
      const root = [sd * 0.2, 1.08, -0.16];
      k.set({ M: mat4(root, [0, -sd * 0.5, -sd * 0.2], kind === 'griffin' ? 1.1 : 1), part: sd < 0 ? P_WING_L : P_WING_R, piv: root });
      wing(k, sd);
    }
  }
  // the head (turns toward the player)
  const piv = [0, 1.55, 0.16];
  k.set({ M: mat4(piv, [0, 0, 0], 1.12), part: P_HEAD, piv });
  HEADS[kind](k);
  k.set({});
  k.occlude(k.stone); k.occlude(k.gold, 0.35);
  const stone = mergeT(k.stone), gold = mergeT(k.gold), gem = mergeT(k.gem);
  shade(stone, { floor: -Hp }); shade(gold, { floor: -Hp });
  return { stone, gold, gem, eyes: k.eyes.slice(0, 2), head: new THREE.Vector3(...piv), sphere: stone.boundingSphere.clone(), yawMax: 0.61, eyeSize: 0.2 };
}

/** a wall bust: medallion and corbel, the beast's chest, paws and head coming out of the wall, wings carved
 *  flat on the wall either side (origin at the medallion centre on the wall face) */
function buildBust(kind, { q = 1 } = {}) {
  const K = KINDS[kind], k = new Kit(q), n = (x) => k.n(x);
  k.add('stone', new THREE.CylinderGeometry(0.6, 0.62, 0.14, n(36), 1).rotateX(Math.PI / 2).translate(0, 0.06, 0.07), 0.9);
  k.add('gold', new THREE.TorusGeometry(0.6, 0.028, 6, n(44)).translate(0, 0.06, 0.14));
  k.add('stone', xf(rbox(0.98, 0.14, 0.52, 0.03, 1), [0, -0.56, 0.26]));
  k.add('gold', xf(rbox(1.0, 0.035, 0.54, 0.01, 1), [0, -0.475, 0.27]));
  k.add('stone', xf(lathe([[0.001, 0], [0.12, 0.02], [0.2, 0.18], [0.24, 0.3], [0.001, 0.3]], n(12)), [0, -0.93, 0.15], [0, 0, 0], [1.3, 1, 0.9]), 0.92);
  k.set({ part: P_BODY, piv: [0, -0.3, 0.15] });
  k.add('stone', ell([0, -0.26, 0.2], [0.28, 0.27, 0.22], 0, n(16), n(12)), 1, 1);
  k.add('stone', limb([[0, -0.12, 0.16], [0, 0.0, 0.24]], 0.17, 0.155, n(4), n(14)), 1, 0.5);
  k.add('gold', new THREE.TorusGeometry(0.18, 0.026, 8, n(26)).rotateX(Math.PI / 2 - 0.55).translate(0, -0.1, 0.22), 1, 0.6);
  k.set({ part: P_STATIC });
  for (const sd of [-1, 1]) { k.add('stone', limb([[sd * 0.17, -0.22, 0.24], [sd * 0.17, -0.42, 0.33]], 0.085, 0.07, n(4), n(10))); paw(k, [sd * 0.17, -0.44, 0.38], K.talons, 0.85); }
  if (K.wings) { // relief wings spread on the wall (left: a rotation in the wall plane; right: its mirror)
    for (const sd of [-1, 1]) {
      const M = new THREE.Matrix4().compose(new THREE.Vector3(-0.36, -0.12, 0.07), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), 0.92), new THREE.Vector3(0.62, 0.62, 0.62));
      if (sd > 0) M.premultiply(new THREE.Matrix4().makeScale(-1, 1, 1));
      // wing frame -> wall plane: (u, v) of the outline stay in x-y, its thickness points out of the wall
      const W2 = new THREE.Matrix4().set(0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 0, 1); // z -> x, x -> -z (wing frame to wall frame)
      k.set({ M: M.clone().multiply(W2), part: sd < 0 ? P_WING_L : P_WING_R, piv: [sd * 0.36, -0.12, 0.07], w: 1 });
      wing(k, -1);
    }
  }
  const piv = [0, -0.02, 0.22];
  k.set({ M: mat4(piv, [0, 0, 0], 0.92), part: P_HEAD, piv });
  HEADS[kind](k, { bust: true });
  k.set({});
  k.occlude(k.stone); k.occlude(k.gold, 0.35);
  const stone = mergeT(k.stone), gold = mergeT(k.gold), gem = mergeT(k.gem);
  shade(stone, { wall: true }); shade(gold, { wall: true });
  return { stone, gold, gem, eyes: k.eyes.slice(0, 2), head: new THREE.Vector3(...piv), sphere: stone.boundingSphere.clone(), yawMax: 0.35, eyeSize: 0.17 };
}

const TEMPLATES = new Map();
function template(type, kind, opts) {
  const key = `${type}|${kind}|${JSON.stringify(opts)}`;
  if (!TEMPLATES.has(key)) TEMPLATES.set(key, type === 'bust' ? buildBust(kind, opts) : buildStatue(kind, opts));
  return TEMPLATES.get(key);
}

// ------------------------------------------------------------------ an area's guardians
const _fr = new THREE.Frustum(), _pm = new THREE.Matrix4(), _cl = new THREE.Vector3(), _hp = new THREE.Vector3(), _R = new THREE.Matrix4(), _Rx = new THREE.Matrix4(), _id = new THREE.Quaternion(), _sc = new THREE.Vector3(), _ep = new THREE.Vector3();

/**
 * The guardians of one area.
 * @param {object} ctx chamber context (route, mats)
 * @param {object} o
 *   area     1..8 (gem colour and default beast)
 *   kind     beast kind (default AREA_KIND[area])
 *   statues  [{ s, x, y, yaw, scale }]: plinth foot at height y above the route floor; yaw 0 faces back along
 *            the path (toward the arriving player), -PI/2 on the right side faces across the path
 *   busts    [{ s, sx, W, y, out, scale }]: on the wall face at x = sx * (W - out), centre at height y
 *   plinth   plinth height (m); q, qb: statue / bust detail (segment multipliers)
 *   gate     the area's Gate: its eyes wake (brighter, pulsing) while the gate waits for an answer
 * @returns {{ group, update(t, dt), setAwake(k), dispose() }}
 */
export function guardians(ctx, { area, kind = AREA_KIND[area], statues = [], busts = [], plinth = 0.85, q = 1, qb = 0.6, gate = null }) {
  const { route } = ctx, M = mats(ctx.mats), color = GEMS[(area - 1 + 8) % 8], gemM = gemMat(color);
  const group = new THREE.Group(); group.name = 'guardians';
  const sets = [];
  const build = (tpl, specs, toMatrix, shadow = true) => {
    if (!specs.length) return;
    const N = specs.length, set = { tpl, meshes: [], anim: null, items: [] };
    const ia = new Float32Array(N * 4);
    for (const [key, mat] of [['stone', M.stone], ['gold', M.gold], ['gem', gemM]]) {
      if (!tpl[key]) continue;
      const g = tpl[key].clone();
      const at = new THREE.InstancedBufferAttribute(ia, 4); at.setUsage(THREE.DynamicDrawUsage); g.setAttribute('iAnim', at);
      const mesh = new THREE.InstancedMesh(g, mat, N);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false; mesh.castShadow = shadow && key !== 'gem'; mesh.receiveShadow = true; mesh.name = 'guardian-' + key;
      if (key !== 'gem') mesh.customDepthMaterial = M.depth;
      group.add(mesh); set.meshes.push({ mesh, at });
    }
    set.anim = ia;
    specs.forEach((sp, i) => {
      const m = toMatrix(sp), sc = sp.scale || 1;
      const c = tpl.sphere.center.clone().applyMatrix4(m);
      set.items.push({ m, inv: m.clone().invert(), c, r: tpl.sphere.radius * sc + 1.5, sc, ph: ((i * 0.618 + area * 0.37) % 1), yaw: 0, pitch: 0 });
    });
    sets.push(set);
  };
  const plinthOpts = { plinth, q };
  build(template('statue', kind, plinthOpts), statues, (sp) => route.matrix(sp.s, sp.x, sp.y ?? 0, sp.yaw ?? 0, new THREE.Matrix4()).multiply(new THREE.Matrix4().makeTranslation(0, plinth * (sp.scale || 1), 0)).multiply(new THREE.Matrix4().makeScale(sp.scale || 1, sp.scale || 1, sp.scale || 1)));
  build(template('bust', kind, { q: qb }), busts, (sp) => route.matrix(sp.s, sp.sx * (sp.W - (sp.out || 0)), sp.y ?? 3, sp.sx > 0 ? -Math.PI / 2 : Math.PI / 2, new THREE.Matrix4()).multiply(new THREE.Matrix4().makeScale(sp.scale || 1, sp.scale || 1, sp.scale || 1)), false);   // wall busts: no shadow pass (they sit on the wall; saves triangles)
  // the glowing eyes: one instanced billboard for every eye of the area
  const nEyes = sets.reduce((a, s) => a + s.items.length * s.tpl.eyes.length, 0);
  let glow = null, glowA = null;
  if (nEyes) {
    const g = new THREE.PlaneGeometry(1, 1);
    glowA = new THREE.InstancedBufferAttribute(new Float32Array(nEyes), 1); glowA.setUsage(THREE.DynamicDrawUsage); g.setAttribute('iGlow', glowA);
    glow = new THREE.InstancedMesh(g, glowMat(color), nEyes);
    glow.instanceMatrix.setUsage(THREE.DynamicDrawUsage); glow.frustumCulled = false; glow.renderOrder = 3; glow.name = 'guardian-glow';
    group.add(glow);
  }
  let cam = null, awake = 0, awakeSet = 0, warm = false;
  function update(t, dt) {
    if (!cam) { let o = group; while (o.parent) o = o.parent; cam = o.userData && o.userData.camera; if (!cam) return; }
    _pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); _fr.setFromProjectionMatrix(_pm);
    const asking = !!(gate && gate.phase === 'closed' && (gate.inviting || gate.talking));
    awake = damp(awake, Math.max(awakeSet, asking ? 1 : 0), 2.5, Math.min(dt, 0.1));
    const pulseK = REDUCED ? 0 : 0.1 + awake * 0.28, rate = 1.5 + awake * 1.3;
    gemM.emissiveIntensity = 0.75 + awake * 0.6 + pulseK * Math.sin(t * rate) * 0.6;
    const k = Math.min(dt, 0.1);
    let ge = 0;
    for (const set of sets) {
      const { tpl } = set; let j = 0;
      for (const it of set.items) {
        if (!_fr.intersectsSphere({ center: it.c, radius: it.r })) continue;
        // head toward the player (camera), clamped; back to rest when the player is behind it
        let yaw = 0, pitch = 0;
        if (!REDUCED) {
          _cl.setFromMatrixPosition(cam.matrixWorld).applyMatrix4(it.inv).sub(tpl.head);
          const h = Math.hypot(_cl.x, _cl.z);
          if (_cl.z > -0.35 * h && h > 0.5) { yaw = clamp(Math.atan2(_cl.x, _cl.z), -tpl.yawMax, tpl.yawMax); pitch = clamp(Math.atan2(-_cl.y, h) * 0.55, -0.12, 0.26); }
          yaw += Math.sin(t * 0.37 + it.ph * 9) * 0.05; pitch += Math.sin(t * 0.83 + it.ph * 5) * 0.03;
        }
        if (!warm) { it.yaw = yaw; it.pitch = pitch; } else { it.yaw = damp(it.yaw, yaw, 2.2, k); it.pitch = damp(it.pitch, pitch, 2.2, k); }
        set.anim[j * 4] = it.yaw; set.anim[j * 4 + 1] = it.pitch; set.anim[j * 4 + 2] = it.ph; set.anim[j * 4 + 3] = REDUCED ? 0 : 1;
        for (const { mesh } of set.meshes) mesh.setMatrixAt(j, it.m);
        // its eyes: the same head pose as the shader, on the CPU (two points)
        if (glow) {
          const br = REDUCED ? 0 : 0.5 + 0.5 * Math.sin((t + it.ph * 37) * 1.35);
          _R.makeRotationY(it.yaw).multiply(_Rx.makeRotationX(it.pitch));
          const pul = 1 + pulseK * Math.sin(t * rate + it.ph * 6);
          for (const e of tpl.eyes) {
            _ep.copy(e).sub(tpl.head).applyMatrix4(_R).add(tpl.head); _ep.y += 0.016 * br; _ep.z += 0.008 * br;
            _ep.applyMatrix4(it.m);
            const sz = tpl.eyeSize * it.sc * (1 + awake * 0.25) * (0.92 + 0.08 * pul);
            glow.setMatrixAt(ge, _m.compose(_ep, _id, _sc.set(sz, sz, sz)));
            glowA.array[ge] = (0.55 + awake * 0.5) * pul; ge++;
          }
        }
        j++;
      }
      for (const { mesh, at } of set.meshes) { mesh.count = j; mesh.visible = j > 0; if (j) { mesh.instanceMatrix.needsUpdate = true; at.needsUpdate = true; } }
    }
    if (glow) { glow.count = ge; glow.visible = ge > 0; if (ge) { glow.instanceMatrix.needsUpdate = true; glowA.needsUpdate = true; } }
    warm = true;
  }
  return {
    group, update,
    /** 0..1: how awake the guardians are (brighter eyes, a stronger pulse); the gate's question wakes them too */
    setAwake(v) { awakeSet = clamp(v, 0, 1); },
    get count() { return { statues: statues.length, busts: busts.length, tris: sets.reduce((a, s) => a + s.items.length * ['stone', 'gold', 'gem'].reduce((b, kk) => b + (s.tpl[kk] ? s.tpl[kk].index.count / 3 : 0), 0), 0) }; },
    dispose() { group.traverse((o) => { if (o.isInstancedMesh) { o.geometry.dispose(); o.dispose(); } }); },
  };
}
void P_WING_L; void P_WING_R;

/** hang an area's guardians on its record (the game may call area.guardians.setAwake) */
export function attachGuardians(record, gd) { record.guardians = gd; return record; }
/** the finish() extras of an area with its guardians' group and update added */
export function withGuardians(extra, gd) { return { ...extra, objects: [...(extra.objects || []), gd.group], updates: [...(extra.updates || []), gd.update] }; }
/** two statues facing each other across the path at s, x metres either side of the centre */
export const statuePair = (s, x, o = {}) => [-1, 1].map((sx) => ({ s, x: sx * x, yaw: -sx * Math.PI / 2, ...o }));
/** two wall busts facing each other across the path at s, on wall faces at +-W */
export const bustPair = (s, W, o = {}) => [-1, 1].map((sx) => ({ s, sx, W, ...o }));
