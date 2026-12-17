// =====================================================================
// WATER - flowing surfaces (pools, rivers), waterfall sheets, mist, and the parting water curtain.
// Shaders are small and share one time uniform.
// =====================================================================
import * as THREE from '../vendor/three/three.module.min.js';
import * as TX from './textures.js';
import { uniforms } from './materials.js';

const FOG_V = `\n#include <fog_pars_vertex>\n`, FOG_F = `\n#include <fog_pars_fragment>\n`;

/** THREE.UniformsUtils.merge CLONES every uniform, so a merged `uTime` would never move again (the water
 *  stood still). Re-link the shared clock (advanced every frame by WorldManager.update) and the shared
 *  textures (no per-material copies) after the merge. */
function shareTime(m, tex = {}) {
  m.uniforms.uTime = uniforms.uTime;
  for (const k in tex) m.uniforms[k].value = tex[k];
  return m;
}

/** open water (pools, rivers, the cave river). Everything moves with the shared clock:
 *  - rippled normals from three noise layers carried by the current, plus two crossing wave trains;
 *  - a drifting web of light in the body (caustics) and soft patches travelling downstream;
 *  - foam threads stretched along the current and carried by it; twinkling sparkles and sun glints;
 *  - optional edge foam (edge = width in metres): needs a vec2 `aEdge` attribute, the distance in metres to
 *    the two long banks (see edgeAttr), and laps in and out.
 *  `wall` / `roof` are what the surface mirrors: torchlit walls and a dark roof indoors; outdoors pass the
 *  horizon and sky colours. flow = current direction * strength in world xz (0.25 ~ a gentle river). */
export function waterSurfaceMaterial({ deep = 0x0f4a44, shallow = 0x3f8f7c, flow = [0, 0.25], sunDir = [-0.5, 0.6, -0.6], wall = 0x9a7650, roof = 0x17140f, chop = 1, edge = 0, foam = 0xeaf6f0, sparkle = 1 } = {}) {
  const m = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uTime: uniforms.uTime, uNoise: { value: null }, uDeep: { value: new THREE.Color(deep) }, uShallow: { value: new THREE.Color(shallow) },
      uWall: { value: new THREE.Color(wall) }, uRoof: { value: new THREE.Color(roof) }, uSunDir: { value: new THREE.Vector3(...sunDir).normalize() },
      uFlow: { value: new THREE.Vector2(...flow) }, uChop: { value: chop }, uFoamC: { value: new THREE.Color(foam) }, uEdgeW: { value: edge }, uSpark: { value: sparkle },
    }]),
    defines: edge > 0 ? { EDGE: '' } : {},
    vertexShader: `varying vec3 vW; varying vec2 vUv; ${FOG_V}
      #ifdef EDGE
        attribute vec2 aEdge; varying vec2 vEdge;
      #endif
      void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
      #ifdef EDGE
        vEdge = aEdge;
      #endif
      \n#include <fog_vertex>\n}`,
    fragmentShader: `uniform float uTime; uniform sampler2D uNoise; uniform vec3 uDeep; uniform vec3 uShallow; uniform vec3 uWall; uniform vec3 uRoof; uniform vec3 uSunDir; uniform vec2 uFlow; uniform float uChop;
      uniform vec3 uFoamC; uniform float uEdgeW; uniform float uSpark;
      varying vec3 vW; varying vec2 vUv; ${FOG_F}
      #ifdef EDGE
        varying vec2 vEdge;
      #endif
      // slope of the noise height field (channel g) at uv, by forward differences
      vec2 slope(vec2 uv) { const float e = 1.0 / 256.0; float h = texture2D(uNoise, uv).g;
        return vec2(texture2D(uNoise, uv + vec2(e, 0.0)).g - h, texture2D(uNoise, uv + vec2(0.0, e)).g - h) * 256.0; }
      // a noise layer of scale k (cycles per metre) carried at velocity v (m/s); the offset wraps with the tile so
      // precision holds however long the game runs
      vec2 carry(vec2 p, float k, vec2 v, float t) { return p * k - fract(v * (k * t)); }
      void main(){
        vec2 p = vW.xz; float t = uTime;
        float spd = length(uFlow);
        vec2 fd = spd > 1e-3 ? uFlow / spd : vec2(0.8, 0.6), fs = vec2(-fd.y, fd.x);
        float vel = 0.4 + spd * 3.2; // metres per second downstream (still pools still drift)
        // ripples carried by the current at slightly different speeds and angles, plus two crossing wave trains
        vec2 g = slope(carry(p, 0.11, fd * vel, t)) * 0.026
               + slope(carry(p, 0.27, (fd * 1.2 + fs * 0.4) * vel, t) + 0.37) * 0.018
               + slope(carry(p, 0.63, (fd * 1.5 - fs * 0.35) * vel, t) + 0.71) * 0.012;
        g += vec2(sin(p.x * 3.1 + p.y * 1.2 + t * 2.6), sin(p.y * 2.7 - p.x * 1.1 + t * 2.1)) * 0.024
           + vec2(sin(p.x * 1.3 - p.y * 2.2 - t * 1.7), sin(p.y * 1.6 + p.x * 0.7 + t * 1.4)) * 0.02;
        g *= uChop;
        vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
        vec3 v = normalize(cameraPosition - vW);
        float cv = clamp(dot(v, n), 0.0, 1.0);
        float fres = 0.02 + 0.98 * pow(1.0 - cv, 5.0);
        // body: dark and deep looking down into it, lighter teal where light scatters; soft patches drift downstream
        float depth = texture2D(uNoise, carry(p, 0.035, fd * vel * 0.6, t)).r;
        vec3 body = mix(uDeep, uShallow, clamp(0.16 + (1.0 - cv) * 0.35 + (depth - 0.5) * 0.5, 0.0, 1.0));
        // a moving web of light in the water (caustics): bright where two drifting layers cross
        float c1 = texture2D(uNoise, carry(p, 0.17, (fd * 0.8 + fs * 0.3) * vel + vec2(0.05, 0.0), t)).g;
        float c2 = texture2D(uNoise, carry(p, 0.21, (fd * 1.15 - fs * 0.3) * vel - vec2(0.0, 0.05), t) + 0.5).g;
        float web = pow(clamp(1.0 - abs(c1 - c2) * 6.0, 0.0, 1.0), 3.0);
        body += mix(uShallow, vec3(0.75, 0.95, 0.85), 0.35) * web * 0.36;
        // reflection: what the surface mirrors (hall walls and roof, or horizon and sky), broken by the ripples
        vec3 r = reflect(-v, n);
        vec3 env = mix(uWall * 0.5, uRoof, smoothstep(0.02, 0.38, r.y));
        float band = exp(-pow((r.y - 0.13) / 0.06, 2.0));
        float brk = smoothstep(0.35, 0.75, texture2D(uNoise, p * 0.09 + vec2(g.y, g.x) * 0.6 - fract(fd * (vel * 0.03 * t))).a);
        env += uWall * band * (0.35 + brk * 1.1);
        vec3 col = mix(body, env, clamp(fres, 0.0, 0.9));
        // foam threads stretched along the current and carried by it
        vec2 q = vec2(dot(p, fs), dot(p, fd));
        float k1 = texture2D(uNoise, vec2(q.x * 0.21, q.y * 0.05 - fract(vel * 1.1 * 0.05 * t))).g;
        float k2 = texture2D(uNoise, vec2(q.x * 0.47 + 0.31, q.y * 0.1 - fract(vel * 1.35 * 0.1 * t))).b;
        float streak = smoothstep(0.56, 0.72, k1 * 0.6 + k2 * 0.5) * clamp(0.35 + spd * 2.0, 0.35, 1.0);
        col = mix(col, uFoamC, streak * 0.24);
        // sun glints on the ripples, and sparkles that twinkle as two fine layers slide over each other
        vec3 hv = normalize(normalize(uSunDir) + v);
        float nh = max(dot(n, hv), 0.0);
        col += vec3(1.0, 0.9, 0.74) * (pow(nh, 700.0) * 1.8 + pow(nh, 48.0) * 0.06);
        float s1 = texture2D(uNoise, carry(p, 0.8, fd * vel + vec2(0.09, 0.05), t)).b;
        float s2 = texture2D(uNoise, carry(p, 1.05, fd * vel * 1.25 + vec2(-0.07, 0.1), t) + 0.5).b;
        float spark = smoothstep(0.62, 0.72, min(s1, s2)) * uSpark;
        col += vec3(1.0, 0.96, 0.86) * spark * (0.55 + fres * 1.5);
        col += uShallow * smoothstep(0.14, 0.3, length(g)) * 0.12;
        float a = 0.96;
        #ifdef EDGE
          // foam where the water laps the banks: a broken band that breathes in and out
          float ed = min(vEdge.x, vEdge.y);
          float fn = texture2D(uNoise, carry(p, 0.45, fd * vel * 0.5 + vec2(0.06, 0.04), t)).g;
          float lap = 0.5 + 0.5 * sin(t * 1.7 + q.y * 0.8 + fn * 5.0);
          float near = 1.0 - smoothstep(0.0, uEdgeW * (0.55 + 0.7 * fn + 0.35 * lap), ed);
          float foamE = smoothstep(0.25, 0.6, near * (0.45 + fn));
          col = mix(col, uFoamC, foamE * 0.85);
          a = mix(a, 1.0, foamE);
        #endif
        gl_FragColor = vec4(col, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
    transparent: true, depthWrite: true, fog: true,
  });
  shareTime(m, { uNoise: TX.noiseTex() });
  m.uniforms.uSky = m.uniforms.uWall; // older call sites tint the reflection through uSky
  return m;
}

/** the `aEdge` attribute for a strip whose vertices sit in columns across the flow: for each vertex, the
 *  distance in metres to the first and the last column (u = 0..1 across, W = width in metres). */
export function edgeAttr(g, uOf, W) {
  const n = g.attributes.position.count, a = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) { const u = uOf(i); a[i * 2] = u * W; a[i * 2 + 1] = (1 - u) * W; }
  g.setAttribute('aEdge', new THREE.BufferAttribute(a, 2));
  return g;
}

/** a falling sheet: two foam layers streaming down at different speeds, a third slow layer of thick white
 *  ropes, a bright sheen band racing down, and a ragged, flickering edge. dir = 1 where uv.y increases down
 *  the sheet (waterfallGeo, the temple spouts), -1 where it increases upward (a plain PlaneGeometry: the
 *  parting curtain, which defaults to -1; the lotus jets). */
export function fallMaterial({ speed = 1.6, tint = 0xe9f6f2, part = false, dir = part ? -1 : 1 } = {}) {
  const m = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: uniforms.uTime, uFoam: { value: null }, uSpeed: { value: speed }, uTint: { value: new THREE.Color(tint) }, uPart: { value: 0 } }]),
    vertexShader: `varying vec2 vUv; ${FOG_V} uniform float uPart; uniform float uTime;
      void main(){ vUv = uv; vec3 p = position; ${part ? 'float side = sign(uv.x - 0.5); float pull = smoothstep(0.0, 1.0, uPart) * (1.0 - abs(uv.x - 0.5) * 2.0); p.x += side * pull * 0.6; p.z += sin(uv.y * 12.0 + uTime * 3.0) * 0.03;' : ''}
      vec4 mvPosition = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mvPosition;\n#include <fog_vertex>\n}`,
    fragmentShader: `uniform float uTime; uniform sampler2D uFoam; uniform float uSpeed; uniform vec3 uTint; uniform float uPart; varying vec2 vUv; ${FOG_F}
      void main(){
        float t = uTime * uSpeed * ${dir < 0 ? '-1.0' : '1.0'};
        float f1 = texture2D(uFoam, vec2(vUv.x * 2.0, vUv.y * 1.2 - fract(t * 1.2))).a;
        float f2 = texture2D(uFoam, vec2(vUv.x * 3.1 + 0.37, vUv.y * 2.0 - fract(t * 2.7))).a;
        float f3 = texture2D(uFoam, vec2(vUv.x * 1.3 + 0.61, vUv.y * 0.55 - fract(t * 0.42))).a;
        float a = clamp(0.32 + f1 * 0.5 + f2 * 0.38 + f3 * 0.25, 0.0, 1.0);
        // ragged edges that flicker as the water streams past
        float rag = texture2D(uFoam, vec2(vUv.x * 0.7 + 0.2, vUv.y * 0.9 - fract(t * 1.6))).a;
        float e = 0.05 + rag * 0.09;
        float edge = smoothstep(0.0, e, vUv.x) * smoothstep(1.0, 1.0 - e, vUv.x);
        a *= edge;
        ${part ? 'float gap = uPart * 0.62; float d = abs(vUv.x - 0.5); a *= smoothstep(gap, gap + 0.06, d);' : ''}
        vec3 col = mix(uTint * 0.66, uTint, clamp(f1 * 0.7 + f3 * 0.5, 0.0, 1.0));
        // a bright sheen racing down the sheet
        float sheen = pow(0.5 + 0.5 * sin(vUv.y * 2.4 - t * 6.0 + vUv.x * 3.0), 6.0);
        col += uTint * sheen * 0.16 * f2;
        gl_FragColor = vec4(col, a * 0.92);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
    transparent: true, depthWrite: false, fog: true, side: THREE.DoubleSide,
  });
  return shareTime(m, { uFoam: TX.foam() });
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

/** mist for many falls in ONE draw call, animated on the GPU by the shared clock (no per-frame CPU work).
 *  add() a source per fall foot (world centre, box area [x, y, z] in the source's yaw frame, drift along
 *  its local +z), then build() once: returns the Points object (owned material, frustum culling off). */
export class MistField {
  constructor() { this.pos = []; this.ph = []; this.mv = []; }
  add(c, { area = [6, 2, 3], count = 30, size = 4, rise = 2, drift = 1.5, yaw = 0, seed = 1 } = {}) {
    let a = seed * 9301 + 49297;
    const rnd = () => { a = (a * 9301 + 49297) % 233280; return a / 233280; };
    const cs = Math.cos(yaw), sn = Math.sin(yaw);
    for (let i = 0; i < count; i++) {
      const x = (rnd() - 0.5) * area[0], y = rnd() * area[1], z = (rnd() - 0.5) * area[2];
      this.pos.push(c.x + x * cs + z * sn, c.y + y, c.z - x * sn + z * cs);
      this.ph.push(rnd(), size * (0.7 + rnd() * 0.6));
      this.mv.push(rise * (0.7 + rnd() * 0.6), drift * sn, drift * cs);
    }
    return this;
  }
  build({ color = 0xffffff, opacity = 0.22 } = {}) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('aPh', new THREE.Float32BufferAttribute(this.ph, 2));
    g.setAttribute('aMove', new THREE.Float32BufferAttribute(this.mv, 3));
    const m = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: uniforms.uTime, uMap: { value: null }, uColor: { value: new THREE.Color(color) }, uOpacity: { value: opacity }, uScale: { value: 360 } }]),
      vertexShader: `uniform float uTime; uniform float uScale; attribute vec2 aPh; attribute vec3 aMove; varying float vA; ${FOG_V}
        void main(){
          float ph = fract(aPh.x + uTime * 0.12);
          vec3 p = position + vec3(aMove.y, 0.0, aMove.z) * ph;
          p.x += sin(uTime * 0.5 + aPh.x * 40.0) * 0.4; p.y += ph * aMove.x;
          vA = sin(ph * 3.14159);
          vec4 mvPosition = viewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          gl_PointSize = aPh.y * (0.75 + ph * 0.6) * uScale / max(0.1, -mvPosition.z);
          \n#include <fog_vertex>\n}`,
      fragmentShader: `uniform sampler2D uMap; uniform vec3 uColor; uniform float uOpacity; varying float vA; ${FOG_F}
        void main(){
          float a = texture2D(uMap, gl_PointCoord).a * vA * uOpacity;
          if (a < 0.004) discard;
          gl_FragColor = vec4(uColor, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
      transparent: true, depthWrite: false, fog: true,
    });
    shareTime(m, { uMap: TX.blob() });
    m.userData.owned = true; m.userData.mist = true;
    const pts = new THREE.Points(g, m);
    pts.frustumCulled = false; pts.renderOrder = 4;
    const v = new THREE.Vector2();
    // point sizes in pixels follow the drawing buffer (the same rule as PointsMaterial's size attenuation)
    pts.onBeforeRender = (r) => { r.getDrawingBufferSize(v); m.uniforms.uScale.value = v.y * 0.5; };
    return pts;
  }
}

/** churning foam where a fall lands: a disc (local xz, y = 0) with uv.x around (0..1) and uv.y out from the
 *  centre (0) to the rim (1); merge several (applyMatrix4) and draw them with one splashMaterial. */
export function splashGeo(R = 3, seg = 28, rings = 4) {
  const pos = [], uv = [], idx = [];
  for (let j = 0; j <= rings; j++) {
    const r = j / rings;
    for (let i = 0; i <= seg; i++) { const a = i / seg * Math.PI * 2; pos.push(Math.cos(a) * R * Math.max(r, 0.02), 0, Math.sin(a) * R * Math.max(r, 0.02)); uv.push(i / seg, r); }
  }
  for (let j = 0; j < rings; j++) for (let i = 0; i < seg; i++) { const a = j * (seg + 1) + i, b = a + seg + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

/** foam boiling out from the foot of a fall: rings of foam racing outward, thinning toward the rim */
export function splashMaterial({ tint = 0xf2fbf8, speed = 0.55 } = {}) {
  const m = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: uniforms.uTime, uFoam: { value: null }, uTint: { value: new THREE.Color(tint) }, uSpeed: { value: speed } }]),
    vertexShader: `varying vec2 vUv; ${FOG_V}
      void main(){ vUv = uv; vec4 mvPosition = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mvPosition;\n#include <fog_vertex>\n}`,
    fragmentShader: `uniform float uTime; uniform sampler2D uFoam; uniform vec3 uTint; uniform float uSpeed; varying vec2 vUv; ${FOG_F}
      void main(){
        float r = vUv.y, t = uTime * uSpeed;
        float f1 = texture2D(uFoam, vec2(vUv.x * 6.0, r * 1.3 - fract(t))).a;
        float f2 = texture2D(uFoam, vec2(vUv.x * 9.0 + 0.3, r * 2.1 - fract(t * 1.7))).a;
        float a = clamp(f1 * 0.75 + f2 * 0.55, 0.0, 1.0) * (1.0 - smoothstep(0.35, 1.0, r)) * (0.65 + 0.35 * (1.0 - r));
        gl_FragColor = vec4(uTint * (0.85 + f2 * 0.15), a * 0.9);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
    transparent: true, depthWrite: false, fog: true,
    polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
  });
  m.userData.owned = true;
  return shareTime(m, { uFoam: TX.foam() });
}

// ------------------------------------------------------------------ sliding water
// A thin film of water running over stone: down stepped gutters, along carved chutes, over weirs.
// Streaks are stretched along the flow (uv.y = metres along the flow); aFoam whitens the water where it
// tumbles over a lip and lands, then fades as the film runs on.

export function slideMaterial({ speed = 0.85, tint = 0xa6dccd, deep = 0x24625a } = {}) {
  const m = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: uniforms.uTime, uFoam: { value: null }, uSpeed: { value: speed }, uTint: { value: new THREE.Color(tint) }, uDeep: { value: new THREE.Color(deep) } }]),
    vertexShader: `attribute float aFoam; varying vec2 vUv; varying float vFoam; varying vec3 vW; varying vec3 vN; ${FOG_V}
      void main(){ vUv = uv; vFoam = aFoam; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal);
        vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;\n#include <fog_vertex>\n}`,
    fragmentShader: `uniform float uTime; uniform sampler2D uFoam; uniform float uSpeed; uniform vec3 uTint; uniform vec3 uDeep;
      varying vec2 vUv; varying float vFoam; varying vec3 vW; varying vec3 vN; ${FOG_F}
      void main(){
        float s1 = texture2D(uFoam, vec2(vUv.x * 1.3, vUv.y * 0.32 - fract(uTime * uSpeed))).a;
        float s2 = texture2D(uFoam, vec2(vUv.x * 2.3 + 0.31, vUv.y * 0.55 - fract(uTime * uSpeed * 1.45))).a;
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
  return shareTime(m, { uFoam: TX.foam() });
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
