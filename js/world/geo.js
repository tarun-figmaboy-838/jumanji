// =====================================================================
// GEO - geometry helpers and the Builder that merges a chamber's static parts by material
// (few draw calls), with baked contact shading in vertex colours.
// =====================================================================
import * as THREE from '../vendor/three/three.module.min.js';
import { clamp } from '../core/util.js';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3();

/** bevelled box (rounded edges), centred at origin */
export function rbox(w, h, d, r = 0.04, seg = 2) {
  r = Math.max(0.001, Math.min(r, w / 2 - 1e-3, h / 2 - 1e-3, d / 2 - 1e-3));
  const n = seg * 2 + 1;
  const g = new THREE.BoxGeometry(1, 1, 1, n, n, n);
  const pos = g.attributes.position, nor = g.attributes.normal;
  const half = 0.5 / n, box = new THREE.Vector3(w / 2 - r, h / 2 - r, d / 2 - r), p = new THREE.Vector3(), q = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    q.copy(p);
    q.x -= Math.sign(q.x) * half; q.y -= Math.sign(q.y) * half; q.z -= Math.sign(q.z) * half;
    q.normalize();
    pos.setXYZ(i, Math.sign(p.x) * box.x + q.x * r, Math.sign(p.y) * box.y + q.y * r, Math.sign(p.z) * box.z + q.z * r);
    nor.setXYZ(i, q.x, q.y, q.z);
  }
  // planar UVs in metres (only used where a material is not triplanar)
  return g;
}

/** apply position / rotation (euler radians) / scale to a geometry (returns it) */
export function xf(g, p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1]) {
  _e.set(r[0], r[1], r[2]); _q.setFromEuler(_e);
  _m.compose(_v.set(p[0], p[1], p[2]), _q, _s.set(s[0], s[1], s[2]));
  g.applyMatrix4(_m);
  return g;
}

/** set a constant vertex colour (linear) on a geometry */
export function paint(g, color) {
  const c = new THREE.Color(color);
  const n = g.attributes.position.count, arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}

/** darken vertices close to a ground height (baked contact shading) and in downward faces */
export function contactAO(g, groundY, range = 0.9, min = 0.45) {
  if (!g.attributes.color) paint(g, 0xffffff);
  const p = g.attributes.position, c = g.attributes.color, nm = g.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i) - groundY;
    let k = min + (1 - min) * clamp(y / range, 0, 1);
    if (nm) k *= 0.82 + 0.18 * clamp(nm.getY(i) * 0.5 + 0.5, 0, 1);
    c.setXYZ(i, c.getX(i) * k, c.getY(i) * k, c.getZ(i) * k);
  }
  return g;
}

/** per-vertex sway weight from height (0 below y0 .. 1 at y1), squared for a natural bend */
export function swayByHeight(g, y0, y1, pow = 2, scale = 1) {
  const p = g.attributes.position, a = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) a[i] = Math.pow(clamp((p.getY(i) - y0) / (y1 - y0), 0, 1), pow) * scale;
  g.setAttribute('aSway', new THREE.BufferAttribute(a, 1));
  return g;
}
export function swayConst(g, v = 0) {
  g.setAttribute('aSway', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(v), 1));
  return g;
}

/** merge geometries (position, normal, uv, color, aSway). Missing attributes are filled. */
export function merge(list) {
  list = list.filter(Boolean);
  if (!list.length) return null;
  const want = { position: 3, normal: 3, uv: 2, color: 3 };
  const hasSway = list.some((g) => g.attributes.aSway);
  if (hasSway) want.aSway = 1;
  let vCount = 0, iCount = 0;
  for (const g of list) { vCount += g.attributes.position.count; iCount += g.index ? g.index.count : g.attributes.position.count; }
  const out = new THREE.BufferGeometry();
  const arrays = {};
  for (const k in want) arrays[k] = new Float32Array(vCount * want[k]);
  const index = vCount > 65535 ? new Uint32Array(iCount) : new Uint16Array(iCount);
  let vo = 0, io = 0;
  for (const g of list) {
    const n = g.attributes.position.count;
    for (const k in want) {
      const a = g.attributes[k], size = want[k], dst = arrays[k];
      if (a) { for (let i = 0; i < n; i++) for (let j = 0; j < size; j++) dst[(vo + i) * size + j] = a.getComponent(i, j); }
      else if (k === 'color') dst.fill(1, vo * 3, (vo + n) * 3);
    }
    if (g.index) { const ix = g.index; for (let i = 0; i < ix.count; i++) index[io + i] = ix.getX(i) + vo; io += ix.count; }
    else { for (let i = 0; i < n; i++) index[io + i] = vo + i; io += n; }
    vo += n;
  }
  for (const k in want) out.setAttribute(k, new THREE.BufferAttribute(arrays[k], want[k]));
  out.setIndex(new THREE.BufferAttribute(index, 1));
  out.computeBoundingSphere(); out.computeBoundingBox();
  return out;
}

/** collects static geometry per material key; build() returns merged meshes in a group */
export class Builder {
  constructor() { this.parts = new Map(); this.disposables = []; }
  add(key, g) { if (!g) return g; if (!this.parts.has(key)) this.parts.set(key, []); this.parts.get(key).push(g); return g; }
  build(mats, { shadows = {} } = {}) {
    const group = new THREE.Group();
    for (const [key, list] of this.parts) {
      const g = merge(list);
      list.forEach((x) => x.dispose());
      if (!g) continue;
      const m = new THREE.Mesh(g, mats[key]);
      m.name = key;
      m.castShadow = shadows[key] !== undefined ? shadows[key] : !/leaf|foliage|shadow|glow|shaft|ground|paving/.test(key);
      m.receiveShadow = !/glow|shaft|shadow/.test(key);
      m.matrixAutoUpdate = false; m.updateMatrix();
      group.add(m);
      this.disposables.push(g);
    }
    this.parts.clear();
    return group;
  }
}

/** lathe from [r, y] pairs */
export function lathe(points, seg = 24, phi = 0) {
  const g = new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(Math.max(0.0001, r), y)), seg, phi);
  return g;
}

/** tube along a list of [x,y,z] points */
export function tube(points, radius = 0.05, seg = 16, radial = 8, taper = null) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  const g = new THREE.TubeGeometry(curve, seg, radius, radial, false);
  if (taper) {
    // scale rings toward the end: radius * taper(t)
    const p = g.attributes.position, centre = new THREE.Vector3(), v = new THREE.Vector3();
    for (let i = 0; i <= seg; i++) {
      curve.getPointAt(i / seg, centre);
      const k = taper(i / seg);
      for (let j = 0; j <= radial; j++) { const idx = i * (radial + 1) + j; v.fromBufferAttribute(p, idx).sub(centre).multiplyScalar(k).add(centre); p.setXYZ(idx, v.x, v.y, v.z); }
    }
    g.computeVertexNormals();
  }
  return g;
}

/** extruded 2D outline ([x,y] points) with bevel; extrusion along +z centred */
export function extrude(pts, depth, bevel = 0.02, curveSeg = 2) {
  const sh = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: curveSeg, curveSegments: 8 });
  g.translate(0, 0, -depth / 2);
  return g;
}

/** a ground contact shadow decal (flat quad) */
export function shadowDecal(w, d) {
  const g = new THREE.PlaneGeometry(w, d);
  g.rotateX(-Math.PI / 2);
  return g;
}

/** displaced icosphere blob for foliage clusters, vertex-coloured light-to-dark */
export function foliageBlob(radius, detail, noiseFn, colTop, colBottom, squash = 0.8) {
  const g = new THREE.IcosahedronGeometry(radius, detail);
  const p = g.attributes.position, v = new THREE.Vector3(), cA = new THREE.Color(colTop), cB = new THREE.Color(colBottom), c = new THREE.Color();
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = noiseFn(v.x * 1.3, v.y * 1.3, v.z * 1.3);
    v.multiplyScalar(1 + n * 0.28); v.y *= squash;
    p.setXYZ(i, v.x, v.y, v.z);
    const t = clamp(v.y / radius * 0.6 + 0.5 + n * 0.3, 0, 1);
    c.copy(cB).lerp(cA, t);
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  // soft canopy shading: mostly the ellipsoid's own normal, a little of the facet for leaf clumps
  const nrm = g.attributes.normal, f = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i); v.y /= squash * squash; v.normalize();
    f.fromBufferAttribute(nrm, i);
    v.multiplyScalar(0.78).addScaledVector(f, 0.22).normalize();
    nrm.setXYZ(i, v.x, v.y, v.z);
  }
  return g;
}

/** dispose every geometry / owned material / owned texture under an object */
export function disposeTree(obj, keepMaterials = true) {
  obj.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (!keepMaterials && o.material) [].concat(o.material).forEach((m) => { if (m.userData && m.userData.owned) { Object.values(m).forEach((v) => v && v.isTexture && v.dispose()); m.dispose(); } });
    if (o.material) [].concat(o.material).forEach((m) => { if (m.userData && m.userData.owned) { if (m.map && m.userData.ownMap) m.map.dispose(); m.dispose(); } });
    if (o.isInstancedMesh) o.dispose();
  });
}
