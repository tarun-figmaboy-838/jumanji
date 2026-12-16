// =====================================================================
// WATER - flowing surfaces (pools, rivers), waterfall sheets, mist, and the parting water curtain.
// Shaders are small and share one time uniform.
// =====================================================================
import * as THREE from '../vendor/three/three.module.min.js';
import * as TX from './textures.js';
import { uniforms } from './materials.js';

const FOG_V = `\n#include <fog_pars_vertex>\n`, FOG_F = `\n#include <fog_pars_fragment>\n`;

/** open water (pools, rivers, the cave river): rippled normals from scrolling height noise, a fresnel
 *  reflection of a torchlit hall (warm walls at the horizon, a dark roof overhead), a deep body colour and
 *  sharp glints. All the water is indoors, so `wall` / `roof` stand in for a sky. */
export function waterSurfaceMaterial({ deep = 0x0f4a44, shallow = 0x3f8f7c, flow = [0, 0.25], sunDir = [-0.5, 0.6, -0.6], wall = 0x9a7650, roof = 0x17140f, chop = 1 } = {}) {
  const m = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uTime: uniforms.uTime, uNoise: { value: TX.noiseTex() }, uDeep: { value: new THREE.Color(deep) }, uShallow: { value: new THREE.Color(shallow) },
      uWall: { value: new THREE.Color(wall) }, uRoof: { value: new THREE.Color(roof) }, uSunDir: { value: new THREE.Vector3(...sunDir).normalize() },
      uFlow: { value: new THREE.Vector2(...flow) }, uChop: { value: chop },
    }]),
    vertexShader: `varying vec3 vW; varying vec2 vUv; ${FOG_V}
      void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;\n#include <fog_vertex>\n}`,
    fragmentShader: `uniform float uTime; uniform sampler2D uNoise; uniform vec3 uDeep; uniform vec3 uShallow; uniform vec3 uWall; uniform vec3 uRoof; uniform vec3 uSunDir; uniform vec2 uFlow; uniform float uChop;
      varying vec3 vW; varying vec2 vUv; ${FOG_F}
      // slope of the noise height field (channel g) at uv, by forward differences
      vec2 slope(vec2 uv) { const float e = 1.0 / 256.0; float h = texture2D(uNoise, uv).g;
        return vec2(texture2D(uNoise, uv + vec2(e, 0.0)).g - h, texture2D(uNoise, uv + vec2(0.0, e)).g - h) * 256.0; }
      void main(){
        vec2 p = vW.xz, f = uFlow; float t = uTime;
        // three ripple layers that travel with the current (plus a slow drift so still pools never freeze),
        // and two fine crossing wave trains for a constant shimmer
        vec2 dr = vec2(0.045, 0.03) * t;
        vec2 g = slope(p * 0.12 + f * t * 0.5 + dr) * 0.016
               + slope(p * 0.29 - vec2(f.y, f.x) * t * 0.35 - dr * 1.6 + 0.37) * 0.011
               + slope(p * 0.7 + f * t * 1.1 + vec2(-dr.y, dr.x) * 3.0 + 0.71) * 0.007;
        g += vec2(sin(p.x * 3.1 + p.y * 1.2 + t * 2.6), sin(p.y * 2.7 - p.x * 1.1 + t * 2.1)) * 0.02
           + vec2(sin(p.x * 1.3 - p.y * 2.2 - t * 1.7), sin(p.y * 1.6 + p.x * 0.7 + t * 1.4)) * 0.018;
        g *= uChop;
        vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
        vec3 v = normalize(cameraPosition - vW);
        float cv = clamp(dot(v, n), 0.0, 1.0);
        float fres = 0.02 + 0.98 * pow(1.0 - cv, 5.0);
        // body: dark and deep when looking down into it, a lighter teal where light scatters at an angle
        float depth = texture2D(uNoise, p * 0.03).r;
        vec3 body = mix(uDeep, uShallow, clamp(0.18 + (1.0 - cv) * 0.35 + (depth - 0.5) * 0.3, 0.0, 1.0));
        // reflection of the hall: warm torchlit walls near the horizon, the dark roof above
        vec3 r = reflect(-v, n);
        vec3 env = mix(uWall * 0.5, uRoof, smoothstep(0.02, 0.38, r.y));
        // the row of lamps / lit wall tops mirrored as a broken, shimmering band just above the horizon
        float band = exp(-pow((r.y - 0.13) / 0.06, 2.0));
        float brk = smoothstep(0.35, 0.75, texture2D(uNoise, p * 0.09 + vec2(g.y, g.x) * 0.6 + f * t * 0.05).a);
        env += uWall * band * (0.35 + brk * 1.1);
        vec3 col = mix(body, env, clamp(fres, 0.0, 0.9));
        // glints: a tight highlight plus a soft sheen from the main light
        vec3 hv = normalize(normalize(uSunDir) + v);
        float nh = max(dot(n, hv), 0.0);
        col += vec3(1.0, 0.9, 0.74) * (pow(nh, 700.0) * 1.6 + pow(nh, 48.0) * 0.05);
        // a faint lift on the steepest ripples reads as light moving through the surface
        col += uShallow * smoothstep(0.12, 0.26, length(g)) * 0.1;
        gl_FragColor = vec4(col, 0.96);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
    transparent: true, depthWrite: true, fog: true,
  });
  m.uniforms.uSky = m.uniforms.uWall; // older call sites tint the reflection through uSky
  return m;
}

export function fallMaterial({ speed = 1.6, tint = 0xe9f6f2, part = false } = {}) {
  return new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: uniforms.uTime, uFoam: { value: TX.foam() }, uSpeed: { value: speed }, uTint: { value: new THREE.Color(tint) }, uPart: { value: 0 } }]),
    vertexShader: `varying vec2 vUv; ${FOG_V} uniform float uPart; uniform float uTime;
      void main(){ vUv = uv; vec3 p = position; ${part ? 'float side = sign(uv.x - 0.5); float pull = smoothstep(0.0, 1.0, uPart) * (1.0 - abs(uv.x - 0.5) * 2.0); p.x += side * pull * 0.6; p.z += sin(uv.y * 12.0 + uTime * 3.0) * 0.03;' : ''}
      vec4 mvPosition = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mvPosition;\n#include <fog_vertex>\n}`,
    fragmentShader: `uniform float uTime; uniform sampler2D uFoam; uniform float uSpeed; uniform vec3 uTint; uniform float uPart; varying vec2 vUv; ${FOG_F}
      void main(){
        float f1 = texture2D(uFoam, vec2(vUv.x * 2.0, vUv.y * 1.2 + uTime * uSpeed)).a;
        float f2 = texture2D(uFoam, vec2(vUv.x * 3.1 + 0.37, vUv.y * 2.0 + uTime * uSpeed * 1.35)).a;
        float a = clamp(0.38 + f1 * 0.5 + f2 * 0.35, 0.0, 1.0);
        float edge = smoothstep(0.0, 0.08, vUv.x) * smoothstep(1.0, 0.92, vUv.x);
        a *= edge;
        ${part ? 'float gap = uPart * 0.62; float d = abs(vUv.x - 0.5); a *= smoothstep(gap, gap + 0.06, d);' : ''}
        vec3 col = mix(uTint * 0.72, uTint, f1);
        gl_FragColor = vec4(col, a * 0.92);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
    transparent: true, depthWrite: false, fog: true, side: THREE.DoubleSide,
  });
}

/** a waterfall sheet: curved over the lip then straight down. width w, drop h. Local: lip at origin, falls toward +z then down */
export function waterfallGeo(w = 6, h = 20, curl = 1.4, segY = 24) {
  const g = new THREE.PlaneGeometry(w, 1, 8, segY);
  const p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const t = 1 - uv.getY(i); // 0 at lip, 1 at bottom
    const x = p.getX(i) * (1 + t * 0.15);
    const y = -h * Math.pow(t, 1.15);
    const z = curl * Math.sqrt(t) * 1.0;
    p.setXYZ(i, x, y, z);
    uv.setY(i, t * h / w * 0.6);
  }
  g.computeVertexNormals();
  return g;
}

/** rising mist puffs at the foot of a fall (Points, additive soft) */
export class Mist {
  constructor(count = 40, area = [6, 2, 3], color = 0xffffff, size = 3.2) {
    this.n = count; this.area = area;
    const g = new THREE.BufferGeometry();
    this.base = new Float32Array(count * 3); this.phase = new Float32Array(count);
    for (let i = 0; i < count; i++) { this.base[i * 3] = (Math.random() - 0.5) * area[0]; this.base[i * 3 + 1] = Math.random() * area[1]; this.base[i * 3 + 2] = (Math.random() - 0.5) * area[2]; this.phase[i] = Math.random(); }
    g.setAttribute('position', new THREE.BufferAttribute(this.base.slice(), 3));
    this.mat = new THREE.PointsMaterial({ color, size, map: TX.blob(), transparent: true, opacity: 0.22, depthWrite: false, sizeAttenuation: true });
    this.mat.userData.owned = true;
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
  }
  update(t) {
    const p = this.points.geometry.attributes.position;
    for (let i = 0; i < this.n; i++) {
      const ph = (this.phase[i] + t * 0.12) % 1;
      p.setXYZ(i, this.base[i * 3] + Math.sin(t * 0.5 + i) * 0.4, this.base[i * 3 + 1] + ph * this.area[1] * 2, this.base[i * 3 + 2] + ph * 1.5);
    }
    p.needsUpdate = true;
  }
}

// ------------------------------------------------------------------ sliding water
// A thin film of water running over stone: down stepped gutters, along carved chutes, over weirs.
// Streaks are stretched along the flow (uv.y = metres along the flow); aFoam whitens the water where it
// tumbles over a lip and lands, then fades as the film runs on.

export function slideMaterial({ speed = 0.85, tint = 0xa6dccd, deep = 0x24625a } = {}) {
  const m = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: uniforms.uTime, uFoam: { value: TX.foam() }, uSpeed: { value: speed }, uTint: { value: new THREE.Color(tint) }, uDeep: { value: new THREE.Color(deep) } }]),
    vertexShader: `attribute float aFoam; varying vec2 vUv; varying float vFoam; varying vec3 vW; varying vec3 vN; ${FOG_V}
      void main(){ vUv = uv; vFoam = aFoam; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal);
        vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;\n#include <fog_vertex>\n}`,
    fragmentShader: `uniform float uTime; uniform sampler2D uFoam; uniform float uSpeed; uniform vec3 uTint; uniform vec3 uDeep;
      varying vec2 vUv; varying float vFoam; varying vec3 vW; varying vec3 vN; ${FOG_F}
      void main(){
        float s1 = texture2D(uFoam, vec2(vUv.x * 1.3, vUv.y * 0.32 - uTime * uSpeed)).a;
        float s2 = texture2D(uFoam, vec2(vUv.x * 2.3 + 0.31, vUv.y * 0.55 - uTime * uSpeed * 1.45)).a;
        float streak = s1 * 0.6 + s2 * 0.45;
        float edge = smoothstep(0.0, 0.14, vUv.x) * smoothstep(1.0, 0.86, vUv.x);
        vec3 v = normalize(cameraPosition - vW);
        float fres = pow(1.0 - abs(dot(v, normalize(vN))), 2.0);
        float foam = clamp(vFoam * (0.45 + streak * 0.9), 0.0, 1.0);
        vec3 col = mix(uDeep, uTint, 0.22 + streak * 0.5);
        col = mix(col, vec3(0.94, 0.96, 0.93), foam);
        col += vec3(1.0, 0.92, 0.8) * fres * 0.14;
        float a = (0.5 + streak * 0.22 + foam * 0.45 + fres * 0.2) * edge;
        gl_FragColor = vec4(col, clamp(a, 0.0, 0.94));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
    transparent: true, depthWrite: false, fog: true, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  m.userData.owned = true;
  return m;
}

/** a water film along points in flow order: pts [{ p: Vector3 (world, film centre), f: foam 0..1, w?: half width }].
 *  The side direction is taken from the horizontal flow; sag lifts the film's edges (a film lying in a trough). */
export function slideGeo(pts, { halfW = 0.5, segX = 6, sag = 0 } = {}) {
  const pos = [], uv = [], foam = [], idx = [], R = new THREE.Vector3(1, 0, 0), D = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
  let arc = 0;
  for (let i = 0; i < pts.length; i++) {
    const P = pts[i], a = pts[Math.max(0, i - 1)].p, b = pts[Math.min(pts.length - 1, i + 1)].p;
    D.set(b.x - a.x, 0, b.z - a.z); if (D.lengthSq() > 1e-6) R.crossVectors(D.normalize(), UP).normalize();
    if (i) arc += P.p.distanceTo(pts[i - 1].p);
    const w = P.w ?? halfW;
    for (let j = 0; j <= segX; j++) {
      const u = j / segX, x = u * 2 - 1;
      pos.push(P.p.x + R.x * x * w, P.p.y + sag * x * x, P.p.z + R.z * x * w);
      uv.push(u, arc); foam.push(P.f || 0);
    }
    if (i) { const o = (i - 1) * (segX + 1), c = i * (segX + 1); for (let j = 0; j < segX; j++) idx.push(o + j, o + j + 1, c + j, o + j + 1, c + j + 1, c + j); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aFoam', new THREE.Float32BufferAttribute(foam, 1));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

/** flow points for water stepping down a staircase of levels.
 *  pointAt(u, y) -> Vector3 at flow coordinate u and absolute height y; level(u) is the stepped water level.
 *  Walks u from u0 to u1, finds each drop by bisection and wraps the film over the lip into the pool below. */
export function stepFlow(pointAt, level, u0, u1, du = 0.25) {
  const pts = [], dir = Math.sign(u1 - u0), n = Math.ceil(Math.abs(u1 - u0) / du);
  let foam = 0.1, prevU = u0, prevL = level(u0);
  const push = (u, y, f) => pts.push({ p: pointAt(u, y), f });
  push(u0, prevL, foam);
  for (let i = 1; i <= n; i++) {
    const u = u0 + dir * Math.min(Math.abs(u1 - u0), i * du), L = level(u);
    if (prevL - L > 0.02) {
      // bisection for the lip between prevU and u
      let a = prevU, b = u;
      for (let k = 0; k < 12; k++) { const m = (a + b) / 2; if (level(m) > prevL - 0.01) a = m; else b = m; }
      const drop = prevL - L;
      push(a, prevL, 0.25);
      push(a + dir * 0.07, prevL - 0.04, 0.45);
      push(a + dir * 0.14, prevL - drop * 0.35, 0.7);
      push(a + dir * 0.19, prevL - drop * 0.8, 0.9);
      push(a + dir * 0.22, L + 0.01, 1);
      foam = 1; prevU = a + dir * 0.22;
      if (Math.abs(u - prevU) < du * 0.4) { prevL = L; continue; }
    }
    foam = 0.04 + (foam - 0.04) * Math.exp(-du / 0.55);
    push(u, L, foam); prevU = u; prevL = L;
  }
  return pts;
}

/** a carved half-pipe trough swept along a curve (local points), returning { geo, samples } where samples
 *  are { p, n } positions at the trough floor and the up direction, for laying the water film. */
export function troughGeo(points, { w = 0.42, t = 0.16, seg = 40, prof = 9, open = 0.5 } = {}) {
  const curve = new THREE.CatmullRomCurve3(points, false, 'catmullrom', 0.4);
  const ring = [];
  const arc = (k) => Math.PI + open + (k / prof) * (Math.PI - 2 * open);
  for (let k = 0; k <= prof; k++) { const th = arc(k); ring.push([Math.cos(th) * w, Math.sin(th) * w]); }
  for (let k = prof; k >= 0; k--) { const th = arc(k); ring.push([Math.cos(th) * (w + t), Math.sin(th) * (w + t) - t * 0.4]); }
  const RN = ring.length, pos = [], idx = [], samples = [];
  const T = new THREE.Vector3(), R = new THREE.Vector3(), N = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), P = new THREE.Vector3();
  for (let i = 0; i <= seg; i++) {
    const u = i / seg; curve.getPointAt(u, P); curve.getTangentAt(u, T);
    R.crossVectors(T, UP); if (R.lengthSq() < 1e-6) R.set(1, 0, 0); R.normalize(); N.crossVectors(R, T).normalize();
    for (const [x, y] of ring) pos.push(P.x + R.x * x + N.x * y, P.y + R.y * x + N.y * y, P.z + R.z * x + N.z * y);
    samples.push({ p: P.clone().addScaledVector(N, -w + 0.05), n: N.clone() });
    if (i) { const a = (i - 1) * RN, c = i * RN; for (let k = 0; k < RN; k++) { const k2 = (k + 1) % RN; idx.push(a + k, a + k2, c + k, a + k2, c + k2, c + k); } }
  }
  // end caps are open (the water pours out of the low end; the high end sits in the spout)
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return { geo: g, samples, w };
}
