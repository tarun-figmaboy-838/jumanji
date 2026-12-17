// =====================================================================
// FLORA - instanced vegetation. Each species is built once (shared geometry, shared materials)
// and placed with instance matrices per chamber. Leaves use the generated leaf atlas.
// =====================================================================
import * as THREE from '../vendor/three/three.module.min.js';
import { merge, tube, foliageBlob, swayByHeight, swayConst, paint, contactAO, xf } from './geo.js';
import { rockGeo } from './kit.js';
import { rng, noise3, clamp, TAU } from '../core/util.js';

// ---------------------------------------------------------------- leaf ribbons mapped to atlas cells
function cellUV(cell) {
  const col = cell % 4, row = Math.floor(cell / 4);
  return { u0: col / 4 + 0.004, u1: (col + 1) / 4 - 0.004, v0: 1 - (row + 1) / 2 + 0.004, v1: 1 - row / 2 - 0.004 };
}
/**
 * ribbon along pts (array of Vector3), widths per point, side vectors per point; atlas cell; sway weights
 */
function ribbon(pts, widths, sides, cell, swayW, tint = 0xffffff) {
  const n = pts.length, pos = [], uv = [], sw = [], idx = [];
  const { u0, u1, v0, v1 } = cellUV(cell);
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1), p = pts[i], s = sides[i], w = widths[i] / 2;
    pos.push(p.x - s.x * w, p.y - s.y * w, p.z - s.z * w, p.x + s.x * w, p.y + s.y * w, p.z + s.z * w);
    uv.push(u0, v0 + (v1 - v0) * t, u1, v0 + (v1 - v0) * t);
    sw.push(swayW[i], swayW[i]);
    if (i < n - 1) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aSway', new THREE.Float32BufferAttribute(sw, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  paint(g, tint);
  return g;
}

/** an arching frond from origin along direction (yaw, pitch), length L, droop */
function frond(cell, yaw, pitch, L, width, droop, sway0, tint, seg = 7, widthProfile = (t) => Math.sin(t * Math.PI * 0.92 + 0.12)) {
  const pts = [], widths = [], sides = [], sw = [];
  const dir = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
  const side = new THREE.Vector3(Math.cos(yaw), 0, Math.sin(yaw));
  for (let i = 0; i < seg; i++) {
    const t = i / (seg - 1);
    const p = dir.clone().multiplyScalar(L * t); p.y -= droop * t * t * L;
    pts.push(p); widths.push(width * widthProfile(t) + 0.02); sides.push(side); sw.push(sway0 + t * (1 - sway0));
  }
  return ribbon(pts, widths, sides, cell, sw, tint);
}

const cache = new Map();
const memo = (k, f) => { if (!cache.has(k)) cache.set(k, f()); return cache.get(k); };

/** species definitions: { parts: [{ key, geo }], r (footprint radius), h } */
export function species(name) {
  return memo(name, () => {
    const r = rng(name.length * 977 + name.charCodeAt(0));
    const parts = [];
    const add = (key, g) => parts.push({ key, geo: g });
    if (name === 'tree' || name === 'treeTall') {
      const H = name === 'tree' ? 15 : 21, lean = r.range(-0.6, 0.6);
      const pts = []; for (let i = 0; i <= 8; i++) { const t = i / 8; pts.push([lean * t * t * 2 + Math.sin(t * 5) * 0.25, t * H, Math.cos(t * 4) * 0.2]); }
      const trunk = tube(pts, 0.62, 14, 9, (t) => 1 - t * 0.68);
      const roots = [];
      for (let k = 0; k < 5; k++) { const a = k / 5 * TAU + 0.3; roots.push(tube([[0, 1.6, 0], [Math.cos(a) * 0.9, 0.6, Math.sin(a) * 0.9], [Math.cos(a) * 1.8, -0.1, Math.sin(a) * 1.8]], 0.32, 5, 6, (t) => 1 - t * 0.7)); }
      const branches = [];
      const tops = [];
      for (let k = 0; k < 4; k++) {
        const a = k / 4 * TAU + r.range(0, 1), y0 = H * r.range(0.6, 0.78), len = r.range(3, 4.5);
        const e = [Math.cos(a) * len + lean * 1.4, y0 + len * 0.7, Math.sin(a) * len];
        branches.push(tube([[lean * 1.0, y0, 0], [Math.cos(a) * len * 0.5 + lean, y0 + len * 0.45, Math.sin(a) * len * 0.5], e], 0.2, 5, 6, (t) => 1 - t * 0.6));
        tops.push(e);
      }
      tops.push([lean * 2, H + 0.6, 0]);
      const tg = merge([trunk, ...roots, ...branches]); contactAO(tg, 0, 2.5, 0.4); swayByHeight(tg, H * 0.5, H * 1.3, 2, 0.35);
      add('trunk', tg);
      const blobs = tops.map((p, i) => xf(foliageBlob(r.range(2.6, 3.4) * (i === tops.length - 1 ? 1.15 : 1), 1, (x, y, z) => noise3(x + i, y, z), 0x8db44a, 0x234a1f, 0.62), p));
      const cg = merge(blobs); swayByHeight(cg, H * 0.5, H * 1.4, 1.5, 0.5);
      add('foliage', cg);
      return { parts, r: 2.2, h: H + 3 };
    }
    if (name === 'palm') {
      const H = 9.5, lean = 1.6;
      const pts = []; for (let i = 0; i <= 8; i++) { const t = i / 8; pts.push([lean * t * t, t * H, 0]); }
      const trunk = tube(pts, 0.24, 12, 8, (t) => 1.25 - t * 0.45); contactAO(trunk, 0, 1.2, 0.5); swayByHeight(trunk, 0, H, 2, 0.5);
      add('trunk', trunk);
      const crown = [];
      for (let k = 0; k < 10; k++) {
        const yaw = k / 10 * TAU + r.range(-0.15, 0.15), pitch = r.range(0.05, 0.55);
        const f = frond(2, yaw, pitch, r.range(3.6, 4.6), 1.5, 0.32, 0.5, 0xffffff, 8, (t) => Math.sin(t * Math.PI) * 0.75 + 0.2);
        xf(f, [lean, H, 0]); crown.push(f);
      }
      add('leaf', merge(crown));
      const nuts = []; for (let k = 0; k < 4; k++) { const a = k * 1.6; nuts.push(xf(new THREE.SphereGeometry(0.16, 8, 6), [lean + Math.cos(a) * 0.25, H - 0.25, Math.sin(a) * 0.25])); }
      const ng = merge(nuts); paint(ng, 0x5d5a25); swayConst(ng, 0.5); add('foliage', ng);
      return { parts, r: 1.2, h: H + 2 };
    }
    if (name === 'banana') {
      const stem = new THREE.CylinderGeometry(0.11, 0.16, 1.9, 8); xf(stem, [0, 0.95, 0]); paint(stem, 0x7f9a4a); swayByHeight(stem, 0, 2, 2, 0.15);
      add('foliage', stem);
      const L = []; for (let k = 0; k < 7; k++) { const f = frond(0, k / 7 * TAU + r.range(-0.2, 0.2), r.range(0.5, 0.95), r.range(1.9, 2.5), 0.72, 0.45, 0.15, 0xffffff, 7, (t) => Math.sin(t * Math.PI) * 0.9 + 0.1); xf(f, [0, 1.8, 0]); L.push(f); }
      add('leaf', merge(L));
      return { parts, r: 1.6, h: 3.6 };
    }
    if (name === 'fern') {
      const L = []; for (let k = 0; k < 10; k++) L.push(frond(1, k / 10 * TAU + r.range(-0.2, 0.2), r.range(0.45, 0.9), r.range(1.1, 1.6), 0.65, 0.55, 0, 0xffffff, 6));
      add('leaf', merge(L));
      return { parts, r: 1.2, h: 1.2 };
    }
    if (name === 'bush') {
      const L = [];
      for (let k = 0; k < 16; k++) {
        const a = r.range(0, TAU), up = r.range(0.1, 1.0);
        const f = frond(3, a, up, r.range(0.55, 0.8), 0.6, 0.1, 0.2, 0xffffff, 3, () => 1);
        xf(f, [Math.cos(a) * 0.3, r.range(0.2, 0.9), Math.sin(a) * 0.3]); L.push(f);
      }
      add('leaf', merge(L));
      return { parts, r: 1, h: 1.4 };
    }
    if (name === 'grass') {
      const L = []; for (let k = 0; k < 3; k++) L.push(frond(5, k / 3 * Math.PI, Math.PI / 2 - 0.05, 0.7, 0.9, 0, 0, 0xffffff, 2, () => 1));
      add('leaf', merge(L));
      return { parts, r: 0.5, h: 0.7 };
    }
    if (name === 'frangipani') {
      const br = [tube([[0, 0, 0], [0.1, 1.2, 0], [0, 2.0, 0.1]], 0.16, 6, 7, (t) => 1 - t * 0.3)];
      const ends = [];
      for (let k = 0; k < 5; k++) { const a = k / 5 * TAU + 0.4, l = r.range(1.2, 1.8); const e = [Math.cos(a) * l, 2.0 + l * 0.7, Math.sin(a) * l]; br.push(tube([[0, 1.9, 0], [Math.cos(a) * l * 0.4, 2.5, Math.sin(a) * l * 0.4], e], 0.1, 5, 6, (t) => 1 - t * 0.5)); ends.push(e); }
      const bg = merge(br); contactAO(bg, 0, 1, 0.5); swayByHeight(bg, 1.5, 4, 2, 0.15); add('trunk', bg);
      const lv = [], fl = [];
      for (const e of ends) {
        for (let k = 0; k < 6; k++) { const f = frond(3, k / 6 * TAU, r.range(0.3, 0.8), 0.55, 0.32, 0.1, 0.3, 0xffffff, 3, () => 1); xf(f, e); lv.push(f); }
        for (let k = 0; k < 3; k++) { const q = new THREE.PlaneGeometry(0.22, 0.22); const { u0, u1, v0, v1 } = cellUV(4); const uv = q.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) ? u1 : u0, uv.getY(i) ? v1 : v0); xf(q, [e[0] + r.range(-0.2, 0.2), e[1] + 0.15, e[2] + r.range(-0.2, 0.2)], [-Math.PI / 2 + r.range(-0.4, 0.4), 0, r.range(0, 3)]); swayConst(q, 0.4); paint(q, 0xffffff); fl.push(q); }
      }
      add('leaf', merge([...lv, ...fl]));
      return { parts, r: 1.8, h: 4 };
    }
    if (name === 'vine') {
      const L = []; for (let k = 0; k < 3; k++) { const len = r.range(3, 6); const pts = [], w = [], s = [], sw = []; for (let i = 0; i < 6; i++) { const t = i / 5; pts.push(new THREE.Vector3(k * 0.35 - 0.35, -len * t, Math.sin(t * 3 + k) * 0.15)); w.push(0.5); s.push(new THREE.Vector3(1, 0, 0)); sw.push(t); } L.push(ribbon(pts, w, s, 7, sw)); }
      add('leaf', merge(L));
      return { parts, r: 0.5, h: 6 };
    }
    if (name === 'treeMid') {
      // the middle storey: a short, leaning trunk and a broad low crown (fills the view between the floor and the canopy)
      const H = 7.5, lean = r.range(-0.5, 0.5);
      const pts = []; for (let i = 0; i <= 6; i++) { const t = i / 6; pts.push([lean * t * t * 1.6 + Math.sin(t * 4) * 0.18, t * H, Math.cos(t * 3) * 0.15]); }
      const trunk = tube(pts, 0.36, 10, 7, (t) => 1 - t * 0.6);
      const br = [], tops = [];
      for (let k = 0; k < 5; k++) {
        const a = k / 5 * TAU + r.range(0, 0.8), y0 = H * r.range(0.45, 0.7), len = r.range(2.2, 3.4);
        const e = [Math.cos(a) * len + lean, y0 + len * 0.55, Math.sin(a) * len];
        br.push(tube([[lean * 0.6, y0, 0], [Math.cos(a) * len * 0.5 + lean * 0.8, y0 + len * 0.35, Math.sin(a) * len * 0.5], e], 0.13, 4, 5, (t) => 1 - t * 0.6));
        tops.push(e);
      }
      tops.push([lean * 1.6, H + 0.4, 0]);
      const tg = merge([trunk, ...br]); contactAO(tg, 0, 2, 0.45); swayByHeight(tg, H * 0.4, H * 1.3, 2, 0.3);
      add('trunk', tg);
      const blobs = tops.map((p, i) => xf(foliageBlob(r.range(2.0, 2.7) * (i === tops.length - 1 ? 1.2 : 1), 1, (x, y, z) => noise3(x + i * 2.3, y, z + 4), 0xa3c457, 0x2b5221, 0.58), p));
      const cg = merge(blobs); swayByHeight(cg, H * 0.4, H * 1.4, 1.5, 0.45);
      add('foliage', cg);
      return { parts, r: 1.8, h: H + 2.5 };
    }
    if (name === 'crown' || name === 'crownLo') {
      // a far canopy crown: a cluster of foliage blobs with no trunk (it stands in the canopy carpet of the far
      // hills). crownLo uses the coarsest blobs for the farthest hills. Unlit by shadows, never swaying.
      const det = name === 'crown' ? 1 : 0, blobs = [];
      const spec = [[0, 0.62, 0, 1.0], [0.55, 0.42, 0.25, 0.68], [-0.45, 0.38, -0.35, 0.72], [0.05, 0.5, 0.6, 0.6]];
      spec.slice(0, det ? 4 : 3).forEach(([x, y, z, s], i) => blobs.push(xf(foliageBlob(s, det, (a, b2, c) => noise3(a * 2 + i * 3.1, b2 * 2, c * 2), 0x93b850, 0x1d3c19, 0.66), [x, y, z])));
      const g = merge(blobs); swayConst(g, 0);
      add('foliageStill', g);
      return { parts, r: 1, h: 1.4 };
    }
    if (name === 'taro') {
      // elephant ears: big heart-shaped leaves on long arching stalks
      const L = [], st = [];
      for (let k = 0; k < 6; k++) {
        const yaw = k / 6 * TAU + r.range(-0.3, 0.3), h = r.range(0.9, 1.5), out = r.range(0.25, 0.5);
        const tip = [Math.sin(yaw) * out, h, -Math.cos(yaw) * out];
        st.push(tube([[0, 0, 0], [tip[0] * 0.4, h * 0.6, tip[2] * 0.4], tip], 0.03, 4, 4));
        const f = frond(3, yaw, r.range(-0.35, 0.15), r.range(0.9, 1.25), 0.95, 0.25, 0.4, 0xffffff, 5, (t) => Math.sin(t * Math.PI * 0.95 + 0.15) * 0.95 + 0.05);
        xf(f, tip); L.push(f);
      }
      const sg = merge(st); paint(sg, 0x5f8a36); swayByHeight(sg, 0, 1.5, 2, 0.15);
      add('leaf', merge([...L, sg]));
      return { parts, r: 1.2, h: 2 };
    }
    if (name === 'fernTree') {
      // tree fern: a slim shaggy trunk with a crown of long arching fronds
      const H = r.range(2.6, 3.4), lean = r.range(-0.3, 0.3);
      const trunk = tube([[0, 0, 0], [lean * 0.4, H * 0.5, 0], [lean, H, 0.1]], 0.16, 6, 6, (t) => 1.25 - t * 0.35);
      contactAO(trunk, 0, 1.2, 0.5); swayByHeight(trunk, 0, H, 2, 0.15); add('trunk', trunk);
      const L = []; for (let k = 0; k < 9; k++) { const f = frond(1, k / 9 * TAU + r.range(-0.2, 0.2), r.range(0.1, 0.5), r.range(1.9, 2.5), 0.8, 0.5, 0.2, 0xffffff, 7); xf(f, [lean, H, 0.1]); L.push(f); }
      add('leaf', merge(L));
      return { parts, r: 1.6, h: H + 1 };
    }
    if (name === 'rock') {
      const g = rockGeo(1, 3.1, 0.6); contactAO(g, -0.15, 0.6, 0.55); swayConst(g, 0); add('stoneDark', g);
      return { parts, r: 1, h: 0.8 };
    }
    if (name === 'boulder') {
      const g = rockGeo(1, 8.7, 0.8); contactAO(g, -0.2, 1, 0.5); swayConst(g, 0); add('stone', g);
      return { parts, r: 1, h: 0.8 };
    }
    throw new Error('unknown species ' + name);
  });
}

/** collects instance placements per species and builds InstancedMeshes */
export class Forest {
  constructor(mats) { this.mats = mats; this.items = new Map(); this.tints = new Map(); }
  /** color (optional): a per-instance tint multiplied into the vertex colours (variety at no draw-call cost) */
  add(name, matrix, color = null) {
    if (!this.items.has(name)) { this.items.set(name, []); this.tints.set(name, []); }
    this.items.get(name).push(matrix.clone()); this.tints.get(name).push(color);
  }
  build({ shadows = true } = {}) {
    const group = new THREE.Group(), white = new THREE.Color(1, 1, 1);
    for (const [name, list] of this.items) {
      const sp = species(name), tints = this.tints.get(name), tinted = tints.some(Boolean);
      for (const { key, geo } of sp.parts) {
        const mat = this.mats[key];
        const im = new THREE.InstancedMesh(geo, mat, list.length);
        list.forEach((m, i) => im.setMatrixAt(i, m));
        if (tinted) tints.forEach((c, i) => im.setColorAt(i, c || white));
        im.instanceMatrix.needsUpdate = true;
        im.computeBoundingSphere();
        im.castShadow = shadows && (key === 'trunk' || key === 'foliage' || key === 'stone' || key === 'stoneDark') && sp.h > 3;
        im.receiveShadow = true;
        im.name = name + ':' + key;
        group.add(im);
      }
    }
    return group;
  }
}

/** scatter placements in path space with exclusion: returns [{ s, x, scale, yaw }] */
export function scatter(route, { s0, s1, xMin = 4, xMax = 40, count = 40, seed = 1, avoid = [], side = 0, minGap = 0 }) {
  const r = rng(seed), out = [];
  let guard = 0;
  while (out.length < count && guard++ < count * 30) {
    const s = r.range(s0, s1), sgn = side || r.sign(), x = sgn * r.range(xMin, xMax);
    if (avoid.some((a) => Math.abs(s - a.s) < a.ds && Math.abs(x - a.x) < a.dx)) continue;
    if (minGap && out.some((o) => Math.abs(o.s - s) < minGap && Math.abs(o.x - x) < minGap)) continue;
    out.push({ s, x, scale: r.range(0.8, 1.25), yaw: r.range(0, TAU) });
  }
  return out;
}
void clamp;
