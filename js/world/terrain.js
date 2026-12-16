// =====================================================================
// TERRAIN - ground ribbons that follow the route (banks rise into the forest for depth), the paved
// path with curbs, and helpers to sample ground height off the path for placing props.
// =====================================================================
import * as THREE from '../vendor/three/three.module.min.js';
import { rbox, xf, contactAO } from './geo.js';
import { fbm2, smooth, clamp, lerp } from '../core/util.js';

const XS = [-46, -38, -31, -25, -20, -16, -12.5, -9.5, -7.2, -5.4, -4.1, -3.3, -2.9, -1.5, 0, 1.5, 2.9, 3.3, 4.1, 5.4, 7.2, 9.5, 12.5, 16, 20, 25, 31, 38, 46];

/** default bank profile: flat path, rising forest floor with noise */
export function bankProfile({ pathHalf = 2.9, left = 7, right = 7, width = 26, amp = 1.6, seed = 0, dropRight = null } = {}) {
  return (s, x) => {
    const ax = Math.abs(x);
    if (ax <= pathHalf + 0.05) return -0.08;
    const side = x < 0 ? left : right;
    const t = smooth((ax - pathHalf - 0.3) / width);
    let h = side * Math.pow(t, 1.3) + fbm2(s * 0.06 + seed, x * 0.07 + seed * 3, 4) * amp * clamp((ax - pathHalf) / 6, 0, 1) + 0.05;
    if (dropRight && x > dropRight.x) h = lerp(h, dropRight.depth, smooth((x - dropRight.x) / dropRight.w));
    return h;
  };
}

/** ground ribbon from s0 to s1 (world-space geometry, vertex coloured) */
export function groundRibbon(route, { s0, s1, ds = 2, height, xs = XS }) {
  const rows = Math.max(2, Math.ceil((s1 - s0) / ds) + 1), cols = xs.length;
  const pos = new Float32Array(rows * cols * 3), col = new Float32Array(rows * cols * 3), uv = new Float32Array(rows * cols * 2);
  const f = {};
  for (let i = 0; i < rows; i++) {
    const s = s0 + (s1 - s0) * i / (rows - 1);
    route.frame(s, f);
    for (let j = 0; j < cols; j++) {
      const x = xs[j], h = height(s, x), k = (i * cols + j);
      pos[k * 3] = f.pos.x + f.right.x * x; pos[k * 3 + 1] = f.pos.y + h; pos[k * 3 + 2] = f.pos.z + f.right.z * x;
      const ax = Math.abs(x), edge = ax < 3.6 ? 0.55 : ax < 6 ? 0.55 + (ax - 3.6) / 2.4 * 0.45 : 1;
      const v = edge * (0.9 + fbm2(s * 0.2, x * 0.2, 2) * 0.2);
      col[k * 3] = v; col[k * 3 + 1] = v; col[k * 3 + 2] = v;
      uv[k * 2] = x * 0.1; uv[k * 2 + 1] = s * 0.1;
    }
  }
  const idx = [];
  for (let i = 0; i < rows - 1; i++) for (let j = 0; j < cols - 1; j++) { const a = i * cols + j, b = a + 1, c = a + cols, d = c + 1; idx.push(a, b, c, b, d, c); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** paved path strip with a slight crown, from s0 to s1 */
export function pathStrip(route, { s0, s1, half = 2.9, ds = 1 }) {
  const rows = Math.max(2, Math.ceil((s1 - s0) / ds) + 1), xs = [-half, -half * 0.5, 0, half * 0.5, half];
  const pos = [], col = [], uv = [], idx = [];
  const f = {};
  for (let i = 0; i < rows; i++) {
    const s = s0 + (s1 - s0) * i / (rows - 1);
    route.frame(s, f);
    xs.forEach((x) => {
      const crown = 0.03 * (1 - (x / half) ** 2);
      pos.push(f.pos.x + f.right.x * x, f.pos.y + crown, f.pos.z + f.right.z * x);
      const v = 0.86 + 0.14 * (1 - Math.abs(x / half));
      col.push(v, v, v); uv.push(x, s);
    });
  }
  const c = xs.length;
  for (let i = 0; i < rows - 1; i++) for (let j = 0; j < c - 1; j++) { const a = i * c + j, b = a + 1, cc = a + c, d = cc + 1; idx.push(a, b, cc, b, d, cc); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** stone curbs along both path edges */
export function curbs(b, route, { s0, s1, half = 2.9, every = 1.25, skip = () => false }) {
  const m = new THREE.Matrix4();
  for (let s = s0; s < s1; s += every) {
    for (const sx of [-1, 1]) {
      if (skip(s, sx)) continue;
      const g = rbox(0.34, 0.26, every - 0.06, 0.05, 1);
      xf(g, [0, 0.06, 0]); contactAO(g, -0.07, 0.25, 0.55);
      route.matrix(s + every / 2, sx * (half + 0.12), 0, 0, m);
      g.applyMatrix4(m);
      b.add('stoneDark', g);
    }
  }
}
