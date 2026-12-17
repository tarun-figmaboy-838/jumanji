// =====================================================================
// VALLEY - the lost temple valley around the entry (area 0), built once from buildEntry (chambers.js):
//  - the jungle in layers: a thick under-storey (ferns, elephant ears, shrubs, tree ferns, grass), a middle
//    storey, more canopy with hanging lianas, and rocks among the roots;
//  - far forested hills closing every horizon: a coarse terrain shell under a carpet of canopy crowns, with
//    emergent trees and palms on the rim;
//  - ruined temples rising out of the canopy: stepped pyramids, Khmer-style tower shrines, a walled complex
//    and the great temple-mountain far to the north, in the main temple's tan stone, overgrown;
//  - waterfalls: two from the ridge cliffs either side of the great fall, two from the cliffs under hill
//    temples, two tall ones on the far hills; each with a pool (edge foam), churning foam and mist.
// Cost: everything far is merged into one vertex-coloured mesh (+ one swaying foliage mesh) or instanced in
// a few sectors (frustum culled), casts no shadow; all the new water is five draws (pools, streams, falls,
// foam, mist), animated on the GPU by the shared clock. Coarse-pointer phones get ~60 % of the plants.
// =====================================================================
import * as THREE from '../vendor/three/three.module.min.js';
import { Builder, xf, contactAO, merge, tube, foliageBlob, swayByHeight, swayConst, lathe } from './geo.js';
import { Forest, scatter } from './flora.js';
import * as K from './kit.js';
import { bankProfile } from './terrain.js';
import { waterSurfaceMaterial, fallMaterial, waterfallGeo, MistField, splashGeo, splashMaterial, slideMaterial, slideGeo } from './water.js';
import { rng, fbm2, noise3, smooth, clamp, lerp, TAU } from '../core/util.js';

const LITE = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 900;
const DENS = LITE ? 0.6 : 1;
const nn = (k) => Math.round(k * DENS);

/** outdoor water mirrors the evening sky (the ridge light preset): a warm horizon under a blue zenith */
export const SKY_WATER = { wall: 0xf0b78e, roof: 0x5b7cb2, sunDir: [-0.35, 0.22, -0.9] };

const Y = new THREE.Vector3(0, 1, 0), ONE = new THREE.Vector3(1, 1, 1);
const col = (h) => new THREE.Color(h);
const STONE = col(0xd2c19e), DOOR = col(0x2a241c), MOSS = col(0x6a7c40), LEAF = col(0x3d6a2b), ROCK = col(0x8a7c68), WET = col(0x4e4a42);
const FLOOR = col(0x203d1c), FLOOR2 = col(0x3b5f29);

const box = (w, h, d, p = [0, 0, 0]) => xf(new THREE.BoxGeometry(w, h, d), p);
const place = (x, y, z, yaw = 0) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(Y, yaw), ONE);
/** yaw that turns local -z (a temple's front) toward the point (tx, tz) */
const face = (x, z, tx, tz) => Math.atan2(-(tx - x), -(tz - z));

/** tan temple stone in vertex colours: darker low down and under ledges, moss creeping over the tops */
function tint(g, { base = STONE, y0 = -99, moss = 0.5, seed = 0, dark = 0.55 } = {}) {
  const p = g.attributes.position, nm = g.attributes.normal, out = new Float32Array(p.count * 3), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), ny = nm.getY(i);
    const nz = noise3(x * 0.23 + seed, y * 0.23, z * 0.23) * 0.5 + 0.5;
    c.copy(base).multiplyScalar(0.84 + nz * 0.24);
    c.multiplyScalar(dark + (1 - dark) * clamp((y - y0) / 2.5, 0, 1));
    if (ny < -0.5) c.multiplyScalar(0.6);
    c.lerp(MOSS, clamp((ny - 0.3) * 1.6, 0, 1) * clamp(nz * 1.7 - 0.3, 0, 1) * moss);
    out[i * 3] = c.r; out[i * 3 + 1] = c.g; out[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(out, 3));
  return g;
}

/** a foliage clump (swaying a little) */
const clump = (r, p, s, seed) => swayConst(xf(foliageBlob(s, 1, (a, b, c) => noise3(a + seed * 1.7, b, c - seed), 0x93b54e, 0x21451c, 0.62), p), 0.08);

// ------------------------------------------------------------------ temples (local: base centre at the origin, front toward -z)
/** a stepped pyramid: tiers with overhanging cornices, a steep stair up the front, a shrine with a roof comb */
function pyramid(r, { base = 40, tiers = 6, tierH = 5.5, step = 3, shrine = true, ruin = 0.3, moss = 0.55, green = 1 } = {}) {
  const P = { stone: [], leaf: [] }, S = (g, o = {}) => P.stone.push(tint(g, { moss, seed: r.range(0, 99), ...o }));
  let w = base, y = 0;
  const sw = Math.max(3, base * 0.17);
  for (let i = 0; i < tiers; i++) {
    S(box(w, tierH, w, [0, y + tierH / 2, 0]), { y0: y - (i ? 0 : 1) });
    for (let k = 0; k < 4; k++) if (r() > ruin * 0.4) S(box(w + 0.9, 0.55, 1.0, [0, y + tierH - 0.25, -w / 2]).rotateY(k * Math.PI / 2), { y0: y + tierH - 2 });
    // the terrace on top of this tier: clumps of jungle along its edge (never on the stair)
    const wn = w - step * 2, ny = y + tierH;
    if (i < tiers - 1) for (let k = 0; k < Math.round((2 + w / 7) * green); k++) {
      const side = r.int(0, 3), t = r.range(-0.48, 0.48) * w;
      if (side === 0 && Math.abs(t) < sw * 0.8) continue;
      const g = clump(r, [t, ny + 0.2, -(wn / 2 + step * 0.45)], r.range(1.0, 2.0) * Math.min(1.4, step / 2.6), k + i * 7);
      g.rotateY(side * Math.PI / 2); P.leaf.push(g);
    }
    // hanging vines down the faces
    for (let k = 0; k < Math.round(2 * green); k++) {
      const side = r.int(0, 3), t = r.range(-0.45, 0.45) * w, L = r.range(0.5, 1.1) * tierH;
      if (side === 0 && Math.abs(t) < sw * 0.7) continue;
      P.stone.push(tint(box(r.range(0.4, 0.9), L, 0.18, [t, ny - L / 2, -w / 2 - 0.1]).rotateY(side * Math.PI / 2), { base: LEAF, moss: 0, dark: 0.8 }));
    }
    y += tierH; w -= step * 2;
  }
  const H = y, wTop = w + step * 2, run = (base - wTop) / 2, N = tiers * 3;
  // the front stair with its two balustrades
  for (let k = 0; k < N; k++) { const hk = (k + 1) / N * H; S(box(sw, hk, run / N + 0.06, [0, hk / 2, -base / 2 + (k + 0.5) * run / N]), { y0: 0, moss: moss * 0.6 }); }
  const L = Math.hypot(run, H), th = Math.atan2(H, run);
  for (const sx of [-1, 1]) P.stone.push(tint(xf(new THREE.BoxGeometry(0.9, 1.1, L), [sx * (sw / 2 + 0.45), H / 2 + 0.45, -base / 2 + run / 2], [-th, 0, 0]), { moss: moss * 0.8, seed: sx }));
  if (shrine) {
    const ws = wTop * 0.62, hs = tierH * 1.35;
    S(box(ws, hs, ws * 0.8, [0, H + hs / 2, 0]), { y0: H });
    S(box(ws * 0.28, hs * 0.55, 0.3, [0, H + hs * 0.275, -ws * 0.4 - 0.05]), { base: DOOR, moss: 0 });
    let rw = ws * 1.08, ry = H + hs;
    for (let k = 0; k < 3; k++) { const rh = hs * 0.22; S(box(rw, rh, rw * 0.8, [0, ry + rh / 2, 0]), { y0: ry }); ry += rh; rw *= 0.78; }
    S(box(ws * 0.66, hs * 0.75, 0.6, [0, ry + hs * 0.37, ws * 0.1]), { y0: ry, moss: 0.3 });
    // a tree took the shrine's back corner
    P.leaf.push(clump(r, [ws * 0.45, ry + 0.4, ws * 0.4], r.range(2.2, 3.0) * Math.min(1.3, base / 30), 91));
  }
  // tumbled blocks round the foot
  for (let k = 0; k < Math.round(base / 5); k++) {
    const a = r.range(0, TAU), d = base * r.range(0.52, 0.7), s = r.range(1.0, 2.2);
    S(xf(new THREE.BoxGeometry(s * 1.5, s, s), [Math.cos(a) * d, s * 0.25, Math.sin(a) * d], [r.range(-0.4, 0.4), r.range(0, 3), r.range(-0.4, 0.4)]), { moss: 0.7 });
  }
  return P;
}

/** a Khmer-style tower shrine: a stepped base, a redented body with a porch, a tiered corncob spire */
function prang(r, { h = 24, w = 7, base = true, porch = true, moss = 0.5, green = 1 } = {}) {
  const P = { stone: [], leaf: [] }, S = (g, o = {}) => P.stone.push(tint(g, { moss, seed: r.range(0, 99), ...o }));
  let y = 0;
  if (base) for (let i = 0; i < 3; i++) { const bw = w * (2.1 - i * 0.3); S(box(bw, 1.2, bw, [0, y + 0.6, 0]), { y0: y - (i ? 0 : 1) }); y += 1.2; }
  const hb = h * 0.34;
  S(box(w, hb, w * 0.7, [0, y + hb / 2, 0]), { y0: y }); S(box(w * 0.7, hb, w, [0, y + hb / 2, 0]), { y0: y }); S(box(w * 0.86, hb, w * 0.86, [0, y + hb / 2, 0]), { y0: y });
  S(box(w * 1.1, 0.6, w * 1.1, [0, y + hb, 0]), { y0: y + hb - 1.5 });
  if (porch) {
    S(box(w * 0.46, hb * 0.72, w * 0.5, [0, y + hb * 0.36, -w * 0.55]), { y0: y });
    S(box(w * 0.2, hb * 0.42, 0.2, [0, y + hb * 0.21, -w * 0.81]), { base: DOOR, moss: 0 });
    S(box(w * 0.58, 0.5, w * 0.62, [0, y + hb * 0.72 + 0.25, -w * 0.55]), { y0: y + hb * 0.5 });
  }
  if (base) for (let k = 0; k < Math.round(4 * green); k++) { const a = r.range(0, TAU), d = w * r.range(0.75, 1.0); P.leaf.push(clump(r, [Math.cos(a) * d, y + r.range(-1, 0.3), Math.sin(a) * d], r.range(1.0, 1.8) * w / 7, k + 31)); }
  y += hb;
  const Kt = 5, hs = Math.max(4, h * 0.92 - y);
  for (let k = 0; k < Kt; k++) {
    const th = hs / Kt * (1.1 - k * 0.05), r0 = w * 0.52 * Math.pow(1 - k / (Kt + 0.6), 0.85);
    S(xf(lathe([[r0, 0], [r0, th * 0.55], [r0 * 1.08, th * 0.62], [r0, th * 0.76], [r0 * 0.86, th]], 8).rotateY(Math.PI / 8), [0, y, 0]), { y0: y - 1.6, moss: moss * 0.7 });
    if (k === 1 && green > 0.5) P.leaf.push(clump(r, [r0 * 0.7, y + th, r0 * 0.4], r.range(0.9, 1.4) * w / 7, 55));
    y += th;
  }
  S(xf(lathe([[w * 0.2, 0], [w * 0.13, h * 0.03], [w * 0.05, h * 0.07], [0.02, h * 0.09]], 8), [0, y, 0]), { moss: 0 });
  return P;
}

/** append part Q (moved to p, turned by yaw) to P */
function add(P, Q, p = [0, 0, 0], yaw = 0) {
  const m = place(p[0], p[1], p[2], yaw);
  Q.stone.forEach((g) => P.stone.push(g.applyMatrix4(m))); Q.leaf.forEach((g) => P.leaf.push(g.applyMatrix4(m)));
  return P;
}

/** a walled temple complex: a two-step terrace with a great central tower and four corner towers, an
 *  enclosure wall broken in places, gate towers in the middle of each side */
function complex(r, { size = 48, h = 30 } = {}) {
  const P = { stone: [], leaf: [] }, S = (g, o = {}) => P.stone.push(tint(g, { moss: 0.55, seed: r.range(0, 99), ...o }));
  S(box(size * 0.62, 2.6, size * 0.62, [0, 1.3, 0]), { y0: -1 }); S(box(size * 0.48, 2.0, size * 0.48, [0, 3.6, 0]), { y0: 2.6 });
  add(P, prang(r, { h, w: 9, base: false }), [0, 4.6, 0]);
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) add(P, prang(r, { h: h * 0.55, w: 5, base: false, porch: false, green: 0.6 }), [sx * size * 0.2, 4.6, sz * size * 0.2]);
  for (let k = 0; k < 4; k++) {
    for (const sx of [-1, 1]) {
      const len = size * 0.4, hw = r() < 0.3 ? r.range(1.6, 2.6) : 4.2;
      P.stone.push(tint(box(len, hw, 1.4, [sx * (size * 0.08 + len / 2), hw / 2, -size / 2]), { moss: 0.6, y0: -1 }).rotateY(k * Math.PI / 2));
      P.leaf.push(clump(r, [sx * (size * 0.08 + r.range(0.2, 0.9) * len), hw + 0.2, -size / 2], r.range(1.2, 2.0), k * 3 + sx).rotateY(k * Math.PI / 2));
    }
    // a gate tower in the middle of each side, on the wall line
    const a = k * Math.PI / 2;
    add(P, prang(r, { h: h * 0.36, w: 4.6, base: false, green: 0.5 }), [-Math.sin(a) * size / 2, 0, -Math.cos(a) * size / 2], a);
  }
  return P;
}

// ------------------------------------------------------------------ rock cliffs
/** a cliff block: x in [-w/2, w/2], y in [-h, 0] (top at the lip), z in [0, d] (the face at z = 0 looks
 *  toward -z). Faces are displaced into crags; a recess is cut where the fall drops (|x| < fallW). */
function mesaGeo(w, h, d, r, { fallW = 0, amp = 1.0 } = {}) {
  const g = new THREE.BoxGeometry(w, h, d, Math.ceil(w / 2.2), Math.ceil(h / 2.2), Math.ceil(d / 2.2));
  g.translate(0, -h / 2, d / 2);
  const p = g.attributes.position, nm = g.attributes.normal, sd = r.range(0, 50);
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const nx = nm.getX(i), ny = nm.getY(i), nz = nm.getZ(i), down = -y / h;
    const n1 = noise3(x * 0.22 + sd, y * 0.22, z * 0.22) + noise3(x * 0.6, y * 0.6 + sd, z * 0.6) * 0.35;
    let a = amp * (ny > 0.5 ? 0.25 : 1);
    if (nz < -0.5 && Math.abs(x) < fallW) { a *= 0.15; z += 0.55 * (1 - Math.abs(x) / fallW); }
    x += nx * n1 * a; y += ny * n1 * a * 0.6; z += nz * n1 * a;
    // splay out toward the foot
    x *= 1 + down * 0.1; if (nz > 0.5) z += down * d * 0.08;
    p.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  return g;
}
/** rock colours with strata bands, wet and dark under the fall, moss and grass on top */
function rockTint(g, { fallW = 0, top = 0, base = ROCK } = {}) {
  const p = g.attributes.position, nm = g.attributes.normal, out = new Float32Array(p.count * 3), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), ny = nm.getY(i);
    const n = noise3(x * 0.3, y * 0.3, z * 0.3) * 0.5 + 0.5;
    c.copy(base).multiplyScalar(0.78 + 0.22 * Math.sin(y * 1.3 + n * 3) * 0.5 + n * 0.25);
    if (fallW && Math.abs(x) < fallW * 1.4 && z < 1.5) c.lerp(WET, 0.55 * (1 - Math.abs(x) / (fallW * 1.4)));
    c.lerp(MOSS, clamp((ny - 0.25) * 1.8, 0, 1) * (0.55 + n * 0.45));
    if (ny > 0.8 && y > top - 0.6) c.lerp(LEAF, 0.5);
    out[i * 3] = c.r; out[i * 3 + 1] = c.g; out[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(out, 3));
  return g;
}

/** a disc of water (local y = 0) with aEdge = distance to the rim (for the edge foam) and a wobbly outline */
function poolGeo(R, seed = 1, seg = 28) {
  const pos = [0, 0, 0], uv = [0.5, 0.5], edge = [R, R], idx = [];
  for (let i = 0; i <= seg; i++) {
    const a = i / seg * TAU, rr = R * (1 + noise3(Math.cos(a) * 1.3 + seed, Math.sin(a) * 1.3, seed) * 0.18);
    pos.push(Math.cos(a) * rr, 0, Math.sin(a) * rr); uv.push(0.5 + Math.cos(a) * 0.5, 0.5 + Math.sin(a) * 0.5); edge.push(0, 0);
    if (i) idx.push(0, i + 1, i);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aEdge', new THREE.Float32BufferAttribute(edge, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

// ------------------------------------------------------------------ the build
/**
 * A: the entry area (chambers.js area()); height(s, x): its ground function (above route.y).
 * Adds plants to A.forest, ruins to A.b, and its own merged / instanced groups and water to A.group.
 */
export function buildValley(A, ctx, height) {
  const { route, mats } = ctx;
  const far = new Builder();
  const W = { pools: [], streams: [], falls: [], splash: [], mist: new MistField(), owned: [] };
  const pads = [], keepOut = [];

  // ---------- route lookup: the route's x and s at a world z (it runs north, z decreasing)
  const RZ = [], RX = [], RS = [];
  for (let s = route.start; s <= route.end; s += 2) { const f = route.frame(s, {}); RZ.push(f.pos.z); RX.push(f.pos.x); RS.push(s); }
  const atZ = (z) => {
    if (z >= RZ[0]) return [RX[0], RS[0] - (z - RZ[0])];
    const last = RZ.length - 1; if (z <= RZ[last]) return [RX[last], RS[last] + (RZ[last] - z)];
    let lo = 0, hi = last;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (RZ[m] > z) lo = m; else hi = m; }
    const t = (RZ[lo] - z) / (RZ[lo] - RZ[hi]); return [lerp(RX[lo], RX[hi], t), lerp(RS[lo], RS[hi], t)];
  };
  // the ground ribbons' outer edge (|x| = 46) that the far hills must meet: this area, the landing, the halls
  const c1 = bankProfile({ pathHalf: 6.6, left: 9, right: 10, width: 24, amp: 1.8, seed: 2 });
  const edgeH = (s, side) => (s < -96 ? 20 + fbm2(s * 0.05, side * 2.3, 3) * 1.2 : s <= 1 ? route.y(s) + height(s, side * 46) : s <= 26 ? route.y(s) + c1(s, side * 46) : route.y(s) + 7.2);
  /** far terrain before pads: { h, d (metres outside the ribbons; < 0 underneath them), s, ad } */
  const raw = (x, z) => {
    const [rx, s] = atZ(z), dx = x - rx, ad = Math.abs(dx), side = dx < 0 ? -1 : 1;
    if (s > 26 && ad < 46) return { h: route.y(s) - 3 + 7 * smooth((ad - 10) / 36), d: -1, s, ad, corridor: true };
    const d = s < -96 ? Math.max(ad - 46, -96 - s) : ad - 46;
    const e = edgeH(Math.max(s, -97), side);
    if (d < 0) return { h: e - 2.5, d, s, ad };
    const ridge = fbm2(x * 0.0065 + 3.1, z * 0.0065 - 1.7, 4), bumps = fbm2(x * 0.035, z * 0.035, 3);
    const h = e - 0.3 + 15 * smooth(d / 55) + 38 * smooth((d - 30) / 180) + ridge * 34 * smooth(d / 90) + bumps * 3.2 * smooth(d / 14);
    return { h, d, s, ad };
  };
  const farH = (x, z) => {
    const q = raw(x, z);
    for (const p of pads) { const d = Math.hypot(x - p.x, z - p.z); if (d < p.r + p.blend) q.h = lerp(q.h, p.y, 1 - smooth((d - p.r) / p.blend)); }
    return q;
  };

  // ---------- falls with a cliff (mesa) and a pool; optionally a temple on top whose stream feeds the fall
  const fallSet = ({ x, z, tx = 0, tz = 20, drop = 20, w = 5, poolR = 7, mesaW = 22, mesaD = 26, stream = 0, seed = 1, temple = null }) => {
    const r = rng(seed), yaw = face(x, z, tx, tz), fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    const curl = Math.min(3.2, 1 + drop * 0.07), pd = curl + poolR * 0.55;
    const px = x + fx * pd, pz = z + fz * pd;
    const rp = raw(px, pz).h, rl = raw(x, z).h;
    const bot = rp - 0.4, top = Math.max(bot + drop, rl + 4);
    drop = top - bot;
    pads.push({ x: px, z: pz, r: poolR * 0.7, blend: poolR * 0.45, y: bot - 0.9 });
    keepOut.push({ x: px, z: pz, r: poolR + 4 }, { x: x - fx * mesaD * 0.5, z: z - fz * mesaD * 0.5, r: Math.max(mesaW, mesaD) * 0.62 });
    const m = place(x, top, z, yaw);
    const mg = rockTint(mesaGeo(mesaW, drop + 6, mesaD, r, { fallW: w * 0.7 }), { fallW: w * 0.7 }); far.add('foliageStill', mg.applyMatrix4(m));
    // the sheet (and a narrower second sheet for body), the foot foam, the pool and the mist
    for (const [ww, dx, dz, c] of [[w, 0, -0.55, curl], [w * 0.55, w * 0.18, -0.75, curl * 1.15]]) {
      const fg = waterfallGeo(ww, drop + 0.3, c, 26); fg.rotateY(Math.PI); fg.translate(dx, 0.08, dz); W.falls.push(fg.applyMatrix4(m));
    }
    W.splash.push(splashGeo(w * 0.95, 28, 4).applyMatrix4(place(x + fx * (curl + 0.5), bot + 0.08, z + fz * (curl + 0.5))));
    W.pools.push(poolGeo(poolR, seed).applyMatrix4(place(px, bot, pz)));
    W.mist.add(new THREE.Vector3(x + fx * (curl + 1), bot + 0.3, z + fz * (curl + 1)), { area: [w * 1.4, 2.2, w * 0.9], count: 22, size: w * 0.85 + 1.5, rise: 1.6 + drop * 0.07, drift: 1.8, yaw: yaw + Math.PI, seed });
    // rocks round the pool rim and at the lip
    for (let k = 0; k < 12; k++) {
      const a = r.range(0, TAU), s = r.range(0.9, 2.2), rr = poolR * r.range(0.95, 1.2);
      if (Math.cos(a) * fx + Math.sin(a) * fz < -0.55 && rr < poolR * 1.1) continue; // keep the fall side open
      const g = K.rockGeo(s, k + seed * 13, 0.6); far.add('foliageStill', rockTint(g, {}).applyMatrix4(place(px + Math.cos(a) * rr, bot + 0.1, pz + Math.sin(a) * rr, r.range(0, 6))));
    }
    // the stream on top from the temple (or the far edge) to the lip
    const L = stream || mesaD * 0.6;
    const pts = [];
    for (let u = L; u >= -0.35; u -= 0.6) pts.push({ p: new THREE.Vector3(0, 0.06, u).applyMatrix4(m), f: u < 2.5 ? 0.15 + (2.5 - u) * 0.25 : 0.06 });
    W.streams.push(slideGeo(pts, { halfW: w * 0.42, segX: 6 }));
    for (let u = 1.5; u < L; u += 2.2) for (const sx of [-1, 1]) {
      const g = K.rockGeo(r.range(0.5, 1.0), u * 7 + sx, 0.55); far.add('foliageStill', rockTint(g, {}).applyMatrix4(m.clone().multiply(place(sx * (w * 0.55 + r.range(0.1, 0.6)), 0, u, r.range(0, 6)))));
    }
    if (temple) {
      const T = add({ stone: [], leaf: [] }, temple(r), [0, -0.6, L + temple.depth * 0.5]);
      T.stone.forEach((g) => far.add('foliageStill', g.applyMatrix4(m))); T.leaf.forEach((g) => far.add('foliage', g.applyMatrix4(m)));
    }
    return { top, bot, yaw };
  };

  // ---------- temples standing on the terrain (pads flatten the ground under them)
  const temples = [];
  const temple = (x, z, make, r0, { tx = 0, tz = 20, sink = 1.2 } = {}) => {
    const y = raw(x, z).h; pads.push({ x, z, r: r0, blend: 16, y: y - 0.4 }); keepOut.push({ x, z, r: r0 + 3 });
    temples.push({ x, z, y: y - 0.4 - sink, yaw: face(x, z, tx, tz), make });
  };

  // ======================= placement (world metres; the valley floor runs north along x = 0, z = 95 .. 0)
  // waterfalls under hill temples (west and east of the stairs) and two tall falls on the far hills
  fallSet({ x: -58, z: -45, tx: -20, tz: 30, drop: 22, w: 5, poolR: 7, mesaW: 24, mesaD: 30, stream: 12, seed: 3,
    temple: Object.assign((r) => pyramid(r, { base: 16, tiers: 4, tierH: 3.4, step: 1.7, ruin: 0.4 }), { depth: 16 }) });
  fallSet({ x: 63, z: -46, tx: 20, tz: 30, drop: 18, w: 4.4, poolR: 6.5, mesaW: 20, mesaD: 26, stream: 10, seed: 4,
    temple: Object.assign((r) => prang(r, { h: 19, w: 5.5 }), { depth: 12 }) });
  fallSet({ x: 120, z: -150, drop: 42, w: 8, poolR: 11, mesaW: 34, mesaD: 30, seed: 5 });
  fallSet({ x: -135, z: -165, drop: 38, w: 7, poolR: 10, mesaW: 30, mesaD: 28, seed: 6 });
  // the great pyramid, the walled complex, the temple-mountain far north, and far shrines on the skyline
  temple(-82, -104, (r) => pyramid(r, { base: 44, tiers: 6, tierH: 6, step: 3, ruin: 0.3 }), 26);
  temple(86, -102, (r) => complex(r, { size: 50, h: 32 }), 30);
  temple(-30, -292, (r) => pyramid(r, { base: 76, tiers: 7, tierH: 9, step: 4.6, ruin: 0.2, green: 1.4 }), 44, { tz: 0 });
  temple(-178, -214, (r) => add(add(prang(r, { h: 30, w: 8 }), prang(r, { h: 20, w: 5.5 }), [-13, 0, 4]), prang(r, { h: 20, w: 5.5 }), [13, 0, 4]), 22);
  temple(172, -206, (r) => pyramid(r, { base: 36, tiers: 5, tierH: 6, step: 3, ruin: 0.5 }), 24);
  temple(-150, -40, (r) => prang(r, { h: 22, w: 6.5 }), 12);
  temple(150, -30, (r) => pyramid(r, { base: 26, tiers: 4, tierH: 4.5, step: 2.4, ruin: 0.5 }), 17);

  // ---------- the far terrain shell (one mesh; triangles hidden under the ribbons are dropped)
  {
    const xs = [], zs = [];
    for (let x = -430; x <= 430;) { xs.push(x); x += Math.abs(x) < 175 ? 6 : 15; }
    for (let z = -360; z <= 440;) { zs.push(z); z += z > -230 && z < 210 ? 6 : 15; }
    const NX = xs.length, NZ = zs.length, pos = new Float32Array(NX * NZ * 3), cl = new Float32Array(NX * NZ * 3), hid = new Uint8Array(NX * NZ), c = new THREE.Color();
    for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
      const k = j * NX + i, x = xs[i], z = zs[j], q = farH(x, z);
      pos[k * 3] = x; pos[k * 3 + 1] = q.h; pos[k * 3 + 2] = z;
      hid[k] = q.d < -6 && !q.corridor ? 1 : 0;
      c.copy(FLOOR).lerp(FLOOR2, clamp(fbm2(x * 0.02, z * 0.02, 3) + 0.5, 0, 1)).multiplyScalar(0.85 + 0.3 * smooth((q.h - 10) / 70));
      cl[k * 3] = c.r; cl[k * 3 + 1] = c.g; cl[k * 3 + 2] = c.b;
    }
    const idx = [];
    for (let j = 0; j < NZ - 1; j++) for (let i = 0; i < NX - 1; i++) {
      const a = j * NX + i, b = a + 1, cc = a + NX, d = cc + 1;
      if (hid[a] && hid[b] && hid[cc] && hid[d]) continue;
      idx.push(a, cc, b, b, cc, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(cl, 3));
    g.setIndex(idx); g.computeVertexNormals();
    // steep faces read as bare rock
    const nm = g.attributes.normal;
    for (let k = 0; k < NX * NZ; k++) { const st = smooth((0.82 - nm.getY(k)) / 0.2); if (st > 0) { c.setRGB(cl[k * 3], cl[k * 3 + 1], cl[k * 3 + 2]).lerp(ROCK, st * 0.8); cl[k * 3] = c.r; cl[k * 3 + 1] = c.g; cl[k * 3 + 2] = c.b; } }
    far.add('foliageStill', g);
  }

  // ---------- temples onto the terrain
  temples.forEach((t, i) => {
    const P = t.make(rng(100 + i)), m = place(t.x, t.y, t.z, t.yaw);
    P.stone.forEach((g) => far.add('foliageStill', g.applyMatrix4(m))); P.leaf.forEach((g) => far.add('foliage', g.applyMatrix4(m)));
  });

  // ---------- the canopy carpet of the far hills (instanced in sectors so the ones behind the camera are culled)
  {
    const r = rng(808), sectors = [], NS = 6, mats2 = mats, M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), P = new THREE.Vector3();
    for (let k = 0; k < NS; k++) sectors.push(new Forest(mats2));
    const sectorOf = (x, z) => Math.floor(((Math.atan2(x, z - 20) / TAU) + 1) * NS) % NS;
    const TINTS = [[1, 1, 1], [1.1, 1.08, 0.8], [0.84, 0.98, 0.92], [0.74, 0.8, 0.72], [1.05, 1.0, 0.9], [0.95, 1.06, 0.82]];
    const BLOOM = [[1.45, 0.78, 0.72], [1.4, 1.12, 0.55], [1.15, 0.82, 1.2]];
    let crowns = 0, emerg = 0;
    for (let gz = -320; gz < 360; gz += 6) for (let gx = -340; gx < 340; gx += 6) {
      const x = gx + r.range(-3, 3), z = gz + r.range(-3, 3), q = farH(x, z);
      if (q.corridor || q.d < 1.5 || q.d > 300) { r(); r(); continue; }
      const sp = 6.4 + q.d * 0.05;
      if (r() > (6 / sp) * (6 / sp) * DENS) { r(); continue; }
      if (keepOut.some((o) => Math.hypot(x - o.x, z - o.z) < o.r)) { r(); continue; }
      const dh = Math.abs(farH(x + 2, z).h - q.h) + Math.abs(farH(x, z + 2).h - q.h);
      if (dh > 2.6) { r(); continue; } // cliffs stay bare
      const sc = sp * r.range(0.52, 0.78), sec = sectors[sectorOf(x, z)];
      const tt = r() < 0.045 ? r.pick(BLOOM) : r.pick(TINTS);
      M.compose(P.set(x, q.h - sc * 0.18, z), Q.setFromAxisAngle(Y, r.range(0, TAU)), S.set(sc, sc * r.range(0.8, 1.15), sc));
      sec.add(q.d < 70 ? 'crown' : 'crownLo', M, new THREE.Color(...tt)); crowns++;
      // emergent trees and palms near the rim break the skyline
      if (q.d < 95 && r() < 0.05 && emerg < nn(34)) {
        const big = r() < 0.6, s2 = big ? r.range(1.2, 1.7) : r.range(1.1, 1.5);
        M.compose(P.set(x + r.range(-2, 2), q.h - 0.4, z + r.range(-2, 2)), Q.setFromAxisAngle(Y, r.range(0, TAU)), S.setScalar(s2));
        sec.add(big ? 'treeTall' : 'palm', M); emerg++;
      }
    }
    sectors.forEach((f) => { const g = f.build({ shadows: false }); g.name = 'farCanopy'; A.group.add(g); });
    A.farStats = { crowns, emerg };
  }

  // ---------- near the path: the jungle in layers (inside the area's own ground ribbon)
  {
    const S0 = -50, S1 = -1;
    const avoid = [
      { s: -8.3, ds: 9.8, x: 5, dx: 1.4 }, { s: -8.3, ds: 9.8, x: -5, dx: 1.4 }, { s: -17.4, ds: 1.6, x: 5, dx: 1.5 }, { s: -17.4, ds: 1.6, x: -5, dx: 1.5 },
      { s: -8, ds: 9, x: 0, dx: 6.4 },            // the stairs and their gutters
      { s: -25.5, ds: 7, x: 4.6, dx: 2.0 }, { s: -25.5, ds: 7, x: -4.6, dx: 2.0 }, // guardians, umbrellas, penjor and lanterns by the path
      { s: -44.8, ds: 7.5, x: -7.2, dx: 9.5 },    // the great pool
      { s: -45.5, ds: 3.6, x: 17.5, dx: 6.5 }, { s: -45.5, ds: 3.6, x: -21.5, dx: 6.5 }, // the new cliff pools
      { s: -5, ds: 5, x: -24, dx: 5 }, { s: -9, ds: 5, x: 25, dx: 5.5 },           // the two ruins on the slopes
    ];
    const o = { s0: S0, s1: S1, avoid };
    A.scatterPlant('fern', { ...o, xMin: 3.7, xMax: 36, count: nn(240), seed: 401 });
    A.scatterPlant('taro', { ...o, xMin: 4.2, xMax: 32, count: nn(90), seed: 402 }, 1.15);
    A.scatterPlant('bush', { ...o, xMin: 4.4, xMax: 42, count: nn(150), seed: 403 }, 1.8);
    A.scatterPlant('fernTree', { ...o, xMin: 6, xMax: 32, count: nn(34), seed: 404, minGap: 3 });
    A.scatterPlant('banana', { ...o, xMin: 5.5, xMax: 30, count: nn(30), seed: 405, minGap: 2.5 });
    A.scatterPlant('grass', { ...o, xMin: 3.4, xMax: 26, count: nn(150), seed: 406 }, 1.25);
    A.scatterPlant('rock', { ...o, xMin: 4, xMax: 42, count: nn(30), seed: 407 }, 1.1);
    A.scatterPlant('boulder', { ...o, xMin: 9, xMax: 42, count: nn(12), seed: 408 }, 1.6);
    A.scatterPlant('treeMid', { ...o, xMin: 10.5, xMax: 43, count: nn(58), seed: 409, minGap: 4.5 });
    A.scatterPlant('palm', { ...o, xMin: 12, xMax: 40, count: nn(12), seed: 410, minGap: 5 });
    A.scatterPlant('treeTall', { ...o, xMin: 18, xMax: 44, count: nn(10), seed: 411, minGap: 8 });
    // canopy trees with lianas hanging from their crowns
    const r = rng(412), P = new THREE.Vector3(), Q = new THREE.Quaternion(), Sc = new THREE.Vector3(), M = new THREE.Matrix4();
    scatter(route, { ...o, xMin: 14, xMax: 44, count: nn(26), seed: 413, minGap: 6 }).forEach((t) => {
      A.plant('tree', t.s, t.x, t.scale, t.yaw);
      for (let k = 0; k < 3; k++) {
        const a = r.range(0, TAU), d = r.range(1.5, 3.8) * t.scale, s = t.s + Math.sin(a) * d, x = t.x + Math.cos(a) * d;
        route.at(s, x, height(s, x) + r.range(9.5, 12.5) * t.scale, P);
        A.forest.add('vine', M.compose(P, Q.setFromAxisAngle(Y, r.range(0, TAU)), Sc.setScalar(r.range(1.1, 1.6))));
      }
    });
    // two ruined shrines on the slopes beside the stair (textured stone, overgrown)
    ruinNear(A, height, route.matrix(-5, -24, 0, 0.5, new THREE.Matrix4()), { s: -5, x: -24, kind: 0, seed: 7 });
    ruinNear(A, height, route.matrix(-9, 25, 0, -0.4, new THREE.Matrix4()), { s: -9, x: 25, kind: 1, seed: 8 });
  }

  // ---------- two falls from the ridge cliffs either side of the great fall (seen behind the hero), into rock-rimmed pools
  cliffFall(A, W, height, { s: -47.6, x: 17.5, drop: 18.6, w: 2.6, seed: 21, poolR: 3.4 });
  cliffFall(A, W, height, { s: -47.6, x: -21.5, drop: 18.8, w: 3.0, seed: 22, poolR: 3.6, cascade: true });

  // ---------- build: the merged far set (no shadows), the water
  const g = far.build(mats, { shadows: { foliageStill: false, foliage: false } }); g.name = 'farValley'; A.group.add(g);
  g.children.forEach((m) => { m.receiveShadow = false; });
  const wmat = waterSurfaceMaterial({ deep: 0x0c4a45, shallow: 0x3a9a86, flow: [0.05, 0.06], ...SKY_WATER, edge: 0.9 }); A.owned.push(wmat);
  const add1 = (list, mat, order, name) => { if (!list.length) return; const gg = merge(list); list.forEach((x) => x.dispose()); const mm = new THREE.Mesh(gg, mat); mm.renderOrder = order; mm.name = name; A.group.add(mm); return mm; };
  add1(W.pools, wmat, 1, 'valleyPools');
  const smat = slideMaterial({ speed: 1.1, tint: 0xa8ddd0, deep: 0x22645a }); A.owned.push(smat);
  add1(W.streams, smat, 2, 'valleyStreams');
  const fmat = fallMaterial({ speed: 1.5, tint: 0xeef8f4 }); A.owned.push(fmat);
  add1(W.falls, fmat, 2, 'valleyFalls');
  const spm = splashMaterial({}); A.owned.push(spm);
  add1(W.splash, spm, 3, 'valleyFoam');
  const mist = W.mist.build({ opacity: 0.2 }); mist.name = 'valleyMist'; A.group.add(mist);
  A.owned.push(mist.material);
  return { pads, farH };
}

/** a ruined shrine on a slope beside the stair: textured stone in the area's builder, a strangler fig on top */
function ruinNear(A, height, m, { s, x, kind, seed }) {
  const r = rng(seed), b = A.b, gy = height(s, x);
  const M = m.clone(); M.elements[13] += gy - 0.6;
  const put = (key, g, y0 = 0) => { contactAO(g, y0, 1.2, 0.5); b.add(key, g.applyMatrix4(M)); };
  if (kind === 0) {
    // a broken tower shrine: base, body, two spire tiers, the rest fallen
    put('stoneDark', xf(new THREE.BoxGeometry(7.5, 1.4, 7.5), [0, 0.7, 0]));
    put('stone', xf(new THREE.BoxGeometry(5.2, 5.2, 4.0), [0, 4.0, 0]), 1.4); put('stone', xf(new THREE.BoxGeometry(4.0, 5.2, 5.2), [0, 4.0, 0]), 1.4);
    put('carve', xf(new THREE.BoxGeometry(5.8, 0.55, 5.8), [0, 6.8, 0]), 6);
    put('stone', xf(lathe([[2.4, 0], [2.4, 1.4], [2.6, 1.6], [2.0, 2.2]], 8).rotateY(Math.PI / 8), [0, 7.05, 0], [0.04, 0, -0.06]), 7);
    put('stone', xf(lathe([[1.9, 0], [1.9, 1.1], [2.05, 1.25], [1.2, 1.9]], 8).rotateY(Math.PI / 8), [0.15, 9.2, 0], [0.08, 0, -0.1]), 9);
    put('stoneDark', xf(new THREE.BoxGeometry(1.4, 2.6, 0.3), [0, 2.7, -2.62]));
    for (let k = 0; k < 7; k++) put(k % 2 ? 'stone' : 'stoneDark', xf(new THREE.BoxGeometry(r.range(0.8, 1.6), r.range(0.6, 1.1), r.range(0.8, 1.4)), [r.range(-5, 5), 0.6, r.range(-5, 5)], [r.range(-0.5, 0.5), r.range(0, 3), r.range(-0.5, 0.5)]));
  } else {
    // a small stepped shrine, its top tier collapsed
    let w = 9, y = 0;
    for (let i = 0; i < 3; i++) { put(i ? 'stone' : 'stoneDark', xf(new THREE.BoxGeometry(w, 1.8, w), [0, y + 0.9, 0]), y); put('carve', xf(new THREE.BoxGeometry(w + 0.5, 0.35, w + 0.5), [0, y + 1.75, 0]), y + 1); y += 1.8; w -= 2.4; }
    put('stone', xf(new THREE.BoxGeometry(2.4, 2.2, 2.0), [0.4, y + 1.0, 0], [0, 0.3, 0.12]), y);
    for (let k = 0; k < 6; k++) put('stone', xf(new THREE.BoxGeometry(r.range(0.7, 1.4), r.range(0.5, 1.0), r.range(0.7, 1.2)), [r.range(-6, 6), 0.5, r.range(-6, 6)], [r.range(-0.5, 0.5), r.range(0, 3), r.range(-0.5, 0.5)]));
  }
  // the strangler fig: roots pouring over the stones, a broad crown on top
  const top = kind === 0 ? 8.6 : 5.4, roots = [], blobs = [];
  for (let k = 0; k < 7; k++) {
    const a = k / 7 * TAU + r.range(-0.3, 0.3), r0 = kind === 0 ? 2.2 : 1.6, r1 = (kind === 0 ? 3.9 : 5.2) + r.range(0, 1.2);
    roots.push(tube([[Math.cos(a) * 0.6, top + 0.8, Math.sin(a) * 0.6], [Math.cos(a) * r0, top - 0.4, Math.sin(a) * r0], [Math.cos(a) * (r0 + 0.5), top * 0.45, Math.sin(a) * (r0 + 0.5)], [Math.cos(a) * r1, -0.2, Math.sin(a) * r1]], r.range(0.14, 0.26), 18, 6, (t) => 1 - t * 0.45));
  }
  roots.push(tube([[0, top - 0.6, 0], [0.3, top + 1.6, 0.2], [0, top + 3.4, 0]], 0.5, 8, 8, (t) => 1 - t * 0.4));
  for (let j = 0; j < 4; j++) blobs.push(xf(foliageBlob(r.range(2.4, 3.2), 1, (a, b2, c) => noise3(a + j * 5 + seed, b2, c), 0x8db44c, 0x21451c, 0.6), [r.range(-2.2, 2.2), top + r.range(3.4, 4.6), r.range(-2.2, 2.2)]));
  const tg = merge(roots); contactAO(tg, 0, 2.5, 0.45); b.add('bark', tg.applyMatrix4(M));
  const cg = merge(blobs); swayByHeight(cg, top + 2, top + 7, 1.5, 0.3); b.add('foliage', cg.applyMatrix4(M));
}

/** a fall pouring from a crag on the ridge cliff into a rock-rimmed pool on the valley floor (textured stone).
 *  cascade: the water lands on a ledge half way down and falls again. The pool sits at the highest ground under
 *  it; a stone skirt and a ring of boulders close the gap down to the lower side of the slope. */
function cliffFall(A, W, height, { s, x, drop, w, seed, poolR, cascade = false }) {
  const { route } = A, r = rng(seed), b = A.b, M4 = () => new THREE.Matrix4();
  const top = 20.3, lipS = s + 0.15;
  // the crag: a cliff block standing out of the ridge slope, its face (local -z) toward the valley (+s)
  const crag = mesaGeo(w * 3.4, top + 2, 6.5, r, { fallW: w * 0.7, amp: 0.7 });
  contactAO(crag, -top, 3, 0.55);
  b.add('stone', crag.applyMatrix4(route.matrix(s, x, top, 0, M4())));
  const sheet = (sTop, xTop, yTop, h, ww, c) => { const fg = waterfallGeo(ww, h, c, 24); fg.rotateY(Math.PI); W.falls.push(fg.applyMatrix4(route.matrix(sTop, xTop, yTop, 0, M4()))); };
  const land = cascade ? s + 2.7 + 1.2 : lipS + 1.3, pcS = land + poolR * 0.55;
  let gy = -99, lo = 99;
  for (let a = 0; a < TAU; a += 0.4) for (const rr of [0, poolR * 0.5, poolR]) { const h = height(pcS + Math.sin(a) * rr, x + Math.cos(a) * rr); gy = Math.max(gy, h); lo = Math.min(lo, h); }
  const yPool = gy + 0.12, pc = route.at(pcS, x, yPool);
  W.pools.push(poolGeo(poolR, seed).applyMatrix4(place(pc.x, pc.y, pc.z)));
  const sk = new THREE.CylinderGeometry(poolR * 1.02, poolR * 1.12, yPool - lo + 1.2, 22, 1, true); sk.translate(0, -(yPool - lo + 1.2) / 2 + 0.08, 0);
  contactAO(sk, -(yPool - lo + 1.2) + 0.5, 1.2, 0.5); b.add('stoneDark', sk.applyMatrix4(place(pc.x, pc.y, pc.z)));
  for (let k = 0; k < 16; k++) {
    const a = k / 16 * TAU + r.range(-0.12, 0.12), rr = poolR * r.range(1.02, 1.14), sc = r.range(0.7, 1.25);
    const ps = pcS + Math.sin(a) * rr, px = x + Math.cos(a) * rr;
    const g = K.rockGeo(sc, k + seed, 0.6); contactAO(g, -0.2, 1, 0.5);
    b.add(k % 3 ? 'stone' : 'stoneDark', g.applyMatrix4(route.matrix(ps, px, yPool - 0.25, r.range(0, 6), M4())));
  }
  if (cascade) {
    // upper sheet onto a ledge standing out of the face, a little ledge pool, the lower sheet into the pool
    const ly = top - drop * 0.48;
    b.add('stone', contactAO(xf(new THREE.BoxGeometry(w * 2.2, 1.6, 2.7), [0, -0.8, -1.35]), -1.6, 1.2, 0.5).applyMatrix4(route.matrix(s, x, ly, 0, M4())));
    sheet(lipS, x, top + 0.05, top - ly, w * 0.8, 0.8);
    W.pools.push(poolGeo(w * 0.42, seed + 3).applyMatrix4(place(...route.at(s + 1.35, x, ly + 0.04).toArray())));
    sheet(s + 2.72, x + 0.2, ly + 0.03, ly - yPool + 0.2, w, 1.2);
    W.splash.push(splashGeo(w * 0.5, 20, 3).applyMatrix4(place(...route.at(s + 0.95, x, ly + 0.08).toArray())));
    W.mist.add(route.at(s + 1.2, x, ly), { area: [w * 1.2, 1.4, 1.2], count: 10, size: 2.4, rise: 1.4, drift: 0.8, yaw: Math.PI, seed: seed + 1 });
  } else sheet(lipS, x, top + 0.05, top - yPool + 0.25, w, 1.3);
  const foot = route.at(land + 0.3, x, yPool + 0.08);
  W.splash.push(splashGeo(w * 1.05, 24, 4).applyMatrix4(place(foot.x, foot.y, foot.z)));
  W.mist.add(foot, { area: [w * 1.6, 2, w * 1.2], count: 18, size: 3.4, rise: 2.4, drift: 1.5, yaw: Math.PI, seed });
}
