// =====================================================================
// GLASS - prismatic pane material and the pooled fracture system. A fracture is built from the
// contact point (radial cracks x rings, clipped to the pane) and animated wholly in the vertex
// shader: one draw call per break, a fixed pool, no allocation during play beyond attribute fills.
// =====================================================================
import * as THREE from '../vendor/three/three.module.min.js';
import { uniforms } from './materials.js';
import { rng, clamp, TAU } from '../core/util.js';
import * as TX from './textures.js';

const FOG_V = '\n#include <fog_pars_vertex>\n', FOG_F = '\n#include <fog_pars_fragment>\n';
const sunDir = { value: new THREE.Vector3(-0.5, 0.6, -0.6).normalize() };
export const glassUniforms = { uSunDir: sunDir };

const GLASS_F = `
  uniform float uTime; uniform vec3 uSunDir; uniform float uFade; uniform vec3 uTint;
  varying vec3 vW; varying vec3 vN; varying vec2 vL; varying vec2 vHalf; varying float vEdge; varying vec3 vB;
  ${FOG_F}
  vec2 hash2(vec2 p){ p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))); return fract(sin(p) * 43758.5453); }
  // cellular facets: x = distance to the facet centre, y = distance to the facet edge, z = facet id
  vec3 voro(vec2 x){
    vec2 n = floor(x), f = fract(x), mg = vec2(0.0), mr = vec2(0.0); float md = 8.0;
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { vec2 g = vec2(float(i), float(j)); vec2 r = g + hash2(n + g) - f; float d = dot(r, r); if (d < md) { md = d; mr = r; mg = g; } }
    float ed = 8.0;
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { vec2 g = mg + vec2(float(i), float(j)); vec2 r = g + hash2(n + g) - f; if (dot(mr - r, mr - r) > 0.00001) ed = min(ed, dot(0.5 * (mr + r), normalize(r - mr))); }
    return vec3(sqrt(md), ed, hash2(n + mg).x);
  }
  void main(){
    vec3 v = normalize(cameraPosition - vW);
    vec3 n = normalize(vN); if (!gl_FrontFacing) n = -n;
    vec3 vc = voro(vL * 1.5 + 3.7);
    vec3 rnd = vec3(hash2(vec2(vc.z, 1.7)), hash2(vec2(vc.z, 5.1)).x) - 0.5;
    vec3 nf = normalize(n + rnd * 0.75);                       // each cut facet catches light differently
    float ndv = abs(dot(v, nf)), fres = pow(1.0 - abs(dot(v, n)), 2.0);
    float facet = 0.5 + 0.5 * hash2(vec2(vc.z, 9.2)).x;
    float seam = smoothstep(0.05, 0.0, vc.y);
    // jade: dense, milky colour that glows a little where it is thin (rim) and deepens face-on
    vec3 body = uTint * (0.42 + 0.4 * facet) * (0.62 + 0.6 * pow(1.0 - ndv, 1.6)) + vec3(0.06, 0.07, 0.05);
    vec3 vc2 = voro(vL * 4.3 + v.xy * 0.9 + 11.0);            // a deeper layer that shifts with the view (fake refraction)
    body += uTint * smoothstep(0.06, 0.0, vc2.y) * 0.22;
    float ex = vHalf.x - abs(vL.x), ey = vHalf.y - abs(vL.y);
    float e = vHalf.x < 0.0 ? min(min(vB.x, vB.y), vB.z) * vHalf.y : min(ex, ey);
    float rim = max(smoothstep(0.13, 0.0, e), vEdge);
    float spec = pow(max(dot(reflect(-uSunDir, nf), v), 0.0), 50.0);
    float sweep = smoothstep(0.9, 1.0, sin((vL.x * 0.9 + vL.y * 1.3) * 2.0 - uTime * 1.3)) * 0.55;
    float hue = fract(dot(vW, vec3(0.11, 0.19, 0.07)) + fres * 0.9 + uTime * 0.02);
    vec3 rainbow = mix(uTint, vec3(1.0), 0.35 + 0.25 * sin(6.2831 * hue));   // single-colour sheen (never a rainbow)
    vec3 light = mix(uTint, vec3(1.0), 0.55);
    vec3 col = body + seam * light * 0.2 + rim * light * 0.7 + rainbow * fres * 0.12 + spec * 1.8 + sweep * light * 0.5;
    float a = 0.86 + fres * 0.1 + rim * 0.1 + spec * 0.2;
    gl_FragColor = vec4(col, clamp(a, 0.0, 0.97) * uFade);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }`;

/** UniformsUtils.merge clones every uniform: put the shared clock back so the shimmer moves */
const linkT = (u) => { u.uTime = uniforms.uTime; return u; };

export function paneMaterial(tint = 0xffb347) {
  return new THREE.ShaderMaterial({
    uniforms: linkT(THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: uniforms.uTime, uSunDir: sunDir, uFade: { value: 1 }, uTint: { value: new THREE.Color(tint) } }])),
    vertexShader: `attribute vec2 aHalf; attribute vec3 aBary; varying vec3 vW; varying vec3 vN; varying vec2 vL; varying vec2 vHalf; varying float vEdge; varying vec3 vB; ${FOG_V}
      void main(){ vL = position.xy; vHalf = aHalf; vEdge = 0.0; vB = aBary; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal);
        vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;\n#include <fog_vertex>\n}`,
    fragmentShader: GLASS_F,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: true,
  });
}

/** a cut-gem crystal slab over a triangular outline: a girdle on the outline, bevel facets up to an inset
 *  ring, crown facets up to a raised centre, on both faces. Flat facet normals, so every cut catches light. */
export function gemGeo(poly, t = 0.16, bulge = 0.16, inset = 0.6) {
  const cx = (poly[0][0] + poly[1][0] + poly[2][0]) / 3, cy = (poly[0][1] + poly[1][1] + poly[2][1]) / 3;
  const ring = [];
  for (let i = 0; i < 3; i++) { const a = poly[i], b = poly[(i + 1) % 3]; ring.push(a, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]); }
  const inner = ring.map((p, i) => { const k = i % 2 ? inset * 1.12 : inset; return [cx + (p[0] - cx) * k, cy + (p[1] - cy) * k]; });
  const pos = [], nrm = [], col = [], A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), N = new THREE.Vector3(), M = new THREE.Vector3();
  const face = (a, b, c, out, shade) => {
    A.set(...a); B.set(...b); C.set(...c); N.subVectors(B, A).cross(M.subVectors(C, A)).normalize();
    if (N.dot(out) < 0) { const tmp = B.clone(); B.copy(C); C.copy(tmp); N.negate(); }
    for (const [v, sh] of [[A, shade[0]], [B, shade[1]], [C, shade[2]]]) { pos.push(v.x, v.y, v.z); nrm.push(N.x, N.y, N.z); col.push(sh, sh, sh); }
  };
  const O = new THREE.Vector3();
  for (const sd of [1, -1]) {
    const zr = sd * t / 2, zi = sd * (t / 2 + bulge * 0.62), za = sd * (t / 2 + bulge);
    for (let i = 0; i < 6; i++) {
      const j = (i + 1) % 6, R0 = [...ring[i], zr], R1 = [...ring[j], zr], I0 = [...inner[i], zi], I1 = [...inner[j], zi], AP = [cx, cy, za];
      O.set(0, 0, sd);
      face(R0, R1, I1, O, [1.08, 1.08, 0.9]); face(R0, I1, I0, O, [1.08, 0.9, 0.9]);
      face(I0, I1, AP, O, [0.9, 0.9, 0.74]);
    }
  }
  for (let i = 0; i < 6; i++) {
    const j = (i + 1) % 6, a = ring[i], b = ring[j];
    O.set((a[0] + b[0]) / 2 - cx, (a[1] + b[1]) / 2 - cy, 0);
    face([a[0], a[1], t / 2], [b[0], b[1], t / 2], [b[0], b[1], -t / 2], O, [1.15, 1.15, 1.15]);
    face([a[0], a[1], t / 2], [b[0], b[1], -t / 2], [a[0], a[1], -t / 2], O, [1.15, 1.15, 1.15]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeBoundingSphere();
  return g;
}

/** solid jade gem: clear-coated, faceted, a soft inner glow and a slow glint sweeping across the cuts */
export function gemMaterial(tint = 0x1f9d5c) {
  const m = new THREE.MeshPhysicalMaterial({ color: tint, vertexColors: true, roughness: 0.2, metalness: 0.04, clearcoat: 1, clearcoatRoughness: 0.07, emissive: tint, emissiveIntensity: 0.22, envMapIntensity: 1.7, flatShading: true });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uniforms.uTime;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vGemP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGemP = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vGemP; uniform float uTime;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\nfloat gl2 = smoothstep(0.96, 1.0, sin((vGemP.x * 0.8 + vGemP.y * 1.2) * 2.2 - uTime * 1.4));\ntotalEmissiveRadiance += mix(diffuseColor.rgb, vec3(1.0), 0.5) * gl2 * 0.3;');
  };
  m.customProgramCacheKey = () => 'gem-v1';
  return m;
}

// ---------------------------------------------------------------- floating gems
/** profile of the cut (fractions of R and H): culet, pavilion, girdle, crown, table */
const CUT = [[0, -0.5, 0], [0.62, -0.17, 0.5], [1, 0.03, 0], [1, 0.055, 0], [0.68, 0.3, 0.5], [0.36, 0.5, 0], [0, 0.5, 0]];

/** a brilliant-cut crystal standing on its point: octagonal girdle, kite facets above and below, flat table.
 *  Flat facet normals and a little height shading so the cut reads at a glance. */
export function crystalGeo(R = 0.6, H = 1.8, sides = 8) {
  const ring = (k) => { const [rr, y, rot] = CUT[k]; return Array.from({ length: sides }, (_, j) => { const a = (j + rot) / sides * TAU; return new THREE.Vector3(Math.cos(a) * rr * R, y * H, Math.sin(a) * rr * R); }); };
  const rings = CUT.map((_, k) => ring(k));
  // darker pavilion, bright crown; the thin girdle band is kept dim so it never reads as a white stripe
  const shade = (y) => { const f = y / H; return (f > 0.025 && f < 0.06) ? 0.55 : 0.62 + 0.5 * clamp(f + 0.5, 0, 1); };
  const pos = [], nrm = [], col = [], N = new THREE.Vector3(), E1 = new THREE.Vector3(), E2 = new THREE.Vector3(), Cc = new THREE.Vector3();
  const tri = (a, b, c) => {
    E1.subVectors(b, a); E2.subVectors(c, a); N.crossVectors(E1, E2).normalize();
    Cc.copy(a).add(b).add(c).divideScalar(3);
    if (N.dot(Cc) < 0) { const t = b; b = c; c = t; N.negate(); }
    for (const v of [a, b, c]) { pos.push(v.x, v.y, v.z); nrm.push(N.x, N.y, N.z); const sh = shade(v.y); col.push(sh, sh, sh); }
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

/** the crystal's front silhouette (convex, counter-clockwise) for hits, collisions and fracture */
export function crystalOutline(R, H) {
  const p = (k, sx) => [sx * CUT[k][0] * R, CUT[k][1] * H];
  return [p(0, 1), p(2, 1), p(3, 1), p(5, 1), p(5, -1), p(3, -1), p(2, -1)];
}

/** glowing amethyst: clear-coated, iridescent facets, a strong violet inner light and a glint sweeping the cut */
export function crystalMaterial(tint = 0x9b4dff) {
  const m = new THREE.MeshPhysicalMaterial({ color: tint, vertexColors: true, roughness: 0.18, metalness: 0, clearcoat: 0.7, clearcoatRoughness: 0.12, iridescence: 0.3, iridescenceIOR: 1.3,
    emissive: tint, emissiveIntensity: 0.5, envMapIntensity: 1.1, flatShading: true, transparent: true, opacity: 0.93 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uniforms.uTime;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vGemP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGemP = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vGemP; uniform float uTime;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\nfloat gl2 = pow(0.5 + 0.5 * sin(dot(normal, vec3(12.9, 78.2, 37.7)) * 3.0 + uTime * 1.6), 18.0);\ntotalEmissiveRadiance += vec3(1.0, 0.9, 1.0) * gl2 * 0.55;\nfloat gemFr = pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 2.2);\ntotalEmissiveRadiance += emissive * (0.25 + 1.6 * gemFr);');
  };
  m.customProgramCacheKey = () => 'crystal-v3';
  return m;
}

/** soft violet light around a gem (additive, faces the camera) and its bright core */
export function gemHalo(tint, size) {
  const mat = new THREE.SpriteMaterial({ map: TX.blob(), color: tint, blending: THREE.AdditiveBlending, transparent: true, opacity: 0.5, depthWrite: false, fog: true });
  const s = new THREE.Sprite(mat); s.scale.set(size, size, 1); s.renderOrder = 3;
  return s;
}

/** collects flat-shaded triangles of a convex solid, each oriented away from the solid's centre */
function solidBuilder(centre) {
  const pos = [], nrm = [], col = [], E1 = new THREE.Vector3(), E2 = new THREE.Vector3(), N = new THREE.Vector3(), C = new THREE.Vector3();
  return {
    tri(a, b, c, shade = 1) {
      let sh = Array.isArray(shade) ? shade.slice() : [shade, shade, shade];
      E1.subVectors(b, a); E2.subVectors(c, a); N.crossVectors(E1, E2).normalize();
      C.copy(a).add(b).add(c).divideScalar(3).sub(centre);
      if (N.dot(C) < 0) { const t = b; b = c; c = t; N.negate(); sh = [sh[0], sh[2], sh[1]]; }
      [a, b, c].forEach((v, i) => { pos.push(v.x, v.y, v.z); nrm.push(N.x, N.y, N.z); col.push(sh[i], sh[i], sh[i]); });
    },
    quad(a, b, c, d, shade) { this.tri(a, b, c, shade); this.tri(a, c, d, shade); },
    geometry() {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.computeBoundingSphere();
      return g;
    },
  };
}

/** a solid triangular prism: the outline extruded to depth d, every edge chamfered by b so it catches light */
export function prismGeo(poly, d = 0.6, b = 0.07) {
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const cx = (poly[0][0] + poly[1][0] + poly[2][0]) / 3, cy = (poly[0][1] + poly[1][1] + poly[2][1]) / 3;
  const per = [0, 1, 2].reduce((a, i) => a + Math.hypot(poly[(i + 1) % 3][0] - poly[i][0], poly[(i + 1) % 3][1] - poly[i][1]), 0);
  const area = Math.abs((poly[1][0] - poly[0][0]) * (poly[2][1] - poly[0][1]) - (poly[2][0] - poly[0][0]) * (poly[1][1] - poly[0][1])) / 2;
  const k = 1 - b / (2 * area / per);
  const inner = poly.map(([x, y]) => [cx + (x - cx) * k, cy + (y - cy) * k]);
  const S = solidBuilder(V(cx, cy, 0)), zf = d / 2, zr = d / 2 - b;
  for (const sd of [1, -1]) {
    // each face is cut into three shallow facets around a bright core, so it glints like cut glass
    const core = V(cx, cy, sd * (zf + d * 0.12));
    for (let i = 0; i < 3; i++) { const j = (i + 1) % 3; S.tri(V(...inner[i], sd * zf), V(...inner[j], sd * zf), core, [0.72, 0.72, 1.22]); }
    for (let i = 0; i < 3; i++) {
      const j = (i + 1) % 3;
      S.quad(V(...inner[i], sd * zf), V(...inner[j], sd * zf), V(...poly[j], sd * zr), V(...poly[i], sd * zr), 1.3);
    }
  }
  for (let i = 0; i < 3; i++) {
    const j = (i + 1) % 3, up = (poly[i][1] + poly[j][1]) / 2 > cy ? 1.08 : 0.78;
    S.quad(V(...poly[i], zr), V(...poly[j], zr), V(...poly[j], -zr), V(...poly[i], -zr), up);
  }
  return S.geometry();
}

/** an emerald-cut crystal tablet w x h x d: clipped corners, a flat raised table (where the engraving
 *  sits) ringed by step facets that catch rainbow light, flat back. Centred, front face toward +z. */
export function crystalSlabGeo(w, h, d = 0.24, { bevel = 0.03, corner = 0.065, step = 1.12 } = {}) {
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const c = Math.min(w, h) * corner, b = Math.min(w, h) * bevel; // thin bevel: a crisp edge, not a frame
  const ring = (iw, ih, ic) => [[-iw / 2 + ic, -ih / 2], [iw / 2 - ic, -ih / 2], [iw / 2, -ih / 2 + ic], [iw / 2, ih / 2 - ic], [iw / 2 - ic, ih / 2], [-iw / 2 + ic, ih / 2], [-iw / 2, ih / 2 - ic], [-iw / 2, -ih / 2 + ic]];
  const O = ring(w, h, c), T = ring(w - 2 * b, h - 2 * b, c * 0.7), n = O.length;
  const S = solidBuilder(V(0, 0, 0)), zo = d / 2 - 0.02, zt = d / 2 + 0.02, zb = -d / 2;
  for (let i = 1; i < n - 1; i++) S.tri(V(...T[0], zt), V(...T[i], zt), V(...T[i + 1], zt), 1.0);           // table
  for (let i = 1; i < n - 1; i++) S.tri(V(...O[0], zb), V(...O[i], zb), V(...O[i + 1], zb), 0.7);           // back
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    S.quad(V(...T[i], zt), V(...T[j], zt), V(...O[j], zo), V(...O[i], zo), step);                             // step facets (below the rainbow-edge threshold)
    S.quad(V(...O[i], zo), V(...O[j], zo), V(...O[j], zb), V(...O[i], zb), 0.86);                             // sides
  }
  const g = S.geometry(), p = g.attributes.position, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) { uv[i * 2] = p.getX(i) / w + 0.5; uv[i * 2 + 1] = p.getY(i) / h + 0.5; }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

/** a three-sided pyramid whose front silhouette is the 'up' triangle w x h, depth d */
export function pyramidGeo(w, h, d = 1.2) {
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const A = V(-w / 2, -h / 2, d / 3), B = V(w / 2, -h / 2, d / 3), Cb = V(0, -h / 2, -2 * d / 3), T = V(0, h / 2, 0);
  const O = V(0, -h / 4, 0), S = solidBuilder(O);
  // each sloping face is cut into three shallow facets around a raised, bright core
  for (const [P0, P1, k] of [[A, B, 1.0], [B, Cb, 0.85], [Cb, A, 0.8]]) {
    const c = P0.clone().add(P1).add(T).divideScalar(3), n = c.clone().sub(O).normalize();
    const core = c.addScaledVector(n, d * 0.07);
    S.tri(P0, P1, core, [0.72 * k, 0.72 * k, 1.22 * k]); S.tri(P1, T, core, [0.72 * k, 1.05 * k, 1.22 * k]); S.tri(T, P0, core, [1.05 * k, 0.72 * k, 1.22 * k]);
  }
  S.tri(A, B, Cb, 0.6);
  return S.geometry();
}

/** solid prism glass: deep jewel colour, clear-coated flat faces, rainbow light at grazing angles
 *  (the prism's dispersion) and an occasional sparkle as facets turn */
export function prismMaterial(tint = 0xff3b5c) {
  const m = new THREE.MeshPhysicalMaterial({ color: tint, vertexColors: true, roughness: 0.06, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.03,
    iridescence: 0.5, iridescenceIOR: 1.5, iridescenceThicknessRange: [180, 520], emissive: tint, emissiveIntensity: 0.34, envMapIntensity: 1.5,
    flatShading: true });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uniforms.uTime;
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uTime;\nvec3 pbSpec(float x){ return clamp(abs(mod(x * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0); }')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float pf = 1.0 - abs(dot(normal, normalize(vViewPosition)));
        vec3 rb = pbSpec(pf * 1.4 + dot(normal, vec3(0.35, 0.55, 0.2)) + uTime * 0.04);
        float edgeK = smoothstep(1.22, 1.29, vColor.r);
        totalEmissiveRadiance += rb * (pow(pf, 1.5) * 0.6 + edgeK * 0.26);
        totalEmissiveRadiance += emissive * smoothstep(1.0, 1.2, vColor.r) * 0.35;
        float tw = pow(0.5 + 0.5 * sin(dot(normal, vec3(12.9, 78.2, 37.7)) * 3.0 + uTime * 1.6), 24.0);
        totalEmissiveRadiance += vec3(1.0) * tw * 0.3;`);
  };
  m.customProgramCacheKey = () => 'prism-v4';
  return m;
}

let FAN = null;
/** the prism's rainbow: a soft spectrum fan cast on the floor (additive, shared texture) */
export function rainbowFan(len = 3.6, wid = 1.7) {
  if (!FAN) {
    const c = document.createElement('canvas'); c.width = 256; c.height = 128; const g = c.getContext('2d');
    const N = 28;
    for (let k = 0; k < N; k++) {
      const a0 = -0.42 + 0.84 * k / N, a1 = -0.42 + 0.84 * (k + 1) / N + 0.01;
      g.fillStyle = `hsl(${(k / (N - 1)) * 275}, 100%, 62%)`;
      g.beginPath(); g.moveTo(0, 64); g.lineTo(Math.cos(a0) * 300, 64 + Math.sin(a0) * 300); g.lineTo(Math.cos(a1) * 300, 64 + Math.sin(a1) * 300); g.closePath(); g.fill();
    }
    g.globalCompositeOperation = 'destination-in';
    const fade = g.createLinearGradient(0, 0, 256, 0);
    fade.addColorStop(0, 'rgba(0,0,0,0)'); fade.addColorStop(0.18, 'rgba(0,0,0,0.9)'); fade.addColorStop(0.55, 'rgba(0,0,0,0.55)'); fade.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = fade; g.fillRect(0, 0, 256, 128);
    FAN = new THREE.CanvasTexture(c); FAN.colorSpace = THREE.SRGBColorSpace;
    FAN.mat = new THREE.MeshBasicMaterial({ map: FAN, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, fog: true, polygonOffset: true, polygonOffsetFactor: -2 });
  }
  const m = new THREE.Mesh(new THREE.PlaneGeometry(len, wid).translate(len / 2, 0, 0).rotateX(-Math.PI / 2), FAN.mat);
  m.renderOrder = 1;
  return m;
}

/** triangle outlines (pane-local, centred): up, down (inverted), right (right angle at +x bottom), left, blade (apex at +x) */
export function triShape(shape, w, h) {
  switch (shape) {
    case 'down': return [[-w / 2, h / 2], [0, -h / 2], [w / 2, h / 2]].reverse();
    case 'right': return [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2]];
    case 'left': return [[-w / 2, -h / 2], [w / 2, -h / 2], [-w / 2, h / 2]];
    case 'blade': return [[-w / 2, -h / 2], [w / 2, 0], [-w / 2, h / 2]];
    case 'fan': return [[-w / 2, 0], [w / 2, -h / 2], [w / 2, h / 2]];
    default: return [[-w / 2, -h / 2], [w / 2, -h / 2], [0, h / 2]];
  }
}

/** a triangular glass prism with barycentrics for the edge glow */
export function triPaneGeo(poly, t = 0.035) {
  const pos = [], nrm = [], bary = [], half = [];
  const [a, b, c] = poly;
  // distance scale: smallest triangle height (edge glow width in metres = bary * height)
  const area2 = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]));
  const hmin = Math.min(...[[a, b], [b, c], [c, a]].map(([p, q]) => area2 / Math.hypot(q[0] - p[0], q[1] - p[1])));
  const push = (p, z, n, bb) => { pos.push(p[0], p[1], z); nrm.push(...n); bary.push(...bb); half.push(-1, hmin); };
  push(a, t / 2, [0, 0, 1], [1, 0, 0]); push(b, t / 2, [0, 0, 1], [0, 1, 0]); push(c, t / 2, [0, 0, 1], [0, 0, 1]);
  push(a, -t / 2, [0, 0, -1], [1, 0, 0]); push(c, -t / 2, [0, 0, -1], [0, 0, 1]); push(b, -t / 2, [0, 0, -1], [0, 1, 0]);
  for (const [p, q] of [[a, b], [b, c], [c, a]]) {
    const ex = q[1] - p[1], ey = -(q[0] - p[0]), el = Math.hypot(ex, ey) || 1, n = [ex / el, ey / el, 0];
    for (const [v, z] of [[p, t / 2], [p, -t / 2], [q, t / 2], [q, t / 2], [p, -t / 2], [q, -t / 2]]) push(v, z, n, [0, 0, 0]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('aBary', new THREE.Float32BufferAttribute(bary, 3));
  g.setAttribute('aHalf', new THREE.Float32BufferAttribute(half, 2));
  g.computeBoundingSphere();
  return g;
}

/** glass pane geometry (thin box) with aHalf for the edge glow */
export function paneGeo(w, h, t = 0.035) {
  const g = new THREE.BoxGeometry(w, h, t);
  g.setAttribute('aHalf', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2).fill(0).map((_, i) => (i % 2 ? h / 2 : w / 2)), 2));
  g.setAttribute('aBary', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(1), 3));
  return g;
}

// ---------------------------------------------------------------- fracture
const SHARD_V = `
  uniform float uT; uniform vec3 uGrav;
  attribute vec3 aCenter; attribute vec3 aVel; attribute vec3 aAxis; attribute float aSpin; attribute float aDelay; attribute float aEdge;
  varying vec3 vW; varying vec3 vN; varying vec2 vL; varying vec2 vHalf; varying float vEdge; varying vec3 vB;
  ${FOG_V}
  mat3 rot(vec3 a, float g){ float s = sin(g), c = cos(g), oc = 1.0 - c; return mat3(oc*a.x*a.x + c, oc*a.x*a.y + a.z*s, oc*a.z*a.x - a.y*s, oc*a.x*a.y - a.z*s, oc*a.y*a.y + c, oc*a.y*a.z + a.x*s, oc*a.z*a.x + a.y*s, oc*a.y*a.z - a.x*s, oc*a.z*a.z + c); }
  void main(){
    float t = max(uT - aDelay, 0.0);
    mat3 R = rot(aAxis, aSpin * t);
    float shrink = 1.0 - smoothstep(0.45, 1.0, t);
    vec3 p = aCenter + aVel * t + 0.5 * uGrav * t * t + R * (position - aCenter) * shrink;
    vL = vec2(9.0); vHalf = vec2(10.0); vEdge = aEdge; vB = vec3(1.0);
    vec4 w = modelMatrix * vec4(p, 1.0); vW = w.xyz; vN = normalize(mat3(modelMatrix) * (R * normal));
    vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`;

const SHARD_F = `
  uniform vec3 uSunDir; uniform float uFade; uniform vec3 uTint;
  varying vec3 vW; varying vec3 vN; varying vec2 vL; varying vec2 vHalf; varying float vEdge; varying vec3 vB;
  ${FOG_F}
  void main(){
    vec3 v = normalize(cameraPosition - vW), n = normalize(vN); if (!gl_FrontFacing) n = -n;
    float dif = max(dot(n, uSunDir), 0.0), sky = 0.5 + 0.5 * n.y, fres = pow(1.0 - abs(dot(v, n)), 2.0);
    float spec = pow(max(dot(reflect(-uSunDir, n), v), 0.0), 60.0);
    vec3 col = uTint * (0.32 + 0.5 * dif + 0.28 * sky) + mix(uTint, vec3(1.0), 0.6) * (fres * 0.45 + vEdge * 0.25) + spec * 1.4;
    gl_FragColor = vec4(col, uFade);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }`;

const MAX_V = 6000;
function clipPoly(poly, w, h, outline) {
  let planes = [[1, 0, w / 2], [-1, 0, w / 2], [0, 1, h / 2], [0, -1, h / 2]]; // n.p <= d
  if (outline) {
    // edges of a convex outline (any winding): outward normals
    const ccw = ((outline[1][0] - outline[0][0]) * (outline[2][1] - outline[0][1]) - (outline[2][0] - outline[0][0]) * (outline[1][1] - outline[0][1])) > 0;
    planes = outline.map((p, i) => { const q = outline[(i + 1) % outline.length]; let nx = q[1] - p[1], ny = -(q[0] - p[0]); if (!ccw) { nx = -nx; ny = -ny; } const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l; return [nx, ny, nx * p[0] + ny * p[1]]; });
  }
  let out = poly;
  for (const [nx, ny, d] of planes) {
    const inp = out; out = [];
    for (let i = 0; i < inp.length; i++) {
      const a = inp[i], b = inp[(i + 1) % inp.length];
      const da = nx * a[0] + ny * a[1] - d, db = nx * b[0] + ny * b[1] - d;
      if (da <= 0) out.push(a);
      if ((da <= 0) !== (db <= 0)) { const t = da / (da - db); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
    }
    if (!out.length) return out;
  }
  return out;
}

export class ShardPool {
  constructor(scene, size = 8) {
    this.scene = scene;
    this.items = [];
    for (let i = 0; i < size; i++) {
      const g = new THREE.BufferGeometry();
      const attr = (n) => new THREE.BufferAttribute(new Float32Array(MAX_V * n), n).setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('position', attr(3)); g.setAttribute('normal', attr(3)); g.setAttribute('aCenter', attr(3)); g.setAttribute('aVel', attr(3));
      g.setAttribute('aAxis', attr(3)); g.setAttribute('aSpin', attr(1)); g.setAttribute('aDelay', attr(1)); g.setAttribute('aEdge', attr(1));
      g.setDrawRange(0, 0);
      const mat = new THREE.ShaderMaterial({
        uniforms: linkT(THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: uniforms.uTime, uSunDir: sunDir, uFade: { value: 1 }, uT: { value: 0 }, uGrav: { value: new THREE.Vector3() }, uTint: { value: new THREE.Color(0xffb347) } }])),
        vertexShader: SHARD_V, fragmentShader: SHARD_F, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: true,
      });
      const m = new THREE.Mesh(g, mat);
      m.frustumCulled = false; m.visible = false; m.matrixAutoUpdate = false;
      scene.add(m);
      this.items.push({ mesh: m, t: 0, alive: false });
    }
    this.cursor = 0;
    this.seed = 1;
  }

  /**
   * break a pane. paneMatrix: world matrix of the pane; w,h: size; c: [x,y] contact (pane-local);
   * away: +1/-1 the pane-local z direction that points away from the player; biasX: lateral push sign
   */
  spawn(paneMatrix, w, h, c, away = -1, biasX = 0, power = 1, outline = null, tint = null) {
    const it = this.items[this.cursor]; this.cursor = (this.cursor + 1) % this.items.length;
    const r = rng(this.seed++ * 7919);
    const g = it.mesh.geometry;
    const P = g.attributes.position.array, N = g.attributes.normal.array, C = g.attributes.aCenter.array, V = g.attributes.aVel.array, A = g.attributes.aAxis.array;
    const S = g.attributes.aSpin.array, D = g.attributes.aDelay.array, E = g.attributes.aEdge.array;
    let cx = clamp(c[0], -w / 2 + 0.01, w / 2 - 0.01), cy = clamp(c[1], -h / 2 + 0.01, h / 2 - 0.01);
    const corners = outline || [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
    if (outline && clipPoly([[cx - 1e-3, cy - 1e-3], [cx + 1e-3, cy - 1e-3], [cx, cy + 1e-3]], w, h, outline).length < 3) {
      // contact outside the triangle: pull it toward the centroid
      const gx = (outline[0][0] + outline[1][0] + outline[2][0]) / 3, gy = (outline[0][1] + outline[1][1] + outline[2][1]) / 3;
      cx = gx + (cx - gx) * 0.35; cy = gy + (cy - gy) * 0.35;
    }
    const dmax = Math.max(...corners.map(([x, y]) => Math.hypot(x - cx, y - cy)));
    const K = 10, rays = [];
    const a0 = r() * TAU;
    for (let k = 0; k < K; k++) rays.push(a0 + (k + r.range(-0.3, 0.3)) * TAU / K);
    const ringsBase = [0.07, 0.2, 0.42, 0.7, 1.08];
    const ringR = rays.map(() => ringsBase.map((q, j) => (j === 0 ? q : q * r.range(0.82, 1.18)) * dmax));
    const t2 = 0.09;
    let vi = 0;
    const tri = (a, b, cc, nx, ny, nz, cen, vel, axis, spin, delay, edge) => {
      for (const p of [a, b, cc]) {
        if (vi >= MAX_V) return;
        P[vi * 3] = p[0]; P[vi * 3 + 1] = p[1]; P[vi * 3 + 2] = p[2];
        N[vi * 3] = nx; N[vi * 3 + 1] = ny; N[vi * 3 + 2] = nz;
        C[vi * 3] = cen[0]; C[vi * 3 + 1] = cen[1]; C[vi * 3 + 2] = cen[2];
        V[vi * 3] = vel[0]; V[vi * 3 + 1] = vel[1]; V[vi * 3 + 2] = vel[2];
        A[vi * 3] = axis[0]; A[vi * 3 + 1] = axis[1]; A[vi * 3 + 2] = axis[2];
        S[vi] = spin; D[vi] = delay; E[vi] = edge;
        vi++;
      }
    };
    for (let k = 0; k < K; k++) {
      const ka = rays[k], kb = rays[(k + 1) % K] + (k === K - 1 ? TAU : 0);
      for (let j = 0; j < ringsBase.length; j++) {
        const rA0 = j === 0 ? 0 : ringR[k][j - 1], rA1 = ringR[k][j], rB0 = j === 0 ? 0 : ringR[(k + 1) % K][j - 1], rB1 = ringR[(k + 1) % K][j];
        let poly;
        if (j === 0) poly = [[cx, cy], [cx + Math.cos(ka) * rA1, cy + Math.sin(ka) * rA1], [cx + Math.cos(kb) * rB1, cy + Math.sin(kb) * rB1]];
        else {
          const am = (ka + kb) / 2, rm = (rA1 + rB1) / 2 * r.range(0.95, 1.05);
          poly = [[cx + Math.cos(ka) * rA0, cy + Math.sin(ka) * rA0], [cx + Math.cos(ka) * rA1, cy + Math.sin(ka) * rA1], [cx + Math.cos(am) * rm, cy + Math.sin(am) * rm], [cx + Math.cos(kb) * rB1, cy + Math.sin(kb) * rB1], [cx + Math.cos(kb) * rB0, cy + Math.sin(kb) * rB0]];
        }
        poly = clipPoly(poly, w, h, outline);
        if (poly.length < 3) continue;
        let mx = 0, my = 0; poly.forEach((p) => { mx += p[0]; my += p[1]; }); mx /= poly.length; my /= poly.length;
        const dx = mx - cx, dy = my - cy, dist = Math.hypot(dx, dy) + 1e-4, near = 1 - clamp(dist / dmax, 0, 1);
        const sp = (1.6 + near * 3.2) * power * r.range(0.8, 1.2);
        const vel = [dx / dist * sp + biasX * r.range(1.2, 2.6), dy / dist * sp * 0.8 + r.range(0.4, 1.6), away * (2.2 + near * 3.8) * power * r.range(0.8, 1.25)];
        const ax = [r.range(-1, 1), r.range(-1, 1), r.range(-1, 1)], al = Math.hypot(...ax) || 1;
        const axis = ax.map((v) => v / al), spin = r.range(4, 12) * (r.sign()), delay = clamp(dist / dmax, 0, 1) * 0.05;
        const cen = [mx, my, 0];
        const isEdge = 1 - near > 0.75 ? 0.4 : 0.15;
        // front, back faces
        for (let i = 1; i < poly.length - 1; i++) {
          tri([poly[0][0], poly[0][1], t2], [poly[i][0], poly[i][1], t2], [poly[i + 1][0], poly[i + 1][1], t2], 0, 0, 1, cen, vel, axis, spin, delay, isEdge);
          tri([poly[0][0], poly[0][1], -t2], [poly[i + 1][0], poly[i + 1][1], -t2], [poly[i][0], poly[i][1], -t2], 0, 0, -1, cen, vel, axis, spin, delay, isEdge);
        }
        // sides (bright edges)
        for (let i = 0; i < poly.length; i++) {
          const a = poly[i], b = poly[(i + 1) % poly.length], ex = b[1] - a[1], ey = -(b[0] - a[0]), el = Math.hypot(ex, ey) || 1;
          tri([a[0], a[1], t2], [a[0], a[1], -t2], [b[0], b[1], t2], ex / el, ey / el, 0, cen, vel, axis, spin, delay, 1);
          tri([b[0], b[1], t2], [a[0], a[1], -t2], [b[0], b[1], -t2], ex / el, ey / el, 0, cen, vel, axis, spin, delay, 1);
        }
      }
    }
    for (const k of ['position', 'normal', 'aCenter', 'aVel', 'aAxis', 'aSpin', 'aDelay', 'aEdge']) { const at = g.attributes[k]; at.needsUpdate = true; at.clearUpdateRanges && at.clearUpdateRanges(); }
    g.setDrawRange(0, vi);
    it.mesh.matrix.copy(paneMatrix); it.mesh.matrixWorld.copy(paneMatrix);
    const inv = new THREE.Matrix3().setFromMatrix4(paneMatrix).invert();
    it.mesh.material.uniforms.uGrav.value.set(0, -9.8, 0).applyMatrix3(inv);
    it.mesh.material.uniforms.uT.value = 0; it.mesh.material.uniforms.uFade.value = 1;
    if (tint != null) it.mesh.material.uniforms.uTint.value.set(tint);
    it.mesh.visible = true; it.t = 0; it.alive = true;
    return vi / 3;
  }

  update(dt) {
    for (const it of this.items) {
      if (!it.alive) continue;
      it.t += dt;
      const u = it.mesh.material.uniforms;
      u.uT.value = it.t; u.uFade.value = clamp(1 - (it.t - 0.35) / 0.65, 0, 1);
      if (it.t > 1.05) { it.alive = false; it.mesh.visible = false; }
    }
  }
  get active() { return this.items.filter((i) => i.alive).length; }
  dispose() { this.items.forEach((i) => { i.mesh.geometry.dispose(); i.mesh.material.dispose(); this.scene.remove(i.mesh); }); }
}

export function setGlassSun(v) { sunDir.value.copy(v); }
