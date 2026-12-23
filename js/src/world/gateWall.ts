// A question gate: a living wall of cut crystal that seals the tunnel from the floor to the roof between two fixed
// jambs and a header, held by two latches at mid height. There is no door: the wall itself is built of crystal tiles
// (instanced: one draw per material), each gate in its own colour and its own tile shape (squares, triangles,
// diamonds or hexagons), and when it is solved the wall comes apart in its own choreography (rows flipping, a
// centre-out scatter, a chevron split, a diagonal cascade, a split into the jambs, an iris, a spiral, falling
// dominoes, a collapse into the prism, columns rising) and its tiles dissolve into light.
// The face is one continuous crystal across the tiles (one wall-local coordinate system, metres from the wall's
// bottom centre, drives the gate's etched pattern, the reading window, the sockets and the inlays): facets with
// their own shade and glint, bright cut edges, the same etch seen deeper inside the crystal (it shifts with the
// view, like refraction), a soft light held in its core, a slow sheen and the odd twinkle, and each tile's chamfer
// lit from above. Behind the question and the drawing it opens a clean, deep reading window: no pattern, no seams,
// no glints, so the words and the shapes never merge with the wall (it dissolves as the words leave). The round answer
// keys are drawn on the wall in HTML; the drawing's triangles are crystal plates inlaid in the wall under the drawn lines.
// Release runs as separate, cancellable phases on the game clock:
//   withdraw (the sockets clear, 160 ms) -> trace (the light runs into both latches, 200 ms) -> unlatch (140 ms)
//   -> move (the tiles leave in the gate's choreography, staggered, in the brief's time; each eases in and out,
//      brightens and shrinks to nothing, so the opening ends clear and never rebounds)
// Clearance is measured from every tile still standing against the drone's swept corridor.
import * as THREE from 'three'
import { BEND_GLSL, bendUniforms } from './bend.ts'
import { axisBox, type Box } from '../game/collide.ts'
import { EYE, PLAYER_R, TUNNEL_HALF_W, TUNNEL_H, WALL_HALF_W, WALL_H } from '../core/route.ts'
import type { Materials } from './materials.ts'
import { COL } from './palette.ts'
import { box, merge } from './tunnel.ts'
import { machineKit } from './obstacles.ts'

/** the wall's face reaches 0.15 m under each jamb */
const FACE_HALF = WALL_HALF_W + 0.15
const SLAB_D = 0.3
const FACE_Z = SLAB_D / 2 + 0.004
const JAMB_Z = 0.42
const LATCH_Y = 2.4
const CLEAR_MARGIN = 0.12

/** each wall's crystal: its body colour and its light (demo, G01-G08, the entrance). No red, pink, amber or mint:
 *  those belong to the feedback */
const HUES: [string, string][] = [
  ['#123A70', '#65E8FF'], // demo: cobalt and cyan
  ['#0C4C72', '#6FF0FF'], // G01 aqua
  ['#2C2478', '#B7AAFF'], // G02 violet
  ['#0F3F96', '#86C2FF'], // G03 sapphire
  ['#0A5662', '#62F4E2'], // G04 teal
  ['#3B1F74', '#D3A4FF'], // G05 purple
  ['#18507E', '#C8F6FF'], // G06 ice
  ['#1D2C90', '#9DAEFF'], // G07 ultramarine
  ['#2A3478', '#EEF0FF'], // G08 prism white
  ['#14325A', '#65E8FF'], // the entrance
]

type Shape = 'rect' | 'tri' | 'hex' | 'diamond'
/** each wall's tiles: shape and size (rect: columns x rows; tri: side; hex: circumradius; diamond: side) */
const TILES: { shape: Shape; a: number; b?: number }[] = [
  { shape: 'rect', a: 6, b: 4 },   // demo: rows flip up and away
  { shape: 'tri', a: 1.0 },        // G01: triangles turn and scatter from the centre
  { shape: 'diamond', a: 0.78 },   // G02: a chevron split, up and out
  { shape: 'rect', a: 10, b: 6 },  // G03: a diagonal cascade
  { shape: 'hex', a: 0.55 },       // G04: the wall splits into both jambs
  { shape: 'tri', a: 1.15 },       // G05: an iris from the centre
  { shape: 'tri', a: 0.9 },        // G06: a spiral
  { shape: 'rect', a: 9, b: 6 },   // G07: dominoes fall back
  { shape: 'hex', a: 0.62 },       // G08: everything gathers into the prism
  { shape: 'rect', a: 10, b: 1 },  // the entrance: columns rise
]
/** the drawing's centre on the wall (wall-local metres) */
const CENTRE = new THREE.Vector2(0, 2.3)

const VERT = /* glsl */ `
attribute vec3 aHome;
attribute float aGlow;
varying vec2 vP;
varying vec2 vLoc;
varying vec3 vWorld;
varying vec3 vN;
varying float vGlow;
#include <fog_pars_vertex>
${BEND_GLSL}
void main() {
  // the face is drawn in wall coordinates from each tile's closed place, so it stays one crystal across the tiles
  float c = cos(aHome.z), s = sin(aHome.z);
  vLoc = position.xy;
  vP = aHome.xy + vec2(c * position.x - s * position.y, s * position.x + c * position.y);
  vec4 w = bendWorld(modelMatrix * instanceMatrix * vec4(position, 1.0));
  vWorld = w.xyz;
  vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
  vGlow = aGlow;
  vec4 mvPosition = viewMatrix * w;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`
const FRAG = /* glsl */ `
uniform float uKind;
uniform float uShape;
uniform vec2 uTs;
uniform vec3 uBase;
uniform vec3 uLine;
uniform vec3 uGlow;
uniform vec3 uRefl;
uniform float uLight;
uniform float uTrace;
uniform float uDone;
uniform float uTime;
uniform float uWin;
uniform vec4 uText;
uniform vec2 uSize;
uniform float uLatchY;
varying vec2 vP;
varying vec2 vLoc;
varying vec3 vWorld;
varying vec3 vN;
varying float vGlow;
#include <fog_pars_fragment>
float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
// distance to the nearest line of a family with unit normal n, spacing h, offset o
float fam(vec2 p, vec2 n, float h, float o) { float f = dot(p, n) / h + o; return (0.5 - abs(fract(f) - 0.5)) * h; }
float line(float d, float w) { float aa = fwidth(d) * 0.9 + 1e-4; return 1.0 - smoothstep(w - aa, w + aa, d); }
// signed distance to an equilateral triangle of circumradius r (point up), negative inside
float sdTri(vec2 p, float r) {
  const float k = 1.7320508;
  p.x = abs(p.x) - r * 0.8660254;
  p.y = p.y + r * 0.5;
  if (p.x + k * p.y > 0.0) p = vec2(p.x - k * p.y, -k * p.x - p.y) / 2.0;
  p.x -= clamp(p.x, -r * 1.7320508, 0.0);
  return -length(p) * sign(p.y);
}
// the gate's own etched pattern: the lines, and a value per cell (for its facets)
float pat(vec2 p, out float cell) {
  vec2 c = vec2(0.0, 2.3);
  float L = 0.0;
  cell = 0.0;
  float k = uKind;
  if (k < 0.5) {
    // demo: a quiet diamond lattice
    L = max(line(fam(p, vec2(0.7071, 0.7071), 0.62, 0.0), 0.012), line(fam(p, vec2(-0.7071, 0.7071), 0.62, 0.0), 0.012));
    cell = h21(floor(vec2(dot(p, vec2(0.7071, 0.7071)), dot(p, vec2(-0.7071, 0.7071))) / 0.62));
  } else if (k < 1.5) {
    // G01: equilateral triangular cells
    float hh = 0.52;
    L = max(line(fam(p, vec2(0.0, 1.0), hh, 0.0), 0.012), max(line(fam(p, vec2(0.8660254, 0.5), hh, 0.0), 0.012), line(fam(p, vec2(-0.8660254, 0.5), hh, 0.0), 0.012)));
    cell = h21(floor(vec2(dot(p, vec2(0.8660254, 0.5)), dot(p, vec2(-0.8660254, 0.5))) / hh) + floor(p.y / hh) * 0.37);
  } else if (k < 2.5) {
    // G02: chevrons mirrored about the centre line
    vec2 q = vec2(abs(p.x), p.y);
    L = max(line(fam(q, normalize(vec2(-0.58, 1.0)), 0.44, 0.0), 0.012), line(abs(p.x) * 1.0, 0.01) * 0.6);
    cell = h21(vec2(floor(dot(q, normalize(vec2(-0.58, 1.0))) / 0.44), 0.0));
  } else if (k < 3.5) {
    // G03: diagonal traces toward the upper latch
    L = max(line(fam(p, vec2(0.7071, -0.7071), 0.36, 0.0), 0.01), line(fam(p, vec2(0.7071, 0.7071), 1.44, 0.0), 0.014) * 0.7);
    cell = h21(vec2(floor(dot(p, vec2(0.7071, -0.7071)) / 0.36), 1.0));
  } else if (k < 4.5) {
    // G04: equal slopes falling from an apex above the wall, with level ticks
    vec2 a = p - vec2(0.0, uSize.y + 0.8);
    float th = atan(a.x, -a.y);
    float r = length(a);
    L = max(line((0.5 - abs(fract(th / 0.11) - 0.5)) * 0.11 * r, 0.012), line(fam(p, vec2(0.0, 1.0), 0.9, 0.0), 0.01) * 0.5);
    cell = h21(vec2(floor(th / 0.11), floor(p.y / 0.9)));
  } else if (k < 5.5) {
    // G05: nested triangle outlines
    float d = sdTri(p - c, 2.9);
    L = line((0.5 - abs(fract(d / 0.34) - 0.5)) * 0.34, 0.012);
    cell = h21(vec2(floor(d / 0.34), 3.0));
  } else if (k < 6.5) {
    // G06: a triangular lattice with its medians (smaller equilateral triangles inside larger ones)
    float hh = 0.9;
    L = max(line(fam(p, vec2(0.0, 1.0), hh, 0.0), 0.013), max(line(fam(p, vec2(0.8660254, 0.5), hh, 0.0), 0.013), line(fam(p, vec2(-0.8660254, 0.5), hh, 0.0), 0.013)));
    L = max(L, 0.55 * max(line(fam(p, vec2(1.0, 0.0), hh * 1.1547, 0.0), 0.008), max(line(fam(p, vec2(0.5, 0.8660254), hh * 1.1547, 0.0), 0.008), line(fam(p, vec2(-0.5, 0.8660254), hh * 1.1547, 0.0), 0.008))));
    cell = h21(floor(vec2(dot(p, vec2(0.8660254, 0.5)), dot(p, vec2(-0.8660254, 0.5))) / hh));
  } else if (k < 7.5) {
    // G07: squares on a grid, each with its diagonal
    float s = 0.6;
    L = max(max(line(fam(p, vec2(1.0, 0.0), s, 0.0), 0.012), line(fam(p, vec2(0.0, 1.0), s, 0.0), 0.012)), line(fam(p, vec2(0.7071, -0.7071), s * 0.7071, 0.0), 0.008) * 0.7);
    cell = h21(floor(p / s));
  } else if (k < 8.5) {
    // G08: eight edge inlays converging on a prism at the centre
    vec2 a = p - c;
    float th = atan(a.y, a.x);
    float r = length(a);
    float ray = (0.5 - abs(fract(th / 0.7853982 + 0.5) - 0.5)) * 0.7853982 * r;
    L = max(line(ray, 0.016) * smoothstep(0.9, 1.4, r), line((0.5 - abs(fract(sdTri(a, 1.1) / 0.3) - 0.5)) * 0.3, 0.011) * (1.0 - smoothstep(0.4, 1.3, sdTri(a, 1.1))));
    cell = h21(vec2(floor(th / 0.7853982 + 0.5), 8.0));
  } else {
    // the entrance (a travel shutter): passive wide chevrons, no sockets, nothing to read
    vec2 q = vec2(abs(p.x), p.y);
    L = line(fam(q, normalize(vec2(0.45, 1.0)), 0.9, 0.0), 0.03) * 0.8;
    cell = 0.5;
  }
  return L;
}
// distance from a point on a tile (its own coordinates) in to the tile's edge
float tileEdge(vec2 q) {
  if (uShape < 0.5) return min(uTs.x * 0.5 - abs(q.x), uTs.y * 0.5 - abs(q.y));
  if (uShape < 1.5) return -sdTri(q, uTs.x);
  vec2 a = abs(q);
  return uTs.x * 0.8660254 - max(a.x, 0.5 * a.x + 0.8660254 * a.y);
}
void main() {
  vec2 p = vP;
  float cell;
  float L = pat(p, cell);
  float inside = step(abs(p.x), uSize.x - 0.2) * step(0.18, p.y) * step(p.y, uSize.y - 0.18);
  float bx = abs(abs(p.x) - (uSize.x - 0.2));
  float by = min(abs(p.y - 0.18), abs(p.y - (uSize.y - 0.18)));
  float border = max(line(bx, 0.016) * step(0.18, p.y) * step(p.y, uSize.y - 0.18), line(by, 0.016) * step(abs(p.x), uSize.x - 0.2));
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 N = normalize(vN);
  float fres = pow(1.0 - max(dot(N, V), 0.0), 3.0);
  // the same etch seen deeper inside the crystal: it shifts with the view, like refraction
  float c2;
  float Ld = pat(p - V.xy / max(V.z, 0.35) * 0.1, c2);
  // facets: each cell tilts a little its own way, with its own shade and glint
  float h2 = fract(cell * 7.13 + 0.31), h3 = fract(cell * 3.71 + 0.57);
  vec3 fn = normalize(N + vec3(cell - 0.5, h2 - 0.5, 0.0) * 0.6);
  float spec = pow(max(dot(reflect(-V, fn), normalize(vec3(0.25, 0.75, 0.6))), 0.0), 24.0);
  float facet = 0.68 + 0.64 * h3;
  float up = smoothstep(0.0, uSize.y, p.y);
  // the body, deeper at the foot, with light held in its core
  vec2 cq = (p - vec2(0.0, 2.7)) / vec2(3.4, 2.6);
  float core = exp(-dot(cq, cq));
  vec3 col = uBase * facet * (0.72 + 0.5 * up) + uLine * (0.045 + 0.04 * h2) + mix(uBase, uLine, 0.5) * core * 0.22;
  col += uLine * Ld * 0.06 * inside;
  col += mix(uLine, vec3(1.0), 0.45) * L * 0.2 * inside;
  // each tile's chamfer: a dark seam and an edge lit from above
  float e = tileEdge(vLoc);
  float seam = 1.0 - smoothstep(0.0, 0.01, e);
  float bev = 1.0 - smoothstep(0.01, 0.05, e);
  vec2 g = vec2(dFdx(e), dFdy(e));
  float lg = dot(-g / (length(g) + 1e-6), vec2(-0.5, 0.866));
  col += mix(uLine, vec3(1.0), 0.5) * bev * max(0.0, 0.1 + 0.22 * lg);
  col *= 1.0 - 0.55 * seam;
  // glints, the odd twinkle and a slow sheen across the wall
  float tw = pow(max(0.0, sin(uTime * 0.8 + cell * 61.0)), 40.0) * step(0.55, h2);
  col += vec3(0.78, 0.93, 1.0) * (spec * 0.3 + tw * 0.4) * inside;
  float sw = exp(-pow((p.x * 0.55 + p.y - mod(uTime * 1.2, 18.0) + 5.0) / 0.5, 2.0));
  col += mix(uLine, vec3(1.0), 0.3) * sw * 0.1 * inside;
  col += uRefl * (0.03 + 0.2 * fres);
  // the reveal: cells light from the centre out to both jambs; solved, the cut edges glow
  float front = uLight * (uSize.x + 0.6) - abs(p.x) - cell * 0.5;
  float lit = smoothstep(0.0, 0.25, front) * step(0.001, uLight);
  col += uGlow * (lit * (0.025 + L * 0.14) + uDone * (L * 0.16 + 0.05));
  // the reading window behind the question and the drawing: clean and deep, nothing of the pattern
  vec2 tc = clamp(p, uText.xy, uText.zw);
  float tz = (1.0 - smoothstep(0.05, 0.55, length(p - tc))) * inside * uWin;
  vec3 win = uBase * (0.46 + 0.14 * up) + uLine * 0.012 + uRefl * 0.03;
  col = mix(col, win, tz);
  col += uLine * border * 0.75;
  // the trace: a bright line runs out to both latches
  float tr = uTrace * (uSize.x - 0.1);
  float trace = step(0.001, uTrace) * exp(-pow((p.y - uLatchY) / 0.035, 2.0)) * step(abs(p.x), tr) * (0.6 + 0.4 * exp(-pow((abs(p.x) - tr) / 0.12, 2.0)));
  col += vec3(0.95, 1.0, 1.0) * trace;
  // a tile on its way out turns to light
  col = mix(col, mix(uLine, vec3(1.0), 0.35) * (0.5 + 0.5 * L), vGlow * 0.6);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`

/** the key: a round button big enough for "27 cm" on its face (metres, before the layout's scale) */
export const KEY_R = 0.25
/** the room a key takes on the wall (its diameter with its margin) */
export const SOCKET_D = 2 * (KEY_R + 0.07)
function disc(r: number): THREE.Shape {
  const s = new THREE.Shape()
  s.absarc(0, 0, r, 0, Math.PI * 2, false)
  return s
}
function slabOf(shape: THREE.Shape, depth: number, bevel = 0): THREE.BufferGeometry {
  const g = new THREE.ExtrudeGeometry(shape, { depth, curveSegments: 12, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2 })
  return g.translate(0, 0, -depth / 2)
}

export type GatePhase = 'closed' | 'withdraw' | 'trace' | 'unlatch' | 'move' | 'open'
/** a key's place on the wall (the key is drawn there in HTML; the 3D key stays hidden as the aim's target) */
export interface Socket { group: THREE.Group; key: THREE.Mesh; dip: number; dipT: number; state: 'idle' | 'wrong' | 'right' | 'out' }

/** a tile: its closed place and turn (wall-local), its normalised delay in the opening, and its row and column */
interface Tile { x: number; y: number; rot: number; d: number; col: number; row: number }

/** the tiles of a wall, covering the face (they may run on under the jambs, the header and the floor, where the
 *  shell hides them); with the tile geometry (its front cap is the face) and the size the face shader needs */
function buildTiles(kind: number): { tiles: Tile[]; geo: THREE.BufferGeometry; mats: number[]; shape: number; ts: [number, number]; r: number } {
  const spec = TILES[kind] ?? TILES[0]
  const tiles: Tile[] = []
  const X = FACE_HALF, Y = WALL_H
  let geo: THREE.BufferGeometry, mats: number[], shape = 0, ts: [number, number] = [1, 1], r = 1
  if (spec.shape === 'rect') {
    const cols = spec.a, rows = spec.b ?? 1, tw = (2 * X) / cols, th = Y / rows
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) tiles.push({ x: -X + tw * (i + 0.5), y: th * (j + 0.5), rot: 0, d: 0, col: i, row: j })
    geo = new THREE.BoxGeometry(tw, th, SLAB_D)
    mats = [0, 0, 0, 0, 1, 2]
    ts = [tw, th]; r = Math.hypot(tw, th) / 2
  } else if (spec.shape === 'diamond') {
    const s = spec.a, dg = s * Math.SQRT2
    for (let j = -1; j * dg / 2 <= Y + dg; j++) for (let i = -Math.ceil(X / dg) - 1; i * dg <= X + dg; i++) {
      const x = i * dg + (j % 2 ? dg / 2 : 0), y = (j * dg) / 2
      if (Math.abs(x) - dg / 2 < X && y + dg / 2 > 0 && y - dg / 2 < Y) tiles.push({ x, y, rot: Math.PI / 4, d: 0, col: i, row: j })
    }
    geo = new THREE.BoxGeometry(s, s, SLAB_D)
    mats = [0, 0, 0, 0, 1, 2]
    ts = [s, s]; r = dg / 2
  } else if (spec.shape === 'tri') {
    const a = spec.a, h = (a * Math.sqrt(3)) / 2, rc = a / Math.sqrt(3)
    for (let j = 0; j * h < Y; j++) for (let i = -Math.ceil((2 * X) / a) - 1; (i * a) / 2 <= X + a; i++) {
      const upT = (i + j) % 2 === 0
      const x = (i * a) / 2, y = j * h + (upT ? h / 3 : (2 * h) / 3)
      if (Math.abs(x) - a / 2 < X) tiles.push({ x, y, rot: upT ? 0 : Math.PI, d: 0, col: i, row: j })
    }
    // a three-sided prism: its axis on z, one corner up; the caps are the face and the back
    geo = new THREE.CylinderGeometry(rc, rc, SLAB_D, 3).rotateX(Math.PI / 2).rotateZ(Math.PI)
    mats = [0, 1, 2]
    shape = 1; ts = [rc, 0]; r = rc
  } else {
    const rc = spec.a, w = Math.sqrt(3) * rc, h = 1.5 * rc
    for (let j = -1; j * h < Y + rc; j++) for (let i = -Math.ceil(X / w) - 1; i * w <= X + w; i++) {
      const x = i * w + (j % 2 ? w / 2 : 0), y = j * h + rc * 0.5
      if (Math.abs(x) - w / 2 < X && y + rc > 0 && y - rc < Y) tiles.push({ x, y, rot: 0, d: 0, col: i, row: j })
    }
    geo = new THREE.CylinderGeometry(rc, rc, SLAB_D, 6).rotateX(Math.PI / 2)
    mats = [0, 1, 2]
    shape = 2; ts = [rc, 0]; r = rc
  }
  // the order in which they leave: each wall its own (normalised to 0..1)
  const rmax = Math.hypot(X, Y)
  for (const t of tiles) {
    const ax = Math.abs(t.x) / X, ty = t.y / Y, rr = Math.hypot(t.x - CENTRE.x, t.y - CENTRE.y) / rmax
    const ang = (Math.atan2(t.y - CENTRE.y, t.x - CENTRE.x) + Math.PI) / (2 * Math.PI)
    t.d = [1 - ty, ax, ax * 0.4 + (1 - ty) * 0.6, (t.x / X + 1) / 2 + (1 - ty), 1 - ax + ty * 0.3, rr, ang * 0.6 + rr * 0.4, (t.x / X + 1) / 2 * 0.75 + (1 - ty) * 0.25, 1 - rr, (t.col % 2) * 0.5 + ax][kind] ?? ax
  }
  const ds = tiles.map(t => t.d), lo = Math.min(...ds), hi = Math.max(...ds)
  for (const t of tiles) t.d = hi > lo ? (t.d - lo) / (hi - lo) : 0
  // the geometry's material groups: the sides (0), the face (1) and the back (2)
  geo.groups.forEach((g, i) => { g.materialIndex = mats[i] ?? 0 })
  return { tiles, geo, mats, shape, ts, r }
}

const easeInOut = (u: number) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2)
const smooth01 = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Vector3()

export class GateWall {
  readonly group = new THREE.Group()
  /** the wall and everything set into it (tiles, sockets, inlays) */
  readonly slab = new THREE.Group()
  /** the crystal tiles (one instanced mesh: sides, face and back) */
  readonly face: THREE.InstancedMesh
  readonly faceMat: THREE.ShaderMaterial
  readonly sockets: Socket[] = []
  private tiles: Tile[]
  private tileR: number
  private glow: THREE.InstancedBufferAttribute
  /** each tile's centre (wall-local) and scale as last posed, for the clearance check */
  private centres: Float32Array
  private scales: Float32Array
  private latches: THREE.Mesh[] = []
  private slabSolid: Box
  phase: GatePhase = 'closed'
  private phaseT = 0
  private dir: 1 | -1
  private sec: number
  /** how far the opening has run (0 closed .. 1 open) */
  private progress = 0
  /** the wall never moves as a whole (the layout reads this: 0) */
  readonly offset = 0
  private time = 0
  private latchIn = 1
  private latchTarget = 1
  private resolve: (() => void) | null = null
  /** sound and light hooks for each phase as it starts */
  onPhase: ((p: GatePhase) => void) | null = null

  readonly s: number
  readonly kind: number
  readonly sockets3: boolean
  constructor(mats: Materials, s: number, kind: number, release: { dir: 'up' | 'down'; sec: number }, sockets3 = true) {
    this.s = s; this.kind = kind; this.sockets3 = sockets3
    this.dir = release.dir === 'up' ? 1 : -1
    this.sec = release.sec
    const kit = machineKit(mats)
    const [baseHex, lineHex] = HUES[kind] ?? HUES[0]
    const base = new THREE.Color(baseHex), light = new THREE.Color(lineHex)
    this.group.position.z = -s
    // ---- the jambs (fixed returns to the shell) and the header, each with a lit edge in the wall's own light
    const jw = TUNNEL_HALF_W - WALL_HALF_W, jx = WALL_HALF_W + jw / 2
    const parts: THREE.BufferGeometry[] = []
    for (const sd of [-1, 1]) parts.push(box(jw, TUNNEL_H, 0.84, sd * jx, TUNNEL_H / 2, JAMB_Z - 0.42, '#142D47'))
    parts.push(box(WALL_HALF_W * 2 + 0.1, 0.34, 0.84, 0, TUNNEL_H - 0.17, JAMB_Z - 0.42, '#142D47'))
    this.group.add(new THREE.Mesh(merge(parts), kit.frame))
    const edgeLight = new THREE.MeshBasicMaterial({ color: light.clone().lerp(new THREE.Color('#FFFFFF'), 0.25) })
    const edges = [box(WALL_HALF_W * 2 - 0.2, 0.03, 0.02, 0, TUNNEL_H - 0.4, JAMB_Z + 0.01, '#FFFFFF')]
    for (const sd of [-1, 1]) edges.push(box(0.035, TUNNEL_H - 0.6, 0.02, sd * (WALL_HALF_W + 0.07), TUNNEL_H / 2 - 0.1, JAMB_Z + 0.01, '#FFFFFF'))
    this.group.add(new THREE.Mesh(merge(edges), edgeLight))
    for (const sd of [-1, 1]) {
      // the latch: a bolt from the jamb into the wall's edge, its tip lit
      const latch = new THREE.Mesh(merge([box(0.46, 0.22, 0.22, 0, 0, 0, '#2A4E78'), box(0.04, 0.2, 0.23, -sd * 0.22, 0, 0, '#65E8FF')]), kit.frame)
      latch.position.set(sd * (WALL_HALF_W + 0.05), LATCH_Y, FACE_Z + 0.12)
      this.group.add(latch)
      this.latches.push(latch)
    }
    // ---- the crystal tiles
    this.group.add(this.slab)
    const built = buildTiles(kind)
    this.tiles = built.tiles
    this.tileR = built.r
    this.faceMat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, fog: true,
      uniforms: {
        ...THREE.UniformsLib.fog, ...bendUniforms(),
        uKind: { value: kind }, uShape: { value: built.shape }, uTs: { value: new THREE.Vector2(...built.ts) },
        uBase: { value: base }, uLine: { value: light }, uGlow: { value: light.clone() }, uRefl: { value: mats.shared.uSkyTop.value },
        uLight: { value: 0 }, uTrace: { value: 0 }, uDone: { value: 0 }, uTime: { value: (kind * 3.7) % 18 }, uWin: { value: 1 },
        uText: { value: new THREE.Vector4(9, 9, 9, 9) }, uSize: { value: new THREE.Vector2(WALL_HALF_W, WALL_H) }, uLatchY: { value: LATCH_Y },
      },
    })
    // the tiles' cut sides catch the light in the wall's colour; their backs are its deep body
    const sideMat = mats.std({ color: light, emissive: light, emissiveIntensity: 0.35, metalness: 0.2, roughness: 0.16, flatShading: true })
    const backMat = mats.std({ color: base, emissive: base, emissiveIntensity: 0.5, metalness: 0.3, roughness: 0.3 })
    const n = this.tiles.length
    const home = new Float32Array(n * 3)
    this.tiles.forEach((t, i) => { home[i * 3] = t.x; home[i * 3 + 1] = t.y; home[i * 3 + 2] = t.rot })
    built.geo.setAttribute('aHome', new THREE.InstancedBufferAttribute(home, 3))
    this.glow = new THREE.InstancedBufferAttribute(new Float32Array(n), 1)
    this.glow.setUsage(THREE.DynamicDrawUsage)
    built.geo.setAttribute('aGlow', this.glow)
    this.face = new THREE.InstancedMesh(built.geo, [sideMat, this.faceMat, backMat], n)
    this.face.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    this.face.frustumCulled = false
    this.centres = new Float32Array(n * 3)
    this.scales = new Float32Array(n)
    this.slab.add(this.face)
    this.inlayMat = mats.std({ color: base.clone().lerp(light, 0.12).multiplyScalar(1.25), metalness: 0.35, roughness: 0.16, emissive: base.clone().multiplyScalar(0.55), emissiveIntensity: 1, flatShading: true })
    // ---- the three key places (laid out later from the screen layout); the keys are drawn there in HTML
    // (js/src/ui/gateOverlay.ts): bright, exact and readable, with no 3D rim round them
    if (sockets3) for (let i = 0; i < 3; i++) {
      const g = new THREE.Group()
      const key = new THREE.Mesh(slabOf(disc(KEY_R), 0.08, 0.016), mats.std({ color: COL.cyan }))
      key.position.z = 0.05
      key.visible = false
      g.add(key)
      g.position.set((i - 1) * 1.65, 0.5, FACE_Z + 0.02)
      this.slab.add(g)
      this.sockets.push({ group: g, key, dip: 0, dipT: 0, state: 'idle' })
    }
    this.slabSolid = axisBox(0, WALL_H / 2, -s, FACE_HALF, WALL_H / 2, SLAB_D / 2)
    this.setClosed()
  }

  // ------------------------------------------------------------------ layout and states
  /** the reading window (wall-local metres) behind the question and the drawing */
  setTextZone(x0: number, y0: number, x1: number, y1: number): void { this.faceMat.uniforms.uText.value.set(x0, y0, x1, y1) }
  /** put the sockets at wall-local x positions, height y (metres), scaled down where the columns are close (portrait) */
  setSockets(xs: number[], y: number, scale = 1): void {
    this.sockets.forEach((k, i) => { k.group.position.set(xs[i] ?? 0, y, FACE_Z + 0.02); k.group.scale.setScalar(scale) })
  }
  showSockets(on: boolean): void {
    this.socketsOn = on
    for (const k of this.sockets) k.group.visible = on
    for (const m of this.inlays) m.visible = on
  }
  private socketsOn = false
  private inlays: THREE.Mesh[] = []
  private inlayMat: THREE.MeshStandardMaterial
  /** the drawing's triangles as crystal plates set into the wall (wall-local metres, from the screen layout): each
   *  plate's face is the triangle itself, 12 mm proud of the wall, with a 30 mm bevel round it */
  setInlays(polys: { x: number; y: number }[][]): void {
    for (const m of this.inlays) { m.geometry.dispose(); m.removeFromParent() }
    this.inlays = polys.filter(p => p.length >= 3).map(p => {
      const sh = new THREE.Shape(p.map(q => new THREE.Vector2(q.x, q.y)))
      const g = new THREE.ExtrudeGeometry(sh, { depth: 0.02, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.03, bevelSegments: 1, curveSegments: 1 })
      const m = new THREE.Mesh(g, this.inlayMat)
      m.position.z = FACE_Z + 0.012 - 0.032
      m.visible = this.socketsOn
      this.slab.add(m)
      return m
    })
  }
  keyWorld(i: number, out: THREE.Vector3): THREE.Vector3 { return out.set(this.sockets[i].group.position.x, this.sockets[i].group.position.y, -this.s + FACE_Z + 0.1) }
  /** a key dips in and back out (pressed) */
  press(i: number): void { const k = this.sockets[i]; if (k) { k.dipT = 0.24 } }
  setKey(i: number, state: Socket['state']): void {
    const k = this.sockets[i]
    if (!k) return
    k.state = state
    k.dip = state === 'wrong' ? -0.07 : state === 'out' ? -0.04 : state === 'right' ? 0.035 : 0
  }
  resetKeys(): void { for (let i = 0; i < this.sockets.length; i++) this.setKey(i, 'idle') }
  /** cells light from the centre out to the jambs (0..1) */
  set light(v: number) { this.faceMat.uniforms.uLight.value = v }
  get light(): number { return this.faceMat.uniforms.uLight.value }
  /** the latches engage as the drone comes to rest (a small, quick movement) */
  lock(): void { this.latchTarget = 1 }

  setClosed(): void {
    this.phase = 'closed'; this.phaseT = 0; this.progress = 0; this.latchIn = 1; this.latchTarget = 1
    this.faceMat.uniforms.uLight.value = 0; this.faceMat.uniforms.uTrace.value = 0; this.faceMat.uniforms.uDone.value = 0
    this.faceMat.uniforms.uWin.value = 1
    this.resetKeys()
    this.showSockets(false)
    this.resolve = null
    this.face.visible = true
    this.pose()
  }
  setOpen(): void {
    this.phase = 'open'; this.phaseT = 0; this.progress = 1; this.latchIn = 0; this.latchTarget = 0
    this.faceMat.uniforms.uTrace.value = 0; this.faceMat.uniforms.uWin.value = 0
    this.showSockets(false)
    this.resolve?.(); this.resolve = null
    this.pose()
  }
  get isOpen(): boolean { return this.phase === 'open' }
  openAmount(): number { return this.progress }
  /** solid while the tiles still stand in the opening (the first 30 % of their way) */
  get solids(): Box[] { return this.phase === 'open' || (this.phase === 'move' && this.progress >= 0.3) ? [] : [this.slabSolid] }

  /** start the release; resolves when every tile has gone */
  release(reduced: boolean): Promise<void> {
    if (this.phase !== 'closed') return Promise.resolve()
    this.reduced = reduced
    this.enter('withdraw')
    return new Promise(res => { this.resolve = res })
  }
  private reduced = false
  /** stop wherever it is (start over, a jump): the next state is set by the caller */
  cancel(): void { this.resolve = null }

  private enter(p: GatePhase): void { this.phase = p; this.phaseT = 0; this.onPhase?.(p) }
  private moveSec(): number { return this.reduced ? Math.min(0.9, this.sec) : this.sec }

  /** advance on the game clock (fixed step) */
  update(h: number): void {
    this.phaseT += h
    this.time += h
    this.faceMat.uniforms.uTime.value = ((this.kind * 3.7) % 18) + this.time
    const t = this.phaseT
    // the reading window dissolves back into the crystal as the words leave (it would ride away on the tiles)
    const win = this.faceMat.uniforms.uWin
    if (this.phase !== 'closed') win.value = Math.max(0, win.value - h / 0.3)
    switch (this.phase) {
      case 'withdraw':
        if (t >= 0.16) { this.showSockets(false); this.enter('trace') }
        break
      case 'trace':
        this.faceMat.uniforms.uTrace.value = Math.min(1, t / 0.2)
        if (t >= 0.2) { this.latchTarget = 0; this.enter('unlatch') }
        break
      case 'unlatch':
        if (t >= 0.14) { this.faceMat.uniforms.uTrace.value = 0; this.enter('move') }
        break
      case 'move': {
        this.progress = Math.min(1, t / this.moveSec())
        if (this.progress >= 1) { this.progress = 1; this.enter('open'); const r = this.resolve; this.resolve = null; r?.() }
        break
      }
      default: break
    }
    // the latches slide (no rebound)
    this.latchIn += Math.sign(this.latchTarget - this.latchIn) * Math.min(Math.abs(this.latchTarget - this.latchIn), h / 0.12)
    for (const k of this.sockets) if (k.dipT > 0) k.dipT = Math.max(0, k.dipT - h)
    if (this.phase === 'move' || this.phase === 'open' || this.posedAt !== this.progress) this.pose()
    else this.poseLatches()
  }
  private posedAt = -1

  private poseLatches(): void {
    this.latches.forEach((l, i) => { const sd = i ? 1 : -1; l.position.x = sd * (WALL_HALF_W + 0.05 + (1 - this.latchIn) * 0.3) })
  }
  /** every tile at the opening's progress, in this wall's choreography */
  private pose(): void {
    this.poseLatches()
    this.posedAt = this.progress
    const x = this.progress
    if (x >= 1) { this.face.visible = false; this.scales.fill(0); return }
    this.face.visible = true
    const mv = this.reduced ? 0 : 1, dir = this.dir, kind = this.kind
    const spec = TILES[kind] ?? TILES[0]
    const th = spec.shape === 'rect' ? WALL_H / (spec.b ?? 1) : 0.8
    const g = this.glow.array as Float32Array
    this.tiles.forEach((t, i) => {
      const u = Math.min(1, Math.max(0, (x - 0.5 * t.d) / 0.5))
      const e = easeInOut(u)
      const sx = t.x < 0 ? -1 : 1
      let dx = 0, dy = 0, dz = 0, rx = 0, ry = 0, rz = 0
      if (u > 0) switch (kind) {
        case 0: rx = -e * Math.PI; dy = dir * e * 1.1; dz = -e * 0.6; break // rows flip, top first
        case 1: ry = sx * e * Math.PI * 0.5; rz = sx * e * 0.8; dx = sx * e * 2.4; dy = dir * e * 0.6; dz = -e * 1.2; break // centre-out scatter
        case 2: dx = sx * e * 1.7; dy = dir * e * 2.0; rz = -sx * e * 1.3; dz = -e * 0.4; break // chevron split
        case 3: rx = dir * e * Math.PI * 0.5; ry = e * 0.6; dy = dir * e * 2.1; dz = -e * 0.8; break // diagonal cascade
        case 4: dx = sx * e * 3.8; ry = sx * e * 0.9; dy = dir * e * 0.3; break // split into both jambs
        case 5: { // an iris from the centre
          const vx = t.x - CENTRE.x, vy = t.y - CENTRE.y, l = Math.hypot(vx, vy) || 1
          dx = (vx / l) * e * 2.6; dy = (vy / l) * e * 2.6; rz = e * Math.PI * 0.8; dz = -e * 0.5; break
        }
        case 6: { // a spiral
          const vx = t.x - CENTRE.x, vy = t.y - CENTRE.y, a = Math.atan2(vy, vx) + dir * e * 1.6, rr = Math.hypot(vx, vy) + e * 2.2
          dx = CENTRE.x + Math.cos(a) * rr - t.x; dy = CENTRE.y + Math.sin(a) * rr - t.y; rz = dir * e * 1.6; dz = -e * 0.6; break
        }
        case 7: { // dominoes fall back, then sink away
          const th2 = -e * Math.PI * 0.48, hh = th / 2
          rx = th2; dy = -hh + hh * Math.cos(th2) + dir * smooth01(0.5, 1, u) * 1.2; dz = hh * Math.sin(th2) - e * 0.3; break
        }
        case 8: { // everything gathers into the prism at the centre
          const vx = t.x - CENTRE.x, vy = t.y - CENTRE.y
          dx = -vx * e * 0.92; dy = -vy * e * 0.92; dz = -e * 0.9; rz = e * 2.2; break
        }
        default: dy = e * (TUNNEL_H + 0.3); break // the entrance: columns rise
      }
      const sc = kind === 8 ? 1 - smooth01(0.25, 1, u) : 1 - smooth01(0.6, 1, u)
      _e.set(rx * mv, ry * mv, t.rot + rz * mv)
      _q.setFromEuler(_e)
      _v.set(t.x + dx * mv, t.y + dy * mv, dz * mv)
      _s.setScalar(Math.max(1e-4, sc))
      _m.compose(_v, _q, _s)
      this.face.setMatrixAt(i, _m)
      this.centres[i * 3] = _v.x; this.centres[i * 3 + 1] = _v.y; this.centres[i * 3 + 2] = _v.z
      this.scales[i] = sc
      g[i] = u > 0 ? smooth01(0, 0.3, u) * (0.55 + 0.45 * smooth01(0.4, 1, u)) : 0
    })
    this.face.instanceMatrix.needsUpdate = true
    this.glow.needsUpdate = true
  }

  /** is every tile still standing, and every latch, clear of the drone's corridor through this gate (with margin)? */
  verifyClear(): boolean {
    const corridor = new THREE.Box3(new THREE.Vector3(-PLAYER_R - CLEAR_MARGIN, EYE - PLAYER_R - CLEAR_MARGIN, -this.s - 2), new THREE.Vector3(PLAYER_R + CLEAR_MARGIN, EYE + PLAYER_R + CLEAR_MARGIN, -this.s + 2))
    if (this.face.visible) for (let i = 0; i < this.tiles.length; i++) {
      const sc = this.scales[i]
      if (sc < 0.02) continue
      _c.set(this.centres[i * 3], this.centres[i * 3 + 1], this.centres[i * 3 + 2] - this.s)
      if (corridor.distanceToPoint(_c) < this.tileR * sc + SLAB_D / 2) return false
    }
    this.group.updateMatrixWorld(true)
    for (const p of this.latches) if (new THREE.Box3().setFromObject(p).intersectsBox(corridor)) return false
    return true
  }
}

/** measured acceleration (35%), cruise, then an active brake to rest (25%): position 0..1 */
export function profileAt(x: number): number {
  const vm = 1 / 0.7
  if (x <= 0) return 0
  if (x >= 1) return 1
  if (x < 0.35) return (vm * x * x) / 0.7
  if (x < 0.75) return vm * (0.175 + (x - 0.35))
  const b = x - 0.75
  return vm * (0.575 + b - (b * b) / 0.5)
}
