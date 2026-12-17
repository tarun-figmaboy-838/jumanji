// =====================================================================
// TEMPLE - the enclosed temple interior of chambers 2..8 (after the gate-1 doorway): carved-stone halls
// whose coffered roof of heavy beams rests on wall cornices and pillar capitals, bronze sconces with
// living flames, turquoise water channels fed by wall spouts, guardian niches, ferns and moss at the base.
// The roof is closed everywhere (turns, the gorge bridge, door openings, raised gate bays): no sky.
//  - Shell geometry is merged per material in its own Builder and casts no shadows, so the roof never
//    blacks out the interior; statues and props cast as usual.
//  - Torchlight is baked into vertex colours (warm pools around every sconce, cool bounce over the water);
//    flames, halos, wall glows and water caustics are ONE additive draw call per hall, animated by the
//    shared uTime uniform. No real lights are added.
// Path space: s along the route, x to the right, y up from the route floor. "Wall-local" frames: u along
// the wall, y up, +z out of the wall toward the path.
// =====================================================================
import * as THREE from '../vendor/three/three.module.min.js';
import { Builder, rbox, xf, paint, contactAO, lathe, merge } from './geo.js';
import { uniforms } from './materials.js';
import * as TX from './textures.js';
import * as K from './kit.js';
import { waterSurfaceMaterial, fallMaterial, edgeAttr } from './water.js';
import { rng, clamp, TAU } from '../core/util.js';

const M4 = () => new THREE.Matrix4();
/** material keys of the temple interior (materials.js: tStone, tClean, tCarve, tDark) */
export const ST = 'tStone', CL = 'tClean', CV = 'tCarve', DK = 'tDark';
/** a Builder proxy that maps the kit's ruin-stone keys onto the temple's cleaner stones */
export const templeKeys = (b) => ({ add: (key, g) => b.add({ stone: ST, stoneDark: DK, stoneClean: CL, carve: CV }[key] || key, g) });
const _T = new THREE.Matrix4(), _R = new THREE.Matrix4();

/** a solid swept along the route. prof: clockwise [[x, y], ...] (x right, y up) -> outward normals */
export function sweep(route, s0, s1, prof, ds = 0.75) {
  const n = Math.max(1, Math.ceil((s1 - s0) / ds)), RN = prof.length, pos = [], idx = [], f = {};
  for (let i = 0; i <= n; i++) {
    const s = s0 + (s1 - s0) * i / n; route.frame(s, f);
    for (const [x, y] of prof) pos.push(f.pos.x + f.right.x * x, f.pos.y + y, f.pos.z + f.right.z * x);
    if (i) { const a = (i - 1) * RN, c = i * RN; for (let k = 0; k < RN; k++) { const k2 = (k + 1) % RN; idx.push(a + k, a + k2, c + k, a + k2, c + k2, c + k); } }
  }
  for (let k = 1; k < RN - 1; k++) idx.push(0, k + 1, k);
  const e = n * RN; for (let k = 1; k < RN - 1; k++) idx.push(e, e + k, e + k + 1);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  const ng = g.toNonIndexed(); g.dispose(); ng.computeVertexNormals();
  return paint(ng, 0xffffff);
}

/** clockwise rectangle [x0..x1] x [y0..y1] with extra points on the sides (ys) and top/bottom (xs) */
export function rect(x0, x1, y0, y1, { ys = [], xs = [] } = {}) {
  const Y = ys.filter((y) => y > y0 + 1e-3 && y < y1 - 1e-3).sort((a, b) => a - b), X = xs.filter((x) => x > x0 + 1e-3 && x < x1 - 1e-3).sort((a, b) => a - b);
  return [[x0, y0], ...Y.map((y) => [x0, y]), [x0, y1], ...X.map((x) => [x, y1]), [x1, y1], ...Y.slice().reverse().map((y) => [x1, y]), [x1, y0], ...X.slice().reverse().map((x) => [x, y0])];
}
const steps = (a, b, d) => { const o = []; for (let v = a + d; v < b - d * 0.4; v += d) o.push(v); return o; };

// ------------------------------------------------------------------ carved pieces (local geometry)
/** lotus medallion facing +z: backing disc, two rings of faceted petals and a domed boss (~250 tris) */
export function rosetteGeo(r = 0.4, petals = 8) {
  const parts = [];
  parts.push(new THREE.CylinderGeometry(r, r * 1.05, 0.08, 20).rotateX(Math.PI / 2).translate(0, 0, 0.04));
  for (let ring = 0; ring < 2; ring++) {
    const rr = ring ? r * 0.42 : r * 0.72, L = ring ? r * 0.34 : r * 0.42, W = ring ? r * 0.2 : r * 0.26, off = ring ? Math.PI / petals : 0;
    for (let k = 0; k < petals; k++) {
      const a = k / petals * TAU + off, p = new THREE.IcosahedronGeometry(1, 0);
      p.scale(W, L, ring ? 0.1 : 0.08); p.rotateZ(a - Math.PI / 2); p.translate(Math.cos(a) * rr, Math.sin(a) * rr, ring ? 0.13 : 0.1);
      parts.push(p);
    }
  }
  parts.push(lathe([[r * 0.2, 0], [r * 0.19, 0.04], [r * 0.12, 0.1], [0.001, 0.12]], 10).rotateX(Math.PI / 2).translate(0, 0, 0.12));
  return merge(parts.map((g) => (g.index ? g.toNonIndexed() : g)).map((g) => { g.computeVertexNormals(); return g; }));
}

/** bronze wall sconce (wall-local, +z out of the wall); returns geometries by key and the flame point */
function sconceParts() {
  const plate = xf(rbox(0.44, 0.66, 0.07, 0.02), [0, -0.12, 0.035]);
  const arm = xf(rbox(0.07, 0.07, 0.46, 0.02), [0, -0.06, 0.27]);
  const strut = xf(rbox(0.05, 0.42, 0.05, 0.015), [0, -0.27, 0.19], [-0.75, 0, 0]);
  const bowl = xf(lathe([[0.001, -0.13], [0.07, -0.13], [0.1, -0.06], [0.18, 0.04], [0.23, 0.11], [0.2, 0.13], [0.001, 0.08]], 12), [0, 0.0, 0.47]);
  const ring = xf(new THREE.TorusGeometry(0.2, 0.025, 6, 16).rotateX(Math.PI / 2), [0, 0.1, 0.47]);
  return { carve: [plate], bronze: [arm, strut, bowl, ring], flame: new THREE.Vector3(0, 0.2, 0.47) };
}

// ------------------------------------------------------------------ flames, halos, glows, caustics
let FX_MAT = null;
/** one additive material for every flame / halo / wall glow / water caustic (shared, compiled once) */
export function torchMaterial() {
  if (FX_MAT) return FX_MAT;
  FX_MAT = new THREE.ShaderMaterial({
    uniforms: { uTime: uniforms.uTime, uNoise: { value: TX.noiseTex() } },
    vertexShader: `uniform float uTime; attribute vec2 aCorner; attribute vec4 aInfo;
      varying vec2 vC; varying float vKind; varying float vI; varying float vPh; varying float vFade; varying float vSize;
      void main(){
        float kind = aInfo.y, ph = aInfo.z;
        float fl = 0.84 + 0.09 * sin(uTime * 11.0 + ph) + 0.05 * sin(uTime * 17.3 + ph * 2.3) + 0.04 * sin(uTime * 5.1 + ph * 0.7);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        if (kind < 0.5) { vec2 sz = aInfo.x * vec2(0.42, 0.9 + (fl - 0.84) * 1.6); mv.xy += aCorner * sz + vec2(0.0, sz.y * 0.72); }
        else if (kind < 1.5) { mv.xy += aCorner * aInfo.x * (0.9 + 0.12 * fl); }
        vC = aCorner; vKind = kind; vPh = ph; vSize = aInfo.x;
        vI = aInfo.w * (kind < 0.5 || kind > 2.5 ? 1.0 : fl);
        vFade = 1.0 - smoothstep(60.0, 120.0, -mv.z);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `uniform float uTime; uniform sampler2D uNoise;
      varying vec2 vC; varying float vKind; varying float vI; varying float vPh; varying float vFade; varying float vSize;
      void main(){
        vec3 col = vec3(0.0);
        if (vKind < 0.5) {
          float v = vC.y * 0.5 + 0.5;
          float n = texture2D(uNoise, vec2(vC.x * 0.16 + vPh, v * 0.32 - uTime * 0.85)).g;
          float n2 = texture2D(uNoise, vec2(vC.x * 0.3 - vPh, v * 0.6 - uTime * 1.6)).b;
          float x = vC.x + (n - 0.5) * 0.9 * v;
          float w = (1.0 - pow(v, 1.3)) * (0.5 + 0.5 * smoothstep(0.0, 0.22, v));
          float d = abs(x) / max(w, 0.001);
          float body = smoothstep(1.0, 0.45, d) * smoothstep(0.0, 0.1, v) * smoothstep(1.0, 0.7, v + (n2 - 0.5) * 0.4);
          float core = smoothstep(0.55, 0.0, d) * smoothstep(0.6, 0.08, v);
          col = mix(vec3(0.95, 0.24, 0.04), vec3(1.0, 0.62, 0.16), smoothstep(0.1, 0.9, body)) * body * 1.7 + vec3(1.0, 0.9, 0.62) * core * 1.2;
        } else if (vKind < 1.5) {
          float r2 = dot(vC, vC);
          col = vec3(1.0, 0.5, 0.16) * exp(-r2 * 3.2) * (1.0 - smoothstep(0.6, 1.0, r2)) * 0.5;
        } else if (vKind < 2.5) {
          float r2 = dot(vC, vC);
          col = vec3(1.0, 0.46, 0.14) * exp(-r2 * 2.4) * (1.0 - smoothstep(0.7, 1.0, r2)) * 0.32;
        } else {
          vec2 p = vC * vec2(vSize, 0.6);
          float a = texture2D(uNoise, p * 0.55 + vec2(uTime * 0.05, uTime * 0.03)).g;
          float b = texture2D(uNoise, p * 0.75 - vec2(uTime * 0.04, -uTime * 0.05) + 0.37).g;
          float l = clamp(1.0 - abs(a - b) * 7.0, 0.0, 1.0); l = l * l * l;
          float edge = smoothstep(1.0, 0.2, abs(vC.x)) * smoothstep(1.0, -0.3, vC.y) * smoothstep(-1.0, -0.5, vC.y);
          col = vec3(0.3, 0.8, 0.85) * (l * 0.5 + 0.05) * edge * edge;
        }
        gl_FragColor = vec4(col * vI * vFade, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
  });
  return FX_MAT;
}

/** accumulates billboards (flames, halos) and oriented quads (glows, caustics) into one mesh */
class Glows {
  constructor() { this.pos = []; this.corner = []; this.info = []; this.idx = []; }
  _v(p, cx, cy, info) { this.pos.push(p.x, p.y, p.z); this.corner.push(cx, cy); this.info.push(...info); }
  billboard(p, size, kind, ph, inten) {
    const b = this.pos.length / 3; for (const [cx, cy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) this._v(p, cx, cy, [size, kind, ph, inten]);
    this.idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  quad(c, right, up, hw, hh, kind, ph, inten, size = 1) {
    const b = this.pos.length / 3, p = new THREE.Vector3();
    for (const [cx, cy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { p.copy(c).addScaledVector(right, cx * hw).addScaledVector(up, cy * hh); this._v(p, cx, cy, [size, kind, ph, inten]); }
    this.idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  build() {
    if (!this.idx.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('aCorner', new THREE.Float32BufferAttribute(this.corner, 2));
    g.setAttribute('aInfo', new THREE.Float32BufferAttribute(this.info, 4));
    g.setIndex(this.idx); g.computeBoundingSphere();
    const m = new THREE.Mesh(g, torchMaterial()); m.frustumCulled = false; m.renderOrder = 6;
    return m;
  }
}

// ------------------------------------------------------------------ baked torchlight
/** brighten vertex colours near lights: lights [{ p, r, i, c: [r, g, b] }] (warm torches, cool water) */
export function bakeLight(geos, lights) {
  if (!lights.length) return;
  const v = new THREE.Vector3(), n = new THREE.Vector3(), d = new THREE.Vector3(), box = new THREE.Box3();
  for (const g of geos) {
    if (!g || !g.attributes.position) continue;
    if (!g.attributes.color) paint(g, 0xffffff);
    g.computeBoundingBox(); box.copy(g.boundingBox);
    const near = lights.filter((L) => box.distanceToPoint(L.p) < L.r);
    if (!near.length) continue;
    const P = g.attributes.position, C = g.attributes.color, N = g.attributes.normal;
    for (let k = 0; k < P.count; k++) {
      v.fromBufferAttribute(P, k);
      let r = 0, gg = 0, bb = 0;
      for (const L of near) {
        d.subVectors(L.p, v); const dist = d.length(); if (dist >= L.r) continue;
        const f = (1 - dist / L.r) ** 2;
        let face = 1; if (N) { n.fromBufferAttribute(N, k); face = 0.35 + 0.65 * clamp(n.dot(d) / (dist + 1e-4), 0, 1); }
        const w = L.i * f * face; r += L.c[0] * w; gg += L.c[1] * w; bb += L.c[2] * w;
      }
      C.setXYZ(k, C.getX(k) * Math.min(2.4, 1 + r), C.getY(k) * Math.min(2.4, 1 + gg), C.getZ(k) * Math.min(2.4, 1 + bb));
    }
    C.needsUpdate = true;
  }
}

const WARM = [1.0, 0.6, 0.28], COOL = [0.16, 0.5, 0.55];

// ------------------------------------------------------------------ the hall
export class Temple {
  /** A: the chamber's area record (route, mats, group, fx, owned, forest, b) */
  constructor(A, { seed = 1 } = {}) {
    this.A = A; this.route = A.route; this.b = new Builder(); this.glows = new Glows(); this.lights = [];
    this.water = []; this.falls = []; this.r = rng(seed * 31 + 7); this.ph = seed;
    A.indoor = true;
    // the area's path strip and curbs were laid already: give them the temple's clean flagstones and kerbs
    for (const [from, to] of [['paving', 'tFloor'], ['stoneDark', DK]]) { const l = A.b.parts.get(from); if (l) { A.b.parts.delete(from); l.forEach((g) => A.b.add(to, g)); } }
  }

  /** route matrix with a local offset (path space) */
  m(s, x = 0, y = 0, yaw = 0) { return this.route.matrix(s, x, y, yaw, M4()); }
  /** wall-local frame on side sx (-1 left, 1 right) at wall face x = sx * W, pushed `out` toward the path */
  wm(s, sx, W, out = 0, y = 0) { return this.route.matrix(s, sx * (W - out), y, sx > 0 ? -Math.PI / 2 : Math.PI / 2, M4()); }
  put(key, g, m, ao = null) { if (ao) contactAO(g, ao[0], ao[1], ao[2]); else if (!g.attributes.color) paint(g, 0xffffff); if (m) g.applyMatrix4(m); this.b.add(key, g); return g; }
  /** swept band on one side: [xi..xo] measured from the centre, mirrored for sx < 0 */
  band(key, s0, s1, sx, xi, xo, y0, y1, opts = {}, ds = 0.75) {
    const a = sx > 0 ? xi : -xo, c = sx > 0 ? xo : -xi;
    this.b.add(key, sweep(this.route, s0, s1, rect(a, c, y0, y1, opts), ds));
  }
  world(s, x, y) { return this.route.at(s, x, y); }

  /**
   * hall shell between s0 and s1: walls at x = -WL and +WR, roof underside at H. bottom: wall foot
   * (deep for chasms). pillars: list of s for engaged pillars + main cross beams.
   * Returns nothing; call bays / gate / back / channel / torches as needed.
   */
  shell({ s0, s1, roofEnd = s1, WL, WR, H, bottom = -1.2, t = 0.9, top = 0.7, pillars = [], frieze = true, slabKey = ST, wallKey = 'brick', torches = true, beamKey = ST, sides = [-1, 1], pillarSides = sides, skipPillar = () => false, torchEvery = 1 }) {
    const ysW = [0, 0.6, 1.6, 2.6, 3.6, 4.8, 6, 7.5, 9, 11, 13, 15].filter((y) => y < H && y > bottom);
    const e = roofEnd;
    for (const [sx, W] of [[-1, WL], [1, WR]]) {
      if (!sides.includes(sx)) continue;
      this.band(wallKey, s0, s1, sx, W, W + t, bottom, H + top, { ys: ysW });
      this.band(DK, s0, s1, sx, W - 0.22, W, Math.max(bottom, -0.35), 0.55, {}, 1.5);         // base course
      if (frieze) this.band(CV, s0, s1, sx, W - 0.1, W, H * 0.47, H * 0.47 + 0.55, {}, 1.5);    // carved frieze
      this.band(CV, s0, e, sx, W - 0.95, W, H - 1.02, H - 0.75, {}, 1.5);                      // cornice moulding
      this.band(beamKey, s0, e, sx, W - 0.8, W, H - 0.75, H + 0.05, {}, 1.5);                       // edge beam on the cornice
    }
    // roof slab (underside subdivided for baked light) and the coffer grid
    this.b.add(slabKey, sweep(this.route, s0, e, rect(-WL - t, WR + t, H, H + top, { xs: steps(-WL - t, WR + t, 1.4) }), 0.75));
    const span = WL + WR, xl = -WL + span / 3, xr = WR - span / 3;
    for (const x of [xl, xr]) this.b.add(CL, sweep(this.route, s0, e, rect(x - 0.24, x + 0.24, H - 0.44, H + 0.02), 1.5));
    const cols = [(-WL + xl) / 2, (xl + xr) / 2, (xr + WR) / 2];
    const ps = pillars.slice().sort((a, b) => a - b);
    for (let i = 0; i < ps.length; i++) {
      const s = ps[i];
      this.put(beamKey, xf(rbox(span, 0.75, 0.85, 0.05), [(WR - WL) / 2, H - 0.375, 0]), this.m(s), null);
      this.put(CV, xf(rbox(span - 1.6, 0.1, 0.5, 0.02), [(WR - WL) / 2, H - 0.8, 0]), this.m(s));
      for (const sx of pillarSides) if (!skipPillar(s, sx)) this.pillar(s, sx, sx > 0 ? WR : WL, H - 0.75, torches && (i + (sx > 0 ? 1 : 0)) % torchEvery === 0);
      // secondary beam and coffer medallions in the bay ahead
      const nx = i + 1 < ps.length ? ps[i + 1] : null;
      if (nx !== null) {
        const mid = (s + nx) / 2;
        this.put(CL, xf(rbox(span, 0.42, 0.5, 0.04), [(WR - WL) / 2, H - 0.21, 0]), this.m(mid));
        for (const sm of [(s + mid) / 2, (mid + nx) / 2]) for (const x of cols) this.put(CV, xf(rosetteGeo(0.42, 8), [0, 0, 0], [Math.PI / 2, 0, 0]), this.m(sm, x, H - 0.01));
      }
    }
  }

  /** an engaged pillar on the wall with lotus medallions, a stepped capital carrying the beam, and a sconce */
  pillar(s, sx, W, capY, torch = true) {
    const m = this.wm(s, sx, W), hs = capY - 0.65 - 0.7;
    this.put(DK, xf(rbox(1.3, 0.5, 0.85, 0.04), [0, 0.25, 0.42]), m, [0, 0.6, 0.55]);
    this.put(ST, xf(rbox(1.14, 0.22, 0.72, 0.03), [0, 0.61, 0.36]), m);
    this.put(ST, xf(rbox(0.96, hs, 0.56, 0.04), [0, 0.7 + hs / 2, 0.28]), m, [0, 1.2, 0.7]);
    this.put(CV, xf(rbox(1.02, 0.46, 0.62, 0.03), [0, 1.45, 0.31]), m);
    this.put(CV, xf(rbox(1.02, 0.4, 0.62, 0.03), [0, capY - 1.3, 0.31]), m);
    this.put(CV, xf(rosetteGeo(0.36, 8), [0, Math.min(4.0, capY - 2.4), 0.56]), m);
    if (capY > 8) this.put(CV, xf(rosetteGeo(0.3, 8), [0, capY - 2.6, 0.56]), m);
    this.put(CV, xf(rbox(1.16, 0.3, 0.76, 0.03), [0, capY - 0.5, 0.38]), m);
    this.put(ST, xf(rbox(1.32, 0.36, 0.98, 0.04), [0, capY - 0.18, 0.49]), m);
    if (torch) this.sconce(s, sx, W, 0.56, 2.75);
  }

  /** free-standing round column from y0 up to capY (capital top) at path (s, x), optional torch toward the path */
  column(s, x, y0, capY, { r = 0.55, torch = false } = {}) {
    const m = this.m(s, x, 0), h = capY - 0.75 - (y0 + 0.75);
    this.put(DK, xf(rbox(r * 2.9, 0.5, r * 2.9, 0.04), [0, y0 + 0.25, 0]), m, [y0, 0.6, 0.55]);
    this.put(ST, xf(lathe([[r * 1.25, 0], [r * 1.12, 0.12], [r, 0.25], [r * 0.95, h * 0.5], [r, h - 0.3], [r * 1.18, h - 0.12], [r * 1.25, h]], 16), [0, y0 + 0.5, 0]), m, [y0 + 0.5, 1.2, 0.7]);
    for (const y of [y0 + 1.6, y0 + 0.5 + h * 0.62]) if (y < capY - 1.2) this.put(CV, xf(new THREE.CylinderGeometry(r * 1.06, r * 1.06, 0.42, 16), [0, y, 0]), m);
    this.put(CV, xf(rbox(r * 2.7, 0.32, r * 2.7, 0.03), [0, capY - 0.55, 0]), m);
    this.put(ST, xf(rbox(r * 3.1, 0.38, r * 3.1, 0.04), [0, capY - 0.2, 0]), m);
    if (torch) {
      const tm = this.m(s, x - Math.sign(x) * (r + 0.02), 2.75, x > 0 ? -Math.PI / 2 : Math.PI / 2), P = sconceParts();
      P.carve.forEach((g) => this.put(CV, g, tm)); P.bronze.forEach((g) => this.put('bronze', g, tm));
      this.flame(P.flame.clone().applyMatrix4(tm), 0.42, null, 1);
    }
  }

  /** bronze sconce + flame + halo + soft glow on the wall either side of the mount */
  sconce(s, sx, W, out = 0, y = 2.75, { glow = true, size = 0.42 } = {}) {
    const m = this.wm(s, sx, W, out, y), P = sconceParts();
    P.carve.forEach((g) => this.put(CV, g, m));
    P.bronze.forEach((g) => this.put('bronze', g, m));
    this.flame(P.flame.clone().applyMatrix4(m), size, glow ? { s, sx, W } : null);
  }

  /** a flame at world point p (+ halo and wall glow) and its baked warm light */
  flame(p, size = 0.42, wall = null, light = 1) {
    const ph = this.r.range(0, TAU);
    this.glows.billboard(p, size, 0, ph, 1.0);
    this.glows.billboard(p.clone().add(new THREE.Vector3(0, size * 0.55, 0)), size * 2.6, 1, ph, 0.85);
    if (wall) {
      const f = this.route.frame(wall.s, {}), right = f.fwd.clone(), up = new THREE.Vector3(0, 1, 0);
      const c = this.route.at(wall.s, wall.sx * (wall.W - 0.04), p.y - f.pos.y + 0.35);
      this.glows.quad(c, right, up, 1.5, 1.9, 2, ph, 1.0);
    }
    if (light) this.lights.push({ p: p.clone(), r: 6.5, i: 0.95 * light, c: WARM });
  }

  /** a sconce on any wall given its wall-local matrix m (+z out of the wall) */
  sconceAt(m, size = 0.46) {
    const P = sconceParts();
    P.carve.forEach((g) => this.put(CV, g, m));
    P.bronze.forEach((g) => this.put('bronze', g, m));
    this.flame(P.flame.clone().applyMatrix4(m), size, null, 1);
  }

  /** a free-standing bronze brazier (stand + bowl + flame) at path (s, x) */
  brazier(s, x, { h = 1.35, size = 0.55 } = {}) {
    const m = this.m(s, x, 0);
    this.put(DK, xf(rbox(0.7, 0.24, 0.7, 0.04), [0, 0.12, 0]), m, [0, 0.5, 0.6]);
    this.put('bronze', xf(lathe([[0.16, 0], [0.09, 0.15], [0.07, h * 0.75], [0.12, h * 0.8], [0.06, h * 0.86], [0.3, h], [0.36, h + 0.12], [0.001, h + 0.04]], 12), [0, 0.24, 0]), m);
    this.flame(this.route.at(s, x, h + 0.42), size, null, 1.1);
  }

  /** guardian ("benevolent god") in a carved wall niche, centred at s on side sx */
  niche(s, sx, W, { h = 2.3, pose = 0, Abuilder = null } = {}) {
    const m = this.wm(s, sx, W);
    this.put(DK, xf(rbox(1.75, 3.4, 0.12, 0.03), [0, 1.95, 0.06]), m);
    for (const u of [-1, 1]) this.put(ST, xf(rbox(0.34, 3.7, 0.95, 0.04), [u * 1.02, 1.85, 0.47]), m, [0, 0.8, 0.6]);
    this.put(CV, xf(rbox(2.55, 0.46, 1.06, 0.04), [0, 3.93, 0.5]), m);
    this.put(ST, xf(rbox(1.9, 0.34, 0.86, 0.04), [0, 4.32, 0.44]), m);
    this.put(ST, xf(K.finialGeo(0.75, 0.2), [0, 4.48, 0.44]), m);
    for (const u of [-1, 1]) this.put(ST, xf(K.finialGeo(0.45, 0.12), [u * 0.8, 4.48, 0.44]), m);
    this.put(DK, xf(rbox(1.75, 0.36, 1.02, 0.04), [0, 0.18, 0.51]), m, [0, 0.4, 0.6]);
    const gm = m.clone().multiply(_T.makeTranslation(0, 0.36, 0.52)).multiply(_R.makeRotationY(Math.PI));
    K.guardian(templeKeys(Abuilder || this.A.b), gm, { h, pose });
  }

  /** carved relief panel on the wall (between pillars) */
  panel(s, sx, W, { y = 2.2, w = 2.0, h = 1.5 } = {}) {
    const m = this.wm(s, sx, W);
    this.put(CL, xf(rbox(w + 0.3, h + 0.3, 0.1, 0.03), [0, y, 0.05]), m);
    this.put(CV, xf(rbox(w, h, 0.16, 0.03), [0, y, 0.08]), m);
    this.put(CV, xf(rosetteGeo(0.34, 8), [0, y, 0.16]), m);
  }

  /**
   * turquoise water channel along side sx from s0 to s1: inner kerb at xa, outer kerb ending at xb.
   * Adds floor strips from the path curb to the channel (xPath..xa) and from the channel to the wall (xb..W).
   */
  channel(s0, s1, sx, { xa = 4.75, xb = 6.5, W = 7.6, xPath = 3.19, level = -0.1, floorKey = 'tFloor', plinthKey = DK }) {
    const k = 0.25;
    if (xa > xPath + 0.05) this.band(floorKey, s0, s1, sx, xPath, xa, -0.35, 0.02, { xs: steps(xPath, xa, 0.9) }, 1);
    this.band(CL, s0, s1, sx, xa, xa + k, -0.8, 0.16, {}, 1.5);
    this.band(CL, s0, s1, sx, xb - k, xb, -0.8, 0.16, {}, 1.5);
    this.band(DK, s0, s1, sx, xa, xb, -0.95, -0.62, {}, 1.5);
    if (W > xb + 0.05) this.band(plinthKey, s0, s1, sx, xb, W + 0.2, -0.35, 0.06, { xs: steps(xb, W, 0.8) }, 1);
    this.water.push({ s0, s1, x0: sx > 0 ? xa + k : -(xb - k), x1: sx > 0 ? xb - k : -(xa + k), y: level });
    // cool bounce light along the water and caustic shimmer on the outer kerb / wall foot
    const xc = sx * (xa + xb) / 2;
    for (let s = s0 + 1.2; s < s1 - 0.5; s += 2.6) this.lights.push({ p: this.world(s, xc, 0.05), r: 2.3, i: 0.5, c: COOL });
    const f = {}, up = new THREE.Vector3(0, 1, 0);
    for (let s = s0 + 2; s < s1 - 1.5; s += 3.2) {
      this.route.frame(s, f);
      const c = this.world(s, sx * (W - 0.05), 0.75);
      this.glows.quad(c, f.fwd, up, 1.6, 0.6, 3, this.r.range(0, 9), 0.45, 3.4);
    }
  }

  /** water spout from the wall into the channel (stone head + falling sheet) */
  spout(s, sx, W, { y = 1.35, land = 5.65, yW = -0.1 } = {}) {
    const m = this.wm(s, sx, W);
    this.put(CV, xf(rbox(0.62, 0.66, 0.42, 0.04), [0, y + 0.05, 0.21]), m);
    this.put(ST, xf(new THREE.CylinderGeometry(0.08, 0.15, 0.42, 10).rotateX(Math.PI / 2), [0, y - 0.05, 0.6]), m);
    this.put(ST, xf(rosetteGeo(0.2, 6), [0, y + 0.18, 0.43]), m);
    // parabolic sheet from the lip (out 0.82) to the water at x = land
    const x0 = W - 0.82, dx = x0 - land, y0 = y - 0.08, T = Math.sqrt(2 * (y0 - yW) / 9.8), vx = dx / T;
    const pts = [];
    for (let i = 0; i <= 10; i++) { const t = T * i / 10; pts.push([x0 - vx * t, y0 - 4.9 * t * t, 0.08 + 0.1 * i / 10]); }
    this.falls.push({ s, sx, pts });
    this.lights.push({ p: this.world(s, sx * land, yW + 0.3), r: 2.0, i: 0.45, c: COOL });
  }

  /**
   * end wall at a gate (door plane at sGate): fills the hall section behind the portal, leaving the door
   * opening (|x| < ow, y < oh). Also the raised gate bay roof height Hg.
   */
  endWall(sGate, { WL, WR, Hg, bottom = -1.2, t = 0.9, ow = 3.6, oh = 7.05, z0 = 0.45, z1 = 1.15, face = true }) {
    const m = this.m(sGate), d = z1 - z0, zc = -(z0 + z1) / 2, top = Hg + 0.7;
    const xL = -WL - t, xR = WR + t;
    this.put('brick', xf(rbox(-ow - xL, top - bottom, d, 0.03), [(xL - ow) / 2, (top + bottom) / 2, zc]), m);
    this.put('brick', xf(rbox(xR - ow, top - bottom, d, 0.03), [(xR + ow) / 2, (top + bottom) / 2, zc]), m);
    this.put('brick', xf(rbox(2 * ow, top - oh, d, 0.03), [0, (top + oh) / 2, zc]), m);
    if (face) {
      this.put(CV, xf(rbox(xR - xL - 0.2, 0.55, 0.3, 0.03), [(xL + xR) / 2, Hg - 1.0, -z0 + 0.15]), m);
      this.put(DK, xf(rbox(xR - xL - 0.2, 0.6, 0.3, 0.03), [(xL + xR) / 2, 0.2, -z0 + 0.12]), m, [0, 0.6, 0.6]);
    }
  }

  /** raised bay over the gate: walls up to Hg, roof at Hg, a header wall at sB carrying the step from H */
  gateBay(sB, sE, { WL, WR, H, Hg, t = 0.9, top = 0.7, bottom = -1.2 }) {
    if (Hg <= H + 0.05) return;
    const ysW = [3.6, 4.8, 6, 7.5, 9, 11, 13, 15, 17].filter((y) => y > H - 1 && y < Hg);
    for (const [sx, W] of [[-1, WL], [1, WR]]) {
      this.band('brick', sB - 0.4, sE, sx, W, W + t, H - 1.2, Hg + top, { ys: ysW });
      this.band(CV, sB - 0.4, sE, sx, W - 0.9, W, Hg - 1.0, Hg - 0.72, {}, 1.5);
      this.band(ST, sB - 0.4, sE, sx, W - 0.75, W, Hg - 0.72, Hg + 0.05, {}, 1.5);
    }
    this.b.add(DK, sweep(this.route, sB - 0.4, sE, rect(-WL - t, WR + t, Hg, Hg + top, { xs: steps(-WL - t, WR + t, 1.4) }), 0.75));
    // header wall over the step (front face toward the player), resting on the last pillar pair
    const m = this.m(sB), span = WL + WR + 2 * t;
    this.put(ST, xf(rbox(span, Hg + top - (H - 0.75), 0.8, 0.04), [(WR - WL) / 2, (Hg + top + H - 0.75) / 2, 0]), m);
    this.put(CV, xf(rbox(span - 2 * t, 0.5, 0.95, 0.03), [(WR - WL) / 2, H - 0.5, 0]), m);
    const n = Math.max(2, Math.round((WL + WR) / 2.6));
    for (let i = 0; i < n; i++) { const x = -WL + (i + 0.5) * (WL + WR) / n; this.put(CV, xf(rosetteGeo(0.38, 8), [x, H + (Hg - H) * 0.5, 0.41]), m); }
    const mid = (sB + sE) / 2;
    this.put(ST, xf(rbox(WL + WR, 0.7, 0.8, 0.04), [(WR - WL) / 2, Hg - 0.35, 0]), this.m(mid));
    for (const x of [-(WL / 2), WR / 2]) this.put(CV, xf(rosetteGeo(0.5, 8), [0, 0, 0], [Math.PI / 2, 0, 0]), this.m((sB + mid) / 2, x, Hg - 0.01));
  }

  /** ferns and grass along the wall foot, vines hanging from the cornice */
  plants({ s0, s1, sx, W, H, x0 = null, y = 0.04, every = 1.7, vines = 7, avoid = [] }) {
    const F = this.A.forest, r = this.r, mm = new THREE.Matrix4(), P = new THREE.Vector3(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
    const place = (name, s, x, yy, sc) => { this.route.at(s, x, yy, P); Q.setFromAxisAngle(Y, r.range(0, TAU)); F.add(name, mm.compose(P, Q, S.setScalar(sc))); };
    const xa = x0 ?? W - 0.75;
    for (let s = s0 + r.range(0.3, 1); s < s1; s += every * r.range(0.7, 1.3)) {
      if (avoid.some((a) => Math.abs(s - a) < 1.3)) continue;
      place(r() < 0.75 ? 'fern' : 'bush', s, sx * r.range(xa, W - 0.35), y, r.range(0.45, 0.72));
      if (r() < 0.5) place('grass', s + r.range(-0.5, 0.5), sx * r.range(xa - 0.2, W - 0.3), y, r.range(0.7, 1.0));
    }
    for (let s = s0 + r.range(1, 4); s < s1 - 1; s += vines * r.range(0.6, 1.4)) place('vine', s, sx * (W - r.range(0.25, 0.5)), H - 0.95, r.range(0.55, 0.85));
  }

  /**
   * the temple's front (seen from outside, from the landing): a wall across the hall at sF..sF+d with a
   * framed doorway, pilasters, a carved frieze, a cornice and a parapet of finials; torches beside the door.
   */
  frontage(sF, { WL, WR, H, d = 0.8, t = 0.9, ow = 3.6, oh = 7.05 }) {
    const m = this.m(sF), xL = -WL - t - 0.4, xR = WR + t + 0.4, top = H + 0.7, zc = -d / 2;
    this.put('brick', xf(rbox(-ow - xL, top + 0.6, d, 0.03), [(xL - ow) / 2, (top - 0.6) / 2, zc]), m);
    this.put('brick', xf(rbox(xR - ow, top + 0.6, d, 0.03), [(xR + ow) / 2, (top - 0.6) / 2, zc]), m);
    this.put('brick', xf(rbox(2 * ow, top - oh, d, 0.03), [0, (top + oh) / 2, zc]), m);
    const wdt = xR - xL;
    this.put(DK, xf(rbox(wdt + 0.3, 0.75, 0.5, 0.04), [(xL + xR) / 2, 0.2, 0.2]), m, [0, 0.6, 0.6]);
    this.put(CV, xf(rbox(wdt + 0.1, 0.62, 0.3, 0.03), [(xL + xR) / 2, oh + 1.6, 0.12]), m);
    this.put(ST, xf(rbox(wdt + 0.9, 0.5, 0.95, 0.04), [(xL + xR) / 2, top + 0.2, -0.1]), m);
    this.put(CV, xf(rbox(wdt + 0.6, 0.32, 0.8, 0.03), [(xL + xR) / 2, top - 0.2, -0.05]), m);
    for (let x = xL + 0.5; x <= xR - 0.4; x += 1.75) {
      this.put(ST, xf(rbox(0.7, 0.55, 0.7, 0.04), [x, top + 0.72, -0.1]), m);
      this.put(ST, xf(K.finialGeo(0.9, 0.22), [x, top + 1.0, -0.1]), m);
    }
    for (const x of [-ow - 1.05, ow + 1.05, xL + 0.55, xR - 0.55]) this.put(ST, xf(rbox(0.95, oh + 1.25, 0.4, 0.04), [x, (oh + 1.25) / 2, 0.15]), m, [0, 0.8, 0.6]);
    for (const u of [-1, 1]) this.put(CV, xf(rbox(0.62, oh, 0.34, 0.03), [u * (ow + 0.25), oh / 2, 0.12]), m);
    this.put(CV, xf(rbox(2 * ow + 1.2, 0.85, 0.42, 0.04), [0, oh + 0.42, 0.16]), m);
    this.put(CV, xf(rosetteGeo(0.72, 10), [0, oh + 1.6, 0.27]), m);
    for (const u of [-1, 1]) this.put(CV, xf(rosetteGeo(0.45, 8), [u * (ow + 2.6), oh - 1.2, 0.05]), m);
    for (const u of [-1, 1]) {
      const sm = m.clone().multiply(_T.makeTranslation(u * (ow + 2.6), 3.1, 0.0)), P = sconceParts();
      P.carve.forEach((g) => this.put(CV, g, sm)); P.bronze.forEach((g) => this.put('bronze', g, sm));
      this.flame(P.flame.clone().applyMatrix4(sm), 0.48, null, 1);
    }
  }

  /** bake light, build the merged shell (no shadows), the glows, water and spout sheets into the area */
  finish(extraLights = []) {
    const A = this.A, lights = [...this.lights, ...extraLights];
    const geos = []; for (const list of this.b.parts.values()) geos.push(...list); for (const list of A.b.parts.values()) geos.push(...list);
    bakeLight(geos, lights);
    const shadows = {}; for (const k of this.b.parts.keys()) shadows[k] = false;
    const shell = this.b.build(A.mats, { shadows }); shell.name = 'temple';
    A.group.add(shell);
    const gl = this.glows.build(); if (gl) A.group.add(gl);
    if (this.water.length) {
      const list = this.water.map((w) => waterStrip(this.route, w));
      const mat = waterSurfaceMaterial({ deep: 0x075a56, shallow: 0x1fa596, flow: [0.05, 0.35], sunDir: [0.2, 0.9, 0.3], edge: 0.32 });
      mat.uniforms.uSky.value.set(0x48b8aa); mat.userData.owned = true; A.owned.push(mat);
      const wm = new THREE.Mesh(merge(list), mat); wm.renderOrder = 1; wm.receiveShadow = false; A.group.add(wm);
      list.forEach((g) => g.dispose());
    }
    if (this.falls.length) {
      const list = this.falls.map(({ s, sx, pts }) => fallRibbon(pts, sx).applyMatrix4(this.m(s)));
      const fm = fallMaterial({ speed: 1.9, tint: 0xd8f4ee }); fm.userData.owned = true; A.owned.push(fm);
      const mesh = new THREE.Mesh(merge(list), fm); mesh.renderOrder = 2; A.group.add(mesh);
      list.forEach((g) => g.dispose());
    }
  }
}

/** flat water strip following the route (uv = metres) */
function waterStrip(route, { s0, s1, x0, x1, y }) {
  const rows = Math.max(2, Math.ceil((s1 - s0) / 1.5)), pos = [], uv = [], idx = [], f = {};
  for (let i = 0; i <= rows; i++) {
    const s = s0 + (s1 - s0) * i / rows; route.frame(s, f);
    for (const x of [x0, x1]) { pos.push(f.pos.x + f.right.x * x, f.pos.y + y, f.pos.z + f.right.z * x); uv.push(x, s); }
    if (i < rows) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  return edgeAttr(g, (i) => i % 2, Math.abs(x1 - x0)); // foam along both kerbs
}

/** a falling sheet of water along pts ([x, y, z] in route-local space at the spout), side sx */
function fallRibbon(pts, sx) {
  const pos = [], uv = [], idx = [];
  pts.forEach(([x, y, z], i) => {
    const t = i / (pts.length - 1), w = 0.09 + t * 0.07;
    for (const u of [-1, 1]) { pos.push(sx * x, y, u * w + z * 0); uv.push(u > 0 ? 1 : 0, t * 1.6); }
    if (i < pts.length - 1) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  return paint(g, 0xffffff);
}

/** keep the ground ribbon under the stone floors inside a hall (|x| <= W) except on the path itself */
export function sunkFloor(height, { s0, s1, WL, WR, pathHalf = 2.9, y = -0.45 }) {
  return (s, x) => (s >= s0 && s <= s1 && x > -WL - 1.2 && x < WR + 1.2 && Math.abs(x) > pathHalf + 0.25 ? Math.min(height(s, x), y) : height(s, x));
}

/** evenly spread pillar stations between a and b (spacing near `pitch`) */
export function stations(a, b, pitch = 4.5) {
  const n = Math.max(1, Math.round((b - a) / pitch)), out = [];
  for (let i = 0; i <= n; i++) out.push(a + (b - a) * i / n);
  return out;
}
