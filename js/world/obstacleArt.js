// =====================================================================
// OBSTACLE ART - the look of the run hazards. Single-colour crystals (one bold jewel tone per kind, cut
// facets, a bright inner core, a rim light and a slow pulse) held by clean, polished mounts in the UI's
// palette: brass, ivory stone and jade inlay. No textures, no noise.
// Materials are shared (created once, never disposed per obstacle); geometry is built per obstacle and
// disposed with it. Crystal geometry carries `color` (facet shade) and `aGlow` (1 at the core .. 0 at the rim).
// =====================================================================
import * as THREE from '../vendor/three/three.module.min.js';
import { uniforms } from './materials.js';
import { rbox, xf, contactAO } from './geo.js';

/** pulse strength for every crystal (1 = breathing glow, 0 = steady: reduced motion) */
export const PULSE = { value: 1 };

let ENV = null;
/** a tiny warm probe for the polished metal and the crystals: dark floor, a bright torch-lit band at the
 *  horizon with three hot spots (so brass shows crisp highlights), a dim roof */
function warmEnv() {
  if (ENV) return ENV;
  const W = 96, H = 48, d = new Uint8Array(W * H * 4);
  const stops = [[0.0, [46, 32, 22]], [0.36, [118, 86, 56]], [0.5, [255, 222, 164]], [0.62, [150, 112, 76]], [1.0, [34, 34, 42]]]; // down .. up
  for (let y = 0; y < H; y++) {
    const v = y / (H - 1);
    let i = 0; while (i < stops.length - 2 && v > stops[i + 1][0]) i++;
    const [v0, c0] = stops[i], [v1, c1] = stops[i + 1], f = Math.min(1, Math.max(0, (v - v0) / (v1 - v0)));
    for (let x = 0; x < W; x++) {
      const spot = Math.pow(Math.max(0, Math.cos((x / W) * Math.PI * 6)), 30) * Math.exp(-Math.pow((v - 0.56) / 0.07, 2));
      const o = (y * W + x) * 4;
      for (let c = 0; c < 3; c++) d[o + c] = Math.min(255, Math.round(c0[c] * (1 - f) + c1[c] * f + spot * 230));
      d[o + 3] = 255;
    }
  }
  ENV = new THREE.DataTexture(d, W, H);
  ENV.mapping = THREE.EquirectangularReflectionMapping; ENV.colorSpace = THREE.SRGBColorSpace;
  ENV.magFilter = ENV.minFilter = THREE.LinearFilter; ENV.needsUpdate = true;
  return ENV;
}

let MATS = null;
/** the mount palette (keys used with geo.js Builder): polished brass, deep bronze, ivory stone, jade, dark slot */
export function artMats() {
  if (MATS) return MATS;
  const env = warmEnv(), std = (o) => new THREE.MeshStandardMaterial({ vertexColors: true, envMap: env, ...o });
  MATS = {
    gold: std({ color: 0xf2b553, metalness: 1, roughness: 0.24, envMapIntensity: 1.35 }),
    bronze: std({ color: 0xb87434, metalness: 1, roughness: 0.32, envMapIntensity: 1.1 }),
    stone: std({ color: 0xf2e4c6, metalness: 0, roughness: 0.7, envMapIntensity: 0.55 }),
    jade: std({ color: 0x17645a, metalness: 0.05, roughness: 0.26, envMapIntensity: 1.0 }),
    slot: std({ color: 0x1c130c, metalness: 0, roughness: 0.95, envMapIntensity: 0.2 }),
  };
  return MATS;
}

const CRY = new Map();
/** glowing single-colour crystal: jewel body, bright core, rim light, lit chamfered edges, a slow pulse */
export function crystalMat(tint) {
  if (CRY.has(tint)) return CRY.get(tint);
  const c = new THREE.Color(tint), lite = c.clone().lerp(new THREE.Color(1, 1, 1), 0.5);
  const m = new THREE.MeshStandardMaterial({ color: c.clone().multiplyScalar(0.7), vertexColors: true, roughness: 0.16, metalness: 0, emissive: c, emissiveIntensity: 1,
    envMap: warmEnv(), envMapIntensity: 0.55, flatShading: true });
  const phase = { value: (CRY.size * 1.7) % 6.28 }, liteU = { value: lite };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uniforms.uTime; sh.uniforms.uPulse = PULSE; sh.uniforms.uPhase = phase; sh.uniforms.uLite = liteU;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aGlow; varying float vGlow;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = aGlow;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uTime; uniform float uPulse; uniform float uPhase; uniform vec3 uLite; varying float vGlow;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float cNdv = abs(dot(normal, normalize(vViewPosition)));
        float cRim = pow(1.0 - cNdv, 3.0);
        float cPul = 1.0 + uPulse * 0.18 * sin(uTime * 2.4 + uPhase);
        float cEdge = smoothstep(1.2, 1.3, vColor.r);
        float cCore = vGlow * vGlow;
        totalEmissiveRadiance = emissive * (0.14 + 0.62 * cCore) * cPul          // saturated glow rising to the core
          + uLite * pow(vGlow, 10.0) * 0.45 * cPul                                // a small white-hot heart
          + mix(emissive, uLite, 0.35) * (cRim * 0.55 + cEdge * 0.22);            // rim light and lit edges`);
  };
  m.customProgramCacheKey = () => 'pb-crystal-v1';
  CRY.set(tint, m);
  return m;
}

/** flat-shaded convex solid: triangles oriented away from `centre`, per-vertex shade (color) and glow */
function solid(centre) {
  const pos = [], nrm = [], col = [], glow = [], E1 = new THREE.Vector3(), E2 = new THREE.Vector3(), N = new THREE.Vector3(), C = new THREE.Vector3();
  return {
    tri(a, b, c, sh = [1, 1, 1], gl = [0, 0, 0]) {
      E1.subVectors(b, a); E2.subVectors(c, a); N.crossVectors(E1, E2).normalize();
      C.copy(a).add(b).add(c).divideScalar(3).sub(centre);
      let v = [a, b, c], s = sh, g = gl;
      if (N.dot(C) < 0) { v = [a, c, b]; s = [sh[0], sh[2], sh[1]]; g = [gl[0], gl[2], gl[1]]; N.negate(); }
      v.forEach((p, i) => { pos.push(p.x, p.y, p.z); nrm.push(N.x, N.y, N.z); col.push(s[i], s[i], s[i]); glow.push(g[i]); });
    },
    quad(a, b, c, d, sh, gl) { const s = Array.isArray(sh) ? sh : [sh, sh, sh, sh], g = Array.isArray(gl) ? gl : [gl, gl, gl, gl]; this.tri(a, b, c, [s[0], s[1], s[2]], [g[0], g[1], g[2]]); this.tri(a, c, d, [s[0], s[2], s[3]], [g[0], g[2], g[3]]); },
    geometry() {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.setAttribute('aGlow', new THREE.Float32BufferAttribute(glow, 1));
      g.computeBoundingSphere();
      return g;
    },
  };
}

/** a cut crystal slab over a triangle (pane-local, centred): each face rises in three facets to a raised core,
 *  every edge chamfered (the chamfers read as lit edges), depth d */
export function crystalSlab(poly, d = 0.5, b = 0.07, rise = 0.13) {
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const cx = (poly[0][0] + poly[1][0] + poly[2][0]) / 3, cy = (poly[0][1] + poly[1][1] + poly[2][1]) / 3;
  const per = [0, 1, 2].reduce((a, i) => a + Math.hypot(poly[(i + 1) % 3][0] - poly[i][0], poly[(i + 1) % 3][1] - poly[i][1]), 0);
  const area = Math.abs((poly[1][0] - poly[0][0]) * (poly[2][1] - poly[0][1]) - (poly[2][0] - poly[0][0]) * (poly[1][1] - poly[0][1])) / 2;
  const k = 1 - Math.min(0.45, b / (2 * area / per));
  const inner = poly.map(([x, y]) => [cx + (x - cx) * k, cy + (y - cy) * k]);
  const S = solid(V(cx, cy, 0)), zf = d / 2, zr = d / 2 - Math.min(b, d * 0.3);
  for (const sd of [1, -1]) {
    const core = V(cx, cy, sd * (zf + d * rise));
    for (let i = 0; i < 3; i++) { const j = (i + 1) % 3; S.tri(V(...inner[i], sd * zf), V(...inner[j], sd * zf), core, [0.8, 0.8, 1.16], [0.25, 0.25, 1]); }
    for (let i = 0; i < 3; i++) { const j = (i + 1) % 3; S.quad(V(...inner[i], sd * zf), V(...inner[j], sd * zf), V(...poly[j], sd * zr), V(...poly[i], sd * zr), 1.28, 0.1); }
  }
  for (let i = 0; i < 3; i++) {
    const j = (i + 1) % 3, up = (poly[i][1] + poly[j][1]) / 2 > cy ? 1.0 : 0.74;
    S.quad(V(...poly[i], zr), V(...poly[j], zr), V(...poly[j], -zr), V(...poly[i], -zr), up, 0);
  }
  return S.geometry();
}

/** a three-sided crystal pyramid whose front silhouette is the 'up' triangle w x h (depth d): every sloping
 *  face is cut into three facets around a raised, glowing core */
export function crystalPyramid(w, h, d = 1.0) {
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const A = V(-w / 2, -h / 2, d / 3), B = V(w / 2, -h / 2, d / 3), Cb = V(0, -h / 2, -2 * d / 3), T = V(0, h / 2, 0);
  const O = V(0, -h / 4, 0), S = solid(O);
  for (const [P0, P1, k] of [[A, B, 1.0], [B, Cb, 0.86], [Cb, A, 0.8]]) {
    const c = P0.clone().add(P1).add(T).divideScalar(3), n = c.clone().sub(O).normalize();
    const core = c.addScaledVector(n, d * 0.08);
    S.tri(P0, P1, core, [0.76 * k, 0.76 * k, 1.16 * k], [0.15, 0.15, 1]);
    S.tri(P1, T, core, [0.76 * k, 1.06 * k, 1.16 * k], [0.15, 0.45, 1]);
    S.tri(T, P0, core, [1.06 * k, 0.76 * k, 1.16 * k], [0.45, 0.15, 1]);
  }
  S.tri(A, B, Cb, 0.55, 0);
  return S.geometry();
}

// ------------------------------------------------------------------ mount pieces (plain geometry for a Builder)
/** carved stone block with soft contact shading toward its foot */
export function stoneBlock(w, h, d, p, r = 0.05) { return contactAO(xf(rbox(w, h, d, r, 2), p), p[1] - h / 2, Math.min(0.8, h), 0.72); }
/** polished metal bar / plate */
export function bar(w, h, d, p, rot = [0, 0, 0], r = 0.025) { return xf(rbox(w, h, d, r, 1), p, rot); }
/** a bar from point a to point b (in the xy plane at depth z), square section s, depth dz */
export function strut(a, b, s, dz, z = 0, extend = 0) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) + extend * 2;
  return xf(rbox(s, L, dz, Math.min(0.03, s / 3), 1), [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, z], [0, 0, Math.atan2(-dx, dy)]);
}
/** a round rod along the y axis from y0 to y1 at (x, z) */
export function rod(r, x, y0, y1, z = 0, seg = 10) { return new THREE.CylinderGeometry(r, r, Math.abs(y1 - y0), seg, 1).translate(x, (y0 + y1) / 2, z); }
/** a disc / short cylinder facing +z */
export function disc(r, t, p, seg = 24) { return new THREE.CylinderGeometry(r, r, t, seg, 1).rotateX(Math.PI / 2).translate(p[0], p[1], p[2]); }
/** a cut-gem knob (octahedron) for finials and caps */
export function knob(r, p) { return new THREE.OctahedronGeometry(r, 0).translate(p[0], p[1], p[2]); }
