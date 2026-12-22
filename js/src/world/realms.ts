// Every run is a CHAMBER, closed on all sides like a room: a pale floor out to the walls (with a real pit wherever the
// deck has a gap), block walls either side that step in and out like built architecture, a solid ceiling with glowing
// light panels set into it, beams across, and a bulkhead round each question gate, so the gates are the doorways
// between rooms. A long run passes through more rooms: a doorway every 40-50 m, wherever nothing is close by. Round every moving door the room widens into an alcove (walls pushed back, ceiling raised) so the
// leaves have space to slide, lift and swing, and the room stays closed. Every realm has its own rhythm (block size,
// ceiling height, how often beams cross); the colour is the realm's pale solid shade. Only rooms near the camera draw.
// From Run 2 on, one stretch of every run is OPEN SKY (route.open): no room and no deck, the camera flies through open
// air over the mist, past floating blocks, towers rising from below and slabs hanging above; a machine there stands
// on its own island of deck, and a floating pane rides its own small island. Every doorway (between rooms, and into and out of the sky) is a PORTAL: its
// opening glows with the realm's light, rimmed by lit strips, brightest from afar and clearing as the camera comes;
// passing one gives a rush of air (no flash). As the camera comes, a PUZZLE SHUTTER of triangle pieces
// closes over the opening and parts again, over and over (light leaking through its seams), on the run clock: it is
// always wide open from 0.7 s before the crossing, so it can never block the way. Closed, it stops balls.
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { BEND_GLSL, bendUniforms } from './bend.ts'
import { runDistance, smooth } from '../core/route.ts'
import { axisBox, type Box } from '../game/collide.ts'
import { unitPrism } from './hazards.ts'
import { Motion } from '../ui/motion.ts'
import type { RouteLayout } from '../core/route.ts'
import { mulberry32 } from '../game/fracture.ts'

// per realm: block size (m), ceiling height above the deck (m), chance of a beam across each bay
const RHYTHM = [
  { b: 1.3, ceil: 6.2, beam: 0.18 },
  { b: 1.1, ceil: 6.8, beam: 0.25 },
  { b: 1.6, ceil: 5.8, beam: 0.12 },
  { b: 1.2, ceil: 7.2, beam: 0.3 },
  { b: 1.4, ceil: 6.4, beam: 0.2 },
  { b: 1.0, ceil: 7.0, beam: 0.28 },
  { b: 1.5, ceil: 7.6, beam: 0.32 },
] as const
/** the bulkhead round a gate: from 1 m behind the door plane, 0.8 m thick, with an opening just round the frame */
const BULK = { z: 1.0, d: 0.8, halfW: 4.0, top: 3.9 }
/** the wall's face is never nearer the middle than this (m): the deck is 3.5 either side, door frames 3.95 */
const INNER = 4.15
/** round a sweeper or pendulum: the alcove's back wall (m from the middle) and its lowest ceiling, so its swing has
 *  room */
const ALCOVE = { face: 7.7, ceil: 7.6 }
/** pieces are short so the course's bend (a per-vertex shift) curves them smoothly */
const FLOOR_STEP = 2.6

/** a doorway between rooms inside a run: a thick wall with an opening just inside the room walls */
const PORTAL = { d: 0.8, halfW: 3.9, top: 4.6, every: 40, clear: 4.0 }

/** shutters: always wide open from openAt s before their crossing; depth a little under the portal wall's 0.8 m, so
 *  a piece slid into the wall hides inside it (the same depth showed its faces flickering through the wall's) */
const SHUT = { openAt: 0.7, depth: 0.7, gap: 0.03 }
const WHITE = new THREE.Color('#FFFFFF')
/** one shutter piece: the unit prism mapped onto its triangle (closed, about the opening's centre), its centre, the
 *  way it travels to open (m), when it moves within the opening (delay 0..0.5), how far it spins about its own
 *  centre (rad, in the wall's plane), turns about its upright axis, and orbits the opening's centre on the way
 *  (full turns, 2 pi, end where they began), and its tone */
interface ShutterPiece { shape: THREE.Matrix4; cx: number; cy: number; dx: number; dy: number; delay: number; spin: number; turn: number; orbit: number; tilt: number; tone: number }
/** a rhythm: how closed (0..1) at points through one period, from open to open */
interface Rhythm { period: number; keys: [number, number][] }
interface Shutter { at: number; tc: number; pieces: ShutterPiece[]; first: number; box: Box; rhythm: Rhythm }
/** a rhythm from its steps: [seconds, how closed at the end of the step], starting open */
function beat(steps: [number, number][]): Rhythm {
  const period = steps.reduce((a, [d]) => a + d, 0), keys: [number, number][] = [[0, 0]]
  let t = 0
  for (const [d, c] of steps) { t += d; keys.push([t / period, c]) }
  return { period, keys }
}
/** five rhythms: steady, brisk, lazy, a double shut, and a half-close tease before a full close. Every full opening
 *  or closing takes 1.4-2 s and turns its pieces one slow full circle, always the same way round */
const RHYTHMS: Rhythm[] = [
  beat([[0.4, 0], [1.5, 1], [0.6, 1], [1.8, 0]]),
  beat([[0.3, 0], [1.4, 1], [0.5, 1], [1.6, 0]]),
  beat([[0.8, 0], [1.8, 1], [0.5, 1], [2.0, 0]]),
  beat([[0.2, 0], [1.4, 1], [0.3, 1], [1.4, 0], [0.3, 0], [1.4, 1], [0.4, 1], [1.6, 0]]),
  beat([[0.3, 0], [1.0, 0.55], [0.4, 0.55], [1.0, 0], [0.3, 0], [1.4, 1], [0.5, 1], [1.8, 0]]),
]

/** the unit triangle prism onto the triangle p (opening coordinates), inset by the seam gap about its incentre */
function triShape(p: [number, number][]): THREE.Matrix4 {
  const [p0, p1, p2] = p
  const la = Math.hypot(p1[0] - p2[0], p1[1] - p2[1]), lb = Math.hypot(p0[0] - p2[0], p0[1] - p2[1]), lc = Math.hypot(p0[0] - p1[0], p0[1] - p1[1])
  const per = la + lb + lc
  const ix = (la * p0[0] + lb * p1[0] + lc * p2[0]) / per, iy = (la * p0[1] + lb * p1[1] + lc * p2[1]) / per
  let e1x = p1[0] - p0[0], e1y = p1[1] - p0[1], e2x = p2[0] - p0[0], e2y = p2[1] - p0[1]
  const cross = e1x * e2y - e1y * e2x
  const k = Math.max(0.4, 1 - SHUT.gap / (Math.abs(cross) / per))
  if (cross < 0) { [e1x, e2x] = [e2x, e1x]; [e1y, e2y] = [e2y, e1y] }
  return new THREE.Matrix4().set(e1x * k, e2x * k, 0, ix + (p0[0] - ix) * k, e1y * k, e2y * k, 0, iy + (p0[1] - iy) * k, 0, 0, SHUT.depth, 0, 0, 0, 0, 1)
}

/** a shutter's pieces, closed, in one of eight patterns. Outer edges reach into the wall, and open, every piece is
 *  inside the wall (out of the opening):
 *   0 jaws: two halves on a zigzag seam across the middle, up and down
 *   1 ripple jaws: two halves on a zigzag seam down the middle, to the sides, tooth by tooth, each flipping a full
 *     turn
 *   2 blades: four triangles meeting in the centre, each to its side, every piece spinning a full turn
 *   3 iris: eight wedges from the centre, out along their spokes while the whole iris turns a full circle
 *   4 tiles: a grid of triangle tiles peeling from the middle to the sides, each flipping a full turn
 *   5 split: two halves on the diagonal, apart across it, piece by piece, each spinning a full turn
 *   6 blinds: upright slats flipping a full turn, edge-on while open as they rise into the lintel, left to right
 *   7 scatter: sixteen shards flying out from the centre, each spinning a full turn */
function shutterPieces(pattern: number): ShutterPiece[] {
  const X = PORTAL.halfW + 0.25, Y = PORTAL.top / 2 + 0.25, A = 0.32, FAR = 5.3
  const out: ShutterPiece[] = []
  const add = (p: [number, number][], dx: number, dy: number, tone: number, o: { delay?: number; spin?: number; turn?: number; orbit?: number; tilt?: number } = {}) => out.push({
    shape: triShape(p), cx: (p[0][0] + p[1][0] + p[2][0]) / 3, cy: (p[0][1] + p[1][1] + p[2][1]) / 3, dx, dy,
    delay: o.delay ?? 0, spin: o.spin ?? 0, turn: o.turn ?? 0, orbit: o.orbit ?? 0, tilt: o.tilt ?? 0, tone,
  })
  const TURN = Math.PI * 2
  /** out along the direction from the centre through (x, y), far enough to clear the opening */
  const radial = (x: number, y: number, far = FAR): [number, number] => { const l = Math.hypot(x, y) || 1; return [x / l * far, y / l * far] }
  const mid = (p: [number, number], q: [number, number]): [number, number] => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]
  /** the four blades, each cut in four at its edges' midpoints: [blade, piece triangle] */
  const blades = (): [number, [number, number][]][] => {
    const C: [number, number][] = [[-X, Y], [X, Y], [X, -Y], [-X, -Y]], o: [number, number] = [0, 0], list: [number, [number, number][]][] = []
    for (let b = 0; b < 4; b++) {
      const a = C[b], c = C[(b + 1) % 4], ac = mid(a, c), ao = mid(a, o), co = mid(c, o)
      list.push([b, [a, ac, ao]], [b, [ac, c, co]], [b, [ao, co, o]], [b, [ac, co, ao]])
    }
    return list
  }
  switch (pattern % 8) {
    case 0: case 1: {
      const across = pattern % 8 === 0, n = across ? 8 : 5, along = across ? X : Y, out2 = across ? Y : X, travel = out2 + A + 0.1
      for (let i = 0; i < n; i++) {
        const u0 = -along + (2 * along * i) / n, u1 = -along + (2 * along * (i + 1)) / n
        const v0 = A * (i % 2 ? 1 : -1), v1 = -v0
        for (const sd of [1, -1]) {
          const P = (u: number, v: number): [number, number] => (across ? [u, v] : [v, u])
          const tone = (i + (sd > 0 ? 0 : 1)) % 2 ? 0.78 : 1.12
          const [dx, dy] = across ? [0, sd * travel] : [sd * travel, 0]
          const delay = across ? 0 : 0.3 * i / (n - 1)
          const turn = across ? 0 : TURN
          add([P(u0, v0), P(u1, v1), P(u1, sd * out2)], dx, dy, tone, { delay, turn })
          add([P(u0, v0), P(u1, sd * out2), P(u0, sd * out2)], dx, dy, tone * 0.92, { delay, turn })
        }
      }
      break
    }
    case 2: {
      const dirs: [number, number][] = [[0, Y + 0.35], [X + 0.35, 0], [0, -(Y + 0.35)], [-(X + 0.35), 0]]
      for (const [b, p] of blades()) add(p, dirs[b][0], dirs[b][1], (b % 2 ? 0.8 : 1.1) * (p[2][0] === 0 && p[2][1] === 0 ? 1.12 : 1), { spin: b % 2 ? TURN : -TURN })
      break
    }
    case 3: {
      const ring: [number, number][] = [[X, 0], [X, Y], [0, Y], [-X, Y], [-X, 0], [-X, -Y], [0, -Y], [X, -Y]]
      for (let k = 0; k < 8; k++) {
        const p: [number, number][] = [[0, 0], ring[k], ring[(k + 1) % 8]]
        const [dx, dy] = radial((p[1][0] + p[2][0]) / 2, (p[1][1] + p[2][1]) / 2)
        add(p, dx, dy, k % 2 ? 0.8 : 1.12, { orbit: TURN, delay: 0.04 * k })
      }
      break
    }
    case 4: {
      const cols = 8, rows = 4, w = (2 * X) / cols, h = (2 * Y) / rows
      for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
        const x0 = -X + i * w, y0 = -Y + j * h, x1 = x0 + w, y1 = y0 + h, cx = (x0 + x1) / 2, side = cx < 0 ? -1 : 1
        const dx = side * (X + 1.2 - side * cx), delay = 0.4 * (1 - Math.abs(cx) / X), turn = side * TURN
        const tone = (i + j) % 2 ? 0.82 : 1.1
        if ((i + j) % 2) { add([[x0, y0], [x1, y0], [x1, y1]], dx, 0, tone, { delay, turn }); add([[x0, y0], [x1, y1], [x0, y1]], dx, 0, tone * 0.9, { delay, turn }) }
        else { add([[x0, y0], [x1, y0], [x0, y1]], dx, 0, tone, { delay, turn }); add([[x1, y0], [x1, y1], [x0, y1]], dx, 0, tone * 0.9, { delay, turn }) }
      }
      break
    }
    case 5: {
      const halves: [number, number][][] = [[[-X, -Y], [X, Y], [-X, Y]], [[-X, -Y], [X, -Y], [X, Y]]]
      halves.forEach((t, hI) => {
        const [a, b, c] = t, ab = mid(a, b), bc = mid(b, c), ca = mid(c, a)
        const n = Math.hypot(X, Y), dir: [number, number] = hI === 0 ? [-Y / n * FAR, X / n * FAR] : [Y / n * FAR, -X / n * FAR]
        const parts: [number, number][][] = [[a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]]
        parts.forEach((p, k) => add(p, dir[0], dir[1], (hI ? 0.8 : 1.1) * (k === 3 ? 1.12 : 1), { delay: 0.1 * k, spin: (hI ? -1 : 1) * TURN }))
      })
      break
    }
    case 6: {
      const n = 7, w = (2 * X) / n, rise = 2 * Y + 0.4
      for (let i = 0; i < n; i++) {
        const x0 = -X + i * w, x1 = x0 + w, delay = 0.35 * i / (n - 1), tone = i % 2 ? 0.8 : 1.1
        add([[x0, -Y], [x1, -Y], [x1, Y]], 0, rise, tone, { delay, turn: TURN, tilt: Math.PI / 2 })
        add([[x0, -Y], [x1, Y], [x0, Y]], 0, rise, tone * 0.9, { delay, turn: TURN, tilt: Math.PI / 2 })
      }
      break
    }
    default: {
      blades().forEach(([, p], k) => {
        const cx = (p[0][0] + p[1][0] + p[2][0]) / 3, cy = (p[0][1] + p[1][1] + p[2][1]) / 3
        const [dx, dy] = radial(cx, cy)
        add(p, dx, dy, (k % 3 ? 0.82 : 1.12), { spin: (k % 2 ? 1 : -1) * TURN, delay: 0.35 * (1 - Math.min(1, Math.hypot(cx, cy) / 3)) })
      })
    }
  }
  return out
}

/** how closed a shutter is at run time t (1 shut), from its rhythm, and how far its pieces have turned (in turns:
 *  one full turn while closing and one more, the same way round, while opening, so open and shut are both whole turns
 *  and they never spin back; a half-close tease turns back the way it came). Open for good from SHUT.openAt s before
 *  its crossing tc. */
function shutAt(t: number, tc: number, r: Rhythm): [number, number] {
  const u = (t - (tc - SHUT.openAt)) / r.period
  if (u >= 0) return [0, 0]
  const f = u - Math.floor(u), k = r.keys
  for (let i = 1; i < k.length; i++) {
    if (f > k[i][0]) continue
    const c0 = k[i - 1][1], c1 = k[i][1], c = c0 + (c1 - c0) * smooth((f - k[i - 1][0]) / (k[i][0] - k[i - 1][0]))
    return [c, c1 < c0 && c0 >= 1 ? 2 - c : c]
  }
  return [0, 0]
}

/** the parts of the intervals `xs` outside every interval of `cut` */
function minus(xs: [number, number][], cut: [number, number][]): [number, number][] {
  let out = xs
  for (const [c, d] of cut) out = out.flatMap(([a, b]): [number, number][] => (d <= a || c >= b ? [[a, b]] : [...(c > a ? [[a, c] as [number, number]] : []), ...(d < b ? [[d, b] as [number, number]] : [])]))
  return out
}

/** the light in a portal's opening: additive, brightest at the rim, a soft haze across that clears as the camera
 *  comes (so what stands beyond is never hidden) */
function veilMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...THREE.UniformsLib.fog, ...bendUniforms(), uGlow: { value: new THREE.Color('#7FF3FF') }, uSize: { value: new THREE.Vector2(PORTAL.halfW * 2, PORTAL.top) } },
    vertexShader: /* glsl */ `
      varying vec2 vUv; varying float vAhead;
      #include <fog_pars_vertex>
      ${BEND_GLSL}
      void main() {
        vUv = uv;
        vec4 w = vec4(position, 1.0);
        #ifdef USE_INSTANCING
          w = instanceMatrix * w;
        #endif
        w = modelMatrix * w;
        vAhead = cameraPosition.z - w.z;
        vec4 mvPosition = viewMatrix * bendWorld(w);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uGlow; uniform vec2 uSize;
      varying vec2 vUv; varying float vAhead;
      #include <fog_pars_fragment>
      void main() {
        float e = min(min(vUv.x, 1.0 - vUv.x) * uSize.x, (1.0 - vUv.y) * uSize.y);
        float rim = exp(-e * 1.4);
        float haze = 0.3 * smoothstep(0.0, 0.5, vUv.y) + 0.12;
        float far = smoothstep(2.5, 18.0, vAhead);
        float a = (rim * 0.95 + haze * far) * (0.45 + 0.55 * far);
        if (vAhead < 0.0) a = 0.0;
        #ifdef USE_FOG
          a *= 1.0 - smoothstep(fogNear, fogFar, vFogDepth) * 0.6;
        #endif
        vec3 c = mix(uGlow, vec3(1.0), rim * 0.55);
        gl_FragColor = vec4(c * a, a);
      }`,
    transparent: true, depthWrite: false, fog: true, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  })
}

/** light rays: soft additive beams spilling from each portal into the room before it, brightest at the doorway and
 *  fading toward the camera (and fading out as the camera comes close, so they never wash the screen) */
function rayMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...THREE.UniformsLib.fog, ...bendUniforms(), uGlow: { value: new THREE.Color('#7FF3FF') } },
    vertexShader: /* glsl */ `
      varying float vAlong; varying float vAhead; varying float vSoft;
      #include <fog_pars_vertex>
      ${BEND_GLSL}
      void main() {
        vAlong = uv.y;
        vec4 w = vec4(position, 1.0);
        mat3 nm = mat3(modelMatrix);
        #ifdef USE_INSTANCING
          w = instanceMatrix * w;
          nm = nm * mat3(instanceMatrix);
        #endif
        w = modelMatrix * w;
        vec3 n = normalize(nm * normal), v = normalize(cameraPosition - w.xyz);
        vSoft = pow(abs(dot(n, v)), 1.6);
        vAhead = cameraPosition.z - w.z;
        vec4 mvPosition = viewMatrix * bendWorld(w);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uGlow;
      varying float vAlong; varying float vAhead; varying float vSoft;
      #include <fog_pars_fragment>
      void main() {
        float a = pow(vAlong, 1.4) * vSoft * 0.62 * smoothstep(0.8, 5.0, vAhead);
        #ifdef USE_FOG
          a *= 1.0 - smoothstep(fogNear, fogFar, vFogDepth) * 0.5;
        #endif
        gl_FragColor = vec4(mix(uGlow, vec3(1.0), 0.45) * a, a);
      }`,
    transparent: true, depthWrite: false, fog: true, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  })
}
let RAY: THREE.BufferGeometry | null = null
/** one beam: a soft open cone from the doorway (narrow, at the origin) 1 m toward +z (the camera's side) */
function rayGeometry(): THREE.BufferGeometry {
  RAY ??= new THREE.CylinderGeometry(0.12, 1, 1, 10, 1, true).translate(0, -0.5, 0).rotateX(-Math.PI / 2)
  return RAY
}

let TRUSS: THREE.BufferGeometry | null = null
/** a triangular lattice beam along x (1 m long, 0.6 m to its chords): three chords at the corners of a triangle,
 *  braced in zigzag triangles on every face (Warren bracing), like a crane boom */
function trussGeometry(): THREE.BufferGeometry {
  if (TRUSS) return TRUSS
  const parts: THREE.BufferGeometry[] = [], up = new THREE.Vector3(0, 1, 0), N = 24, L = 24
  const corner = (k: number, x: number) => new THREE.Vector3(x, 0.6 * Math.cos((2 * Math.PI * k) / 3), 0.6 * Math.sin((2 * Math.PI * k) / 3))
  const bar = (p: THREE.Vector3, q: THREE.Vector3, r: number) => {
    const g = new THREE.CylinderGeometry(r, r, p.distanceTo(q), 3, 1)
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, q.clone().sub(p).normalize()))
    g.translate((p.x + q.x) / 2, (p.y + q.y) / 2, (p.z + q.z) / 2)
    parts.push(g)
  }
  for (let k = 0; k < 3; k++) {
    bar(corner(k, -L / 2), corner(k, L / 2), 0.07)
    for (let i = 0; i < N; i++) {
      const x0 = -L / 2 + (L * i) / N, x1 = x0 + L / N
      bar(i % 2 ? corner(k, x0) : corner((k + 1) % 3, x0), i % 2 ? corner((k + 1) % 3, x1) : corner(k, x1), 0.04)
    }
  }
  TRUSS = mergeGeometries(parts).scale(1 / L, 1, 1)
  return TRUSS
}

/** a moving block of a room's wall (Smash-style living architecture): it slides out of the wall, rises out of the
 *  floor or drops from the ceiling as the camera comes (from 24 m ahead to 13 m ahead), always outside the lane */
interface Mover { s: number; from: THREE.Vector3; to: THREE.Vector3; size: THREE.Vector3; delay: number; edge: THREE.Vector3; edgeSize: THREE.Vector3 }

/** the Smash-style room shade on a built-in material: surfaces darken toward the floor and brighten toward the
 *  ceiling (deep near the floor, glowing overhead), so a room reads in depth in one colour, with no outlines */
export function roomShade<M extends THREE.Material>(m: M, low = 0.5, high = 1.15, top = 7): M {
  m.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vRoomY;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
#ifdef USE_INSTANCING
  vRoomY = (modelMatrix * instanceMatrix * vec4(position, 1.0)).y;
#else
  vRoomY = (modelMatrix * vec4(position, 1.0)).y;
#endif`)
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vRoomY;')
      .replace('#include <color_fragment>', `#include <color_fragment>
  diffuseColor.rgb *= mix(${low.toFixed(3)}, ${high.toFixed(3)}, smoothstep(-0.4, ${top.toFixed(2)}, vRoomY));`)
  }
  m.customProgramCacheKey = () => `room-${low}-${high}-${top}`
  return m
}

/** the floating frames of the open sky: triangle solids (a tetrahedron, an octahedron, a triangular prism) drawn
 *  as glowing bars along their edges, like the game's prisms traced in light */
let frameGeos: THREE.BufferGeometry[] | null = null
function frameGeometries(): THREE.BufferGeometry[] {
  if (frameGeos) return frameGeos
  const bars = (solid: THREE.BufferGeometry) => {
    const e = new THREE.EdgesGeometry(solid).getAttribute('position')
    const parts: THREE.BufferGeometry[] = []
    const p = new THREE.Vector3(), q = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0)
    for (let i = 0; i < e.count; i += 2) {
      p.fromBufferAttribute(e, i); q.fromBufferAttribute(e, i + 1)
      const len = p.distanceTo(q)
      const g = new THREE.CylinderGeometry(0.1, 0.1, len + 0.1, 3, 1)
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, q.clone().sub(p).normalize()))
      g.translate((p.x + q.x) / 2, (p.y + q.y) / 2, (p.z + q.z) / 2)
      parts.push(g)
    }
    return mergeGeometries(parts)
  }
  frameGeos = [bars(new THREE.TetrahedronGeometry(1)), bars(new THREE.OctahedronGeometry(1)), bars(new THREE.CylinderGeometry(0.8, 0.8, 1.5, 3))]
  return frameGeos
}

export class Realms {
  private worlds: { group: THREE.Group; from: number; to: number; movers: Mover[]; moverMesh: THREE.InstancedMesh | null; edgeMesh: THREE.InstancedMesh | null }[] = []
  private rays = rayMaterial()
  /** where every doorway between rooms stands (s, m), in order */
  readonly doorways: number[] = []
  /** the rooms' one matte material (the floor and the track take it too, so there is no separate runway) */
  readonly mat = roomShade(new THREE.MeshStandardMaterial({ color: '#FFFFFF', metalness: 0, roughness: 0.82 }))
  /** the floating frames glow in the realm's own colour, so they read against its pale sky */
  private frameMat = new THREE.MeshStandardMaterial({ color: '#FFFFFF', emissive: new THREE.Color('#FFFFFF'), emissiveIntensity: 0.9, roughness: 0.4 })
  private lamp = new THREE.MeshStandardMaterial({ color: '#FFFFFF', emissive: new THREE.Color('#FFFFFF'), emissiveIntensity: 0.95, roughness: 0.4 })
  private veil = veilMaterial()
  /** the portal doors: heavy blocks of the room's own material (a step deeper), light pouring through their seams */
  private shutMat = roomShade(new THREE.MeshStandardMaterial({ color: '#FFFFFF', metalness: 0, roughness: 0.75 }), 0.62, 1.1, 5)
  /** per run: its portals' shutters and the one instanced mesh that draws them */
  private shutters: { list: Shutter[]; mesh: THREE.InstancedMesh | null; lastT: number }[] = []
  private readonly _m = new THREE.Matrix4()
  private readonly _t = new THREE.Matrix4()
  private readonly _c = new THREE.Color()
  private readonly _r = new THREE.Matrix4()
  private readonly _e = new THREE.Euler()
  private readonly _v = new THREE.Vector3()
  private readonly _q = new THREE.Quaternion()
  /** the floating frames, and how each turns (rad/s about x, y, z) */
  private frames: { mesh: THREE.Mesh; spin: THREE.Vector3 }[] = []
  /** portals numbered along the whole course, so each gets its own pattern and rhythm */
  private portalN = 0

  constructor(scene: THREE.Scene, route: RouteLayout) {
    const box = new THREE.BoxGeometry(1, 1, 1)
    route.runs.forEach((r, k) => {
      const rh = RHYTHM[k % RHYTHM.length], rnd = mulberry32(7100 + k * 31)
      const mats: THREE.Matrix4[] = [], tints: number[] = [], lamps: THREE.Matrix4[] = []
      const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3()
      const at = (x: number, y0: number, y1: number, z0: number, len: number, w: number, rot?: THREE.Euler) => {
        sc.set(w, y1 - y0, len)
        p.set(x, (y0 + y1) / 2, -(z0 + len / 2))
        return m.compose(p, rot ? new THREE.Quaternion().setFromEuler(rot) : q, sc).clone()
      }
      const put = (x: number, y0: number, y1: number, z0: number, len: number, w: number, tint: number, rot?: THREE.Euler) => {
        mats.push(at(x, y0, y1, z0, len, w, rot)); tints.push(tint)
      }
      const light = (x: number, y0: number, y1: number, z0: number, len: number, w: number) => lamps.push(at(x, y0, y1, z0, len, w))
      const from = r.gateS + BULK.z + BULK.d, to = r.nextGateS + BULK.z
      const C = rh.ceil, C2 = Math.max(C, ALCOVE.ceil), span = ALCOVE.face + rh.b * 2
      // every machine swings out to the side or up: an alcove round each, merged where they overlap
      const zones: [number, number][] = []
      for (const e of [...r.extras].sort((a, b) => a.s - b.s)) {
        const a = Math.max(from, e.s - 3.2), b = Math.min(to, e.s + 4.2)
        if (b <= a) continue
        const last = zones[zones.length - 1]
        if (last && a <= last[1] + 1.5) last[1] = Math.max(last[1], b)
        else zones.push([a, b])
      }
      // the open sky in this run: no room there (alcoves are cut back to its edges)
      const sky = route.open.filter(([a, b]) => b > from && a < to)
      const inSky = (a: number, b: number) => sky.some(([c, d]) => b > c && a < d)
      const cutZones = minus(zones, sky)
      zones.length = 0
      zones.push(...cutZones.filter(([a, b]) => b - a > 1))
      const inZone = (a: number, b: number) => zones.some(([c, d]) => b > c && a < d)
      // the floor, flush under the deck's top, out past the walls; none where the deck has a gap or in the open sky
      for (const [a0, b0] of minus(route.segments, sky)) {
        const a = Math.max(a0, from), b = Math.min(b0, to)
        for (let s = a; s < b - 0.05; s += FLOOR_STEP) put(0, -0.7, -0.03, s, Math.min(FLOOR_STEP, b - s) + 0.01, 2 * span, 0.8)
      }
      // the free stretches between alcoves, outside the open sky
      const free = minus(minus([[from, to]], zones), sky)
      for (const side of [-1, 1]) {
        for (const [fa, fb] of free) {
          let s = fa
          while (s < fb - 0.05) {
            const len = Math.min(fb - s, rh.b * (1 + Math.floor(rnd() * 3)))
            // a bay: the face steps in or out a little and runs up into the ceiling
            const face = INNER + (rnd() < 0.35 ? rh.b * 0.5 : 0) + rnd() * 0.25
            const t0 = 0.86 + rnd() * 0.16
            put(side * (face + rh.b), -12, C + 0.9, s, len, rh.b * 2, t0)
            // now and then a ledge or a pier stands out from the face
            if (rnd() < 0.3 && len > 1.2) put(side * (face - rh.b * 0.25), 2.6 + rnd() * 1.5, C, s + len * 0.2, len * 0.6, rh.b * 0.5, t0 + 0.04)
            s += len
            // now and then a lit slot: the wall steps back and a tall light stands in the recess
            if (rnd() < 0.14 && s < fb - 1) {
              const w = Math.min(fb - s, rh.b * (0.5 + rnd() * 0.6)), back = INNER + rh.b * 0.9
              put(side * (back + rh.b), -12, C + 0.9, s, w, rh.b * 2, 0.8)
              light(side * (back - 0.02), 0.4, C - 0.4, s + w * 0.3, w * 0.4, 0.06)
              s += w
            }
          }
        }
        // each alcove: its back wall, and the jambs that close it at both ends
        for (const [a, b] of zones) {
          put(side * (ALCOVE.face + rh.b), -12, C2 + 0.9, a, b - a, rh.b * 2, 0.84)
          for (const z of [a - 0.6, b]) put(side * (INNER + ALCOVE.face + rh.b * 2) / 2, -12, C2 + 0.9, z, 0.6, ALCOVE.face + rh.b * 2 - INNER, 0.9)
        }
      }
      // the ceiling: solid slabs, a light panel set into every few, coffers below; raised over each alcove
      for (let s = from; s < to - 0.05; ) {
        const o = sky.find(([c, d]) => s >= c - 0.01 && s < d)
        if (o) { s = o[1]; continue }
        const nextSky = Math.min(to, ...sky.filter(([c]) => c > s).map(([c]) => c))
        const len = Math.min(nextSky - s, rh.b * (2 + Math.floor(rnd() * 3)))
        if (inZone(s, s + len)) {
          const z = zones.find(([c, d]) => s + len > c && s < d)!
          if (s < z[0]) put(0, C, C + 0.9, s, z[0] - s, 2 * span, 0.86)
          put(0, C2, C2 + 0.9, z[0], z[1] - z[0], 2 * span, 0.86)
          light(0, C2 - 0.04, C2, z[0] + 0.8, z[1] - z[0] - 1.6, 3.2)
          if (C2 > C) for (const e of [z[0] - 0.6, z[1]]) put(0, C, C2 + 0.9, e, 0.6, 2 * span, 0.9) // the lips where it steps up
          s = z[1] + 0.6
          continue
        }
        put(0, C, C + 0.9, s, len, 2 * span, 0.84 + rnd() * 0.1)
        if (rnd() < 0.3) light(0, C - 0.04, C, s + len * 0.2, len * 0.6, 2.4 + rnd() * 2)
        else if (rnd() < 0.5) { const w = 1.6 + rnd() * 3, x = (rnd() - 0.5) * 3; put(x, C - 0.3 - rnd() * 0.5, C, s + len * 0.15, len * 0.7, w, 0.9) }
        s += len
      }
      // beams across, below the ceiling (never over a machine)
      for (let s = from + 6; s < to - 4; s += rh.b * 3 + rnd() * 6) {
        if (rnd() > rh.beam || inZone(s - 1, s + 2) || inSky(s - 1, s + 2)) continue
        const y = C - 1.2 - rnd() * 0.8
        put(0, y, y + rh.b * 0.6, s, rh.b * (0.7 + rnd() * 0.6), 2 * span, 0.8 + rnd() * 0.1)
      }
      // doorways between the rooms of a long run, wherever nothing stands within reach of the wall
      const busy = [...r.obstacles.map(o => o.s), ...r.extras.map(x => x.s), ...r.crystals.map(c => c.s), ...(r.boost ? [r.boost.s] : [])]
      const veils: THREE.Matrix4[] = [], beams: THREE.Matrix4[] = []
      const shut: Shutter[] = []
      /** a portal wall centred on s: the wall round the opening (closed below the deck where the floor ends at the
       *  sky), lit strips round the opening, and the light in it */
      const portal = (at: number, edge: boolean) => {
        const z = at - PORTAL.d / 2, side = span - PORTAL.halfW
        put(-(PORTAL.halfW + side / 2), -12, C + 0.9, z, PORTAL.d, side, 0.78)
        put(PORTAL.halfW + side / 2, -12, C + 0.9, z, PORTAL.d, side, 0.78)
        put(0, PORTAL.top, C + 0.9, z, PORTAL.d, 2 * PORTAL.halfW, 0.76)
        if (edge) put(0, -12, -0.7, z, PORTAL.d, 2 * PORTAL.halfW, 0.76)
        veils.push(new THREE.Matrix4().makeTranslation(0, PORTAL.top / 2, -at))
        this.doorways.push(at)
        // light rays spilling from the doorway back into the room: six soft beams fanning out
        for (let i = 0; i < 6; i++) {
          const w = 0.6 + rnd() * 0.9, len = 9 + rnd() * 8
          const e = new THREE.Euler((rnd() - 0.6) * 0.3, (i / 5 - 0.5) * 0.7 + (rnd() - 0.5) * 0.12, 0, 'YXZ')
          beams.push(new THREE.Matrix4().compose(new THREE.Vector3((i / 5 - 0.5) * 5.4, 1.4 + rnd() * 2.6, -at + PORTAL.d / 2 + 0.05), new THREE.Quaternion().setFromEuler(e), new THREE.Vector3(w, w, len)))
        }
        // the run time the camera crosses it (the run's distance curve, inverted)
        let t0 = 0, t1 = r.T
        for (let i = 0; i < 40; i++) { const tm = (t0 + t1) / 2; if (r.gateS + runDistance(tm, r.v, r.T) < at) t0 = tm; else t1 = tm }
        shut.push({ at, tc: (t0 + t1) / 2, pieces: [], first: 0, box: axisBox(0, PORTAL.top / 2, -at, PORTAL.halfW, PORTAL.top / 2, 0.3), rhythm: RHYTHMS[0] })
      }
      for (let want = from + PORTAL.every; want < to - 30; ) {
        let at = -1
        for (let d = 0; d <= 14 && at < 0; d += 0.5) {
          for (const c of [want + d, want - d]) {
            if (at < 0 && c > from + 20 && c < to - 20 && !inZone(c - 2, c + 2) && !inSky(c - 12, c + 12) && busy.every(b => Math.abs(b - c) > PORTAL.clear)) at = c
          }
        }
        if (at < 0) { want += 8; continue }
        portal(at, false)
        want = at + PORTAL.every
      }
      const frameGroup = new THREE.Group()
      // the open sky: a portal wall at each end (the room's end wall, seen from the sky as a great floating block)
      for (const [a, b] of sky) { portal(a - PORTAL.d / 2, true); portal(b + PORTAL.d / 2, true) }
      // and in it, floating blocks: towers rising from the mist below, cubes turning in the air, slabs hanging high;
      // nothing nearer the middle than 4.6 m between deck and ceiling height, so the lane and its glass stay clear
      for (const [a, b] of sky) {
        for (let z = a + 1; z < b - 2; z += 2.2 + rnd() * 3.2) {
          for (const side of [-1, 1]) {
            const r = rnd()
            if (r < 0.34) { // a tower from below, its top under the lane or just beside it
              const w = 1 + rnd() * 2.4, x = side * (4.6 + w / 2 + rnd() * 9), top = -1.5 + rnd() * (Math.abs(x) - w / 2 > 6 ? 6 : 0.8)
              put(x, -22, top, z, w * (0.8 + rnd() * 0.6), w, 0.8 + rnd() * 0.15)
            } else if (r < 0.6) { // a cube turning in the air
              const e = 0.7 + rnd() * 1.8, x = side * (5 + e + rnd() * 12), y = -2 + rnd() * 10
              put(x, y - e / 2, y + e / 2, z, e, e, 0.85 + rnd() * 0.15, new THREE.Euler(rnd() * 3, rnd() * 3, rnd() * 3))
            } else if (r < 0.75) { // a slab hanging high over the lane, tilted
              const y = 7.5 + rnd() * 5, w = 3 + rnd() * 6
              put(side * rnd() * 6, y, y + 0.5 + rnd() * 0.6, z, 1.5 + rnd() * 3, w, 0.82 + rnd() * 0.1, new THREE.Euler(0, 0, (rnd() - 0.5) * 0.6))
            }
          }
          // now and then a slab far below the lane, so the drop reads
          if (rnd() < 0.3) { const y = -6 - rnd() * 6; put((rnd() - 0.5) * 10, y, y + 0.6, z, 2 + rnd() * 3, 3 + rnd() * 5, 0.75 + rnd() * 0.1) }
        }
        // tall thin poles rising out of the drop at a lean, in loose clusters (never inside 4.8 m of the middle
        // between the mist and 10 m up)
        for (let z = a + 2 + rnd() * 4; z < b - 2; z += 4 + rnd() * 6) {
          const side = rnd() < 0.5 ? -1 : 1, xb = side * (7 + rnd() * 9), th = (rnd() - 0.5) * 0.7, hh = 18 + rnd() * 5
          const xAt = (y: number) => xb - Math.tan(th) * (y + 26)
          if ([-1, 4, 10].some(y => Math.abs(xAt(y)) < 4.8)) continue
          const c = new THREE.Vector3(xb - Math.sin(th) * hh, -26 + Math.cos(th) * hh, 0)
          put(c.x, c.y - hh, c.y + hh, z, 0.22, 0.22, 0.95 + rnd() * 0.1, new THREE.Euler(0, 0, th))
        }
        // a lattice beam spinning slowly high across the sky, and a lattice tower turning beside the lane
        {
          const beam = new THREE.Mesh(trussGeometry(), this.mat)
          beam.position.set((rnd() - 0.5) * 4, 8.5 + rnd() * 2, -(a + (b - a) * (0.3 + rnd() * 0.4)))
          beam.scale.set(34, 1, 1)
          beam.rotation.set(rnd() * 3, (rnd() - 0.5) * 0.5, 0, 'ZYX') // spin innermost: about its own length
          this.frames.push({ mesh: beam, spin: new THREE.Vector3((rnd() < 0.5 ? -1 : 1) * 0.35, 0, 0) })
          frameGroup.add(beam)
          const tower = new THREE.Mesh(trussGeometry(), this.mat)
          tower.position.set((rnd() < 0.5 ? -1 : 1) * (9 + rnd() * 4), -6, -(a + (b - a) * (0.2 + rnd() * 0.6)))
          tower.scale.set(40, 1.3, 1.3)
          tower.rotation.set(0, 0, Math.PI / 2, 'ZYX')
          this.frames.push({ mesh: tower, spin: new THREE.Vector3((rnd() < 0.5 ? -1 : 1) * 0.3, 0, 0) })
          frameGroup.add(tower)
        }
        // and two to four glowing triangle frames turning slowly in the air, either side, clear of the lane
        const n = 2 + Math.floor(rnd() * 3)
        for (let i = 0; i < n; i++) {
          const size = 1.1 + rnd() * 1.5, side = i % 2 ? 1 : -1
          const mesh = new THREE.Mesh(frameGeometries()[Math.floor(rnd() * 3)], this.frameMat)
          mesh.position.set(side * (7.2 + rnd() * 7), 0.6 + rnd() * 6, -(a + (b - a) * (i + 0.5) / n + (rnd() - 0.5) * 4))
          mesh.scale.setScalar(size)
          mesh.rotation.set(rnd() * 3, rnd() * 3, rnd() * 3)
          const sp = (rnd() < 0.5 ? -1 : 1) * (0.25 + rnd() * 0.35)
          this.frames.push({ mesh, spin: new THREE.Vector3(sp * 0.6, sp, sp * 0.35) })
          frameGroup.add(mesh)
        }
      }
      // living walls: blocks that slide out of the walls, rise out of the floor beside the deck or drop from the
      // ceiling as the camera comes; never near a gate, a doorway, an alcove, the open sky or a wheel
      const movers: Mover[] = []
      const wheels = r.obstacles.filter(o => o.kind === 'rotor').map(o => o.s)
      const doors = shut.map(sh => sh.at)
      for (let s = from + 10 + rnd() * 4; s < to - 8; s += 7 + rnd() * 7) {
        const len = 1.4 + rnd() * 2
        if (inZone(s - 1, s + len + 1) || inSky(s - 2, s + len + 2) || doors.some(d => d > s - 3 && d < s + len + 3) || wheels.some(w => w > s - 5 && w < s + len + 5)) continue
        const side = rnd() < 0.5 ? -1 : 1, kind = rnd(), z = -(s + len / 2), delay = rnd() * 0.25
        if (kind < 0.45) { // a block sliding out of the wall, floor to a height
          const h = 1.6 + rnd() * 2.6, face = 3.9 + rnd() * 0.3
          movers.push({ s, delay, size: new THREE.Vector3(1.6, h, len), from: new THREE.Vector3(side * (INNER + 1.25 + 0.8), h / 2, z), to: new THREE.Vector3(side * (face + 0.8), h / 2, z), edge: new THREE.Vector3(-side * 0.82, 0, len / 2), edgeSize: new THREE.Vector3(0.07, h * 0.94, 0.07) })
        } else if (kind < 0.75) { // a pillar rising out of the floor beside the deck
          const w = 0.7 + rnd() * 0.5, top = 0.8 + rnd() * 1.6
          movers.push({ s, delay, size: new THREE.Vector3(w, 3, Math.min(len, 1.6)), from: new THREE.Vector3(side * (3.95 + w / 2), -1.6, z), to: new THREE.Vector3(side * (3.95 + w / 2), top - 1.5, z), edge: new THREE.Vector3(-side * (w / 2 + 0.02), 1.47, 0), edgeSize: new THREE.Vector3(0.07, 0.07, Math.min(len, 1.6) * 0.96) })
        } else { // a block dropping from the ceiling over the side of the room
          const w = 1.2 + rnd() * 0.8, drop = 1.2 + rnd() * 0.9
          movers.push({ s, delay, size: new THREE.Vector3(w, 2.2, len), from: new THREE.Vector3(side * (3.95 + w / 2), C + 1.1, z), to: new THREE.Vector3(side * (3.95 + w / 2), C + 1.1 - drop, z), edge: new THREE.Vector3(-side * (w / 2 + 0.02), -1.07, 0), edgeSize: new THREE.Vector3(0.07, 0.07, len * 0.96) })
        }
      }
      // the bulkhead round the gate this chamber ends at: the gate is the doorway to the next chamber
      const z0 = r.nextGateS + BULK.z
      put(-(BULK.halfW + 6), -12, C + 0.9, z0, BULK.d, 12, 0.9)
      put(BULK.halfW + 6, -12, C + 0.9, z0, BULK.d, 12, 0.9)
      put(0, BULK.top, C + 0.9, z0, BULK.d, 2 * BULK.halfW, 0.86)
      const group = new THREE.Group()
      group.add(frameGroup)
      const im = new THREE.InstancedMesh(box, this.mat, mats.length)
      mats.forEach((M, i) => { im.setMatrixAt(i, M); im.setColorAt(i, new THREE.Color().setScalar(tints[i])) })
      im.frustumCulled = false
      group.add(im)
      if (lamps.length) {
        const lm = new THREE.InstancedMesh(box, this.lamp, lamps.length)
        lamps.forEach((M, i) => lm.setMatrixAt(i, M))
        lm.frustumCulled = false
        group.add(lm)
      }
      // the shutters: every portal on the course its own pattern and rhythm (eight patterns, five rhythms, stepped
      // so that neighbours never share either)
      let shutMesh: THREE.InstancedMesh | null = null
      if (shut.length) {
        shut.sort((p, q) => p.at - q.at)
        let n = 0
        shut.forEach(sh => {
          const g = this.portalN++
          sh.pieces = shutterPieces(g % 8)
          sh.rhythm = RHYTHMS[(g * 2 + 1) % RHYTHMS.length]
          sh.first = n; n += sh.pieces.length
        })
        shutMesh = new THREE.InstancedMesh(unitPrism(), this.shutMat, n)
        shut.forEach(sh => sh.pieces.forEach((pc, i) => shutMesh!.setColorAt(sh.first + i, this._c.setScalar(pc.tone))))
        shutMesh.frustumCulled = false
        group.add(shutMesh)
      }
      this.shutters.push({ list: shut, mesh: shutMesh, lastT: NaN })
      this.tick(k, r.T) // every shutter open until its run's clock says otherwise
      if (veils.length) {
        const plane = new THREE.PlaneGeometry(PORTAL.halfW * 2, PORTAL.top)
        const vm = new THREE.InstancedMesh(plane, this.veil, veils.length)
        veils.forEach((M, i) => vm.setMatrixAt(i, M))
        vm.frustumCulled = false
        vm.renderOrder = 4
        group.add(vm)
      }
      if (beams.length) {
        const bm = new THREE.InstancedMesh(rayGeometry(), this.rays, beams.length)
        beams.forEach((M, i) => bm.setMatrixAt(i, M))
        bm.frustumCulled = false
        bm.renderOrder = 5
        group.add(bm)
      }
      let moverMesh: THREE.InstancedMesh | null = null, edgeMesh: THREE.InstancedMesh | null = null
      if (movers.length) {
        moverMesh = new THREE.InstancedMesh(box, this.mat, movers.length)
        movers.forEach((_, i) => moverMesh!.setColorAt(i, this._c.setScalar(0.98 + rnd() * 0.12)))
        moverMesh.frustumCulled = false
        group.add(moverMesh)
        // a glowing edge on each, so the moving block catches the eye
        edgeMesh = new THREE.InstancedMesh(box, this.lamp, movers.length)
        edgeMesh.frustumCulled = false
        group.add(edgeMesh)
      }
      scene.add(group)
      this.worlds.push({ group, from: r.gateS, to: r.nextGateS, movers, moverMesh, edgeMesh })
    })
    this.doorways.sort((p, q) => p - q)
  }

  /** run k's room (null past the last run), to warm ahead of time */
  worldGroup(k: number): THREE.Group | null { return this.worlds[k]?.group ?? null }
  /** run k's portal shutters at its run time t (a run not yet reached is frozen at its pass start) */
  tick(k: number, t: number): void {
    const w = this.shutters[k]
    if (!w?.mesh || t === w.lastT) return
    w.lastT = t
    const reduced = Motion.reduced
    for (const sh of w.list) {
      const [c, q] = reduced ? [0, 0] : shutAt(t, sh.tc, sh.rhythm), open = 1 - c
      sh.box.cy = c > 0.5 ? PORTAL.top / 2 : -100
      sh.pieces.forEach((pc, i) => {
        // each piece travels in its own slot of the motion, but turns over the whole of it (q: one turn per opening
        // or closing, 1.4-2 s), so the turn reads as one slow, steady spin instead of a blur
        const e = smooth(Math.max(0, Math.min(1, (open - pc.delay) / (1 - pc.delay))))
        this._t.makeTranslation(0, PORTAL.top / 2, -sh.at)
        if (pc.orbit) this._t.multiply(this._r.makeRotationZ(pc.orbit * q))
        this._t.multiply(this._r.makeTranslation(pc.cx + pc.dx * e, pc.cy + pc.dy * e, 0))
        if (pc.spin || pc.turn || pc.tilt) this._t.multiply(this._r.makeRotationFromEuler(this._e.set(0, pc.turn * q + pc.tilt * smooth(open), pc.spin * q)))
        this._t.multiply(this._r.makeTranslation(-pc.cx, -pc.cy, 0))
        w.mesh!.setMatrixAt(sh.first + i, this._m.multiplyMatrices(this._t, pc.shape))
      })
    }
    w.mesh.instanceMatrix.needsUpdate = true
  }
  /** the closed shutters of run k: solids that balls bounce off */
  solids(k: number): Box[] {
    return (this.shutters[k]?.list ?? []).map(sh => sh.box).filter(b => b.cy > 0)
  }

  update(s: number, solid: THREE.Color, glow: THREE.Color, dt = 0): void {
    if (dt && !Motion.reduced) for (const f of this.frames) if (f.mesh.parent?.parent?.visible) { f.mesh.rotation.x += f.spin.x * dt; f.mesh.rotation.y += f.spin.y * dt; f.mesh.rotation.z += f.spin.z * dt }
    this.veil.uniforms.uGlow.value.copy(glow)
    // the doors: the room's colour leaning to its glow, with a little glow of their own, so a closed door reads as a
    // solid, lit panel in every room (a plain deeper wall colour vanished into the dark night room)
    this.shutMat.color.copy(solid).lerp(glow, 0.35)
    this.shutMat.emissive.copy(glow).multiplyScalar(0.16)
    this.mat.color.copy(solid)
    // faces turned away from the light keep a little of their own colour, as in a haze (deep, not pale)
    this.mat.emissive.copy(solid).multiplyScalar(0.12)
    // the light strips glow in the room's colour, near white
    this.lamp.emissive.copy(glow).lerp(WHITE, 0.55)
    this.lamp.color.copy(this.lamp.emissive)
    this.frameMat.color.copy(glow)
    this.frameMat.emissive.copy(glow).multiplyScalar(0.85)
    this.rays.uniforms.uGlow.value.copy(glow)
    for (const w of this.worlds) {
      w.group.visible = w.to > s - 12 && w.from < s + 130
      if (!w.group.visible || !w.moverMesh) continue
      w.movers.forEach((mv, i) => {
        const e = Motion.reduced ? 1 : smooth(Math.max(0, Math.min(1, (24 - (mv.s - s)) / 11 - mv.delay)))
        this._v.lerpVectors(mv.from, mv.to, e)
        w.moverMesh!.setMatrixAt(i, this._m.compose(this._v, this._q, mv.size))
        w.edgeMesh!.setMatrixAt(i, this._m.compose(this._v.add(mv.edge), this._q, mv.edgeSize))
      })
      w.moverMesh.instanceMatrix.needsUpdate = true
      w.edgeMesh!.instanceMatrix.needsUpdate = true
    }
  }
}
