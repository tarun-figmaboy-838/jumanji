// The sets of the opening story (js/src/game/intro.ts), all intro-only and released after it:
//   - deep space: one procedural sky (stars in three layers, a faint nebula, a distant banded planet lit from the
//     right) drawn on a sphere that rides with the camera. Near the portal the sky bends: stars are sampled farther
//     out, so starlight curves in round the opening (portal-local only).
//   - the rock (a lopsided stone with one unbroken gold seam, a line of cyan light running over it while Pip's beam reads
//     it), the portal (three answering points, the triangle they join into in the practice pane's proportions; three
//     solid pink crystal edges, cut like the title prism, that fly in and lock into a frame round it; inside it a black
//     hole traced per pixel: the far side's stars bent round it, the shadow, a photon ring, a thin hot disk, pink to
//     violet, brighter on the side turning toward the eye, its far side arching over the shadow; the frame's light
//     spilling in at the edges; a soft pink halo; dust drawn in), and dust drifting past the lens.
//   - the crossing: a wormhole (a funnel into a long throat of twisting gas shells, light streaks and sparks, closing into
//     a point of light), dust trails streaming past, and the way out ahead: the title prism's facet seen from inside, a
//     pink rim round a vortex opening onto the light of the far side.
//   - the way out on the Crystal World side: a vortex on the title prism's facet, deep toward its middle with a small
//     light at its heart (the window), and a flare there as the rock, then Pip, come out of it.
//   - Crystal World: the invisible shield (a dome over the whole skyline, seen only while a hexagonal ripple runs over
//     it, then draining down to its one opening at its base, framed by the processional way's second arch), the cyan
//     route lighting along the floor to the real entrance, eight small closed facets on the entrance arch that catch the
//     light in turn and stay locked, and, far off, a lightweight copy of the capital the finale ends on (its crown spire
//     is the landmark, built by the same hand: js/src/world/city.ts).
//   - the changes of world over the whole screen: into the black hole's shadow and out through a ring of light, and
//     the light at the end of the crossing swelling over everything and receding into the prism's facet.
// Nothing here touches the gameplay world: the real entrance, the tunnel and the exit city are only looked at.
import * as THREE from 'three'
import { mulberry32 } from '../game/fracture.ts'
import { realGold, solidCrystal } from './crystal.ts'
import { CityBuilder, HUES } from './city.ts'
import { prismGeometry } from './shapes.ts'
import { VALUE3 } from './glsl.ts'

/** where the space set and the crossing stand (far above everything, past the camera's far plane from the world) */
export const SPACE_AT = new THREE.Vector3(0, 3000, 0)
export const RIFT_AT = new THREE.Vector3(0, 3600, 0)
/** the portal's centre in the space set, and the size of its triangle (the practice pane's 2.2 x 1.5, times K) */
export const PORTAL = new THREE.Vector3(14, 0.8, 2.6)
const PANE = { hx: 2.2, hy: 1.5 }, K = 1.55
/** the frame's band (inner and outer edge, and its midline where the points and lines are) and the halo's reach, in
 *  scales of the pane's triangle */
const IN = 1.04, OUT = 1.4, MID = (IN + OUT) / 2, RIM_OUT = 1.85
/** the opening's inscribed circle (portal units): the black hole's centre and its radius */
const INC = (() => {
  const hx = PANE.hx * K * IN, hy = PANE.hy * K * IN, leg = Math.hypot(hx, 2 * hy), base = 2 * hx
  return { y: (-2 * leg * hy + base * hy) / (2 * leg + base), r: (hx * 2 * hy) / (leg + hx) }
})()
/** the shield: an ellipsoid over the skyline (centre, radii). Its front stands just behind the processional way's
 *  second arch (z 32), which frames its one opening at the base; the citadel and the whole city are inside it */
export const DOME = { c: new THREE.Vector3(0, 30, -182), r: new THREE.Vector3(330, 212, 212) }
/** the second arch's opening (site metres: the site stands 2.2 m down) */
const ARCH2 = { w: 16, ys: 6, r: 26, z: 32 }
/** where the rock meets the shield (world), on the shield's surface */
export const SHIELD_HIT = new THREE.Vector3(10, 40, 0)
SHIELD_HIT.z = DOME.c.z + DOME.r.z * Math.sqrt(1 - ((SHIELD_HIT.x / DOME.r.x) ** 2) - (((SHIELD_HIT.y - DOME.c.y) / DOME.r.y) ** 2))
/** the distant capital (the finale's landmark) seen over the skyline */
export const LANDMARK = { x: -250, z: -330, top: 6, H0: 96, R: 21 }
/** the planet and the sun's direction in the space frame (the space camera first looks along -z) */
const PLANET_DIR = new THREE.Vector3(-0.66, 0.3, -0.69).normalize(), PLANET_R = 0.12
export const SUN_DIR = new THREE.Vector3(0.82, 0.38, 0.42).normalize()

// ---------------------------------------------------------------------------------------------------- the sky
const SKY_VERT = `varying vec3 vDir;
void main() { vec4 w = modelMatrix * vec4(position, 1.0); vDir = w.xyz - cameraPosition; gl_Position = projectionMatrix * viewMatrix * w; }`
const SKY_FRAG = `uniform float uTime, uLens, uLensR, uRift;
uniform vec3 uPlanet, uSun, uHole; uniform float uPlanetR;
varying vec3 vDir;
vec3 h33(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
float h13(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float vnoise(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h13(i), h13(i + vec3(1, 0, 0)), f.x), mix(h13(i + vec3(0, 1, 0)), h13(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(h13(i + vec3(0, 0, 1)), h13(i + vec3(1, 0, 1)), f.x), mix(h13(i + vec3(0, 1, 1)), h13(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
// one layer of stars on a cube-face grid: a star per lit cell, sized at least about a pixel (no shimmer)
float stars(vec3 d, float scale, float dens, float size) {
  vec3 a = abs(d); vec2 uv; float face;
  if (a.x >= a.y && a.x >= a.z) { uv = d.yz / a.x; face = d.x > 0.0 ? 1.0 : 2.0; }
  else if (a.y >= a.z) { uv = d.xz / a.y; face = d.y > 0.0 ? 3.0 : 4.0; }
  else { uv = d.xy / a.z; face = d.z > 0.0 ? 5.0 : 6.0; }
  vec2 g = uv * scale, c = floor(g), f = g - c;
  float px = max(fwidth(g.x), fwidth(g.y));
  vec3 hh = h33(vec3(c, face * 17.0 + scale));
  if (hh.x > dens) return 0.0;
  vec2 sp = 0.2 + 0.6 * hh.yz;
  float r = size * (0.45 + 0.55 * hh.y), s = max(r, px * 0.7), dd = length(f - sp);
  float b = (0.3 + 0.7 * hh.z * hh.z) * (r * r) / (s * s) * exp(-dd * dd / (2.0 * s * s));
  return b * (0.84 + 0.16 * sin(uTime * (1.2 + 3.0 * hh.y) + hh.x * 70.0));
}
// starlight bent round the portal: what is seen at angle th from it comes from farther out
vec3 bend(vec3 d) {
  if (uLens <= 0.001) return d;
  float c = clamp(dot(d, uHole), -1.0, 1.0), th = acos(c);
  vec3 pp = d - uHole * c; float pl = length(pp);
  if (pl < 1e-5) return d;
  pp /= pl;
  float dev = min(uLens * uLensR * uLensR * 0.18 / max(th, uLensR * 1.4), 0.035);
  float t2 = th + dev;
  return normalize(uHole * cos(t2) + pp * sin(t2));
}
vec3 planet(vec3 d, out float occ) {
  occ = 0.0;
  float ca = dot(d, uPlanet);
  if (ca < 0.5) return vec3(0.0);
  vec3 t1 = normalize(cross(uPlanet, vec3(0.0, 1.0, 0.0))), t2 = cross(t1, uPlanet);
  float sr = sin(uPlanetR);
  vec2 q = vec2(dot(d, t1), dot(d, t2)) / sr;
  float r2 = dot(q, q);
  if (r2 < 1.0) {
    float z = sqrt(1.0 - r2);
    vec3 n = normalize(q.x * t1 + q.y * t2 - z * uPlanet);
    float lit = smoothstep(-0.15, 0.7, dot(n, uSun));
    float band = 0.5 + 0.5 * sin(q.y * 10.0 + sin(q.x * 3.0 + q.y * 5.0) * 0.9) * (0.7 + 0.3 * vnoise(vec3(q * 6.0, 1.0)));
    vec3 base = mix(vec3(0.09, 0.08, 0.30), vec3(0.34, 0.40, 0.92), band * 0.65);
    occ = smoothstep(1.0, 0.985, sqrt(r2));
    return base * (0.04 + 1.05 * lit) + vec3(0.30, 0.80, 1.0) * pow(1.0 - z, 3.0) * (0.12 + 0.9 * lit);
  }
  float rr = sqrt(r2);
  float side = max(0.0, dot(normalize(q.x * t1 + q.y * t2), uSun));
  return vec3(0.30, 0.80, 1.0) * exp(-(rr - 1.0) * 26.0) * (0.06 + 0.7 * side);
}
vec3 riftSky(vec3 d) {
  vec3 c = mix(vec3(0.04, 0.025, 0.14), vec3(0.17, 0.07, 0.36), d.y * 0.5 + 0.5);
  float k = sin(dot(d, vec3(9.0, 3.0, 5.0)) + uTime * 1.3) * sin(dot(d, vec3(-4.0, 7.0, 6.0)) - uTime * 0.9);
  c += vec3(0.25, 0.55, 1.0) * pow(abs(k), 8.0) * 0.32;
  c += vec3(0.95, 0.45, 1.0) * pow(abs(sin(dot(d, vec3(2.0, -6.0, 3.0)) * 2.0 + uTime)), 40.0) * 0.18;
  return c;
}
void main() {
  vec3 d = normalize(vDir);
  vec3 col = vec3(0.006, 0.008, 0.024) + vec3(0.018, 0.014, 0.05) * (1.0 - abs(d.y));
  float n = vnoise(d * 2.6) * 0.65 + vnoise(d * 6.0) * 0.35;
  col += vec3(0.07, 0.035, 0.14) * smoothstep(0.45, 0.95, n) + vec3(0.0, 0.05, 0.08) * smoothstep(0.6, 1.0, vnoise(d * 3.4 + 7.0));
  vec3 bd = bend(d);
  float st = stars(bd, 70.0, 0.12, 0.11) * 1.5 + stars(bd, 170.0, 0.24, 0.085) + stars(bd, 430.0, 0.34, 0.075) * 0.55;
  float occ; vec3 pc = planet(d, occ);
  col += vec3(0.86, 0.93, 1.0) * st * (1.0 - occ) + pc;
  col = mix(col, riftSky(d), uRift);
  gl_FragColor = vec4(col, 1.0);
}`

// ---------------------------------------------------------------------------------------------------- the shield
const DOME_VERT = `uniform vec3 uR; varying vec3 vW; varying vec3 vL; varying vec3 vN;
void main() { vL = position; vN = normalize(position / uR); vec4 w = modelMatrix * vec4(position * uR, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`
const DOME_FRAG = `uniform vec3 uHit, uCol, uCol2; uniform float uT, uDrain, uHole, uVis;
varying vec3 vW; varying vec3 vL; varying vec3 vN;
float hexD(vec2 p) {
  const vec2 s = vec2(1.0, 1.7320508);
  vec4 hc = floor(vec4(p, p - vec2(0.5, 1.0)) / s.xyxy) + 0.5;
  vec4 h = vec4(p - hc.xy * s, p - (hc.zw + 0.5) * s);
  vec2 q = dot(h.xy, h.xy) < dot(h.zw, h.zw) ? h.xy : h.zw;
  q = abs(q);
  return 0.5 - max(dot(q, s * 0.5), q.x);
}
void main() {
  float yl = vW.y + 2.2, ax = abs(vW.x);
  float sd = yl <= ${ARCH2.ys.toFixed(1)} ? ${ARCH2.w.toFixed(1)} - ax : ${ARCH2.r.toFixed(1)} - length(vec2(ax + ${(ARCH2.r - ARCH2.w).toFixed(1)}, yl - ${ARCH2.ys.toFixed(1)}));
  float front = step(0.0, vW.z) * step(-1.5, yl);
  if (front > 0.5 && sd > 0.0) discard;
  vec3 V = normalize(cameraPosition - vW);
  float fres = pow(1.0 - abs(dot(V, vN)), 2.0);
  vec2 sph = vec2(atan(vL.x, vL.z) * 212.0 * 1.25, asin(clamp(vL.y, -1.0, 1.0)) * 212.0) / 4.5;
  float e = hexD(sph), fw = fwidth(sph.x) + fwidth(sph.y);
  float edge = 1.0 - smoothstep(0.0, 0.05 + fw, e);
  float ring = 0.0, flash = 0.0;
  if (uT >= 0.0) {
    float dist = length(vW - uHit);
    float R = 4.0 + 125.0 * uT, w = 4.0 + 16.0 * uT;
    ring = exp(-pow((dist - R) / w, 2.0)) * exp(-uT * 0.55) * 1.5;
    flash = exp(-dist / 4.0) * max(0.0, 1.0 - uT / 0.5);
  }
  float band = 0.0;
  if (uDrain > 0.0 && uDrain < 1.0) {
    float y0 = mix(240.0, -2.0, uDrain);
    band = exp(-pow((vW.y - y0) / 16.0, 2.0)) * exp(-pow(vW.x / mix(340.0, 22.0, uDrain), 2.0)) * smoothstep(0.0, 0.08, uDrain) * smoothstep(1.0, 0.85, uDrain) * 1.6;
  }
  float rim = front * exp(-abs(sd) / 0.55) * uHole;
  float lit = edge * (ring * 1.3 + uVis * (0.12 + 0.9 * fres) + band * 1.5) + ring * 0.06 + flash * (0.4 + edge) + rim * 1.6 + uVis * fres * 0.06;
  vec3 col = mix(uCol, uCol2, 0.5 + 0.5 * sin(sph.x * 0.07 + sph.y * 0.05));
  gl_FragColor = vec4(col * lit, 1.0);
}`

// ---------------------------------------------------------------------------------------------------- small helpers
function glowTex(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = 64
  const g = c.getContext('2d')!
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32)
  grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.18, 'rgba(220,250,255,0.85)'); grd.addColorStop(0.45, 'rgba(120,220,255,0.25)'); grd.addColorStop(1, 'rgba(0,0,0,0)')
  g.fillStyle = grd; g.fillRect(0, 0, 64, 64)
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace
  return t
}
/** the pane's triangle (apex up) scaled by k, as [x, y] */
const tri = (k: number): [number, number][] => [[-PANE.hx * k, -PANE.hy * k], [PANE.hx * k, -PANE.hy * k], [0, PANE.hy * k]]
/** a triangular band between scales k0 and k1 (both about the pane's centre) */
function triBand(k0: number, k1: number): THREE.BufferGeometry {
  const o = tri(k1), i = tri(k0)
  const s = new THREE.Shape(o.map(([x, y]) => new THREE.Vector2(x, y)))
  s.holes.push(new THREE.Path(i.map(([x, y]) => new THREE.Vector2(x, y)).reverse()))
  return new THREE.ShapeGeometry(s)
}
/** the portal frame's cut: a crystal bar's cross-section from its inner edge (u 0) to its outer edge (u 1), z out of
 *  the pane: a wall, a narrow bevel, two broad facets meeting at a raised ridge down the middle, the bevel and the
 *  wall outside, the flat back */
const FRAME_CUT: [number, number][] = [[0, -0.31], [0, 0.08], [0.09, 0.2], [0.5, 0.42], [0.91, 0.2], [1, 0.08], [1, -0.31]]
/** one side of the portal frame (corner e to the next) as triangles, its ends mitred on the corners' bisectors so the
 *  three sides meet flush; caps: its ends closed (an edge flying in on its own) */
function frameSide(e: number, caps: boolean): number[] {
  const f = (e + 1) % 3, n = FRAME_CUT.length
  const at = (u: number, c: number, z: number) => { const [x, y] = tri(K * (IN + u * (OUT - IN)))[c]; return new THREE.Vector3(x, y, z) }
  const A = tri(1)[e], B = tri(1)[f]
  const sn = new THREE.Vector3(B[1] - A[1], A[0] - B[0], 0).normalize()
  if (sn.x * (A[0] + B[0]) + sn.y * (A[1] + B[1]) < 0) sn.negate()
  const pos: number[] = []
  // a triangle wound to face `out`
  const face = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, out: THREE.Vector3) => {
    const flip = b.clone().sub(a).cross(c.clone().sub(a)).dot(out) < 0
    pos.push(...a.toArray(), ...(flip ? c : b).toArray(), ...(flip ? b : c).toArray())
  }
  for (let i = 0; i < n; i++) {
    const [ua, za] = FRAME_CUT[i], [ub, zb] = FRAME_CUT[(i + 1) % n]
    const out = sn.clone().multiplyScalar((ua + ub) / 2 - 0.5).add(new THREE.Vector3(0, 0, (za + zb) / 2 - 0.03))
    const a0 = at(ua, e, za), a1 = at(ua, f, za), b1 = at(ub, f, zb), b0 = at(ub, e, zb)
    face(a0, a1, b1, out); face(a0, b1, b0, out)
  }
  if (caps) for (const [c, o] of [[e, f], [f, e]]) {
    const ring = FRAME_CUT.map(([u, z]) => at(u, c, z))
    const mid = ring.reduce((s, q) => s.add(q), new THREE.Vector3()).multiplyScalar(1 / n)
    const out = at(0.5, c, 0).sub(at(0.5, o, 0))
    for (let i = 0; i < n; i++) face(mid, ring[i], ring[(i + 1) % n], out)
  }
  return pos
}
const geoOf = (pos: number[]): THREE.BufferGeometry => {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.computeVertexNormals()
  return g
}
/** the portal frame's crystal: each facet toned by how it turns to a key light fixed in the frame (from the upper
 *  left, in front) so the ridge's two facets always differ (one lit pink-white to hot pink, the other deep magenta),
 *  a violet fill from the far side, a pale rim where a facet turns away from the eye, a soft light band across it */
const FRAME_VERT = `varying vec3 vN, vNv, vV, vP; void main() { vN = normal; vNv = normalize(normalMatrix * normal); vP = position; vec4 mv = modelViewMatrix * vec4(position, 1.0); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`
const FRAME_FRAG = `varying vec3 vN, vNv, vV, vP;
void main() {
  vec3 n = normalize(vN);
  float key = dot(n, normalize(vec3(-0.55, 0.62, 0.56)));
  float fill = dot(n, normalize(vec3(0.6, -0.35, 0.7)));
  float t = clamp(0.5 + 0.62 * key, 0.0, 1.0);
  vec3 deep = vec3(0.36, 0.03, 0.27), mid = vec3(1.0, 0.2, 0.64), ice = vec3(1.0, 0.86, 0.96);
  vec3 col = mix(deep, mid, smoothstep(0.12, 0.7, t));
  col = mix(col, ice, 0.55 * smoothstep(0.84, 1.0, t));
  col += vec3(0.5, 0.24, 1.0) * max(fill, 0.0) * 0.22;
  col += vec3(1.0, 0.72, 0.95) * pow(1.0 - abs(dot(normalize(vNv), normalize(vV))), 3.0) * 0.3;
  col *= 0.84 + 0.28 * smoothstep(-5.0, 5.0, vP.x * 0.7 + vP.y);
  gl_FragColor = vec4(col, 1.0);
}`
const RIM_FRAG = `uniform float uOn, uTime; varying vec2 vP;
void main() {
  // distance out from the inner triangle's edge, in the band's own scale (the band spans 1.05..1.5 of the pane)
  vec2 p = vP / vec2(${(PANE.hx * K).toFixed(3)}, ${(PANE.hy * K).toFixed(3)});
  float k = max(-p.y, 2.0 * abs(p.x) + p.y);
  float out_ = clamp((k - ${OUT.toFixed(2)}) / ${(RIM_OUT - OUT).toFixed(2)}, 0.0, 1.0);
  float a = pow(1.0 - out_, 2.4) * 0.9 * step(${IN.toFixed(2)}, k);
  float sw = 0.8 + 0.2 * sin(atan(p.y, p.x) * 3.0 - uTime * 1.6 + out_ * 5.0);
  vec3 col = mix(vec3(1.0, 0.42, 0.86), vec3(0.62, 0.38, 1.0), out_) * sw;
  gl_FragColor = vec4(col * a * uOn, 1.0);
}`
// the black hole inside the portal, ray traced per pixel of the opening: each ray from the eye is followed along its
// real bent path round the hole (Schwarzschild light paths, stepped in units of the hole's own radius), so everything
// a real one shows comes out of it by itself: the shadow, the far side's stars and nebula bent into an Einstein ring,
// a thin accretion disk crossing in front of the shadow, the same disk's far side lifted by gravity into a broad arch
// over the shadow and a thin one under it, and the fine photon ring at its edge. The disk: hot gas white-pink at its
// inner edge through hot pink to violet, drawn out along its orbit (faster inside; two staggered layers cross-fade so
// the shear never winds it into fine rings), the side coming toward the eye brighter and whiter (beaming), the other
// dimmer and deeper. uOn opens it (the shadow grows from a point), uDisk lights it, uPull speeds the orbit, uFlash
// flares the disk and the photon ring (the rock swallowed), uFade its alpha.
const BH_VERT = `varying vec3 vW; varying vec2 vL; void main() { vL = position.xy; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`
const BH_FRAG = `uniform vec3 uCenter, uN; uniform float uR, uTime, uOn, uDisk, uPull, uFade, uFlash;
varying vec3 vW; varying vec2 vL;
${VALUE3}
vec3 h33(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
// stars on a cube map; where the hole magnifies the sky so much a star would smear, they fade out instead
float stars(vec3 d, float scale, float dens, float size) {
  vec3 a = abs(d); vec2 uv; float face;
  if (a.x >= a.y && a.x >= a.z) { uv = d.yz / a.x; face = d.x > 0.0 ? 1.0 : 2.0; }
  else if (a.y >= a.z) { uv = d.xz / a.y; face = d.y > 0.0 ? 3.0 : 4.0; }
  else { uv = d.xy / a.z; face = d.z > 0.0 ? 5.0 : 6.0; }
  vec2 g = uv * scale, c = floor(g), f = g - c;
  float pw = max(fwidth(g.x), fwidth(g.y)), px = min(pw, 0.25);
  vec3 hh = h33(vec3(c, face * 17.0 + scale));
  if (hh.x > dens) return 0.0;
  vec2 sp = 0.2 + 0.6 * hh.yz;
  float r = size * (0.45 + 0.55 * hh.y), s = max(r, px * 0.7), dd = length(f - sp);
  return (0.3 + 0.7 * hh.z * hh.z) * (r * r) / (s * s) * exp(-dd * dd / (2.0 * s * s)) * (1.0 - smoothstep(0.1, 0.35, pw));
}
vec3 farSide(vec3 d) {
  vec3 col = vec3(0.012, 0.006, 0.03);
  float n = fbm3(d * 3.2 + vec3(0.0, 0.0, uTime * 0.03));
  col += vec3(0.34, 0.07, 0.36) * smoothstep(0.42, 0.85, n) * 0.5 + vec3(0.1, 0.08, 0.42) * smoothstep(0.5, 0.9, fbm3(d * 5.0 + 3.0)) * 0.4;
  col += vec3(0.88, 0.92, 1.0) * (stars(d, 80.0, 0.18, 0.12) * 1.5 + stars(d, 200.0, 0.3, 0.09));
  return col;
}
// one layer of the disk's gas: orbit phase p, log radius lr
float gasAt(float p, float lr, vec3 o) {
  vec3 q = vec3(cos(p) * 1.8, sin(p) * 1.8, lr * 2.4) + o;
  return fbm3(q + fbm3(q * 0.9 + 3.7) * 0.7) * 0.75 + vnoise(vec3(cos(p) * 5.0, sin(p) * 5.0, lr * 9.0) + o) * 0.25;
}
// the disk where a ray crosses it at P (r Schwarzschild radii out), the ray running along dir away from the eye;
// returns its light, a: how much of what lies behind it it covers
vec3 disk(vec3 P, float r, vec3 dir, vec3 N, out float a) {
  vec3 U = normalize(cross(N, abs(N.z) < 0.9 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0)));
  vec3 V = cross(N, U);
  float phi = atan(dot(P, V), dot(P, U)), lr = log(r);
  float w = (0.8 + 2.4 * uPull) * 5.2 / (r * sqrt(r));
  float per = 6.0, f = fract(uTime / per), fB = fract(uTime / per + 0.5);
  float n = mix(gasAt(phi - w * fB * per, lr, vec3(5.2, -3.1, 1.7)), gasAt(phi - w * f * per, lr, vec3(0.0)), 1.0 - abs(2.0 * f - 1.0));
  // its inner edge: the last stable orbit (3) with the gas still glowing as it falls in, close to the shadow
  float edge = smoothstep(1.75, 2.7, r) * (1.0 - smoothstep(6.5, 9.0, r));
  float tn = clamp((8.5 - r) / 5.5, 0.0, 1.0) * (0.75 + 0.25 * smoothstep(1.8, 3.0, r));
  // beaming: the gas orbits at up to half light speed; light from the side coming toward the eye is boosted and bluer
  vec3 vel = normalize(cross(N, P));
  float beta = min(sqrt(0.5 / max(r - 1.0, 0.3)), 0.6);
  float g = sqrt(1.0 - beta * beta) / (1.0 - beta * dot(vel, -dir)) * sqrt(max(1.0 - 1.0 / r, 0.05));
  float tc = clamp(tn + (g - 1.0) * 0.4, 0.0, 1.0);
  vec3 col = mix(vec3(0.36, 0.18, 0.95), vec3(1.0, 0.22, 0.7), smoothstep(0.05, 0.5, tc));
  col = mix(col, vec3(1.0, 0.88, 0.97), smoothstep(0.58, 1.0, tc));
  float dens = edge * (0.25 + 1.0 * n);
  // thin gas: a grazing ray goes through more of it
  a = clamp(1.0 - exp(-dens * 1.5 / max(abs(dot(dir, N)), 0.07)), 0.0, 0.96);
  return col * (0.5 + 2.4 * tn * tn) * (0.55 + 0.9 * n) * pow(g, 2.2) * (1.0 + 0.9 * uFlash);
}
void main() {
  float Rs = uR * max(uOn, 0.002) / 2.598;
  vec3 rd = normalize(vW - cameraPosition);
  vec3 p = (cameraPosition - uCenter) / Rs, v = rd, N = normalize(uN);
  const float RMAX = 28.0;
  vec3 col = vec3(0.0);
  float Tr = 1.0, bi = 0.0, hits = 0.0;
  // straight in to a sphere round the hole, then step the bent path (a ray that misses the sphere runs straight)
  float b = dot(p, v), c2 = dot(p, p) - RMAX * RMAX, disc = b * b - c2;
  if (c2 <= 0.0 || (disc > 0.0 && b < 0.0)) {
    if (c2 > 0.0) p += v * (-b - sqrt(disc));
    vec3 hv = cross(p, v);
    float h2 = dot(hv, hv);
    bi = sqrt(h2);
    for (int i = 0; i < 240; i++) {
      float r = length(p);
      float dt = clamp(0.05 * r, 0.01, 1.4);
      vec3 vn = v - 1.5 * h2 * p / (r * r * r * r * r) * dt;
      vec3 pn = p + vn * dt;
      float s0 = dot(p, N), s1 = dot(pn, N);
      if (s0 * s1 < 0.0) {
        vec3 P = mix(p, pn, s0 / (s0 - s1));
        float rr = length(P);
        if (rr > 1.7 && rr < 9.5) {
          float a;
          vec3 e = disk(P, rr, normalize(vn), N, a);
          // the images of light that circled the hole more than once (the photon ring) come from the ring below,
          // smooth; stepped, they would sparkle
          a *= uDisk * (hits < 1.5 ? 1.0 : 0.0) * (hits < 0.5 ? 1.0 : smoothstep(0.02, 0.07, abs(bi - 2.6)));
          hits += 1.0;
          col += Tr * a * e;
          Tr *= 1.0 - a;
        }
      }
      p = pn; v = vn;
      float rn = length(p);
      if (rn < 1.0) break;
      if (rn > RMAX && dot(p, v) > 0.0) break;
      if (Tr < 0.02) break;
    }
  }
  // the shadow's edge from the ray's impact parameter (critical: 3 root 3 / 2), smooth across pixels; a ray that missed
  // the sphere (bi 0) is far outside it
  float lit = bi > 0.0 ? smoothstep(2.56, 2.66, bi) : 1.0;
  col += Tr * lit * farSide(normalize(v));
  // the photon ring: light that skimmed the photon sphere just outside the shadow (and the swallow's flash on it)
  float pr = bi > 0.0 ? smoothstep(2.58, 2.64, bi) * (exp(-pow((bi - 2.66) * 9.0, 2.0)) + 0.35 * exp(-pow((bi - 2.72) * 4.5, 2.0))) : 0.0;
  col += vec3(1.0, 0.74, 0.96) * Tr * pr * (0.45 * uDisk + 1.8 * uFlash);
  col = 1.0 - exp(-col * 1.3);
  // the frame's light spilling in round the opening's edges, a little shade just inside them (depth)
  vec2 q = vL / vec2(${(PANE.hx * K).toFixed(3)}, ${(PANE.hy * K).toFixed(3)});
  float k = max(-q.y, 2.0 * abs(q.x) + q.y);
  float e = max(${IN.toFixed(2)} - k, 0.0);
  col *= 0.62 + 0.38 * smoothstep(0.03, 0.22, e);
  col += vec3(1.0, 0.4, 0.85) * exp(-e * 38.0) * 0.55 * uFade + vec3(0.6, 0.35, 1.0) * exp(-e * 9.0) * 0.12 * uFade;
  gl_FragColor = vec4(col, uFade);
}`
// the way out (the title prism's facet, the end of the crossing): a vortex in an equilateral opening (uR its inscribed
// radius). Log-spiral arms winding out of the middle, fine detail, deep toward the centre, a rim of light along the
// edges, and the light of the far side at its heart (uMouth: how strong, uMouthK: how tight)
const VORTEX_FRAG = `uniform float uOn, uTime, uR, uSpin, uMouth, uMouthK; uniform vec2 uC; varying vec2 vP;
void main() {
  vec2 q = (vP - uC) / uR;
  float k = max(-q.y, max(0.866 * q.x + 0.5 * q.y, -0.866 * q.x + 0.5 * q.y));
  float d = length(q), a = atan(q.y, q.x), ld = log(d + 0.02);
  float arms = 0.5 + 0.5 * sin(a * 3.0 - ld * 6.0 + uTime * 2.4 * uSpin); arms *= arms;
  float fine = 0.5 + 0.5 * sin(a * 11.0 - ld * 17.0 + uTime * 4.0 * uSpin);
  float depth = smoothstep(0.06, 0.95, k);
  float rim = smoothstep(0.8, 0.97, k) * (1.0 - smoothstep(0.985, 1.0, k));
  vec3 deep = vec3(0.05, 0.015, 0.12), mid = vec3(0.95, 0.3, 0.8), edge = vec3(0.5, 0.3, 1.0), hot = vec3(1.0, 0.88, 0.98);
  vec3 arm = mix(mid, edge, smoothstep(0.5, 0.95, k));
  vec3 col = mix(deep, arm, arms * depth) * (0.35 + 0.65 * fine) * (0.2 + 0.8 * depth * depth);
  col += vec3(0.45, 0.92, 1.0) * pow(fine, 10.0) * depth * 0.25;
  col += hot * (rim * 0.6 + arms * fine * depth * depth * 0.14);
  col = mix(col, hot * 1.3, clamp(exp(-d * d * uMouthK) * uMouth, 0.0, 1.0));
  gl_FragColor = vec4(col, uOn);
}`
// the crossing: a wormhole as a real funnel (after the drone-defence wormhole): glowing shells of gas along it, bent and
// torn by turbulence, the walls twisting, light streaks running along them, sparks; pink at the mouth, violet deeper,
// the far end closing into a point of light past the way out
const TUBE_VERT = `attribute float aAlong, aAround; varying float vS, vA; varying vec3 vW;
void main() { vS = aAlong; vA = aAround; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`
const TUBE_FRAG = `uniform float uTime, uLen, uR; varying float vS, vA; varying vec3 vW;
${VALUE3}
void main() {
  float a = vA * 6.2831853, sn = vS / uR;
  float tw = a + sn * 1.6 - uTime * 0.9;
  vec3 q = vec3(cos(tw) * 1.6, sin(tw) * 1.6, sn * 1.6 - uTime * 1.1);
  vec3 w = vec3(fbm3(q), fbm3(q + vec3(5.2, 1.3, 2.7)), 0.0);
  float gas = fbm3(q * 1.25 + w * 2.4);
  float wisp = fbm3(vec3(cos(tw * 2.0) * 2.6, sin(tw * 2.0) * 2.6, sn * 4.0 - uTime * 2.0) + w * 1.6);
  float zr = sn * 3.2 - uTime * 1.4 + (gas - 0.5) * 2.2;
  float k = fract(zr) - 0.5;
  float shell = exp(-k * k * 22.0) * smoothstep(0.3, 0.75, wisp);
  float seam = exp(-k * k * 120.0) * smoothstep(0.45, 0.8, wisp);
  float far = smoothstep(uLen * 0.35, uLen * 0.9, vS);
  vec3 pink = mix(vec3(1.0, 0.55, 0.9), vec3(1.0, 0.32, 0.76), gas);
  vec3 cool = mix(vec3(0.3, 0.55, 1.0), vec3(0.5, 0.3, 1.0), smoothstep(0.35, 0.75, gas));
  vec3 ringC = mix(pink, cool, smoothstep(0.5, 4.0, sn));
  ringC = mix(ringC, vec3(1.0, 0.6, 0.95), far * 0.7);
  vec3 col = vec3(0.01, 0.006, 0.03);
  col += mix(vec3(0.06, 0.05, 0.3), vec3(0.24, 0.06, 0.3), far) * gas * gas * 1.6;
  col += ringC * (shell * 0.85 + seam * 1.0);
  col += vec3(0.9, 0.95, 1.0) * seam * wisp * 0.25;
  float lane = vA * 70.0;
  float h = hash12(vec2(floor(lane), 1.7));
  float dd = fract(sn * 0.35 + h * 10.0 + uTime * (0.4 + 0.6 * h));
  float streak = step(0.75, h) * smoothstep(0.0, 0.02, dd) * (1.0 - smoothstep(0.05, 0.3, dd)) * (1.0 - smoothstep(0.05, 0.3, abs(fract(lane) - 0.5)));
  col += mix(vec3(0.45, 0.85, 1.0), vec3(1.0, 0.45, 0.85), smoothstep(0.85, 0.97, h)) * streak * 0.85;
  vec2 cell = vec2(vA * 60.0, sn * 6.0 + uTime * 3.0);
  vec2 id = floor(cell), f = fract(cell);
  vec2 sp = vec2(hash12(id + 3.1), hash12(id + 7.7));
  vec2 e = (f - sp) * vec2(1.0, 0.25);
  col += vec3(0.88, 0.95, 1.0) * step(0.86, hash12(id)) * exp(-dot(e, e) * 500.0) * 1.1;
  col *= 0.35 + 0.65 * exp(-distance(cameraPosition, vW) / (uR * 6.0));
  col = mix(col, vec3(1.0, 0.86, 0.98) * 1.25, smoothstep(37.0, uLen, vS));
  col *= 0.4 + 0.6 * smoothstep(0.0, 3.0, vS);
  gl_FragColor = vec4(col, 1.0);
}`
// the scan read over the rock: a line of light running up and down it, a fine grid, a rim
const SCAN_VERT = `varying vec3 vP, vN, vV; void main() { vP = position; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = -mv.xyz; gl_Position = projectionMatrix * mv; }`
const SCAN_FRAG = `uniform float uOn, uTime; varying vec3 vP, vN, vV;
void main() {
  float s = sin(uTime * 3.1) * 0.42;
  float line = exp(-pow((vP.y - s) * 26.0, 2.0));
  float grid = smoothstep(0.9, 0.97, fract(vP.y * 16.0)) + smoothstep(0.9, 0.97, fract(atan(vP.z, vP.x) * 2.5));
  float fres = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.0);
  vec3 c = vec3(0.36, 0.92, 1.0) * (line * 1.2 + grid * 0.05 * line + fres * 0.12 * (0.3 + line));
  gl_FragColor = vec4(c * uOn, 1.0);
}`
// the changes of world, drawn over the whole screen (uC: where it happens, in the screen's -1..1, uAsp its aspect):
//   0  the black hole's shadow swallowing the view: a dark disc growing from its own edge (uR0) past the corners, its
//      photon ring riding the edge
//   1  the other side opening: the dark parting from the middle in a ring of light
//   2  the light at the end of the tunnel swelling over everything (uK 0..1), or receding into the facet it came from
const TRANS_FRAG = `uniform float uMode, uK, uAsp, uR0; uniform vec2 uC; varying vec2 vS;
void main() {
  vec2 p = (vS - uC) * vec2(uAsp, 1.0);
  float d = length(p);
  float far = length(vec2(uAsp, 1.0)) + length(uC * vec2(uAsp, 1.0)) + 0.2;
  vec3 dark = vec3(0.012, 0.005, 0.03), ringC = vec3(1.0, 0.8, 0.96), light = vec3(1.0, 0.93, 0.98);
  vec3 col; float a;
  if (uMode < 0.5) {
    float R = mix(uR0, far, uK * uK);
    float w = 0.012 + 0.03 * uK;
    float ring = exp(-pow((d - R) / w, 2.0)) * (1.0 - uK * uK);
    float inside = 1.0 - smoothstep(R - w, R, d);
    col = mix(ringC, dark, inside); a = max(inside, ring);
  } else if (uMode < 1.5) {
    float R = far * uK * (2.0 - uK);
    float w = 0.02 + 0.06 * uK;
    float ring = exp(-pow((d - R) / w, 2.0)) * (1.0 - uK);
    float outside = smoothstep(R - w, R + w * 0.5, d);
    col = mix(ringC, dark, outside * (1.0 - ring)); a = max(outside, ring);
  } else {
    col = light; a = clamp(uK * (1.15 - 0.35 * smoothstep(0.0, 1.8, d)) + uK * uK * 0.35, 0.0, 1.0);
  }
  gl_FragColor = vec4(col, a);
}`

/** one edge of the portal's frame: where it seats, where it flies in from (outward and back), its turn on the way */
interface Bar { m: THREE.Mesh; to: THREE.Vector3; from: THREE.Vector3; q0: THREE.Quaternion }

export class IntroSets {
  readonly root = new THREE.Group()
  readonly space = new THREE.Group()
  readonly rift = new THREE.Group()
  readonly city = new THREE.Group()
  readonly rock = new THREE.Group()
  readonly sky: THREE.Mesh
  readonly skyMat: THREE.ShaderMaterial
  /** the way out on the title prism's facet (the story hangs it there) */
  readonly window: THREE.Mesh
  private exitMat: THREE.ShaderMaterial
  readonly occluder: THREE.Mesh
  private occMat: THREE.ShaderMaterial
  // the portal
  readonly portal = new THREE.Group()
  private core: THREE.Mesh
  private coreMat: THREE.ShaderMaterial
  private rimMat: THREE.ShaderMaterial
  private lines: THREE.Mesh[] = []
  private points: THREE.Sprite[] = []
  private bars: Bar[] = []
  private frame!: THREE.Mesh
  /** the portal's light, travelling round its rim (pink to violet) and how strong it is: Pip wears it */
  readonly portalColor = new THREE.Color('#D27BFF')
  portalGlow = 0
  private dust: THREE.Points
  private dustSeed: number[] = []
  // the crossing
  private tubeMat!: THREE.ShaderMaterial
  private scanMat!: THREE.ShaderMaterial
  private scanShell!: THREE.Mesh
  private riftBand: THREE.MeshBasicMaterial
  private riftMat: THREE.ShaderMaterial
  /** the flare on the title prism's facet as the rock and Pip come out (the story hangs it on the facet) */
  readonly exitGlow: THREE.Sprite
  // Crystal World
  private dome: THREE.Mesh
  readonly domeMat: THREE.ShaderMaterial
  private facets: { line: THREE.MeshBasicMaterial; glow: THREE.MeshBasicMaterial }[] = []
  private routeMat: THREE.ShaderMaterial
  private disposables: { dispose(): void }[] = []
  private time = 0

  constructor() {
    const keep = <T extends { dispose(): void }>(x: T): T => { this.disposables.push(x); return x }
    const rnd = mulberry32(1207)
    this.root.add(this.space, this.rift, this.city, this.rock)
    this.space.position.copy(SPACE_AT)
    this.rift.position.copy(RIFT_AT)

    // ---- the sky (rides with the camera) and the way out on the title prism's facet (the portal's swirl, turning outward)
    const skyU = () => ({
      uTime: { value: 0 }, uLens: { value: 0 }, uLensR: { value: 0.1 }, uRift: { value: 0 },
      uPlanet: { value: PLANET_DIR.clone() }, uSun: { value: SUN_DIR.clone() }, uHole: { value: new THREE.Vector3(1, 0, 0) }, uPlanetR: { value: PLANET_R },
    })
    this.skyMat = keep(new THREE.ShaderMaterial({ uniforms: skyU(), vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false }))
    this.sky = new THREE.Mesh(keep(new THREE.SphereGeometry(800, 48, 24)), this.skyMat)
    this.sky.frustumCulled = false
    this.sky.renderOrder = -20
    this.root.add(this.sky)
    // the way out: a vortex on the title prism's front cap, deep toward its middle with a small light at its heart
    // (prism units: its outline is 7.5 round, the cap inset 1.15 by its bevel; the cap's inscribed radius is 4.95 / 2)
    this.exitMat = keep(new THREE.ShaderMaterial({
      uniforms: { uOn: { value: 0 }, uTime: { value: 0 }, uSpin: { value: 1 }, uMouth: { value: 0.95 }, uMouthK: { value: 26 }, uC: { value: new THREE.Vector2(0, 0) }, uR: { value: 4.95 / 2 } },
      vertexShader: 'varying vec2 vP; void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: VORTEX_FRAG, transparent: true, depthWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }))
    const wg = new THREE.BufferGeometry()
    const wv: number[] = []
    for (let i = 0; i < 3; i++) { const a = Math.PI / 2 + (i * 2 * Math.PI) / 3; wv.push(Math.cos(a) * 4.95, Math.sin(a) * 4.95, 4.52) }
    wg.setAttribute('position', new THREE.Float32BufferAttribute(wv, 3))
    this.window = new THREE.Mesh(keep(wg), this.exitMat)
    this.window.visible = false
    this.window.renderOrder = 4
    this.window.frustumCulled = false

    // ---- dust drifting past the lens (the motion carried across the cut)
    {
      const n = 150, p = new Float32Array(n * 3)
      for (let i = 0; i < n; i++) { p[i * 3] = (rnd() - 0.5) * 16; p[i * 3 + 1] = (rnd() - 0.5) * 9; p[i * 3 + 2] = -8 + rnd() * 48 }
      const g = keep(new THREE.BufferGeometry()); g.setAttribute('position', new THREE.BufferAttribute(p, 3))
      const tex = keep(glowTex())
      const m = keep(new THREE.PointsMaterial({ map: tex, color: '#BFD8FF', size: 0.05, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }))
      this.space.add(new THREE.Points(g, m))
    }

    // ---- the rock: a lopsided stone (each vertex pushed by a smooth field, so faces stay joined), a gold seam round it
    {
      const base = new THREE.IcosahedronGeometry(0.5, 2)
      const pa = base.getAttribute('position')
      const v = new THREE.Vector3()
      const field = (x: number, y: number, z: number) => 1 + 0.16 * Math.sin(x * 4.1 + y * 2.3) * Math.cos(z * 3.7 - x) + 0.1 * Math.sin(y * 7.0 + z * 5.0)
      // a point of the unit stone (radius 0.5) pushed out by the field and stretched lopsided
      const shape = (o: THREE.Vector3) => {
        const k = field(o.x, o.y, o.z) * (o.x > 0 ? 1 + 0.35 * (o.x / 0.5) ** 2 : 1)
        return o.set(o.x * k * 1.15, o.y * k * 0.82, o.z * k)
      }
      for (let i = 0; i < pa.count; i++) { shape(v.fromBufferAttribute(pa, i)); pa.setXYZ(i, v.x, v.y, v.z) }
      base.computeVertexNormals()
      const stone = keep(new THREE.MeshStandardMaterial({ color: '#6E6690', roughness: 0.92, metalness: 0.05, flatShading: true }))
      this.rock.add(new THREE.Mesh(keep(base), stone))
      // the scan's read over it: a shell just proud of the surface (shown only while Pip's beam is on it)
      this.scanMat = keep(new THREE.ShaderMaterial({ uniforms: { uOn: { value: 0 }, uTime: { value: 0 } }, vertexShader: SCAN_VERT, fragmentShader: SCAN_FRAG, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }))
      this.scanShell = new THREE.Mesh(base, this.scanMat)
      this.scanShell.scale.setScalar(1.035)
      this.scanShell.renderOrder = 3
      this.scanShell.visible = false
      this.rock.add(this.scanShell)
      // the gold seam: one unbroken vein round a tilted plane, following the shaped surface (half sunk into it)
      const seamN = new THREE.Vector3(0.35, 1, 0.3).normalize()
      const e1 = new THREE.Vector3(1, 0, 0).cross(seamN).normalize(), e2 = seamN.clone().cross(e1)
      const loop: THREE.Vector3[] = []
      for (let i = 0; i < 72; i++) {
        const a = (i / 72) * Math.PI * 2
        const o = e1.clone().multiplyScalar(Math.cos(a) * 0.5).addScaledVector(e2, Math.sin(a) * 0.5)
        loop.push(shape(o).multiplyScalar(1.01))
      }
      const vein = keep(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(loop, true), 144, 0.026, 5, true))
      this.rock.add(new THREE.Mesh(vein, keep(realGold())))
      // about 0.8 m across: a little bigger than Pip, small enough to be mistaken for nothing much
      this.rock.scale.setScalar(0.55)
      this.rock.visible = false
    }

    // ---- the portal (its own frame: +z faces where Pip first sees it, apex up)
    this.portal.position.copy(PORTAL)
    this.space.add(this.portal)
    const glow = keep(glowTex())
    for (let i = 0; i < 3; i++) {
      const sp = new THREE.Sprite(keep(new THREE.SpriteMaterial({ map: glow, color: '#CFF6FF', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })))
      const [x, y] = tri(K * MID)[i]
      sp.position.set(x, y, 0.05)
      sp.scale.setScalar(0)
      this.portal.add(sp)
      this.points.push(sp)
    }
    const lineMat = keep(new THREE.MeshBasicMaterial({ color: '#9FF4FF', transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }))
    const lineGeo = keep(new THREE.BoxGeometry(1, 0.05, 0.05).translate(0.5, 0, 0))
    for (let i = 0; i < 3; i++) {
      const a = tri(K * MID)[i], b = tri(K * MID)[(i + 1) % 3]
      const m = new THREE.Mesh(lineGeo, lineMat)
      m.position.set(a[0], a[1], 0.05)
      m.rotation.z = Math.atan2(b[1] - a[1], b[0] - a[0])
      m.userData.len = Math.hypot(b[0] - a[0], b[1] - a[1])
      m.scale.set(0.0001, 1, 1)
      this.portal.add(m)
      this.lines.push(m)
    }
    // the black hole inside, traced through the opening: its centre a little behind the frame on the opening's
    // inscribed circle, its disk seen nearly edge on from where Pip first sees it (about 8 degrees above it), the frame
    // about three shadow radii out
    const coreShape = new THREE.Shape(tri(K * (IN + 0.03)).map(([x, y]) => new THREE.Vector2(x, y)))
    this.coreMat = keep(new THREE.ShaderMaterial({
      uniforms: { uCenter: { value: new THREE.Vector3() }, uN: { value: new THREE.Vector3(0, 1, 0) }, uR: { value: INC.r / 3.1 }, uTime: { value: 0 }, uOn: { value: 0 }, uDisk: { value: 0 }, uPull: { value: 0 }, uFade: { value: 0 }, uFlash: { value: 0 } },
      vertexShader: BH_VERT, fragmentShader: BH_FRAG, transparent: true, depthWrite: false, fog: false,
    }))
    this.core = new THREE.Mesh(keep(new THREE.ShapeGeometry(coreShape)), this.coreMat)
    this.core.renderOrder = 1
    this.portal.add(this.core)
    // the soft pink halo round the frame (behind it)
    this.rimMat = keep(new THREE.ShaderMaterial({ uniforms: { uOn: { value: 0 }, uTime: { value: 0 } }, vertexShader: 'varying vec2 vP; void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: RIM_FRAG, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }))
    const rimMesh = new THREE.Mesh(keep(triBand(IN + 0.01, RIM_OUT).scale(K, K, 1)), this.rimMat)
    rimMesh.position.z = -0.3
    this.portal.add(rimMesh)
    // the frame: three solid pink crystal edges cut like a gem bar (a ridge down the middle, two facets in different
    // tones, bevels, its edges caught in pale pink light like the title prism), each flying in from out and back,
    // turning square and locking flush against the other two; once locked, one seamless piece
    {
      const mat = keep(new THREE.ShaderMaterial({ vertexShader: FRAME_VERT, fragmentShader: FRAME_FRAG, fog: false }))
      const lineMat = keep(new THREE.LineBasicMaterial({ color: '#FFD9F3', transparent: true, opacity: 0.85, fog: false }))
      const I = tri(K * IN), O = tri(K * OUT)
      for (let e = 0; e < 3; e++) {
        const f = (e + 1) % 3
        const poly = [I[e], I[f], O[f], O[e]]
        const cx = poly.reduce((a, q) => a + q[0], 0) / 4, cy = poly.reduce((a, q) => a + q[1], 0) / 4
        const g = keep(geoOf(frameSide(e, true)).translate(-cx, -cy, 0))
        const m = new THREE.Mesh(g, mat)
        m.add(new THREE.LineSegments(keep(new THREE.EdgesGeometry(g, 14)), lineMat))
        const out = new THREE.Vector2(cx, cy - INC.y).normalize()
        const to = new THREE.Vector3(cx, cy, 0)
        const from = new THREE.Vector3(cx + out.x * 3.4, cy + out.y * 3.4, -2.6)
        const q0 = new THREE.Quaternion().setFromEuler(new THREE.Euler(out.y * 1.1, -out.x * 1.1, (e - 1) * 0.7))
        m.visible = false
        this.portal.add(m)
        this.bars.push({ m, to, from, q0 })
      }
      const fg = keep(geoOf([0, 1, 2].flatMap(e => frameSide(e, false))))
      this.frame = new THREE.Mesh(fg, mat)
      this.frame.add(new THREE.LineSegments(keep(new THREE.EdgesGeometry(fg, 14)), lineMat))
      this.frame.visible = false
      this.portal.add(this.frame)
    }
    // dust drawn into the opening in shallow arcs
    {
      const n = 90, p = new Float32Array(n * 3)
      const g = keep(new THREE.BufferGeometry()); g.setAttribute('position', new THREE.BufferAttribute(p, 3))
      for (let i = 0; i < n; i++) this.dustSeed.push(rnd(), rnd(), rnd())
      const m = keep(new THREE.PointsMaterial({ map: glow, color: '#D9C8FF', size: 0.12, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }))
      this.dust = new THREE.Points(g, m)
      this.dust.frustumCulled = false
      this.portal.add(this.dust)
    }

    // ---- the crossing: a wormhole (a funnel from a wide mouth behind the portal into a long throat, its far end opening
    // into light where the way out waits), short dust trails streaming past inside it
    {
      const R = 6.5, L = 47, throat = 0.56, segs = 180, radial = 72
      const sm = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
      const radius = (s: number) => R * (throat + (1.02 - throat) * (1 - sm(0, R * 2.4, s))) * (1 - 0.97 * sm(39, L, s))
      const pos: number[] = [], along: number[] = [], around: number[] = [], idx: number[] = []
      for (let i = 0; i <= segs; i++) {
        const s = (i / segs) ** 1.2 * L, r = radius(s)
        for (let j = 0; j <= radial; j++) { const a = (j / radial) * Math.PI * 2; pos.push(Math.cos(a) * r, Math.sin(a) * r, s); along.push(s); around.push(j / radial) }
      }
      for (let i = 0; i < segs; i++) for (let j = 0; j < radial; j++) { const a = i * (radial + 1) + j, b = a + radial + 1; idx.push(a, b, a + 1, b, b + 1, a + 1) }
      const tg = keep(new THREE.BufferGeometry())
      tg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
      tg.setAttribute('aAlong', new THREE.Float32BufferAttribute(along, 1))
      tg.setAttribute('aAround', new THREE.Float32BufferAttribute(around, 1))
      tg.setIndex(idx)
      this.tubeMat = keep(new THREE.ShaderMaterial({ uniforms: { uTime: { value: 0 }, uLen: { value: L }, uR: { value: R } }, vertexShader: TUBE_VERT, fragmentShader: TUBE_FRAG, side: THREE.DoubleSide, depthWrite: false, fog: false }))
      const tube = new THREE.Mesh(tg, this.tubeMat)
      tube.position.set(0.3, 0.1, 6)
      tube.rotation.y = Math.PI
      tube.renderOrder = -5
      tube.frustumCulled = false
      this.rift.add(tube)
      const seg: number[] = [], col: number[] = []
      for (let i = 0; i < 70; i++) {
        const a = rnd() * Math.PI * 2, r = 0.7 + rnd() * 2.6, z = -rnd() * 40, L = 0.4 + rnd() * 0.9
        const x = Math.cos(a) * r, y = Math.sin(a) * r * 0.8
        seg.push(x, y, z, x, y, z - L)
        const c = new THREE.Color(i % 3 ? '#9FEFFF' : '#E3A6FF')
        col.push(c.r, c.g, c.b, 0, 0, 0)
      }
      const g = keep(new THREE.BufferGeometry())
      g.setAttribute('position', new THREE.Float32BufferAttribute(seg, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
      this.rift.add(new THREE.LineSegments(g, keep(new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }))))
    }
    // the way out, ahead at the end of the wormhole: the title prism's facet seen from inside, a pink rim round a
    // vortex opening onto the light of the far side
    {
      const eq = (r: number) => [0, 1, 2].map(i => { const a = Math.PI / 2 + (i * 2 * Math.PI) / 3; return new THREE.Vector2(Math.cos(a) * r, Math.sin(a) * r) })
      const R = 3.2
      this.riftBand = keep(new THREE.MeshBasicMaterial({ color: '#FF62D2', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }))
      const rs = new THREE.Shape(eq(R * 1.14))
      rs.holes.push(new THREE.Path(eq(R).reverse()))
      this.riftMat = keep(new THREE.ShaderMaterial({
        uniforms: { uOn: { value: 0 }, uTime: { value: 0 }, uSpin: { value: 1.4 }, uMouth: { value: 1.25 }, uMouthK: { value: 3.2 }, uC: { value: new THREE.Vector2(0, 0) }, uR: { value: R / 2 } },
        vertexShader: 'varying vec2 vP; void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: VORTEX_FRAG, transparent: true, depthWrite: false, fog: false,
      }))
      const g = new THREE.Group()
      g.add(new THREE.Mesh(keep(new THREE.ShapeGeometry(new THREE.Shape(eq(R)))), this.riftMat), new THREE.Mesh(keep(new THREE.ShapeGeometry(rs)), this.riftBand))
      g.position.set(0.3, 0.6, -31)
      this.rift.add(g)
    }
    // the flare on the prism's facet (prism units: the facet spans ~10): light, so it is not depth tested (a
    // camera-facing card in front of a tilted facet would cross into it and be cut off along a hard line)
    this.exitGlow = new THREE.Sprite(keep(new THREE.SpriteMaterial({ map: keep(glowTex()), color: '#FFC8F0', transparent: true, opacity: 0, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, fog: false })))
    this.exitGlow.position.set(0, 0, 5.2)
    this.exitGlow.renderOrder = 6
    this.exitGlow.visible = false

    // ---- Crystal World: the shield
    this.domeMat = keep(new THREE.ShaderMaterial({
      uniforms: { uR: { value: DOME.r.clone() }, uHit: { value: SHIELD_HIT.clone() }, uT: { value: -1 }, uDrain: { value: 0 }, uHole: { value: 0 }, uVis: { value: 0 }, uCol: { value: new THREE.Color('#8CF2FF') }, uCol2: { value: new THREE.Color('#B9A2FF') } },
      vertexShader: DOME_VERT, fragmentShader: DOME_FRAG, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    }))
    this.dome = new THREE.Mesh(keep(new THREE.SphereGeometry(1, 160, 90, 0, Math.PI * 2, 0, 2.3)), this.domeMat)
    this.dome.position.copy(DOME.c)
    this.dome.frustumCulled = false
    this.dome.renderOrder = 5
    this.city.add(this.dome)
    // the eight closed facets on the entrance arch (the frame's face, z -1.6), along its midline from the left foot over
    // the crown to the right foot; each a dark crystal triangle pointing outward, a gold latch across it and a fine
    // edge that catches the light
    {
      const SITE = -2.2, FACE = -1.6 + 0.13
      const spots: [number, number, number][] = [] // x, y (site), outward angle
      const arc = (a: number, sd: number): [number, number, number] => { const x = -11 + 24 * Math.cos(a), y = 16 + 24 * Math.sin(a); return [sd * x, y, sd > 0 ? Math.atan2(y - 16, x + 11) : Math.PI - Math.atan2(y - 16, x + 11)] }
      spots.push([-13, 4, Math.PI], [-13, 11, Math.PI], arc(0.38, -1), arc(0.8, -1), arc(0.8, 1), arc(0.38, 1), [13, 11, 0], [13, 4, 0])
      const body = keep(solidCrystal('#24458C', 0.55))
      const gold = keep(realGold())
      const fg = keep(prismGeometry([0.9, 0, -0.45, 0.78, -0.45, -0.78], 0.26, 0.05))
      const edgeShape = new THREE.Shape([new THREE.Vector2(1.08, 0), new THREE.Vector2(-0.54, 0.935), new THREE.Vector2(-0.54, -0.935)])
      edgeShape.holes.push(new THREE.Path([new THREE.Vector2(0.92, 0), new THREE.Vector2(-0.46, -0.8), new THREE.Vector2(-0.46, 0.8)]))
      const eg = keep(new THREE.ShapeGeometry(edgeShape))
      const gg = keep(new THREE.ShapeGeometry(new THREE.Shape([new THREE.Vector2(0.7, 0), new THREE.Vector2(-0.35, 0.6), new THREE.Vector2(-0.35, -0.6)])))
      const latch = keep(new THREE.BoxGeometry(0.16, 1.2, 0.08))
      for (const [x, y, ang] of spots) {
        const g = new THREE.Group()
        g.position.set(x, y + SITE, FACE)
        g.rotation.z = ang
        const lm = keep(new THREE.MeshBasicMaterial({ color: '#244A7A', fog: true }))
        const gm = keep(new THREE.MeshBasicMaterial({ color: '#62E6FF', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: true }))
        const glowM = new THREE.Mesh(gg, gm); glowM.position.z = 0.14
        const ln = new THREE.Mesh(eg, lm); ln.position.z = 0.135
        const lt = new THREE.Mesh(latch, gold); lt.position.set(-0.05, 0, 0.16)
        g.add(new THREE.Mesh(fg, body), glowM, ln, lt)
        this.city.add(g)
        this.facets.push({ line: lm, glow: gm })
      }
    }
    // the cyan route: chevrons on the floor from the shield's opening to the entrance, lighting in turn
    {
      const pos: number[] = [], ord: number[] = []
      const z0 = 29, z1 = -2.9, y = -2.6 + 0.035, n = 22
      for (let i = 0; i < n; i++) {
        const z = z0 + (z1 - z0) * (i / (n - 1)), o = i / (n - 1)
        for (const sd of [-1, 1]) {
          // one arm of the chevron: from the tip (0, z - 0.45) out to (sd 0.8, z + 0.35), 0.16 wide
          const ax = 0, az = z - 0.45, bx = sd * 0.8, bz = z + 0.35
          const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz), nx = (-dz / L) * 0.08, nz = (dx / L) * 0.08
          const q = [[ax - nx, az - nz], [bx - nx, bz - nz], [bx + nx, bz + nz], [ax + nx, az + nz]]
          for (const k of [0, 1, 2, 0, 2, 3]) { pos.push(q[k][0], y, q[k][1]); ord.push(o) }
        }
      }
      const g = keep(new THREE.BufferGeometry())
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aOrd', new THREE.Float32BufferAttribute(ord, 1))
      this.routeMat = keep(new THREE.ShaderMaterial({
        uniforms: { uProg: { value: 0 }, uTime: { value: 0 } },
        vertexShader: 'attribute float aOrd; varying float vO; void main() { vO = aOrd; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: 'uniform float uProg, uTime; varying float vO; void main() { float on = smoothstep(vO - 0.04, vO, uProg); float head = exp(-pow((uProg - vO) * 18.0, 2.0)); float pulse = 0.75 + 0.25 * sin(uTime * 4.0 - vO * 14.0); gl_FragColor = vec4(vec3(0.38, 0.92, 1.0) * (on * 0.85 * pulse + head * 1.4), 1.0); }',
        transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false,
      }))
      const m = new THREE.Mesh(g, this.routeMat)
      m.renderOrder = 2
      m.frustumCulled = false
      this.city.add(m)
    }
    // the capital, far off over the skyline: one district with the finale's crown spire (a lightweight copy)
    {
      const cb = new CityBuilder(mulberry32(9))
      cb.district({ x: LANDMARK.x, z: LANDMARK.z, R: LANDMARK.R, top: LANDMARK.top, H0: LANDMARK.H0 }, 0.4, HUES[0], 9, true, true)
      const lightMat = keep(new THREE.MeshBasicMaterial({ vertexColors: true, fog: true }))
      const built = cb.build(lightMat)
      this.city.add(...built.meshes)
      this.disposables.push(...built.disposables)
    }

    // ---- the changes of world: one quad over the whole screen (kept with the camera); in the transparent pass and last
    // of all (renderOrder 999), so nothing see-through shows over it
    this.occMat = keep(new THREE.ShaderMaterial({ uniforms: { uMode: { value: 0 }, uK: { value: 0 }, uAsp: { value: 16 / 9 }, uR0: { value: 0 }, uC: { value: new THREE.Vector2() } },
      vertexShader: 'varying vec2 vS; void main() { vS = position.xy; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: TRANS_FRAG, depthTest: false, depthWrite: false, fog: false, transparent: true }))
    // the whole screen, whatever the camera
    this.occluder = new THREE.Mesh(keep(new THREE.PlaneGeometry(2, 2)), this.occMat)
    this.occluder.renderOrder = 999
    this.occluder.frustumCulled = false
    this.occluder.visible = false
  }

  // ------------------------------------------------------------------------------------------------ per frame
  tick(dt: number): void {
    this.time += dt
    this.skyMat.uniforms.uTime.value = this.time
    this.exitMat.uniforms.uTime.value = this.time
    this.riftMat.uniforms.uTime.value = this.time
    this.rimMat.uniforms.uTime.value = this.time
    this.coreMat.uniforms.uTime.value = this.time
    this.tubeMat.uniforms.uTime.value = this.time
    this.scanMat.uniforms.uTime.value = this.time
    this.routeMat.uniforms.uTime.value = this.time
  }
  /** the portal's formation, every part by its own progress (0..1): the three points answering, the lines joining
   *  them, the frame's three edges flying in and locking (shards), the black hole opening, its light; pull: the dust
   *  drawn in and the swirl speeding up */
  setPortal(o: { points: number[]; lines: number[]; shards: number; core: number; light: number; pull: number; t: number }): void {
    this.points.forEach((p, i) => { const k = o.points[i]; p.scale.setScalar(k <= 0 ? 0 : 0.5 + 1.6 * Math.exp(-k * 5) + 0.35 * k * (1 - o.core * 0.8)); (p.material as THREE.SpriteMaterial).opacity = Math.min(1, k * 3) * (1 - smooth01(o.shards * 1.3)) })
    this.lines.forEach((l, i) => { const k = o.lines[i]; l.scale.x = Math.max(1e-4, k * l.userData.len); l.visible = k > 0.001 && o.shards < 0.98 })
    ;(this.lines[0].material as THREE.MeshBasicMaterial).opacity = 0.95 * (1 - smooth01(o.shards * 1.2))
    // each edge: in over 0.55 of the formation, one after another, a decisive ease out with a small settle
    const locked = o.shards >= 0.999
    this.frame.visible = locked
    this.bars.forEach((b, i) => {
      const u = Math.max(0, Math.min(1, (o.shards - i * 0.2) / 0.55))
      b.m.visible = u > 0 && !locked
      if (u <= 0) return
      const c1 = 1.25, c3 = c1 + 1, e = 1 + c3 * (u - 1) ** 3 + c1 * (u - 1) ** 2
      b.m.position.lerpVectors(b.from, b.to, e)
      b.m.quaternion.copy(b.q0).slerp(_qI, Math.min(1, e))
      b.m.scale.setScalar(0.55 + 0.45 * Math.min(1, u * 1.6))
    })
    const cu = this.coreMat.uniforms
    cu.uOn.value = o.core
    cu.uFade.value = smooth01(o.core * 2.2)
    cu.uDisk.value = 0.35 + 0.65 * o.light
    cu.uPull.value = o.pull
    this.portal.updateWorldMatrix(true, false)
    cu.uCenter.value.set(0, INC.y, -0.5).applyMatrix4(this.portal.matrixWorld)
    cu.uN.value.copy(BH_N).transformDirection(this.portal.matrixWorld)
    this.core.visible = o.core > 0.001
    this.rimMat.uniforms.uOn.value = o.light
    // the light breathes round the rim, pink to violet
    const a = o.t * 0.9
    this.portalGlow = o.light * (0.75 + 0.25 * Math.sin(a * 1.3))
    this.portalColor.setHSL(0.86 + 0.04 * Math.sin(a * 0.7), 0.85, 0.66)
    // dust: shallow arcs spiralling into the opening once the pull starts
    const dm = this.dust.material as THREE.PointsMaterial
    dm.opacity = Math.min(1, o.pull * 2) * 0.8
    const pa = this.dust.geometry.getAttribute('position') as THREE.BufferAttribute
    for (let i = 0; i < pa.count; i++) {
      const [r0, a0, z0] = [this.dustSeed[i * 3], this.dustSeed[i * 3 + 1], this.dustSeed[i * 3 + 2]]
      const life = (o.t * (0.18 + 0.2 * r0) + a0) % 1
      const r = (1 - life) * (3 + r0 * 6) + 0.4, ang = a0 * 6.28 + life * 2.4 * (1 + z0)
      pa.setXYZ(i, Math.cos(ang) * r * 1.2, Math.sin(ang) * r * 0.8, (1 - life) * (1 + z0 * 4))
    }
    pa.needsUpdate = true
  }
  /** the way out ahead in the crossing (0..1) */
  setRiftExit(k: number): void { this.riftBand.opacity = 0.9 * k; this.riftMat.uniforms.uOn.value = k }
  /** the way out's swirl on the prism's facet (0..1) */
  setExitPortal(k: number): void { this.exitMat.uniforms.uOn.value = k; this.window.visible = k > 0.002 }
  /** the facet's flare (0..1+) */
  setExitGlow(k: number): void {
    this.exitGlow.visible = k > 0.002
    ;(this.exitGlow.material as THREE.SpriteMaterial).opacity = Math.min(1, k)
    this.exitGlow.scale.setScalar(7 + 9 * Math.min(1.4, k))
  }
  /** Pip's scan reading the rock (0..1) */
  setRockScan(k: number): void { this.scanMat.uniforms.uOn.value = k; this.scanShell.visible = k > 0.01 }

  /** the shield: t since the rock's impact (<0: none), the drain (0..1), the opening's rim, a still view (reduced) */
  setShield(t: number, drain: number, hole: number, vis: number): void {
    const u = this.domeMat.uniforms
    u.uT.value = t; u.uDrain.value = drain; u.uHole.value = hole; u.uVis.value = vis
    this.dome.visible = t >= 0 || drain > 0 || hole > 0 || vis > 0
  }
  /** the route along the floor (0..1) and the facets lit in turn (each 0..1) */
  setRoute(prog: number, facets: number[]): void {
    this.routeMat.uniforms.uProg.value = prog
    const off = new THREE.Color('#244A7A'), on = new THREE.Color('#8BF5FF')
    this.facets.forEach((f, i) => { const k = facets[i] ?? 0; f.line.color.copy(off).lerp(on, k); f.glow.opacity = k * 0.55 })
  }
  /** a change of world over the whole screen (see TRANS_FRAG), or null: none */
  setTransition(mode: 0 | 1 | 2 | null, k = 0, cx = 0, cy = 0, aspect = 16 / 9, r0 = 0): void {
    this.occluder.visible = mode !== null
    if (mode === null) return
    const u = this.occMat.uniforms
    u.uMode.value = mode; u.uK.value = k; u.uAsp.value = aspect; u.uR0.value = r0; u.uC.value.set(cx, cy)
  }
  /** the black hole's heart (world), just in front of the opening, where what falls in is aimed; and its real centre */
  holeAt(out: THREE.Vector3, front = 0.05): THREE.Vector3 { this.portal.updateWorldMatrix(true, false); return out.set(0, INC.y, front).applyMatrix4(this.portal.matrixWorld) }
  /** the black hole's shadow radius (m) */
  get holeR(): number { return this.coreMat.uniforms.uR.value }
  /** a flash round the shadow as something falls in (0..1) */
  setHoleFlash(k: number): void { this.coreMat.uniforms.uFlash.value = k }
  /** the way out at the end of the crossing (world) */
  riftExitAt(out: THREE.Vector3): THREE.Vector3 { this.rift.updateWorldMatrix(true, false); return out.set(0.3, 0.6, -31).applyMatrix4(this.rift.matrixWorld) }
  dispose(): void {
    this.window.removeFromParent()
    this.exitGlow.removeFromParent()
    this.occluder.removeFromParent()
    this.root.removeFromParent()
    for (const d of this.disposables) d.dispose()
  }
}
const smooth01 = (x: number): number => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x))
const _qI = new THREE.Quaternion()
/** the black hole's disk normal (portal frame): mostly up, tipped toward where Pip first sees it, a little rolled */
const BH_N = new THREE.Vector3(-0.1, 1, 0.15).normalize()
