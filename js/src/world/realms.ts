// Every run is a CHAMBER, closed on all sides like a room: a pale floor out to the walls (with a real pit wherever the
// deck has a gap), block walls either side that step in and out like built architecture, a solid ceiling with glowing
// light panels set into it, beams across, and a bulkhead round each question gate, so the gates are the doorways
// between rooms. A long run passes through more rooms: a doorway every 40-50 m, wherever nothing is close by. Round every moving door the room widens into an alcove (walls pushed back, ceiling raised) so the
// leaves have space to slide, lift and swing, and the room stays closed. Every realm has its own rhythm (block size,
// ceiling height, how often beams cross); the colour is the realm's pale solid shade. Only rooms near the camera draw.
// From Run 2 on, one stretch of every run is OPEN SKY (route.open): no room and no deck, the camera flies through open
// air over the mist, past floating blocks, towers rising from below and slabs hanging above; a door or machine there
// stands on its own island of deck. Every doorway (between rooms, and into and out of the sky) is a PORTAL: its
// opening glows with the realm's light, rimmed by lit strips, brightest from afar and clearing as the camera comes;
// passing one flashes the screen softly with a rush of air. As the camera comes, a PUZZLE SHUTTER of triangle pieces
// closes over the opening and parts again, over and over (light leaking through its seams), on the run clock: it is
// always wide open from 0.7 s before the crossing, so it can never block the way. Closed, it stops balls.
import * as THREE from 'three'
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
/** round a moving door: the alcove's back wall (m from the middle; slid leaves reach 7.25) and its lowest ceiling
 *  (raised leaves reach 7.05) */
const ALCOVE = { face: 7.7, ceil: 7.6 }
/** pieces are short so the course's bend (a per-vertex shift) curves them smoothly */
const FLOOR_STEP = 2.6

/** a doorway between rooms inside a run: a thick wall with an opening just inside the room walls */
const PORTAL = { d: 0.8, halfW: 3.9, top: 4.6, every: 40, clear: 4.0 }

/** the shutter's rhythm: one close-and-open every `period` s, wide open from `openAt` s before the crossing */
const SHUT = { period: 1.8, openAt: 0.7, depth: 0.5, gap: 0.03 }
/** one shutter piece: the unit prism mapped onto its triangle (closed, about the opening's centre), the way it
 *  travels to open (m) and its tone */
interface ShutterPiece { shape: THREE.Matrix4; dx: number; dy: number; tone: number }
interface Shutter { at: number; tc: number; pieces: ShutterPiece[]; first: number; box: Box }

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

/** a shutter's pieces, closed, in one of three patterns: 0 jaws meeting on a zigzag seam across the middle (top
 *  half up, bottom half down), 1 jaws meeting on a zigzag seam down the middle (to the sides), 2 four triangle blades
 *  meeting in the centre (each to its own side). Outer edges reach into the wall, and open, every piece is inside it. */
function shutterPieces(pattern: number): ShutterPiece[] {
  const X = PORTAL.halfW + 0.25, Y = PORTAL.top / 2 + 0.25, A = 0.32
  const out: ShutterPiece[] = []
  const add = (p: [number, number][], dx: number, dy: number, tone: number) => out.push({ shape: triShape(p), dx, dy, tone })
  if (pattern === 0 || pattern === 1) {
    // a zigzag seam along one axis; each jaw is a strip of quads from the seam to the outer edge, two triangles each
    const n = pattern === 0 ? 8 : 5, along = pattern === 0 ? X : Y, out2 = pattern === 0 ? Y : X
    const travel = out2 + A + 0.1
    for (let i = 0; i < n; i++) {
      const u0 = -along + (2 * along * i) / n, u1 = -along + (2 * along * (i + 1)) / n
      const v0 = A * (i % 2 ? 1 : -1), v1 = -v0
      for (const sd of [1, -1]) {
        const P = (u: number, v: number): [number, number] => (pattern === 0 ? [u, v] : [v, u])
        const tone = (i + (sd > 0 ? 0 : 1)) % 2 ? 0.78 : 1.12
        const [dx, dy] = pattern === 0 ? [0, sd * travel] : [sd * travel, 0]
        add([P(u0, v0), P(u1, v1), P(u1, sd * out2)], dx, dy, tone)
        add([P(u0, v0), P(u1, sd * out2), P(u0, sd * out2)], dx, dy, tone * 0.92)
      }
    }
  } else {
    // four blades from the corners to the centre, each cut into four triangles at its edges' midpoints
    const C: [number, number][] = [[-X, Y], [X, Y], [X, -Y], [-X, -Y]]
    const dirs: [number, number][] = [[0, Y + 0.35], [X + 0.35, 0], [0, -(Y + 0.35)], [-(X + 0.35), 0]]
    for (let b = 0; b < 4; b++) {
      const a = C[b], c = C[(b + 1) % 4], o: [number, number] = [0, 0]
      const mid = (p: [number, number], q: [number, number]): [number, number] => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]
      const ac = mid(a, c), ao = mid(a, o), co = mid(c, o)
      const t = b % 2 ? 0.8 : 1.1
      add([a, ac, ao], dirs[b][0], dirs[b][1], t)
      add([ac, c, co], dirs[b][0], dirs[b][1], t)
      add([ao, co, o], dirs[b][0], dirs[b][1], t * 1.12)
      add([ac, co, ao], dirs[b][0], dirs[b][1], t * 0.85)
    }
  }
  return out
}

/** how closed a shutter is at run time t (1 shut): open, closing, shut, opening, open, once a period, and open for
 *  good from SHUT.openAt s before its crossing tc */
function shutAt(t: number, tc: number): number {
  const u = (t - (tc - SHUT.openAt)) / SHUT.period
  if (u >= 0) return 0
  const f = u - Math.floor(u)
  if (f < 0.15) return 0
  if (f < 0.4) return smooth((f - 0.15) / 0.25)
  if (f < 0.62) return 1
  if (f < 0.87) return 1 - smooth((f - 0.62) / 0.25)
  return 0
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

export class Realms {
  private worlds: { group: THREE.Group; from: number; to: number }[] = []
  /** where every doorway between rooms stands (s, m), in order */
  readonly doorways: number[] = []
  private mat = new THREE.MeshStandardMaterial({ color: '#FFFFFF', metalness: 0.05, roughness: 0.7 })
  private lamp = new THREE.MeshStandardMaterial({ color: '#FFFFFF', emissive: new THREE.Color('#FFFFFF'), emissiveIntensity: 0.95, roughness: 0.4 })
  private veil = veilMaterial()
  private shutMat = new THREE.MeshStandardMaterial({ color: '#FFFFFF', metalness: 0.35, roughness: 0.3, emissive: new THREE.Color('#000000') })
  /** per run: its portals' shutters and the one instanced mesh that draws them */
  private shutters: { list: Shutter[]; mesh: THREE.InstancedMesh | null; lastT: number }[] = []
  private readonly _m = new THREE.Matrix4()
  private readonly _t = new THREE.Matrix4()
  private readonly _c = new THREE.Color()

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
      // every door's leaves move out to the side, up or down: an alcove round each, merged where they overlap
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
      // beams across, below the ceiling (never over a door)
      for (let s = from + 6; s < to - 4; s += rh.b * 3 + rnd() * 6) {
        if (rnd() > rh.beam || inZone(s - 1, s + 2) || inSky(s - 1, s + 2)) continue
        const y = C - 1.2 - rnd() * 0.8
        put(0, y, y + rh.b * 0.6, s, rh.b * (0.7 + rnd() * 0.6), 2 * span, 0.8 + rnd() * 0.1)
      }
      // doorways between the rooms of a long run, wherever nothing stands within reach of the wall
      const busy = [...r.obstacles.map(o => o.s), ...r.extras.map(x => x.s), ...r.crystals.map(c => c.s), ...(r.boost ? [r.boost.s] : [])]
      const veils: THREE.Matrix4[] = []
      const shut: Shutter[] = []
      /** a portal wall centred on s: the wall round the opening (closed below the deck where the floor ends at the
       *  sky), lit strips round the opening, and the light in it */
      const portal = (at: number, edge: boolean) => {
        const z = at - PORTAL.d / 2, side = span - PORTAL.halfW
        put(-(PORTAL.halfW + side / 2), -12, C + 0.9, z, PORTAL.d, side, 0.78)
        put(PORTAL.halfW + side / 2, -12, C + 0.9, z, PORTAL.d, side, 0.78)
        put(0, PORTAL.top, C + 0.9, z, PORTAL.d, 2 * PORTAL.halfW, 0.76)
        if (edge) put(0, -12, -0.7, z, PORTAL.d, 2 * PORTAL.halfW, 0.76)
        for (const sx of [-1, 1]) light(sx * (PORTAL.halfW - 0.04), 0, PORTAL.top, z - 0.02, PORTAL.d + 0.04, 0.09)
        light(0, PORTAL.top - 0.09, PORTAL.top, z - 0.02, PORTAL.d + 0.04, 2 * PORTAL.halfW)
        veils.push(new THREE.Matrix4().makeTranslation(0, PORTAL.top / 2, -at))
        this.doorways.push(at)
        // the run time the camera crosses it (the run's distance curve, inverted)
        let t0 = 0, t1 = r.T
        for (let i = 0; i < 40; i++) { const tm = (t0 + t1) / 2; if (r.gateS + runDistance(tm, r.v, r.T) < at) t0 = tm; else t1 = tm }
        shut.push({ at, tc: (t0 + t1) / 2, pieces: [], first: 0, box: axisBox(0, PORTAL.top / 2, -at, PORTAL.halfW, PORTAL.top / 2, 0.3) })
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
      }
      // the bulkhead round the gate this chamber ends at: the gate is the doorway to the next chamber
      const z0 = r.nextGateS + BULK.z
      put(-(BULK.halfW + 6), -12, C + 0.9, z0, BULK.d, 12, 0.9)
      put(BULK.halfW + 6, -12, C + 0.9, z0, BULK.d, 12, 0.9)
      put(0, BULK.top, C + 0.9, z0, BULK.d, 2 * BULK.halfW, 0.86)
      const group = new THREE.Group()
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
      // the shutters: one pattern after another along the course
      let shutMesh: THREE.InstancedMesh | null = null
      if (shut.length) {
        shut.sort((p, q) => p.at - q.at)
        let n = 0
        shut.forEach((sh, j) => { sh.pieces = shutterPieces((k + j) % 3); sh.first = n; n += sh.pieces.length })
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
      scene.add(group)
      this.worlds.push({ group, from: r.gateS, to: r.nextGateS })
    })
    this.doorways.sort((p, q) => p - q)
  }

  /** run k's portal shutters at its run time t (a run not yet reached is frozen at its pass start) */
  tick(k: number, t: number): void {
    const w = this.shutters[k]
    if (!w?.mesh || t === w.lastT) return
    w.lastT = t
    const reduced = Motion.reduced
    for (const sh of w.list) {
      const c = reduced ? 0 : shutAt(t, sh.tc), open = 1 - c
      sh.box.cy = c > 0.5 ? PORTAL.top / 2 : -100
      sh.pieces.forEach((pc, i) => {
        this._t.makeTranslation(pc.dx * open, PORTAL.top / 2 + pc.dy * open, -sh.at)
        w.mesh!.setMatrixAt(sh.first + i, this._m.multiplyMatrices(this._t, pc.shape))
      })
    }
    w.mesh.instanceMatrix.needsUpdate = true
  }
  /** the closed shutters of run k: solids that balls bounce off */
  solids(k: number): Box[] {
    return (this.shutters[k]?.list ?? []).map(sh => sh.box).filter(b => b.cy > 0)
  }

  update(s: number, solid: THREE.Color, glow: THREE.Color): void {
    this.veil.uniforms.uGlow.value.copy(glow)
    // the shutters wear a deep shade of the realm's glow, so they stand out from its pale walls
    this.shutMat.color.copy(glow).multiplyScalar(0.62)
    this.shutMat.emissive.copy(glow).multiplyScalar(0.1)
    this.mat.color.copy(solid)
    // the faces turned to the deck are out of the light: a share of their own glow keeps them pale, as in a haze
    this.mat.emissive.copy(solid).multiplyScalar(0.36)
    for (const w of this.worlds) w.group.visible = w.to > s - 12 && w.from < s + 130
  }
}
