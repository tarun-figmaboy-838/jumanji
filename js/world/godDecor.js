// =====================================================================
// GOD DECOR - each gate's door is themed to its gatekeeper god (gate 1's nagas live in gate.js).
// godDecor(index, ctx) returns a Group in tablet-local coordinates (see gate.js _buildTablet).
// Sculpted ornaments only (polished metal, faceted jewels, no textures), on the arch rim and around the
// god's crown: the question banner, the answer area and the god's face stay clear. Each door is built
// for the right half and mirrored, then merged per material (a handful of draw calls per door).
// =====================================================================
import * as THREE from '../vendor/three/three.module.min.js';
import { merge, rbox } from './geo.js';

const D = Math.PI / 180;
/** the arch spring height and the rim/side-band frame: set from ctx.ARCH / ctx.TABLET at the start of each godDecor() call */
let SPRING = 4.25, RIM = null;
const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

// ---------------------------------------------------------------- geometry kit
/** mirror a geometry across x = 0 (winding flipped so it still faces the camera) */
function mirrorX(src) {
  const g = src.clone().scale(-1, 1, 1);
  if (g.index) { const a = g.index.array; for (let i = 0; i < a.length; i += 3) { const t = a[i + 1]; a[i + 1] = a[i + 2]; a[i + 2] = t; } }
  else for (const k in g.attributes) {
    const at = g.attributes[k], s = at.itemSize, a = at.array;
    for (let i = 0; i < at.count; i += 3) for (let j = 0; j < s; j++) { const t = a[(i + 1) * s + j]; a[(i + 1) * s + j] = a[(i + 2) * s + j]; a[(i + 2) * s + j] = t; }
  }
  return g;
}

/** centrelines (u 0..1 -> [x, y]) */
const lineC = (x0, y0, x1, y1) => (u) => [x0 + (x1 - x0) * u, y0 + (y1 - y0) * u];
const arcC = (cx, cy, r, a0, a1) => (u) => { const a = a0 + (a1 - a0) * u; return [cx + Math.cos(a) * r, cy + Math.sin(a) * r]; };
/** a ray from (cx, cy) at angle a between radii r0..r1, bowed sideways by `bow` */
const rayC = (cx, cy, a, r0, r1, bow = 0) => (u) => { const r = r0 + (r1 - r0) * u, b = Math.sin(Math.PI * u) * bow; return [cx + Math.cos(a) * r - Math.sin(a) * b, cy + Math.sin(a) * r + Math.cos(a) * b]; };

/** a sculpted blade along a centreline: half-width w(u), height h(u). Faceted (two flat sides meeting at a
 *  crisp spine, the cut-metal look of the god art) or round (a smooth pillowy cross-section). Faces +z. */
function blade(c, w, h, { n = 10, k = 2, round = false } = {}) {
  const P = [], N = [];
  for (let i = 0; i <= n; i++) {
    const u = i / n, a = c(Math.max(0, u - 1e-3)), b = c(Math.min(1, u + 1e-3)), tx = b[0] - a[0], ty = b[1] - a[1], L = Math.hypot(tx, ty) || 1;
    P.push(c(u)); N.push([-ty / L, tx / L]);
  }
  const pos = [], idx = [], prof = round ? (s) => Math.sqrt(Math.max(0, 1 - s * s)) : (s) => 1 - Math.abs(s);
  for (const [s0, s1] of round ? [[1, -1]] : [[1, 0], [0, -1]]) {
    const o = pos.length / 3, cols = round ? 2 * k : 1, C = cols + 1;
    for (let i = 0; i <= n; i++) {
      const u = i / n, ww = w(u), hh = h(u);
      for (let j = 0; j <= cols; j++) { const s = s0 + (s1 - s0) * j / cols; pos.push(P[i][0] + N[i][0] * s * ww, P[i][1] + N[i][1] * s * ww, hh * prof(s)); }
    }
    for (let i = 0; i < n; i++) for (let j = 0; j < cols; j++) { const a = o + i * C + j, b = a + C; idx.push(a, a + 1, b, a + 1, b + 1, b); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

/** a cut jewel: a convex girdle (CCW corners) rising to a flat table, kite facets in between (flat normals) */
function gem(corners, d, table = 0.5, mid = 0.3) {
  const n = corners.length, pos = [];
  const G = corners.map(([x, y]) => [x, y, 0]), T = corners.map(([x, y]) => [x * table, y * table, d]);
  const M = corners.map(([x, y], i) => { const [x2, y2] = corners[(i + 1) % n]; return [(x + x2) / 2, (y + y2) / 2, d * mid]; });
  const tri = (a, b, c) => pos.push(...a, ...b, ...c);
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; tri(G[i], M[i], T[i]); tri(M[i], G[j], T[j]); tri(M[i], T[j], T[i]); }
  for (let i = 1; i < n - 1; i++) tri(T[0], T[i], T[i + 1]);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
  return g;
}
const diamondGem = (w, h, d) => gem([[w / 2, 0], [0, h / 2], [-w / 2, 0], [0, -h / 2]], d, 0.42, 0.35);
const roundGem = (r, d, n = 8) => gem(Array.from({ length: n }, (_, i) => [Math.cos(i / n * 2 * Math.PI + Math.PI / n) * r, Math.sin(i / n * 2 * Math.PI + Math.PI / n) * r]), d, 0.55, 0.4);
const squareGem = (s, d) => gem([[s / 2, -s / 2], [s / 2, s / 2], [-s / 2, s / 2], [-s / 2, -s / 2]], d, 0.5, 0.35);

/** a low dome facing the camera (medallion), radius r, height h */
const dome = (r, h, seg = 28) => new THREE.LatheGeometry([[r, 0], [r * 0.97, h * 0.4], [r * 0.8, h * 0.82], [r * 0.45, h], [0.0001, h]].map(([a, b]) => new THREE.Vector2(a, b)), seg).rotateX(Math.PI / 2);
const ring = (r, t, seg = 32) => new THREE.TorusGeometry(r, t, 8, seg);
const pearl = (r, w = 12, h = 9) => new THREE.SphereGeometry(r, w, h);

/** a tube along [x, y, z] points, radius rf(u), flattened in depth (relief) */
function tube(pts, rf, { seg = 48, rad = 8, flat = 0.72 } = {}) {
  const curve = new THREE.CatmullRomCurve3(pts.map(([x, y, z = 0]) => new THREE.Vector3(x, y, z)), false, 'centripetal');
  const g = new THREE.TubeGeometry(curve, seg, 1, rad, false);
  const p = g.attributes.position, c = new THREE.Vector3(), v = new THREE.Vector3();
  for (let i = 0; i <= seg; i++) {
    const k = rf(i / seg); curve.getPointAt(i / seg, c);
    for (let j = 0; j <= rad; j++) { const q = i * (rad + 1) + j; v.fromBufferAttribute(p, q).sub(c).multiplyScalar(k); p.setXYZ(q, c.x + v.x, c.y + v.y, c.z + v.z * flat); }
  }
  g.computeVertexNormals();
  return { g, end: curve.getPointAt(1), start: curve.getPointAt(0) };
}

/** points of a spiral: centre (cx, cy), from radius R at angle a0 turning `turns` (sign = direction) to R * rEnd */
function spiral(cx, cy, R, a0, turns, rEnd = 0.2, n = 28) {
  const out = [];
  for (let i = 0; i <= n; i++) { const u = i / n, a = a0 + turns * 2 * Math.PI * u, r = R * (1 - (1 - rEnd) * Math.pow(u, 0.85)); out.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); }
  return out;
}

/** move a geometry: rotate about z, then translate */
const at = (g, x, y, z = 0, rot = 0) => { if (rot) g.rotateZ(rot); return g.translate(x, y, z); };

/** the arch outline (right half): straight side from y0 to the spring, then the quadratic arch to the apex */
const archY = (x, hw, apex) => { const a = Math.abs(x); if (a >= hw) return SPRING; const t = Math.sqrt(1 - a / hw); return SPRING + (apex - SPRING) * t * (2 - t); };
const archAt = (t, hw, apex) => [hw * (1 - t * t), SPRING + (apex - SPRING) * t * (2 - t)];
const archDir = (t, hw, apex) => Math.atan2((apex - SPRING) * (2 - 2 * t), -2 * hw * t); // toward the apex
/** the door's gold arch rim, as gate.js builds it: arch(TABLET.w + 0.2, apex + 0.12) minus arch(TABLET.w - 0.12, apex - 0.1),
 *  bevel 0.025, front face at fz + 0.045. Decor never enters its volume: a piece either stays inside the opening, clear of
 *  the inner edge, or is mounted fully on top (back at fz + ON_RIM). Side ornaments live in the band |x| band0..band1
 *  (the answer area is inside band0; the torches stand beyond band1). Everything below derives from this. */
const ON_RIM = 0.05;
function rimOf(T, A) {
  const b = 0.025, inHW = (T.w - 0.12) / 2 - b, outHW = (T.w + 0.2) / 2 + b, inAP = A.apex - 0.1 - b, outAP = A.apex + 0.12 + b;
  return { inHW, inAP, outHW, outAP, cHW: (inHW + outHW) / 2, cAP: (inAP + outAP) / 2, front: 0.045, band0: inHW - 0.065, band1: T.w / 2 + 0.5 };
}
/** how far a ray from (cx, cy) at angle a can run inside the opening, stopping `m` short of the rim's inner edge */
function reachIn(cx, cy, a, m) {
  const hw = RIM.inHW - m, ap = RIM.inAP - m; let r = 0;
  for (; r < 4; r += 0.01) { const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r; if (Math.abs(x) > hw || (y > SPRING && y > archY(x, hw, ap))) break; }
  return r;
}
/** arc-length sampler along the outline: at(s) -> { x, y, tx, ty, nx, ny } (n points outward) */
function outline(hw, apex, y0 = 0.15) {
  const P = [[hw, y0], [hw, SPRING]];
  for (let i = 1; i <= 64; i++) P.push(archAt(i / 64, hw, apex));
  const S = [0]; for (let i = 1; i < P.length; i++) S.push(S[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
  const at2 = (s) => {
    let i = 1; while (i < P.length - 1 && S[i] < s) i++;
    const f = Math.min(1, Math.max(0, (s - S[i - 1]) / (S[i] - S[i - 1]))), dx = P[i][0] - P[i - 1][0], dy = P[i][1] - P[i - 1][1], L = Math.hypot(dx, dy);
    return { x: P[i - 1][0] + dx * f, y: P[i - 1][1] + dy * f, tx: dx / L, ty: dy / L, nx: dy / L, ny: -dx / L };
  };
  return { at: at2, length: S[S.length - 1] };
}

/** a rounded-rect shape */
function rrect(w, h, r, cx = 0, cy = 0, p = new THREE.Shape()) {
  const x = cx - w / 2, y = cy - h / 2;
  p.moveTo(x + r, y); p.lineTo(x + w - r, y); p.quadraticCurveTo(x + w, y, x + w, y + r); p.lineTo(x + w, y + h - r); p.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  p.lineTo(x + r, y + h); p.quadraticCurveTo(x, y + h, x, y + h - r); p.lineTo(x, y + r); p.quadraticCurveTo(x, y, x + r, y); return p;
}
/** the door arch shape (full width), as in gate.js */
function archShape(hw, y0, apex, p = new THREE.Shape()) { p.moveTo(-hw, y0); p.lineTo(hw, y0); p.lineTo(hw, SPRING); p.quadraticCurveTo(hw, apex, 0, apex); p.quadraticCurveTo(-hw, apex, -hw, SPRING); p.lineTo(-hw, y0); return p; }
const extrude = (shape, depth, bevel, z, curveSegments = 12) => new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments }).translate(0, 0, z);

// ---------------------------------------------------------------- the doors
/** 2 - Sun King: golden sun rays behind the god, topaz-set sun discs at the springs and down the sides */
function sunKing({ fz }, put, M) {
  const gold = M(0xffbe3a, { m: 0.72, r: 0.26, e: 0x4a2a00 });
  const topaz = M(0xff8a12, { m: 0.15, r: 0.14, e: 0x5a2600 }); // imperial topaz (never red: red reads as 'wrong')
  // sun rays fan out from behind the god, long and short, every tip well inside the arch opening (clear of the rim,
  // above the banner); they lie on the door face behind the god, so nothing crosses the gold rim
  const cx = 0, cy = 4.72;
  [[-6, 0.84, 0.14], [4, 0.6, 0.11], [14, 1, 0.13], [26, 0.6, 0.1]].forEach(([deg, k, hw]) => {
    const a = deg * D, r1 = 0.55 + (reachIn(cx, cy, a, 0.13) - 0.55) * k;
    put(gold, at(blade(rayC(cx, cy, a, 0.55, r1), (u) => hw * (1 - u), (u) => 0.034 * (1 - 0.5 * u), { n: 2 }), 0, 0, fz + 0.002));
  });
  // sun discs at the springs: a gold boss ringed with rays, a topaz at the heart
  const sx = RIM.cHW + 0.03, sy = SPRING + 0.05, z = fz + ON_RIM;
  put(gold, at(dome(0.21, 0.07), sx, sy, z));
  for (let k = 0; k < 12; k++) { const a = (k * 30 + 15) * D, long = k % 2 === 0; put(gold, at(blade(rayC(sx, sy, a, 0.18, long ? 0.42 : 0.33), (u) => 0.065 * (1 - u), (u) => 0.035 * (1 - 0.5 * u), { n: 2 }), 0, 0, z)); }
  put(gold, at(ring(0.12, 0.024), sx, sy, z + 0.07));
  put(topaz, at(roundGem(0.105, 0.07), sx, sy, z + 0.06));
  const mx = Math.max(RIM.cHW + 0.07, RIM.band0 + 0.24); // small suns down the sides, inside the side band
  for (const y of [0.95, 2.05, 3.15]) {
    put(gold, at(dome(0.12, 0.05), mx, y, z));
    for (let k = 0; k < 8; k++) { const a = (k * 45 + 22.5) * D; put(gold, at(blade(rayC(mx, y, a, 0.1, 0.24), (u) => 0.05 * (1 - u), (u) => 0.03 * (1 - 0.5 * u), { n: 2 }), 0, 0, z)); }
    put(topaz, at(roundGem(0.065, 0.05), mx, y, z + 0.045));
  }
}

/** 3 - Moon Queen: a silver crescent cradling her, crescents and four-point stars along the arch */
function moonQueen({ fz }, put, M) {
  const silver = M(0xe6ebf5, { m: 0.75, r: 0.22, e: 0x1c2233 });
  const sapph = M(0x2c58f0, { m: 0.15, r: 0.15, e: 0x0c1f80 });
  const starM = M(0xf2f5fc, { m: 0.3, r: 0.32, e: 0x2a3044 }); // satin silver: bright from every side
  // the great crescent: its horns rise either side of her inside the arch (the bowl hides behind the banner)
  put(silver, at(blade(arcC(0, 4.6, 1.0, -26 * D, 33 * D), (u) => 0.17 * Math.pow(Math.cos(u * Math.PI / 2), 0.75) + 0.004, () => 0.07, { n: 20, k: 3, round: true }), 0, 0, fz - 0.004));
  const star = (x, y, L, z) => { // four points, the vertical ones longer, a sapphire heart
    for (let q = 0; q < 4; q++) { const a = q * 90 * D, l = q % 2 ? L : L * 0.72; put(starM, at(blade(rayC(x, y, a, 0, l), (u) => L * 0.3 * Math.pow(1 - u, 1.25), (u) => L * 0.2 * (1 - u * 0.6), { n: 6, k: 2, round: true }), 0, 0, z)); }
    put(sapph, at(roundGem(L * 0.2, L * 0.16), x, y, z + L * 0.1));
  };
  const moon = (x, y, r, face, z) => { // a crescent moon opening toward `face` (radians)
    put(silver, at(blade(arcC(x, y, r, face + 60 * D, face + 300 * D), (u) => r * 0.42 * Math.pow(Math.sin(Math.PI * u), 0.8) + 0.003, () => r * 0.3, { n: 18, k: 2, round: true }), 0, 0, z));
    put(sapph, at(roundGem(r * 0.32, r * 0.3), x + Math.cos(face) * r * 0.25, y + Math.sin(face) * r * 0.25, z + r * 0.1));
  };
  const z = fz + ON_RIM, sideX = Math.max(RIM.cHW + 0.05, RIM.band0 + 0.27); // side pieces clear of the answer area
  moon(RIM.cHW + 0.03, SPRING + 0.03, 0.24, 140 * D, z);
  const [ax, ay] = archAt(0.46, RIM.cHW, RIM.cAP); star(ax, ay, 0.3, z);
  const [bx, by] = archAt(0.75, RIM.cHW, RIM.cAP); star(bx, by + 0.03, 0.22, z);
  star(sideX, 3.2, 0.27, z); moon(sideX, 2.05, 0.19, 180 * D, z); star(sideX, 0.92, 0.27, z);
}

/** 4 - Lion Guardian: bronze mane curls frame the arch, amber medallions at the springs */
function lionGuardian({ fz }, put, M, brass) {
  const bronze = M(0x9e6636, { m: 0.5, r: 0.36, e: 0x2a1408 });
  const amber = M(0xff7c0a, { m: 0.15, r: 0.14, e: 0x5a2400 }); // amber, gate 4's crystal (never green: green reads as 'right')
  /** one mane curl: a round snail-shell spiral with a gold bead at its heart */
  const curl = (x, y, R, dir, a0, z) => {
    const { g, end } = tube(spiral(x, y, R, a0, dir * 1.7, 0.18, 32), (u) => R * (0.1 + 0.17 * smooth(u / 0.12)) * (1 - 0.35 * u), { seg: 32, rad: 6, flat: 0.8 });
    put(bronze, at(g, 0, 0, z));
    put(brass, new THREE.SphereGeometry(R * 0.2, 8, 6).translate(end.x, end.y, z + 0.01));
  };
  const z = fz + ON_RIM + 0.045, path = outline(RIM.outHW + 0.075, RIM.outAP + 0.025); // just outside the rim; tube backs clear its front
  let k = 0;
  for (let s = 0.42; s < path.length - 1.05; s += 0.5, k++) {
    const p = path.at(s); if (p.y > SPRING - 0.3 && p.y < SPRING + 0.35) continue; // the spring medallion sits here
    curl(p.x, p.y, 0.2, k % 2 ? 1 : -1, k * 1.7, z);
  }
  // spring medallion: a gold ring and boss holding a cut amber (the lion's earring)
  const sx = RIM.outHW - 0.015, sy = SPRING;
  put(brass, at(dome(0.17, 0.05), sx, sy, z - 0.02));
  put(brass, at(ring(0.17, 0.035), sx, sy, z + 0.02));
  put(amber, at(diamondGem(0.17, 0.24, 0.07), sx, sy, z + 0.03));
}

/** 5 - Stone Giant: sandstone blocks stack up the sides and step up toward him, indigo set in gold */
function stoneGiant({ fz }, put, M, brass) {
  const sand = M(0xd8a86c, { m: 0.05, r: 0.6, e: 0x2c1a08 });
  const indigo = M(0x4b3fd9, { m: 0.15, r: 0.16, e: 0x1a1060 }); // indigo, gate 5's crystal (no turquoise-green)
  const d = 0.17;
  const zb = fz + ON_RIM, block = (cx, cy, w, h) => put(sand, rbox(w, h, d, 0.04, 2).translate(cx, cy, zb + d / 2)); // back on top of the rim
  const inlay = (cx, cy, s) => { // an indigo square in a gold frame (square torus)
    put(brass, at(new THREE.TorusGeometry(s * 0.72, s * 0.11, 4, 4).rotateZ(Math.PI / 4), cx, cy, zb + d));
    put(indigo, at(squareGem(s * 0.9, s * 0.32), cx, cy, zb + d - 0.01));
  };
  const colX = RIM.outHW + 0.095;
  for (let i = 0; i < 5; i++) { const h = 0.66, y = 0.34 + h / 2 + i * (h + 0.06); block(colX, y, 0.46, h); inlay(colX, y, 0.2); }
  // the ziggurat steps climbing the arch toward the giant's crown
  // (from the spring block toward x 1.5 by the crown, each step a little higher than the last, riding the rim)
  const x0 = RIM.outHW + 0.005, x1 = 1.5, n = Math.max(3, Math.round((x0 - x1) / 0.52) + 1), dx = (x0 - x1) / (n - 1);
  let prev = -9;
  for (let i = 0; i < n; i++) {
    const u = i / (n - 1), cx = x0 - i * dx, h = 0.44 - 0.1 * u, w = Math.min(0.62, dx + 0.08) - 0.1 * u;
    const cy = i === 0 ? SPRING + 0.23 : Math.max(prev + 0.11, archY(cx, RIM.cHW, RIM.cAP) - 0.06);
    block(cx, cy, w, h); inlay(cx, cy, i === 0 ? 0.2 : 0.17); prev = cy;
  }
}

/** 6 - Eagle Guardian: two great wings of orange-bronze and gold feathers spread from behind him inside the arch */
function eagleGuardian({ fz }, put, M, brass) {
  const bronzeO = M(0xc0581c, { m: 0.4, r: 0.34, e: 0x3a1404 }); // warm deep orange-bronze (no red)
  const gold = M(0xf4b63e, { m: 0.72, r: 0.26, e: 0x4a2a00 });
  const citrine = M(0xf2b81c, { m: 0.1, r: 0.1, e: 0x7a5200 }); // citrine, gate 6's crystal
  const P = [0.66, 4.5], reach = (a) => reachIn(P[0], P[1], a, 0.2); // the wide feather ends stay clear of the rim
  const leaf = (hw) => (u) => (u < 0.7 ? hw * (0.42 + 0.58 * Math.sin(u / 0.7 * Math.PI / 2)) : hw * Math.pow(Math.max(0, Math.cos(Math.min(1, (u - 0.7) / 0.3) * Math.PI / 2)), 0.7));
  const feather = (m, a, r0, r1, hw, z) => put(m, at(blade(rayC(P[0], P[1], a, r0, r1, 0.06), leaf(hw), () => 0.035, { n: 14, k: 2, round: true }), 0, 0, z));
  [4, 13, 22, 31, 40, 49, 58].forEach((deg, i) => feather(bronzeO, deg * D, 0, reach(deg * D), 0.14, fz - 0.004 + i * 0.003));
  [8.5, 17.5, 26.5, 35.5, 44.5, 53.5].forEach((deg, i) => feather(gold, deg * D, 0.15, reach(deg * D) * 0.7, 0.125, fz + 0.035 + i * 0.003));
  [10, 22, 34, 46].forEach((deg, i) => feather(bronzeO, deg * D, 0.16, 0.16 + reach(deg * D) * 0.36, 0.1, fz + 0.07 + i * 0.003));
  put(bronzeO, at(dome(0.14, 0.05), 0.86, 4.56, fz + 0.1)); // a bronze boss sets off the citrine
  put(gold, at(ring(0.135, 0.026), 0.86, 4.56, fz + 0.13));
  put(citrine, at(roundGem(0.085, 0.06), 0.86, 4.56, fz + 0.135));
  put(citrine, at(diamondGem(0.16, 0.24, 0.07), RIM.cHW + 0.01, SPRING + 0.05, fz + ON_RIM + 0.025));
  put(brass, at(ring(0.15, 0.03, 4), RIM.cHW + 0.01, SPRING + 0.05, fz + ON_RIM + 0.03));
}

/** 7 - River Queen: teal wave scrolls up the sides, pink lotus flowers at the springs and beside her crown */
function riverQueen({ fz }, put, M, brass) {
  const teal = M(0x1ea89c, { m: 0.4, r: 0.28, e: 0x063c38 });
  const pink = M(0xf48ca2, { m: 0.05, r: 0.38, e: 0x4a1424 });
  const pearlM = M(0xfff4e6, { m: 0.1, r: 0.16, e: 0x3a3028 });
  /** an S-scroll of water: a small curl at the foot turning outward, a big crest curling over toward the door */
  const scroll = (x, y, s, z) => {
    const bot = spiral(0.07, -0.3, 0.12, Math.PI, 1.15, 0.25, 18).reverse(), top = spiral(0, 0.27, 0.17, 0, 1.2, 0.22, 24);
    const { g, start, end } = tube(bot.concat([[0.08, 0]], top).map(([px, py]) => [x + px * s, y + py * s]), (u) => s * (0.018 + 0.052 * Math.pow(Math.sin(Math.PI * u), 0.7)), { seg: 36, rad: 6 });
    put(teal, at(g, 0, 0, z));
    put(pearlM, pearl(0.042 * s, 10, 7).translate(end.x, end.y, z + 0.02));
    put(pearlM, pearl(0.034 * s, 10, 7).translate(start.x, start.y, z + 0.02));
  };
  const z = fz + ON_RIM + 0.05; // tube backs clear the rim's front
  for (const y of [0.72, 1.6, 2.48, 3.36]) scroll(Math.max(RIM.outHW + 0.065, RIM.band0 + 0.16), y, 0.95, z);
  const lotus = (x, y, s, z0) => {
    [[90, 0.36, 0.11], [62, 0.34, 0.1], [118, 0.34, 0.1], [34, 0.28, 0.09], [146, 0.28, 0.09]].forEach(([deg, l, hw], i) =>
      put(pink, at(blade(rayC(x, y, deg * D, 0, l * s), (u) => hw * s * Math.pow(Math.sin(Math.PI * Math.min(1, u * 0.85 + 0.08)), 0.7), () => 0.05 * s, { n: 10, k: 2, round: true }), 0, 0, z0 + (i > 2 ? 0 : 0.01))));
    [[74, 0.25], [106, 0.25]].forEach(([deg, l]) => put(pink, at(blade(rayC(x, y, deg * D, 0, l * s), (u) => 0.085 * s * Math.pow(Math.sin(Math.PI * Math.min(1, u * 0.85 + 0.08)), 0.7), () => 0.05 * s, { n: 10, k: 2, round: true }), 0, 0, z0 + 0.04)));
    put(brass, at(dome(0.09 * s, 0.05 * s, 20), x, y, z0 + 0.04));
  };
  lotus(RIM.cHW + 0.05, SPRING - 0.05, 1, z);
  lotus(1.05, archY(1.05, RIM.cHW, RIM.cAP) - 0.12, 0.72, fz + ON_RIM); // beside her crown, on the rim
  // a pearl garland inside the arch: two swags hung from small gold studs, a drop pearl at each low point
  const A = [0.15, 0.45, 0.78].map((t) => archAt(t, RIM.inHW - 0.12, RIM.inAP - 0.12)); // inside the opening
  for (let k = 0; k < 2; k++) {
    const [x0, y0] = A[k], [x1, y1] = A[k + 1], sag = 0.17 + 0.05 * k, P = (u) => [x0 + (x1 - x0) * u, y0 + (y1 - y0) * u - sag * Math.sin(Math.PI * u)];
    const n = Math.round((Math.hypot(x1 - x0, y1 - y0) + sag) / 0.078); let lo = [0, 9];
    for (let i = 1; i < n; i++) { const [x, y] = P(i / n); if (y < lo[1]) lo = [x, y]; put(pearlM, pearl(0.034, 8, 6).translate(x, y, fz + 0.04)); }
    put(pearlM, pearl(0.05, 12, 9).scale(0.9, 1.15, 0.9).translate(lo[0], lo[1] - 0.085, fz + 0.045));
  }
  A.forEach(([x, y]) => put(brass, at(dome(0.055, 0.035, 16), x, y, fz + 0.04)));
}

/** 8 - Tiger King: an orange band over the arch with bold dark stripes, amethysts and gold claw marks */
function tigerKing({ fz }, put, M, brass) {
  const orange = M(0xf08a28, { m: 0.35, r: 0.32, e: 0x3e1c04 });
  const ink = M(0x2a1a12, { m: 0.15, r: 0.42, e: 0x000000 });
  const amethyst = M(0x9a3cf0, { m: 0.15, r: 0.15, e: 0x34085a });
  const claw = M(0xffe08a, { m: 0.55, r: 0.22, e: 0x5a3e10 }); // pale bright gold: reads on the orange
  const HO = Math.min(RIM.outHW + 0.295, RIM.band1 - 0.06), AO = RIM.outAP + 0.325, HI = RIM.outHW + 0.027, AI = RIM.outAP + 0.027, zf = fz + 0.05; // band bevel meets the rim's, no overlap
  { const y0 = 0.15, sh = archShape(HO, y0, AO); sh.holes.push(archShape(HI, y0, AI, new THREE.Path())); put(orange, extrude(sh, 0.04, 0.025, fz - 0.015, 24), false); }
  const mid = outline((HO + HI) / 2, (AO + AI) / 2), bw = (HO - HI) / 2;
  for (let s = 0.42, k = 0; s < mid.length - 1.0; s += 0.34, k++) {
    { const y = mid.at(s).y; if (y > SPRING - 0.87 && y < SPRING + 0.42) continue; } // the spring jewel and the claw mark
    const side = k % 2 ? 1 : -1, len = bw * 1.88; // a curved brush stroke from the outer (1) or inner edge, nearly across
    const c = (u) => { const p = mid.at(s + side * (0.1 * u - 0.07 * Math.sin(Math.PI * u))), o = side * (bw - 0.004 - u * len); return [p.x + p.nx * o, p.y + p.ny * o]; };
    put(ink, at(blade(c, (u) => 0.058 * Math.pow(1 - u, 0.8) + 0.004, () => 0.016, { n: 10, k: 2, round: true }), 0, 0, zf - 0.004));
  }
  const jewel = (x, y, w, h) => { put(brass, at(diamondGem(w + 0.08, h + 0.1, 0.03), x, y, zf)); put(amethyst, at(diamondGem(w, h, 0.075), x, y, zf + 0.015)); };
  jewel((HO + HI) / 2, SPRING, 0.2, 0.3);
  { const [x, y] = archAt(0.5, (HO + HI) / 2, (AO + AI) / 2); jewel(x, y, 0.15, 0.22); }
  for (let i = 0; i < 3; i++) { // a claw mark: three gold slashes raked across the band below the spring jewel
    const cx = (HO + HI) / 2 + (i - 1) * 0.095, cy = SPRING - 0.55 + (i - 1) * 0.035;
    put(claw, at(blade(lineC(cx - 0.12, cy - 0.23, cx + 0.12, cy + 0.23), (u) => 0.042 * Math.pow(Math.sin(Math.PI * u), 0.75), () => 0.04, { n: 10, k: 2, round: true }), 0, 0, zf + 0.006));
  }
}

const DOORS = [null, sunKing, moonQueen, lionGuardian, stoneGiant, eagleGuardian, riverQueen, tigerKing];

export function godDecor(index, ctx) {
  const group = new THREE.Group(); group.name = 'godDecor';
  const build = DOORS[index];
  if (!build) return group; // gate 1: the nagas (gate.js) already theme the snake door
  SPRING = ctx.ARCH.spring; RIM = rimOf(ctx.TABLET, ctx.ARCH);
  const lists = new Map();
  /** add a right-half geometry for a material (and its mirror on the left) */
  const put = (m, g, mirror = true) => { if (!lists.has(m)) lists.set(m, []); const L = lists.get(m); L.push(g); if (mirror) L.push(mirrorX(g)); return g; };
  const M = (color, { m = 0.6, r = 0.3, e = 0x000000 } = {}) => ctx.own(new THREE.MeshStandardMaterial({ color, metalness: m, roughness: r, emissive: e, emissiveIntensity: 1 }));
  build(ctx, put, M, ctx.brass);
  for (const [m, L] of lists) {
    const g = merge(L); L.forEach((x) => x.dispose());
    const o = new THREE.Mesh(g, m); o.castShadow = false; o.receiveShadow = true; group.add(o);
  }
  return group;
}
