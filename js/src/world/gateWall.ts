// A question gate: one continuous slab of cut crystal that seals the tunnel between two fixed jambs, a header and a
// sill (the bulkhead fills the section round it, floor to roof), held by two latches at mid height. Closed, it is a
// single piece: no tiles, no seams and no reading panel. The question, the drawing's lines, labels and areas are engraved in its face (js/src/world/etch.ts,
// mirrored from the accessible layout by js/src/ui/etchPainter.ts), and the three answer keys sit in round recesses
// cut into it: physical keys with their value on the cap (the number big, the unit under it), idle cyan, wrong amber
// and sunk, right mint and standing forward, the others navy.
// Each wall opens with its own mechanism, the joints between its parts invisible until the release lights them:
//   demo and entrance: the slab lifts into the header
//   G01  a three-point lift: lugs and cables at the top, guide rails in the jambs, counterweights falling as it rises
//   G02  a mirror slide: two leaves part at the centre into pockets in the jambs
//   G03  a diagonal release along the triangle's long side: the two halves shear apart along the cut
//   G04  a balanced split: the upper and lower halves part to the header and the sill, wheels turning in the jambs
//   G05  three vertical leaves rise one after another, 140 ms apart
//   G06  a top hinge: the slab swings up and away, 90 degrees
//   G07  twin leaves swing away on vertical hinges in the jambs
//   G08  a diamond vault: eight lock pins in four pairs withdraw, four triangles move out from the centre
// Release runs as separate, cancellable phases on the game clock:
//   withdraw (the keys sink back into their recesses, 160 ms) -> trace (the engraving drains out to both latches
//   behind a bright front, 250 ms) -> unlatch (the joints light, the latches and pins withdraw, 180 ms) -> move (the
//   parts travel in the brief's time: a measured start, a cruise and an active brake to rest, never a rebound)
// Clearance is measured from every part's box against the drone's swept corridor.
import * as THREE from 'three'
import { wallFacets } from './facets.ts'
import { BEND_GLSL, bendUniforms } from './bend.ts'
import { axisBox, type Box } from '../game/collide.ts'
import { EYE, PLAYER_R, TUNNEL_HALF_W, TUNNEL_H, WALL_HALF_W, WALL_H, FLOOR_Y, ROOF_Y } from '../core/route.ts'
import type { Materials } from './materials.ts'
import { box, merge } from './tunnel.ts'
import { machineKit } from './obstacles.ts'
import { Etch, ETCH_GLSL, makeCanvas } from './etch.ts'
import { capArt, CAP_PX } from './crystal.ts'

/** the wall's face reaches 0.15 m under each jamb */
const FACE_HALF = WALL_HALF_W + 0.15
const SLAB_D = 0.3
/** just in front of the face (the keys and the aim plane) */
export const FACE_Z = SLAB_D / 2 + 0.004
const JAMB_Z = 0.42
const LATCH_Y = 2.4
const CLEAR_MARGIN = 0.12
/** the face's centre height */
const CY = 2.5
const X = FACE_HALF, Y = WALL_H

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
  ['#173E6C', '#DDF7FF'], // a bonus wall: pearl light on deep blue (it lifts away whole)
]

type V2 = [number, number]
/** one moving part: its outline (wall-local metres), the point it turns about, when it starts (s) and its pose at
 *  eased progress e: offset x, y, z and turn x, y, z (radians) about the pivot */
interface LeafDef { poly: V2[]; pivot?: [number, number, number]; delay?: number; pose: (e: number) => number[] }

const RECT: V2[] = [[-X, 0], [X, 0], [X, Y], [-X, Y]]
const LIFT = Y + 0.45
const lift = (): LeafDef => ({ poly: RECT, pose: e => [0, e * LIFT, 0, 0, 0, 0] })

/** each mechanism's parts and the joints between them (lit at the release) */
function mechanism(kind: number): { leaves: LeafDef[]; seams: [V2, V2][] } {
  switch (kind) {
    case 2: { // mirror slide into the jambs' pockets
      const d = X + 0.12
      return {
        leaves: [
          { poly: [[-X, 0], [0, 0], [0, Y], [-X, Y]], pose: e => [-e * d, 0, 0, 0, 0, 0] },
          { poly: [[0, 0], [X, 0], [X, Y], [0, Y]], pose: e => [e * d, 0, 0, 0, 0, 0] },
        ],
        seams: [[[0, 0], [0, Y]]],
      }
    }
    case 3: { // the diagonal release, along the drawing's long side (it falls to the right at about 31 degrees)
      const a = Math.atan2(-206, 344), ux = Math.cos(a), uy = Math.sin(a), nx = -uy, ny = ux
      const yl = CY - X * (uy / ux), yr = CY + X * (uy / ux)
      const D = 5.4, gap = (e: number) => Math.min(1, e * 6) * 0.05
      return {
        leaves: [
          { poly: [[-X, yl], [X, yr], [X, Y], [-X, Y]], pose: e => [-ux * D * e + nx * gap(e), -uy * D * e + ny * gap(e), 0, 0, 0, 0] },
          { poly: [[-X, 0], [X, 0], [X, yr], [-X, yl]], pose: e => [ux * D * e - nx * gap(e), uy * D * e - ny * gap(e), 0, 0, 0, 0] },
        ],
        seams: [[[-X, yl], [X, yr]]],
      }
    }
    case 4: // balanced: the halves part to the header and the sill
      return {
        leaves: [
          { poly: [[-X, CY], [X, CY], [X, Y], [-X, Y]], pose: e => [0, e * (Y - CY + 0.45), 0, 0, 0, 0] },
          { poly: [[-X, 0], [X, 0], [X, CY], [-X, CY]], pose: e => [0, -e * (CY + 0.25), 0, 0, 0, 0] },
        ],
        seams: [[[-X, CY], [X, CY]]],
      }
    case 5: { // three vertical leaves, 140 ms apart
      const c = X / 3
      return {
        leaves: [[-X, -c], [-c, c], [c, X]].map(([a, b], i) => ({ poly: [[a, 0], [b, 0], [b, Y], [a, Y]] as V2[], delay: i * 0.14, pose: (e: number) => [0, e * LIFT, 0, 0, 0, 0] })),
        seams: [[[-c, 0], [-c, Y]], [[c, 0], [c, Y]]],
      }
    }
    case 6: // the top hinge: up and away
      return { leaves: [{ poly: RECT, pivot: [0, Y, -SLAB_D / 2], pose: e => [0, 0, 0, (e * Math.PI) / 2, 0, 0] }], seams: [] }
    case 7: // twin leaves swing away on hinges in the jambs
      return {
        leaves: [
          { poly: [[-X, 0], [0, 0], [0, Y], [-X, Y]], pivot: [-X, 0, -SLAB_D / 2], pose: e => [0, 0, 0, 0, (e * Math.PI) / 2, 0] },
          { poly: [[0, 0], [X, 0], [X, Y], [0, Y]], pivot: [X, 0, -SLAB_D / 2], pose: e => [0, 0, 0, 0, (-e * Math.PI) / 2, 0] },
        ],
        seams: [[[0, 0], [0, Y]]],
      }
    case 8: { // the diamond vault: four triangles from the centre outward (top and bottom first)
      const C: V2 = [0, CY]
      return {
        leaves: [
          { poly: [[-X, Y], C, [X, Y]], pose: e => [0, e * (Y - CY + 0.5), 0, 0, 0, 0] },
          { poly: [[-X, 0], [X, 0], C], pose: e => [0, -e * (CY + 0.3), 0, 0, 0, 0] },
          { poly: [[-X, 0], C, [-X, Y]], delay: 0.1, pose: e => [-e * (X + 0.4), 0, 0, 0, 0, 0] },
          { poly: [[X, 0], [X, Y], C], delay: 0.1, pose: e => [e * (X + 0.4), 0, 0, 0, 0, 0] },
        ],
        seams: [[C, [-X, 0]], [C, [X, 0]], [C, [-X, Y]], [C, [X, Y]]],
      }
    }
    default: return { leaves: [lift()], seams: [] } // demo, G01 and the entrance lift
  }
}

const MAX_SEAMS = 4
const VERT = /* glsl */ `
varying vec2 vP;
varying vec3 vWorld;
varying vec3 vN;
varying float vFront;
#include <fog_pars_vertex>
${BEND_GLSL}
void main() {
  // every part is built in the closed wall's coordinates, so the face stays one crystal across them
  vP = position.xy;
  vFront = step(0.0, normal.z);
  vec4 w = bendWorld(modelMatrix * vec4(position, 1.0));
  vWorld = w.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  vec4 mvPosition = viewMatrix * w;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`
const FRAG = /* glsl */ `
uniform vec3 uBase;
uniform vec3 uLine;
uniform vec3 uRefl;
uniform float uLight;
uniform float uTrace;
uniform float uDone;
uniform float uTime;
uniform float uJoint;
uniform vec4 uSeam[${MAX_SEAMS}];
uniform vec4 uKey[3];
uniform float uKeyR;
uniform vec2 uSize;
uniform float uLatchY;
uniform sampler2D uCrystal;
uniform float uCrystalOn;
uniform vec2 uHole[3];
uniform float uHoleOn;
varying vec2 vP;
varying vec3 vWorld;
varying vec3 vN;
varying float vFront;
#include <fog_pars_fragment>
${ETCH_GLSL}
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float segD(vec2 p, vec2 a, vec2 b) { vec2 ab = b - a; float t = clamp(dot(p - a, ab) / max(dot(ab, ab), 1e-6), 0.0, 1.0); return length(p - a - ab * t); }
/** signed distance into the breach's triangle (counter-clockwise corners): > 0 inside */
float holeD(vec2 p) {
  float d = 1e3;
  for (int i = 0; i < 3; i++) {
    vec2 a = uHole[i], b = uHole[i == 2 ? 0 : i + 1];
    vec2 e = normalize(b - a);
    d = min(d, dot(p - a, vec2(-e.y, e.x)));
  }
  return d;
}
void main() {
  vec2 p = vP;
  // the breach: the triangle is gone, right through the slab
  float hd = uHoleOn > 0.0 ? holeD(p) : -1e3;
  if (hd > 0.0) discard;
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 N = normalize(vN);
  float ndv = max(dot(N, V), 0.0);
  float fres = pow(1.0 - ndv, 3.0);
  float up = smoothstep(-0.3, uSize.y, p.y);
  vec3 col;
  if (vFront < 0.5) {
    // the back: the deep body, catching only the sky
    col = uBase * (0.42 + 0.3 * up) + uRefl * (0.04 + 0.25 * fres);
  } else {
    // the body: the generated crystal seen at two depths (the deeper layer shifts with the view, as refraction would),
    // tinted in the wall's own colour: its shadows in the body colour, its light in the wall's light, its sparkles white
    vec2 cq = (p - vec2(0.0, 2.7)) / vec2(4.0, 3.1);
    float core = exp(-dot(cq, cq));
    vec2 par = V.xy / max(V.z, 0.35);
    vec2 cuv = vec2(p.x / (2.0 * uSize.x) + 0.5, p.y / uSize.y);
    float lumS = texture2D(uCrystal, cuv).r;
    float lumD = texture2D(uCrystal, cuv * 0.92 + 0.04 - par * 0.035).r;
    float lum = mix(0.36 + 0.18 * up + 0.12 * core, lumD * 0.62 + lumS * 0.38, uCrystalOn);
    // calmer behind the words and the drawing (the middle of the face), full depth toward the edges
    float calm = smoothstep(0.0, 1.0, core) * uCrystalOn;
    lum = mix(lum, 0.33 + 0.34 * lum, calm * 0.55);
    col = uBase * (0.12 + 1.35 * smoothstep(0.02, 0.62, lum)) + uLine * pow(lum, 2.4) * 0.6 + vec3(1.0) * pow(max(lumS - 0.72, 0.0) / 0.28, 3.0) * 0.32 * (1.0 - calm * 0.7) * uCrystalOn;
    col *= 0.88 + 0.12 * up;
    // the polish: a reflected light strip across the face that slides as the view moves, the sky at grazing angles,
    // a key-light highlight and a slow sheen
    vec3 R = reflect(-V, N);
    col += vec3(0.75, 0.92, 1.0) * (exp(-pow((R.y - 0.3) / 0.06, 2.0)) * 0.07 + smoothstep(0.35, 0.9, R.y) * 0.05);
    col += uRefl * (0.02 + 0.28 * fres);
    col += vec3(0.85, 0.95, 1.0) * pow(max(dot(R, normalize(vec3(-0.35, 0.8, 0.5))), 0.0), 40.0) * 0.14;
    float sw = exp(-pow((p.x * 0.5 + p.y - mod(uTime * 1.1, 20.0) + 6.0) / 0.7, 2.0));
    col += mix(uLine, vec3(1.0), 0.3) * sw * 0.04;
    // the edges where the face meets the jambs, the header and the sill: shadowed toward them, then a fine lit bevel
    float edge = min(uSize.x - abs(p.x), min(p.y, uSize.y - p.y));
    col *= 0.78 + 0.22 * smoothstep(0.0, 1.1, edge);
    col += mix(uLine, vec3(1.0), 0.45) * (1.0 - smoothstep(0.0, 0.045, edge)) * 0.3;
    // revealed and solved: the whole crystal brightens a little in its own light
    col += uLine * (uLight * 0.025 + uDone * 0.05);
    // the drain's front sweeping out to the jambs
    if (uDrain > 0.0 && uDrain < 1.0) col += mix(uLine, vec3(1.0), 0.5) * exp(-pow((abs(p.x) - uDrain * (uSize.x + 0.5) - 0.12) / 0.1, 2.0)) * 0.22;
    // the engraving: words and lines cut into the face, the drawing's areas frosted
    etchAll(p, uSize.x, uLine, col);
    // the key recesses: a dark gap round each key, its upper wall in shade, its lower lip catching the light
    for (int i = 0; i < 3; i++) {
      vec4 k = uKey[i];
      if (k.w <= 0.0) continue;
      vec2 q = p - k.xy;
      float d = length(q), r0 = uKeyR * k.z, r1 = (uKeyR + 0.05) * k.z;
      float ring = smoothstep(r0 - 0.006, r0, d) * (1.0 - smoothstep(r1 - 0.006, r1, d));
      float hole = 1.0 - smoothstep(r0 - 0.006, r0, d);
      float lit = clamp(-q.y / max(d, 1e-4), 0.0, 1.0);
      vec3 gap = uBase * 0.16 + uLine * 0.05 * lit;
      col = mix(col, gap, (ring + hole * 0.9) * k.w);
      float lip = exp(-pow((d - r1) / 0.008, 2.0)) * (0.35 + 0.65 * lit);
      col += mix(uLine, vec3(1.0), 0.5) * lip * 0.3 * k.w;
    }
    // the trace: a bright line runs out to both latches
    float tr = uTrace * (uSize.x - 0.1);
    float trace = step(0.001, uTrace) * exp(-pow((p.y - uLatchY) / 0.03, 2.0)) * step(abs(p.x), tr) * (0.55 + 0.45 * exp(-pow((abs(p.x) - tr) / 0.12, 2.0)));
    col += vec3(0.95, 1.0, 1.0) * trace;
  }
  // the joints, lit only for the release
  if (uJoint > 0.0) {
    float j = 1e3;
    for (int i = 0; i < ${MAX_SEAMS}; i++) { vec4 s = uSeam[i]; if (s.x > 90.0) continue; j = min(j, segD(p, s.xy, s.zw)); }
    float aa = fwidth(j) + 1e-4;
    col += mix(uLine, vec3(1.0), 0.6) * uJoint * ((1.0 - smoothstep(0.006, 0.006 + aa, j)) * 0.9 + exp(-j / 0.05) * 0.35);
  }
  // the breach's rim: hologram light round the cut, a fine bright edge and a soft scrolling band behind it
  if (uHoleOn > 0.0) {
    float rim = exp(hd / 0.018) * 0.9 + exp(hd / 0.18) * 0.3 * (0.88 + 0.12 * sin(hd * 30.0 - uTime * 4.0));
    col += mix(uLine, vec3(1.0), 0.45) * rim * uHoleOn;
  }
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`

/** the key: a big round cap with room round "27 cm" (metres, before the layout's scale) */
export const KEY_R = 0.32
/** the room a key takes on the wall (its recess with its margin) */
export const SOCKET_D = 2 * (KEY_R + 0.07)

export type GatePhase = 'closed' | 'withdraw' | 'trace' | 'unlatch' | 'move' | 'open'
export type KeyState = 'idle' | 'wrong' | 'right' | 'out'
/** a key in its recess: its body and cap, how far it stands out (now and wanted), its press and its words */
interface Key { group: THREE.Group; body: THREE.Mesh; cap: THREE.Mesh; canvas: HTMLCanvasElement; tex: THREE.CanvasTexture; z: number; dipT: number; state: KeyState; num: string; unit: string; fs: number; family: string; sc: number; hover: number; hoverT: number }
/** the keys' colours by state (the same as css/gate.css) */
const KEY_LOOK: Record<KeyState, { top: string; bottom: string; edge: string; word: string; unit: string; body: string }> = {
  idle: { top: '#84EDFF', bottom: '#1CAFE2', edge: '#CFF8FF', word: '#04182E', unit: 'rgba(4,24,46,.74)', body: '#1CAFE2' },
  wrong: { top: '#FFDA94', bottom: '#F4A73B', edge: '#FFEFD0', word: '#3A2300', unit: 'rgba(58,35,0,.74)', body: '#E0952C' },
  right: { top: '#A8FFDC', bottom: '#2CD498', edge: '#E0FFF1', word: '#03301E', unit: 'rgba(3,48,30,.74)', body: '#25BE88' },
  out: { top: '#4A6E9E', bottom: '#2A4A76', edge: 'rgba(160,210,255,.38)', word: '#EAF4FF', unit: 'rgba(234,244,255,.72)', body: '#1B3A60' },
}
/** how far a key's cap stands proud of the face (m; just enough to stand on it, so the keys face straight out and
 *  never show a side) and its size in each state: wrong sinks flush and shrinks, right grows */
const KEY_Z: Record<KeyState, number> = { idle: 0.012, wrong: 0.001, right: 0.02, out: 0.006 }
const KEY_SCALE: Record<KeyState, number> = { idle: 1, wrong: 0.92, right: 1.08, out: 0.96 }
const KEY_HIDDEN_Z = -0.08
/** a ball's hit on a key: how long it is driven in, springs back and flashes (s) */
const KEY_HIT = 0.5

/** one wall's moving part: the pivot it turns about and its mesh (built in the closed wall's coordinates) */
interface Leaf { def: LeafDef; pivot: THREE.Group; mesh: THREE.Mesh; home: THREE.Vector3 }

/** the engraving every wall shares (only one gate is up at a time) */
let shared: Etch | null = null
export function gateEtch(): Etch { return (shared ??= new Etch()) }

const _b = new THREE.Box3()

export class GateWall {
  readonly group = new THREE.Group()
  /** the closed slab and the parts it opens into */
  readonly slab = new THREE.Group()
  readonly faceMat: THREE.ShaderMaterial
  private whole: THREE.Mesh
  private leaves: Leaf[] = []
  private keys: Key[] = []
  private latches: THREE.Mesh[] = []
  private pins: THREE.Mesh[] = []
  /** parts that follow the opening (counterweights, wheels): posed from the progress */
  private followers: ((e: number) => void)[] = []
  private slabSolid: Box
  private corridor: THREE.Box3
  phase: GatePhase = 'closed'
  private phaseT = 0
  private sec: number
  /** how far the opening has run (0 closed .. 1 open) */
  private progress = 0
  /** the wall never moves as a whole (the layout reads this: 0) */
  readonly offset = 0
  private time = 0
  private latchIn = 1
  private latchTarget = 1
  private keysOn = false
  private resolve: (() => void) | null = null
  private reduced = false
  private maxDelay = 0
  /** sound and light hooks for each phase as it starts */
  onPhase: ((p: GatePhase) => void) | null = null

  s: number
  /** the breach: a triangular opening where the drawing burst (wall metres), and where the drone threads it; spin:
   *  the drone swoops over to it and barrel-rolls through (+1 or -1, the roll's way round), or 0: a plain glide */
  hole: { tri: [number, number][]; x: number; y: number; spin: number; swoop: boolean } | null = null
  private drainT = -1
  readonly kind: number
  readonly sockets3: boolean
  constructor(mats: Materials, s: number, kind: number, release: { dir: 'up' | 'down'; sec: number }, sockets3 = true) {
    this.s = s; this.kind = kind; this.sockets3 = sockets3
    this.sec = release.sec
    const kit = machineKit(mats)
    const [baseHex, lineHex] = HUES[kind] ?? HUES[0]
    const base = new THREE.Color(baseHex), light = new THREE.Color(lineHex)
    this.group.position.z = -s
    // ---- the bulkhead round the wall: the jambs (returns to the shell), the header over it and the sill under it
    // (the drone floats on the tunnel's centre line, so the shell's floor lies well below the wall), the opening's
    // edge lit in the wall's own light, and lines of that light across the bulkhead's face (it fills the big tunnel)
    const jw = TUNNEL_HALF_W - WALL_HALF_W, jx = WALL_HALF_W + jw / 2, hb = WALL_H - 0.12, sb = 0.12
    const parts: THREE.BufferGeometry[] = []
    for (const sd of [-1, 1]) parts.push(box(jw, TUNNEL_H, 0.84, sd * jx, (FLOOR_Y + ROOF_Y) / 2, JAMB_Z - 0.42, '#142D47'))
    parts.push(box(WALL_HALF_W * 2 + 0.1, ROOF_Y - hb, 0.84, 0, (ROOF_Y + hb) / 2, JAMB_Z - 0.42, '#142D47'))
    parts.push(box(WALL_HALF_W * 2 + 0.1, sb - FLOOR_Y, 0.84, 0, (sb + FLOOR_Y) / 2, JAMB_Z - 0.42, '#142D47'))
    this.group.add(new THREE.Mesh(merge(parts), kit.frame))
    const edgeLight = new THREE.MeshBasicMaterial({ color: light.clone().lerp(new THREE.Color('#FFFFFF'), 0.25) })
    // the opening's lit edge: one closed frame (the top and bottom strips run out to the sides' outer edges and the
    // sides run the full height between them, so every corner meets)
    const ex = WALL_HALF_W + 0.07, eyT = hb - 0.04, eyB = sb + 0.04, ew = 0.035, et = 0.03
    const edges = [box(ex * 2 + ew, et, 0.02, 0, eyT, JAMB_Z + 0.01, '#FFFFFF'), box(ex * 2 + ew, et, 0.02, 0, eyB, JAMB_Z + 0.01, '#FFFFFF')]
    for (const sd of [-1, 1]) edges.push(box(ew, eyT - eyB + et, 0.02, sd * ex, (eyT + eyB) / 2, JAMB_Z + 0.01, '#FFFFFF'))
    if (jw > 1) {
      // the bulkhead's face: a frame of light a step outside the opening, and a band across the sill
      const fx = WALL_HALF_W + 0.55, fy = Math.min(hb + 0.5, ROOF_Y - 0.25), fb = sb - 0.5
      for (const sd of [-1, 1]) edges.push(box(0.03, fy - fb + 0.03, 0.02, sd * fx, (fy + fb) / 2, JAMB_Z + 0.01, '#FFFFFF'))
      edges.push(box(fx * 2 + 0.03, 0.03, 0.02, 0, fy, JAMB_Z + 0.01, '#FFFFFF'), box(fx * 2 + 0.03, 0.03, 0.02, 0, fb, JAMB_Z + 0.01, '#FFFFFF'))
      edges.push(box(TUNNEL_HALF_W * 2 - 1.6, 0.03, 0.02, 0, (fb + FLOOR_Y) / 2, JAMB_Z + 0.01, '#FFFFFF'))
    }
    this.group.add(new THREE.Mesh(merge(edges), edgeLight))
    for (const sd of [-1, 1]) {
      // the latch: a bolt from the jamb into the wall's edge, its tip lit
      const latch = new THREE.Mesh(merge([box(0.46, 0.22, 0.22, 0, 0, 0, '#2A4E78'), box(0.04, 0.2, 0.23, -sd * 0.22, 0, 0, '#65E8FF')]), kit.frame)
      latch.position.set(sd * (WALL_HALF_W + 0.05), LATCH_Y, FACE_Z + 0.12)
      latch.visible = false // kept for the mechanism's timing; a block standing out of the jamb read as detached
      this.group.add(latch)
      this.latches.push(latch)
    }
    // ---- the crystal: one face material for the slab and its parts, their cut sides lit in the wall's colour
    const etch = gateEtch()
    const mech = mechanism(kind)
    const seams = Array.from({ length: MAX_SEAMS }, (_, i) => { const s2 = mech.seams[i]; return s2 ? new THREE.Vector4(s2[0][0], s2[0][1], s2[1][0], s2[1][1]) : new THREE.Vector4(99, 99, 99, 99) })
    this.faceMat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, fog: true,
      uniforms: {
        ...THREE.UniformsLib.fog, ...bendUniforms(), ...etch.uniforms,
        uEtchOn: { value: 0 }, uDrain: { value: 0 },
        uBase: { value: base }, uLine: { value: light }, uRefl: { value: mats.shared.uSkyTop.value },
        uLight: { value: 0 }, uTrace: { value: 0 }, uDone: { value: 0 }, uTime: { value: (kind * 3.7) % 20 }, uJoint: { value: 0 },
        uSeam: { value: seams }, uKey: { value: [0, 1, 2].map(() => new THREE.Vector4(0, 0, 1, 0)) }, uKeyR: { value: KEY_R },
        uSize: { value: new THREE.Vector2(FACE_HALF, WALL_H) }, uLatchY: { value: LATCH_Y },
        uCrystal: { value: wallFacets() }, uCrystalOn: { value: 1 },
        uHole: { value: [new THREE.Vector2(), new THREE.Vector2(), new THREE.Vector2()] }, uHoleOn: { value: 0 },
      },
    })
    const sideMat = mats.std({ color: light, emissive: light, emissiveIntensity: 0.3, metalness: 0.2, roughness: 0.14 })
    const extrude = (poly: V2[]) => {
      const g = new THREE.ExtrudeGeometry(new THREE.Shape(poly.map(([a, b]) => new THREE.Vector2(a, b))), { depth: SLAB_D, bevelEnabled: false, curveSegments: 1 })
      return g.translate(0, 0, -SLAB_D / 2)
    }
    this.group.add(this.slab)
    this.whole = new THREE.Mesh(extrude(RECT), [this.faceMat, sideMat])
    this.whole.frustumCulled = false
    this.slab.add(this.whole)
    for (const def of mech.leaves) {
      const pivot = new THREE.Group()
      const home = new THREE.Vector3(...(def.pivot ?? [0, 0, 0]))
      pivot.position.copy(home)
      const mesh = new THREE.Mesh(extrude(def.poly), [this.faceMat, sideMat])
      mesh.position.copy(home).negate()
      mesh.frustumCulled = false
      pivot.add(mesh)
      pivot.visible = false
      this.slab.add(pivot)
      this.leaves.push({ def, pivot, mesh, home })
      this.maxDelay = Math.max(this.maxDelay, def.delay ?? 0)
    }
    this.fittings(kind, kit, light, mats)
    // ---- the three keys in their recesses (placed later from the screen layout)
    if (sockets3) for (let i = 0; i < 3; i++) this.keys.push(this.makeKey(mats))
    this.slabSolid = axisBox(0, WALL_H / 2, -s, FACE_HALF, WALL_H / 2, SLAB_D / 2)
    this.corridor = new THREE.Box3(new THREE.Vector3(-PLAYER_R - CLEAR_MARGIN, EYE - PLAYER_R - CLEAR_MARGIN, -s - 2), new THREE.Vector3(PLAYER_R + CLEAR_MARGIN, EYE + PLAYER_R + CLEAR_MARGIN, -s + 2))
    this.setClosed()
  }

  /** each mechanism's visible hardware: lugs, cables, rails and counterweights (G01), wheels (G04), hinge knuckles
   *  (G06, G07) and the vault's lock pins (G08) */
  private fittings(kind: number, kit: ReturnType<typeof machineKit>, light: THREE.Color, mats: Materials): void {
    const glow = new THREE.MeshBasicMaterial({ color: light.clone().lerp(new THREE.Color('#FFFFFF'), 0.35) })
    const steel = mats.std({ color: '#2A4E78', metalness: 0.7, roughness: 0.3 })
    if (kind === 1) {
      // three lift lugs and their cables ride with the slab; rails guide it; counterweights fall as it rises
      const lugs = [-2.3, 0, 2.3].flatMap(x => [box(0.36, 0.24, 0.1, x, Y - 0.24, SLAB_D / 2 + 0.05, '#2A4E78'), box(0.05, 3.2, 0.05, x, Y + 1.5, SLAB_D / 2 + 0.05, '#9FB8D0')])
      const lugMesh = new THREE.Mesh(merge(lugs), steel)
      this.leaves[0]?.mesh.add(lugMesh)
      const glowLugs = new THREE.Mesh(merge([-2.3, 0, 2.3].map(x => box(0.26, 0.04, 0.02, x, Y - 0.2, SLAB_D / 2 + 0.105, '#FFFFFF'))), glow)
      this.leaves[0]?.mesh.add(glowLugs)
      const rails = new THREE.Mesh(merge([-1, 1].map(sd => box(0.07, WALL_H - 0.4, 0.06, sd * (WALL_HALF_W + 0.03), (WALL_H - 0.4) / 2 + 0.1, JAMB_Z + 0.03, '#FFFFFF'))), kit.frame)
      this.group.add(rails)
      for (const sd of [-1, 1]) {
        const cw = new THREE.Mesh(merge([box(0.28, 0.72, 0.12, 0, 0, 0, '#2A4E78'), box(0.2, 0.04, 0.02, 0, 0.2, 0.07, '#FFFFFF')]), steel)
        cw.position.set(sd * (WALL_HALF_W + 0.28), 3.9, JAMB_Z + 0.07)
        this.group.add(cw)
        this.followers.push(e => { cw.position.y = 3.9 - e * 3.3 })
      }
    } else if (kind === 4) {
      // the balance: a spoked steel wheel in each jamb turns as the halves part
      for (const sd of [-1, 1]) {
        const w = new THREE.Group()
        w.add(new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.035, 8, 32), steel))
        w.add(new THREE.Mesh(merge([0, 1, 2].map(i => box(0.52, 0.045, 0.03, 0, 0, 0, '#5C86B4').rotateZ(i * Math.PI / 3))), steel))
        w.add(new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.06, 16).rotateX(Math.PI / 2), steel))
        w.add(new THREE.Mesh(new THREE.CircleGeometry(0.035, 16).translate(0, 0, 0.032), glow))
        w.position.set(sd * (WALL_HALF_W + 0.25), CY, JAMB_Z + 0.05)
        // posed with the opening but not shown: a wheel half over the jamb's edge read as detached
        this.followers.push(e => { w.rotation.z = -sd * e * Math.PI * 2.2 })
      }
    } else if (kind === 6) {
      // the hinge's knuckles under the header
      this.group.add(new THREE.Mesh(merge([-2.4, 0, 2.4].map(x => box(0.5, 0.16, 0.2, x, Y - 0.12, -SLAB_D / 2 - 0.02, '#2A4E78'))), steel))
    } else if (kind === 7) {
      // the hinges' knuckles on both jambs
      this.group.add(new THREE.Mesh(merge([-1, 1].flatMap(sd => [0.7, 2.5, 4.3].map(y => box(0.14, 0.42, 0.12, sd * (WALL_HALF_W + 0.09), y, JAMB_Z + 0.06, '#2A4E78')))), steel))
    } else if (kind === 8) {
      // eight steel lock pins, two across each joint out by the corners (clear of the drawing), withdrawn in pairs
      const C: V2 = [0, CY]
      for (const [ex, ey] of [[-X, 0], [X, 0], [-X, Y], [X, Y]] as V2[]) {
        const dx = ex - C[0], dy = ey - C[1]
        for (const f of [0.74, 0.9]) {
          const pin = new THREE.Mesh(merge([box(0.3, 0.09, 0.05, 0, 0, 0, '#2A4E78')]), steel)
          pin.add(new THREE.Mesh(merge([box(0.2, 0.025, 0.01, 0, 0, 0.03, '#FFFFFF')]), glow))
          pin.position.set(C[0] + dx * f, C[1] + dy * f, SLAB_D / 2 + 0.03)
          pin.rotation.z = Math.atan2(dy, dx) + Math.PI / 2
          // kept for the timing but not shown: pins lying on the face read as stray marks
          this.pins.push(pin)
        }
      }
    }
  }

  private makeKey(mats: Materials): Key {
    const group = new THREE.Group()
    const canvas = makeCanvas(CAP_PX, CAP_PX)
    const tex = new THREE.CanvasTexture(canvas)
    tex.colorSpace = THREE.SRGBColorSpace
    tex.anisotropy = 8
    const body = new THREE.Mesh(new THREE.CylinderGeometry(KEY_R, KEY_R, 0.14, 40, 1, true).rotateX(Math.PI / 2).translate(0, 0, -0.07), mats.std({ color: KEY_LOOK.idle.body, metalness: 0.25, roughness: 0.22 }))
    const cap = new THREE.Mesh(new THREE.CircleGeometry(KEY_R, 48), new THREE.MeshBasicMaterial({ map: tex }))
    group.add(body, cap)
    group.position.set(0, 0.5, SLAB_D / 2)
    group.visible = false
    this.slab.add(group)
    const k: Key = { group, body, cap, canvas, tex, z: KEY_HIDDEN_Z, dipT: 0, state: 'idle', num: '', unit: '', fs: 0.36, family: 'sans-serif', sc: 1, hover: 0, hoverT: 0 }
    this.poseKey(k)
    return k
  }
  /** a key's cap: the glassy disc of css/gate.css (a vertical gradient, a sheen on its upper half, a fine edge) with
   *  its value on top and its unit under it */
  private paintKey(k: Key): void {
    const c = k.canvas.getContext('2d')!, L = KEY_LOOK[k.state]
    c.clearRect(0, 0, CAP_PX, CAP_PX)
    if (capArt()) this.paintCap(c, L)
    else this.paintPlainCap(c, L)
    this.paintWords(c, k, L)
    k.tex.needsUpdate = true
    ;(k.body.material as THREE.MeshStandardMaterial).color.set(L.body).multiplyScalar(0.55)
  }
  /** the generated cap shaded in the state's colours: its gradient times the cap's light, its brightest gloss white */
  private paintCap(c: CanvasRenderingContext2D, L: (typeof KEY_LOOK)[KeyState]): void {
    const S = CAP_PX, img = c.createImageData(S, S), d = img.data, art = capArt()!
    const top = new THREE.Color(L.top), bot = new THREE.Color(L.bottom)
    for (let y = 0; y < S; y++) {
      const v = y / (S - 1)
      const br = (top.r + (bot.r - top.r) * v) * 255, bg = (top.g + (bot.g - top.g) * v) * 255, bb = (top.b + (bot.b - top.b) * v) * 255
      for (let x = 0; x < S; x++) {
        const i = y * S + x, l = art.l[i]
        const shade = 0.42 + 0.68 * l, spec = Math.max(0, (l - 0.9) / 0.1) ** 2 * 120
        d[i * 4] = Math.min(255, br * shade + spec); d[i * 4 + 1] = Math.min(255, bg * shade + spec); d[i * 4 + 2] = Math.min(255, bb * shade + spec)
        d[i * 4 + 3] = art.a[i] * 255
      }
    }
    c.putImageData(img, 0, 0)
  }
  private paintPlainCap(c: CanvasRenderingContext2D, L: (typeof KEY_LOOK)[KeyState]): void {
    const S = CAP_PX, r = S / 2
    const g = c.createLinearGradient(0, 0, 0, S)
    g.addColorStop(0, L.top); g.addColorStop(1, L.bottom)
    c.fillStyle = g
    c.beginPath(); c.arc(r, r, r, 0, Math.PI * 2); c.fill()
    const sh = c.createLinearGradient(0, 0, 0, S * 0.5)
    sh.addColorStop(0, 'rgba(255,255,255,.26)'); sh.addColorStop(1, 'rgba(255,255,255,0)')
    c.fillStyle = sh
    c.beginPath(); c.arc(r, r, r - S * 0.008, 0, Math.PI * 2); c.fill()
    c.strokeStyle = L.edge; c.lineWidth = S * 0.024
    c.beginPath(); c.arc(r, r, r - S * 0.012, 0, Math.PI * 2); c.stroke()
  }
  /** the value big on top, its unit under it, pressed into the cap: a fine light edge under each letter */
  private paintWords(c: CanvasRenderingContext2D, k: Key, L: (typeof KEY_LOOK)[KeyState]): void {
    const S = CAP_PX, r = S / 2, fs = k.fs * S * 1.04
    c.textAlign = 'center'; c.textBaseline = 'middle'
    const word = (t: string, size: number, y: number, col: string) => {
      c.font = `800 ${size.toFixed(1)}px ${k.family}`
      c.fillStyle = 'rgba(255,255,255,.45)'
      c.fillText(t, r, y + size * 0.05)
      c.fillStyle = col
      c.fillText(t, r, y)
    }
    if (k.unit) {
      // the unit a little apart under the value, so the two never crowd
      const us = Math.max(fs * 0.44, S * 0.11)
      word(k.num, fs, r - us * 0.62, L.word)
      word(k.unit, us, r + fs * 0.56, L.unit)
    } else word(k.num, fs, r + fs * 0.04, L.word)
  }
  private poseKey(k: Key, i = 0): void {
    // the hit: driven in hard (70 ms), then springing back out past its place and settling; a white flash on the cap
    const t = k.dipT > 0 ? 1 - k.dipT / KEY_HIT : 1
    const dip = k.dipT <= 0 || this.reducedKeys ? 0 : t < 0.15 ? Math.sin((t / 0.15) * Math.PI / 2) : Math.cos(((t - 0.15) / 0.85) * Math.PI * 1.5) * (1 - (t - 0.15) / 0.85)
    const flash = k.dipT > 0 ? Math.pow(Math.max(0, 1 - t / 0.45), 2) : 0
    // live: an idle key breathes (each a little after the one before); under the pointer it lifts and brightens
    const live = this.keysLive && k.state === 'idle' && !this.reducedKeys
    const breathe = live ? 1 + 0.03 * Math.sin(this.time * 3.6 - i * 0.7) : 1
    k.group.position.z = SLAB_D / 2 + k.z + k.hover * 0.01 - dip * 0.05
    k.group.scale.setScalar(this.keyScale * k.sc * breathe * (1 + k.hover * 0.05) * (1 - dip * 0.18))
    ;(k.cap.material as THREE.MeshBasicMaterial).color.setScalar(1 + k.hover * 0.14 + (live ? 0.04 * Math.sin(this.time * 3.6 - i * 0.7) : 0) + 1.3 * flash)
    k.group.visible = k.z > KEY_HIDDEN_Z + 0.01
  }
  private keysLive = false
  private reducedKeys = false
  private keyScale = 1
  /** the keys answer now (they breathe while they wait); reduced motion keeps them still */
  setKeysLive(on: boolean, reduced: boolean): void { this.keysLive = on; this.reducedKeys = reduced }
  /** the pointer (or focus) is over key i */
  hoverKey(i: number, on: boolean): void { const k = this.keys[i]; if (k) k.hoverT = on ? 1 : 0 }

  // ------------------------------------------------------------------ layout and states
  /** the face's plane (world z) */
  get faceZ(): number { return -this.s + SLAB_D / 2 }
  /** the engraving's switch and the drain's progress (the overlay turns it on while its words are up) */
  set etchOn(v: number) { this.faceMat.uniforms.uEtchOn.value = v }
  get etchOn(): number { return this.faceMat.uniforms.uEtchOn.value }
  /** each key's words (from the layout): the value, its unit, the value's size as a share of the key's width and the
   *  font family */
  setKeyFaces(faces: { num: string; unit: string }[], fs: number, family: string): void {
    this.keys.forEach((k, i) => { const f = faces[i]; if (!f) return; k.num = f.num; k.unit = f.unit; k.fs = fs; k.family = family; this.paintKey(k) })
  }
  /** put the keys at wall-local x positions, height y (metres), scaled down where the columns are close (portrait) */
  setSockets(xs: number[], y: number, scale = 1): void {
    this.keyScale = scale
    this.keys.forEach((k, i) => {
      k.group.position.x = xs[i] ?? 0; k.group.position.y = y
      ;(this.faceMat.uniforms.uKey.value as THREE.Vector4[])[i].set(xs[i] ?? 0, y, scale, this.keysOn ? 1 : 0)
    })
  }
  showSockets(on: boolean): void {
    this.keysOn = on
    ;(this.faceMat.uniforms.uKey.value as THREE.Vector4[]).forEach((v, i) => { v.w = on && this.keys[i] ? 1 : 0 })
  }
  keyWorld(i: number, out: THREE.Vector3): THREE.Vector3 { const k = this.keys[i]; return out.set(k ? k.group.position.x : (i - 1) * 1.65, k ? k.group.position.y : 0.5, -this.s + FACE_Z + 0.1) }
  /** a ball hits key i: it is driven in, springs back out past its place and flashes white */
  press(i: number): void { const k = this.keys[i]; if (k) k.dipT = KEY_HIT }
  setKey(i: number, state: KeyState): void {
    const k = this.keys[i]
    if (!k || k.state === state) return
    k.state = state
    this.paintKey(k)
  }
  resetKeys(): void { for (const k of this.keys) { k.state = 'idle'; if (k.num) this.paintKey(k) } }
  /** the crystal brightens a little as it is revealed (0..1) */
  set light(v: number) { this.faceMat.uniforms.uLight.value = v }
  get light(): number { return this.faceMat.uniforms.uLight.value }
  /** the latches engage as the drone comes to rest (a small, quick movement) */
  lock(): void { this.latchTarget = 1 }
  /** stand the wall at course distance s (a bonus wall is set up in front of the drone wherever it stopped) */
  placeAt(s: number): void {
    this.s = s
    this.group.position.z = -s
    this.slabSolid.cz = -s
  }

  setClosed(): void {
    this.phase = 'closed'; this.phaseT = 0; this.progress = 0; this.latchIn = 1; this.latchTarget = 1
    const u = this.faceMat.uniforms
    this.hole = null; u.uHoleOn.value = 0; this.drainT = -1
    u.uLight.value = 0; u.uTrace.value = 0; u.uDone.value = 0; u.uJoint.value = 0; u.uDrain.value = 0; u.uEtchOn.value = 0
    this.resetKeys()
    this.showSockets(false)
    for (const k of this.keys) { k.z = KEY_HIDDEN_Z; k.sc = 1; k.hover = k.hoverT = 0; this.poseKey(k) }
    this.keysLive = false
    this.resolve = null
    this.pose()
  }
  setOpen(): void {
    this.phase = 'open'; this.phaseT = 0; this.progress = 1; this.latchIn = 0; this.latchTarget = 0
    const u = this.faceMat.uniforms
    u.uTrace.value = 0; u.uJoint.value = 0; u.uEtchOn.value = 0
    this.showSockets(false)
    for (const k of this.keys) { k.z = KEY_HIDDEN_Z; this.poseKey(k) }
    this.resolve?.(); this.resolve = null
    this.pose()
  }
  /** the wall's own light (its lines and its glass) */
  get lightColor(): THREE.Color { return this.faceMat.uniforms.uLine.value as THREE.Color }
  /** the engraving fades in place (300 ms) and the keys sink: the drawing is about to turn to glass */
  drainEtch(): void { this.drainT = 0; this.showSockets(false) }
  /** the breach: cut the triangle out of the slab (corners counter-clockwise, wall metres) and stand open. The slab
   *  stays where it is; the drone flies through the opening at (x, y) (swoop: it turns toward an opening off to one
   *  side as it lines up; spin: and rolls right round as it threads it) */
  cutHole(tri: [number, number][], x: number, y: number, swoop = false, spin = 0, keepEtch = false): void {
    const u = this.faceMat.uniforms
    ;(u.uHole.value as THREE.Vector2[]).forEach((v, i) => v.set(tri[i][0], tri[i][1]))
    u.uHoleOn.value = 1
    if (!keepEtch) u.uEtchOn.value = 0 // keepEtch: the top line stays engraved (it drains when the drone leaves)
    this.hole = { tri, x, y, spin, swoop }
    this.phase = 'open'; this.phaseT = 0; this.progress = 1; this.latchTarget = 0
    this.resolve?.(); this.resolve = null
    this.pose()
  }
  get isOpen(): boolean { return this.phase === 'open' }
  openAmount(): number { return this.progress }
  /** solid while the parts still stand in the opening (the first 30 % of their way) */
  get solids(): Box[] { return this.phase === 'open' || (this.phase === 'move' && this.progress >= 0.3) ? [] : [this.slabSolid] }

  /** start the release; resolves when every part has reached its rest */
  release(reduced: boolean): Promise<void> {
    if (this.phase !== 'closed') return Promise.resolve()
    this.reduced = reduced
    this.enter('withdraw')
    return new Promise(res => { this.resolve = res })
  }
  /** stop wherever it is (start over, a jump): the next state is set by the caller */
  cancel(): void { this.resolve = null }

  private enter(p: GatePhase): void { this.phase = p; this.phaseT = 0; this.onPhase?.(p) }
  private moveSec(): number { return this.reduced ? Math.min(0.9, this.sec) : this.sec }

  /** advance on the game clock (fixed step) */
  update(h: number): void {
    this.phaseT += h
    this.time += h
    const u = this.faceMat.uniforms
    u.uTime.value = ((this.kind * 3.7) % 20) + this.time
    const t = this.phaseT
    if (this.drainT >= 0) {
      // the engraving fades where it is (nothing sweeps or slides) as the glass takes its place
      this.drainT += h
      u.uEtchOn.value = Math.max(0, 1 - this.drainT / 0.3)
      if (this.drainT >= 0.3) { u.uEtchOn.value = 0; this.drainT = -1 }
    }
    switch (this.phase) {
      case 'withdraw':
        if (t >= 0.16) { this.showSockets(false); this.enter('trace') }
        break
      case 'trace':
        // the engraving drains out to both latches behind a bright front, the trace running with it
        u.uDrain.value = Math.min(1, t / 0.25)
        u.uTrace.value = Math.min(1, t / 0.25)
        if (t >= 0.25) { u.uEtchOn.value = 0; this.latchTarget = 0; this.enter('unlatch') }
        break
      case 'unlatch':
        u.uJoint.value = Math.min(1, t / 0.1)
        this.pins.forEach((p, i) => { const k = Math.min(1, Math.max(0, (t - (i >> 1) * 0.03) / 0.09)); p.scale.set(1 - k, 1, 1); p.visible = k < 1 })
        if (t >= 0.18) { u.uTrace.value = 0; this.enter('move') }
        break
      case 'move': {
        this.progress = Math.min(1, t / this.moveSec())
        u.uJoint.value = Math.max(0, 1 - this.progress / 0.3)
        if (this.progress >= 1) { this.progress = 1; this.enter('open'); const r = this.resolve; this.resolve = null; r?.() }
        break
      }
      default: break
    }
    // the keys rise into place, sink back and dip when pressed
    this.keys.forEach((k, i) => {
      if (k.dipT > 0) k.dipT = Math.max(0, k.dipT - h)
      const want = this.keysOn ? KEY_Z[k.state] : KEY_HIDDEN_Z
      k.z += Math.sign(want - k.z) * Math.min(Math.abs(want - k.z), h * (this.keysOn ? 0.35 : 1.0))
      // the state's size and the hover ease in (160 ms), never overshooting
      k.sc += (KEY_SCALE[k.state] - k.sc) * Math.min(1, h / 0.08)
      const hv = this.keysLive && k.state === 'idle' ? k.hoverT : 0
      k.hover += (hv - k.hover) * Math.min(1, h / 0.06)
      this.poseKey(k, i)
    })
    // the latches slide (no rebound)
    this.latchIn += Math.sign(this.latchTarget - this.latchIn) * Math.min(Math.abs(this.latchTarget - this.latchIn), h / 0.18)
    this.pose()
  }

  /** the slab while it is whole; its parts, each in its own pose, once they move */
  private pose(): void {
    this.latches.forEach((l, i) => { const sd = i ? 1 : -1; l.position.x = sd * (WALL_HALF_W + 0.05 + (1 - this.latchIn) * 0.3) })
    if (this.phase === 'closed') this.pins.forEach(p => { p.scale.set(1, 1, 1); p.visible = true })
    else if (this.phase === 'move' || this.phase === 'open') this.pins.forEach(p => { p.visible = false })
    const moving = !this.hole && (this.phase === 'move' || this.phase === 'open')
    this.whole.visible = !moving
    const total = this.moveSec(), run = Math.max(0.3, total - this.maxDelay)
    let eMax = 0
    for (const L of this.leaves) {
      L.pivot.visible = moving
      if (!moving) continue
      const local = this.progress >= 1 ? 1 : Math.min(1, Math.max(0, (this.progress * total - (L.def.delay ?? 0)) / run))
      const e = profileAt(local)
      eMax = Math.max(eMax, e)
      const [dx, dy, dz, rx, ry, rz] = L.def.pose(e)
      L.pivot.position.set(L.home.x + dx, L.home.y + dy, L.home.z + dz)
      L.pivot.rotation.set(rx, ry, rz)
    }
    for (const f of this.followers) f(moving ? eMax : 0)
  }

  /** is every part, latch and pin clear of the drone's corridor through this gate (with margin)? */
  verifyClear(): boolean {
    if (this.hole) return true // the drone threads the opening (its path is built through the incircle)
    this.group.updateMatrixWorld(true)
    if (this.whole.visible && _b.setFromObject(this.whole).intersectsBox(this.corridor)) return false
    for (const L of this.leaves) if (L.pivot.visible && _b.setFromObject(L.mesh).intersectsBox(this.corridor)) return false
    for (const p of this.latches) if (_b.setFromObject(p).intersectsBox(this.corridor)) return false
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
