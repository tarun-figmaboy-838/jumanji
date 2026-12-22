// The run hazards added to the kit's three obstacle kinds (all original designs, built here from primitives):
//  - door: a mirror door in a pale frame that opens by itself as the camera comes. Its face is a kaleidoscope of
//    triangle shards round a glowing core; under 3 s before the crossing the puzzle solves itself (the shards flip
//    from a scrambled mosaic into a mirrored star) and the door comes apart with a full 360° turn, its own way per
//    door (iris, flip wave, counter rings, vortex, tile spin, shatter). Nothing to shoot and nothing to crash into.
//  Sweepers and pendulums wear one of three machine builds (mech.ts: racks, pistons, gears turned by the motion,
//  warning bands); the dressing is visual only, never solid.
//  - sweeper: a long glass bar riding up and down two side posts, y = 1.62 + 1.05 sin(2 pi (t - tc) / P): it passes
//    eye height exactly as the camera crosses its plane.
//  - pendulum: a glass blade hung on two rods from a beam high over the deck, swinging across the lane,
//    angle = 0.55 sin(2 pi (t - tc) / P): it hangs straight down the middle at the crossing.
// Each breakable part is one GlassUnit; frames, posts and a closed door face are solids that balls bounce off.
import { gear, bolts, band, rack, piston, pistonTo, mechMats, lookOf } from './mech.ts'
import * as THREE from 'three'
import { axisBox, zBox, type Box } from '../game/collide.ts'
import { Motion } from '../ui/motion.ts'
import type { PlacedExtra } from '../core/route.ts'
import { smooth } from '../core/route.ts'
import type { Materials } from './materials.ts'
import { edgeSpan, edgeVectors, prismGeometry, shapePts, type ShapeKind } from './shapes.ts'
import type { GlassUnit, Obstacle } from './obstacles.ts'

function strip(mats: Materials, w: number, h: number, d: number, x: number, y: number, z: number): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mats.byName('Accent'))
  m.position.set(x, y, z)
  return m
}

/** six mirror doors, one look per door on the course (in course order: R1 0, R3 1, R4 3, R5 4, R6 5, R7 2). There is
 *  nothing to shoot: like the self-opening doors of the genre, each one opens by itself as the camera comes. Its face
 *  is a kaleidoscope of triangle shards round a glowing hexagon core, mirrored about both axes. From afar the shards
 *  sit in a scrambled mosaic; under 3 s before the crossing the puzzle solves itself (the core turns a full circle
 *  while the shards tip over on their spokes, round the clock, into the mirrored star, and a glint runs out from the core),
 *  then the door comes apart with a full 360° turn, its own way per door:
 *   0 iris: the whole star turns once while its shards retract outward, core first
 *   1 flip wave: every shard flips a full turn on its own spoke, round the clock, and is gone
 *   2 counter rings: the rings turn a full circle in opposite directions and spread out
 *   3 vortex: the star turns once with a twist and is drawn back and out
 *   4 tile spin: row by row from the top, each shard spins a full turn on its centre and flies out to its side
 *   5 shatter: from the core outward, shards tumble a full turn, falling back and out
 *  The face is solid (a ball bounces off it) until the door is a quarter open, and it is clear 0.7 s before the
 *  camera arrives. With reduced motion the puzzle shows solved and the shards simply shrink away. */
type DoorStyle = 0 | 1 | 2 | 3 | 4 | 5
export type DoorEvent = 'solve' | 'open'
const D = 1.72 // half the door height: the centre at eye level
const HW = 3.5 // half the door width
/** the sequence, in run seconds before the crossing: the puzzle solves, then the door opens (clear 0.7 s before) */
const SOLVE_AT = 2.7, SOLVE_SEC = 0.6, OPEN_SEC = 1.4
/** reduced motion: the shards shrink away over REDUCED_SEC, starting this long before the crossing */
const REDUCED_AT = 1.0, REDUCED_SEC = 0.3
const TAU = Math.PI * 2
const clamp01 = (v: number) => Math.max(0, Math.min(1, v))

/** one shard of a door face: its centre (the triangle's incentre, from the door centre), its spoke (sector), ring,
 *  spoke angle and distance out (0 core to 1 edge); its shape about that centre (an affine map of the unit triangle
 *  prism); its relief; its colour when solved and when scrambled (a palette slot) and its shade */
interface Shard { cx: number; cy: number; sec: number; ring: number; ang: number; rn: number; clock: number; shape: THREE.Matrix4; back: THREE.Matrix4; z: number; tone: number; mixTone: number; shade: number }
/** each door's four tones in its own hue: dark, mid, light and the glint of the core star */
const PALETTE = [
  ['#1E3A57', '#3F6E99', '#86B9E0', '#D8F2FF'],
  ['#2A2558', '#5A50A0', '#A198E2', '#ECE6FF'],
  ['#173F3B', '#2F7E75', '#72C7B8', '#D6FFF6'],
  ['#47301E', '#8A5E3E', '#D49E6E', '#FFE9CC'],
  ['#3E2139', '#7A4772', '#C68ABC', '#FFE3F6'],
  ['#45341D', '#85683E', '#D2B172', '#FFF2CC'],
].map(p => p.map(c => new THREE.Color(c)))

/** the kaleidoscope: twelve spokes from the centre to the edge (the edge cut at its corners and mid-points, so every
 *  spoke is a true triangle), four rings across each spoke, each band split on a diagonal that mirrors about both
 *  axes; tones keyed on (edge part, ring, half), so mirror images match. Each shard sits on its own dark backing
 *  (the full triangle, set back), so the seams read as dark grout and travel with the shard. */
function kaleidoscope(seed: number): Shard[] {
  const a = HW, b = D
  const ends: [number, number][] = [[a, 0], [a, b], [a / 2, b], [0, b], [-a / 2, b], [-a, b], [-a, 0], [-a, -b], [-a / 2, -b], [0, -b], [a / 2, -b], [a, -b]]
  const F = [0, 0.34, 0.56, 0.78, 1]
  // palette slot per ring and half: the glint star at the core, then dark and light alternating outward
  const TONE = [[3, 3], [0, 2], [2, 1], [1, 0]]
  const out: Shard[] = []
  for (let i = 0; i < 12; i++) {
    const A = ends[i], B = ends[(i + 1) % 12]
    const side = A[0] === B[0] // a spoke on the left or right edge
    const nearA = side ? Math.abs(A[1]) < Math.abs(B[1]) : Math.abs(A[0]) < Math.abs(B[0])
    const N = nearA ? A : B, R = nearA ? B : A
    const part = side ? 0 : Math.abs(N[0]) > 0.01 ? 2 : 1 // side spoke, middle spoke, corner spoke
    const shade = [1.08, 1, 0.88][part]
    const tri = (p: [number, number][], ring: number, half: number) => {
      // inset every edge by the same gap: shrink about the incentre
      const [p0, p1, p2] = p
      const la = Math.hypot(p1[0] - p2[0], p1[1] - p2[1]), lb = Math.hypot(p0[0] - p2[0], p0[1] - p2[1]), lc = Math.hypot(p0[0] - p1[0], p0[1] - p1[1])
      const per = la + lb + lc
      const ix = (la * p0[0] + lb * p1[0] + lc * p2[0]) / per, iy = (la * p0[1] + lb * p1[1] + lc * p2[1]) / per
      let e1x = p1[0] - p0[0], e1y = p1[1] - p0[1], e2x = p2[0] - p0[0], e2y = p2[1] - p0[1]
      const cross = e1x * e2y - e1y * e2x
      const rin = Math.abs(cross) / per
      const s = Math.max(0.4, 1 - 0.034 / rin)
      if (cross < 0) { [e1x, e2x] = [e2x, e1x]; [e1y, e2y] = [e2y, e1y] } // counter-clockwise, so faces stay outward
      const depth = 0.1
      const shape = new THREE.Matrix4().set(e1x * s, e2x * s, 0, (p0[0] - ix) * s, e1y * s, e2y * s, 0, (p0[1] - iy) * s, 0, 0, depth, 0, 0, 0, 0, 1)
      const back = new THREE.Matrix4().set(e1x, e2x, 0, p0[0] - ix, e1y, e2y, 0, p0[1] - iy, 0, 0, 0.05, -0.075, 0, 0, 0, 1)
      const rr = Math.hypot(ix, iy), ang = Math.atan2(iy, ix)
      out.push({
        cx: ix, cy: iy, sec: i, ring, ang, rn: Math.min(1, rr / Math.hypot(a, b)),
        clock: (((Math.PI / 2 - ang) % TAU) + TAU) % TAU / TAU, // clockwise from 12 o'clock, 0..1
        shape, back, z: 0.05 + 0.045 * (3 - ring), tone: TONE[ring][half], shade, mixTone: 0,
      })
    }
    const at = (f: number, p: [number, number]): [number, number] => [p[0] * f, p[1] * f]
    tri([[0, 0], at(F[1], N), at(F[1], R)], 0, 0)
    for (let j = 1; j < 4; j++) {
      const iN = at(F[j], N), iR = at(F[j], R), oN = at(F[j + 1], N), oR = at(F[j + 1], R)
      if ((j + part) % 2 === 0) { tri([iN, oN, oR], j, 0); tri([iN, oR, iR], j, 1) }
      else { tri([iN, oN, iR], j, 0); tri([iR, oN, oR], j, 1) }
    }
  }
  // the scrambled mosaic: the same tones, shuffled (repeatable per door)
  let r = seed * 9301 + 49297
  const rnd = () => { r = (r * 9301 + 49297) % 233280; return r / 233280 }
  const mix = out.map(s => s.tone)
  for (let i = mix.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [mix[i], mix[j]] = [mix[j], mix[i]] }
  out.forEach((s, i) => { s.mixTone = mix[i] })
  return out
}

let PRISM: THREE.BufferGeometry | null = null
/** the unit triangle prism, (0,0) (1,0) (0,1) and z -0.5..0.5, flat-shaded; every shard is an affine copy of it */
export function unitPrism(): THREE.BufferGeometry {
  if (PRISM) return PRISM
  const f = [[0, 0], [1, 0], [0, 1]], v: number[] = []
  const P = (k: number, z: number) => v.push(f[k][0], f[k][1], z)
  P(0, 0.5); P(1, 0.5); P(2, 0.5)
  P(0, -0.5); P(2, -0.5); P(1, -0.5)
  for (let k = 0; k < 3; k++) { const n = (k + 1) % 3; P(k, -0.5); P(n, -0.5); P(n, 0.5); P(k, -0.5); P(n, 0.5); P(k, 0.5) }
  PRISM = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(v, 3))
  PRISM.computeVertexNormals()
  return PRISM
}
const _pos = new THREE.Vector3(), _scl = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _ax = new THREE.Vector3(), _mx = new THREE.Matrix4(), _pose = new THREE.Matrix4(), _col = new THREE.Color()
const Z = new THREE.Vector3(0, 0, 1), Y = new THREE.Vector3(0, 1, 0), X = new THREE.Vector3(1, 0, 0)
/** the doorway's inside edges (the course runs straight along z, so the same planes serve every door) */
const DOOR_CLIP = [new THREE.Plane(new THREE.Vector3(-1, 0, 0), 3.65), new THREE.Plane(new THREE.Vector3(1, 0, 0), 3.65), new THREE.Plane(new THREE.Vector3(0, -1, 0), 3.56), new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)]

export class DoorObstacle implements Obstacle {
  readonly id: string
  readonly kind = 'door' as const
  readonly s: number
  readonly group = new THREE.Group()
  readonly units: GlassUnit[] = []
  readonly solids: Box[] = []
  readonly style: DoorStyle
  private shards: Shard[]
  private mesh: THREE.InstancedMesh
  private core: THREE.Group
  private face: Box
  private pal: THREE.Color[]
  private lastT = NaN
  private solving = false
  private opening = false
  /** the game listens: the puzzle started solving itself, and the door started to open */
  onEvent: ((e: DoorEvent) => void) | null = null

  constructor(readonly data: PlacedExtra, mats: Materials) {
    this.id = data.id
    this.s = data.s
    this.style = ((data.style ?? 0) % 6) as DoorStyle
    this.group.position.z = -this.s
    const frame = mats.byName('Pearl')
    // the frame: two posts and a lintel, a glowing line along their inner edges
    for (const sx of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.3, 3.9, 0.44), frame)
      post.position.set(sx * 3.8, 1.95, 0)
      this.group.add(post, strip(mats, 0.03, 3.6, 0.03, sx * 3.64, 1.8, 0.22))
      this.solids.push(axisBox(sx * 3.8, 1.95, -this.s, 0.15, 1.95, 0.22))
    }
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(7.9, 0.36, 0.44), frame)
    lintel.position.set(0, 3.74, 0)
    this.group.add(lintel, strip(mats, 7.3, 0.03, 0.03, 0, 3.55, 0.22))
    this.solids.push(axisBox(0, 3.74, -this.s, 3.95, 0.18, 0.22))
    // the face: one instanced mesh of shards in the door's own colour
    this.shards = kaleidoscope(this.style * 17 + (data.crossingSec * 10 | 0) + 3)
    const mat = mats.byName('Door' + this.style)
    mat.clippingPlanes = DOOR_CLIP // shards slide in behind the frame, never through the walls
    const n = this.shards.length
    this.mesh = new THREE.InstancedMesh(unitPrism(), mat, n * 2)
    this.mesh.position.set(0, D, 0)
    this.mesh.frustumCulled = false
    const pal = PALETTE[this.style]
    this.pal = pal
    for (let i = 0; i < n; i++) this.mesh.setColorAt(n + i, _col.copy(pal[0]).multiplyScalar(0.4))
    this.group.add(this.mesh)
    this.face = axisBox(0, D, -this.s + 0.1, HW, D, 0.16)
    this.solids.push(this.face)
    // the core: a glowing hexagon on a pale hexagon mount, over the point where the spokes meet
    this.core = new THREE.Group()
    const mount = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.44, 0.08, 6).rotateX(Math.PI / 2), frame)
    const gem = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.14, 6).rotateX(Math.PI / 2), mats.byName('Accent'))
    mount.position.z = 0.22; gem.position.z = 0.28
    this.core.add(mount, gem)
    this.core.position.set(0, D, 0)
    this.group.add(this.core)
    this.update(0)
    this.solving = this.opening = false
  }
  x(): number { return 0 }

  update(t: number): void {
    if (t === this.lastT) return
    const back = t < this.lastT
    this.lastT = t
    const tc = this.data.crossingSec, reduced = Motion.reduced
    const t0 = tc - SOLVE_AT
    const ks = reduced ? 1 : clamp01((t - t0) / SOLVE_SEC)
    const k = reduced ? clamp01((t - (tc - REDUCED_AT)) / REDUCED_SEC) : clamp01((t - t0 - SOLVE_SEC) / OPEN_SEC)
    // the game hears each step once, on the run clock going forward
    if (!back) {
      if (!this.solving && t >= t0 && !reduced) { this.solving = true; this.onEvent?.('solve') }
      if (!this.opening && k > 0) { this.opening = true; this.onEvent?.('open') }
    }
    // balls knock off the face until it is a quarter open
    this.face.cy = k < 0.25 ? D : -100
    const gone = k >= 1
    this.mesh.visible = !gone
    this.core.visible = !gone
    if (gone) return
    // the core: a full turn while the puzzle solves, a pop, then away with the door
    const ck = clamp01(k / 0.3)
    this.core.rotation.z = -TAU * smooth(ks) + (this.style === 0 || this.style === 3 ? TAU * smooth(k) : 0)
    this.core.scale.setScalar(reduced ? 1 - k : Math.max(0.001, (1 + 0.3 * Math.sin(Math.PI * Math.min(1, ck * 1.6))) * (1 - smooth(ck))))
    // a light sweeps round the closed star now and then (the eye finds the door); a glint runs out as it solves
    const sweep = ((t * 0.9) % 3) / 3 * TAU
    const wave = !reduced && ks > 0.6 ? (ks - 0.6) / 0.4 * 0.9 + k * 1.6 : -9
    const shards = this.shards
    for (let i = 0; i < shards.length; i++) {
      const s = shards[i]
      let px = s.cx, py = s.cy, pz = s.z, sc = 1, phi = 0
      _q.identity()
      // ---- the puzzle solves: each shard tips over on its spoke and back, round the clock, showing its true colour
      let tone = s.tone
      if (!reduced && ks < 1) {
        const u = clamp01((ks - 0.66 * s.clock) / 0.34)
        if (u < 0.5) tone = s.mixTone
        if (u > 0) { const b = Math.sin(Math.PI * u); _ax.set(Math.cos(s.ang), Math.sin(s.ang), 0); _q.setFromAxisAngle(_ax, 0.8 * b); pz += 0.22 * b; sc = 1 - 0.12 * b }
      }
      let glow = 1
      if (ks === 0) { const d = Math.cos(s.ang - sweep); glow += d > 0 ? 0.35 * d ** 14 : 0 }
      if (wave > -1) glow += 0.85 * Math.exp(-(((s.rn - wave) / 0.16) ** 2))
      this.mesh.setColorAt(i, _col.copy(this.pal[tone]).multiplyScalar(s.shade * glow))
      // ---- the door opens, its own way
      if (k > 0) {
        const r = Math.hypot(s.cx, s.cy) || 1, dx = s.cx / r, dy = s.cy / r
        if (reduced) sc = 1 - k
        else switch (this.style) {
          case 0: { // iris: one full turn of the star, shards retract outward, core first
            const u = clamp01((k - 0.22 * s.rn) / 0.78), m = smooth(u)
            phi = TAU * smooth(k)
            px += dx * 2.4 * m; py += dy * 2.4 * m
            sc = 1 - smooth(clamp01((u - 0.3) / 0.7))
            break
          }
          case 1: { // flip wave: a full flip on the spoke, round the clock, then out and gone
            const u = clamp01((k - 0.3 * s.clock) / 0.7), m = smooth(clamp01((u - 0.45) / 0.55))
            _ax.set(Math.cos(s.ang), Math.sin(s.ang), 0)
            _q.setFromAxisAngle(_ax, TAU * smooth(u))
            px += dx * 1.2 * m; py += dy * 1.2 * m; pz += 0.3 * Math.sin(Math.PI * u)
            sc = 1 - smooth(clamp01((u - 0.25) / 0.6))
            break
          }
          case 2: { // counter rings: alternate rings turn a full circle each way and spread
            phi = (s.ring % 2 ? -1 : 1) * TAU * smooth(clamp01((k - 0.05 * s.ring) / 0.85))
            const m = smooth(clamp01((k - 0.22) / 0.78))
            px += dx * 2.0 * m; py += dy * 2.0 * m
            sc = 1 - smooth(clamp01((k - 0.4) / 0.6))
            break
          }
          case 3: { // vortex: a full turn with a twist (the core runs ahead), drawn back and out
            const kk = smooth(k), m = smooth(clamp01((k - 0.18) / 0.82))
            phi = TAU * kk + 1.7 * (1 - s.rn) * Math.sin(Math.PI * kk)
            px += dx * 1.5 * m; py += dy * 1.5 * m; pz -= 2.6 * m
            _q.setFromAxisAngle(X, 1.1 * m)
            sc = 1 - smooth(clamp01((k - 0.35) / 0.65))
            break
          }
          case 4: { // tile spin: row by row from the top, a full spin on the centre, then out to the side
            const u = clamp01((k - 0.3 * (D - s.cy) / (2 * D)) / 0.7), side = Math.sign(s.cx) || 1
            _q.setFromAxisAngle(Y, side * TAU * smooth(clamp01(u / 0.65)))
            px += side * 4.4 * smooth(clamp01((u - 0.4) / 0.6))
            sc = 1 - smooth(clamp01((u - 0.55) / 0.45))
            break
          }
          case 5: { // shatter: from the core outward, a full tumble, falling back and out
            const u = clamp01((k - 0.25 * s.rn) / 0.75), m = smooth(u)
            _ax.set(-dy, dx, 0.45).normalize()
            _q.setFromAxisAngle(_ax, TAU * m)
            px += dx * 2.0 * m; py += dy * 2.0 * m - 0.8 * m * m; pz -= 2.2 * m
            sc = 1 - smooth(clamp01((u - 0.4) / 0.6))
            break
          }
        }
      }
      // turn the whole pattern by phi about the door centre
      if (phi) {
        const c = Math.cos(phi), sn = Math.sin(phi)
        const x = px * c - py * sn; py = px * sn + py * c; px = x
        _q.premultiply(_q2.setFromAxisAngle(Z, phi))
      }
      _pose.compose(_pos.set(px, py, pz), _q, _scl.setScalar(Math.max(0.001, sc)))
      this.mesh.setMatrixAt(i, _mx.multiplyMatrices(_pose, s.shape))
      this.mesh.setMatrixAt(shards.length + i, _mx.multiplyMatrices(_pose, s.back))
    }
    this.mesh.instanceMatrix.needsUpdate = true
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true
  }

  reset(): void {
    this.lastT = NaN
    this.solving = false
    this.opening = false
    this.update(0)
    this.solving = this.opening = false
  }
}

export class SweeperObstacle implements Obstacle {
  readonly id: string
  readonly kind = 'sweeper' as const
  readonly s: number
  readonly group = new THREE.Group()
  readonly units: GlassUnit[]
  readonly solids: Box[] = []
  private mover = new THREE.Group()
  private y = 1.62
  private period = 2.8
  private barH = 0.44
  readonly material: THREE.ShaderMaterial
  /** machinery: gears on the carriages (turn as the bar rides), piston rods (reach up to the bar) */
  private gears: THREE.Mesh[] = []
  private rods: THREE.Mesh[] = []

  constructor(readonly data: PlacedExtra, mats: Materials) {
    this.id = data.id
    this.s = data.s
    this.group.position.z = -this.s
    // one of three builds: a rack-and-pinion lift, a pair of pistons that push the bar, or warning-banded posts
    const look = lookOf(this.id, data.look)
    for (const sx of [-1, 1]) {
      if (look === 0) { const rk = rack(mats, 3.1, -sx); rk.position.set(sx * 3.62, 1.65, 0.12); this.group.add(rk) }
      if (look === 1) {
        const p = piston(mats, 0.5, 0.13)
        p.group.position.set(sx * 3.3, 0, -0.22)
        this.group.add(p.group)
        this.rods.push(p.rod)
      }
      if (look === 2) for (const y of [0.35, 3.0]) { const b = band(mats, 0.2, 0.3, 0.2); b.position.set(sx * 3.62, y, 0); this.group.add(b) }
      if (look !== 1) {
        const g = gear(mats, 0.16, 10, 0.07)
        g.position.set(sx * 3.5, 0, 0.16)
        this.mover.add(g)
        this.gears.push(g)
      }
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.1, 3.3, 0.1), mats.rail)
      post.position.set(sx * 3.62, 1.65, 0)
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.06, 0.2), mats.metal)
      cap.position.set(sx * 3.62, 3.32, 0)
      this.group.add(post, cap, strip(mats, 0.02, 3.2, 0.02, sx * 3.56, 1.65, 0.06))
      this.solids.push(axisBox(sx * 3.62, 1.65, -this.s, 0.05, 1.65, 0.05))
      const collar = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.5, 0.2), mats.metal)
      collar.position.set(sx * 3.5, 0, 0)
      this.mover.add(collar)
    }
    const v = SWEEP[(data.variant ?? 0) % SWEEP.length]
    this.period = data.periodSec ?? v.period
    this.material = mats.glass(3.3, v.h / 2, true)
    this.barH = v.h
    const bar = new THREE.Mesh(new THREE.BoxGeometry(6.6, v.h, 0.08), this.material)
    bar.renderOrder = 2
    this.mover.add(bar)
    this.group.add(this.mover)
    this.units = [{
      id: this.id, kind: 'bar', intact: true, visual: bar, sheet: bar, w: 6.6, h: v.h, t: 0.08,
      box: axisBox(0, 1.62, -this.s, 3.32, v.h / 2 + 0.03, 0.06), body: axisBox(0, 1.62, -this.s, 3.3, v.h / 2, 0.04), owner: this, material: this.material,
    }]
    this.update(0)
  }
  x(): number { return 0 }
  /** the bar becomes a long prism crystal in this outline */
  setShape(kind: ShapeKind): void {
    const u = this.units[0]
    const pts = shapePts(kind, 3.3, this.barH / 2)
    ;(u.sheet as THREE.Mesh).geometry = prismGeometry(pts, 0.12, 0.03)
    this.material.uniforms.uEdge.value = edgeVectors(pts)
    u.shape = pts
    u.t = 0.12
  }
  update(t: number): void {
    const P = this.period
    this.y = 1.62 + 1.05 * Math.sin((2 * Math.PI * (t - this.data.crossingSec)) / P)
    this.mover.position.y = this.y
    this.gears.forEach((g, i) => { g.rotation.z = (i ? -1 : 1) * this.y / 0.16 })
    for (const r of this.rods) pistonTo(r, 0.5, this.y - 0.1)
    const u = this.units[0]
    u.box.cy = this.y; u.body.cy = this.y
  }
  reset(): void {
    for (const u of this.units) { u.intact = true; u.visual.visible = true }
    this.material.uniforms.uFade.value = 1
  }
}

const PIVOT_Y = 5.6, ARM = 3.3
/** each sweeper and pendulum on the course has its own size and rhythm */
const SWEEP = [{ h: 0.44, period: 2.8 }, { h: 0.62, period: 2.5 }, { h: 0.34, period: 3.1 }, { h: 0.52, period: 2.6 }]
const SWING = [{ w: 1.52, h: 2.32, period: 3.2 }, { w: 2.1, h: 1.9, period: 2.9 }, { w: 1.2, h: 2.64, period: 3.5 }]
export class PendulumObstacle implements Obstacle {
  readonly id: string
  readonly kind = 'pendulum' as const
  readonly s: number
  readonly group = new THREE.Group()
  readonly units: GlassUnit[]
  readonly solids: Box[] = []
  private pivot = new THREE.Group()
  private a = 0
  private period = 3.2
  private rods: THREE.Mesh[] = []
  private size = { w: 1.52, h: 2.32 }
  readonly material: THREE.ShaderMaterial
  /** gears driven by the swing (rotation = angle x ratio) */
  private gears: { m: THREE.Object3D; k: number }[] = []

  constructor(readonly data: PlacedExtra, mats: Materials) {
    this.id = data.id
    this.s = data.s
    this.group.position.z = -this.s
    // a beam high over the deck on two tall posts
    const beam = new THREE.Mesh(new THREE.BoxGeometry(8.2, 0.3, 0.34), mats.rail)
    beam.position.set(0, PIVOT_Y + 0.2, 0)
    this.group.add(beam, strip(mats, 7.8, 0.03, 0.03, 0, PIVOT_Y + 0.03, 0.18))
    for (const sx of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, PIVOT_Y + 0.35, 0.14), mats.rail)
      post.position.set(sx * 3.95, (PIVOT_Y + 0.35) / 2, 0)
      this.group.add(post)
      this.solids.push(axisBox(sx * 3.95, (PIVOT_Y + 0.35) / 2, -this.s, 0.07, (PIVOT_Y + 0.35) / 2, 0.07))
    }
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.4, 20).rotateX(Math.PI / 2), mats.metal)
    hub.position.y = PIVOT_Y
    this.group.add(hub)
    // the drive: a big gear on the pivot turning with the swing, and (one of three builds) a drive gear on the beam,
    // a pair of idlers either side, or a bolted flywheel; warning bands low on the posts
    const look = lookOf(this.id, data.look)
    const R = look === 2 ? 0.5 : 0.42
    const big = gear(mats, R, look === 2 ? 16 : 13, 0.08)
    big.position.set(0, PIVOT_Y, -0.26)
    this.group.add(big); this.gears.push({ m: big, k: 1 })
    const pair = look === 1 ? [-1, 1] : look === 0 ? [1] : []
    for (const sx of pair) {
      const r2 = 0.2, g = gear(mats, r2, 8, 0.07, true)
      g.position.set(sx * (R + r2 + 0.03), PIVOT_Y + 0.04, -0.26)
      this.group.add(g); this.gears.push({ m: g, k: -R / r2 })
    }
    if (look === 2) { const b = bolts(mats, R * 0.62, 6); b.position.set(0, PIVOT_Y, -0.2); this.group.add(b); this.gears.push({ m: b, k: 1 }) }
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.46, 16).rotateX(Math.PI / 2), mechMats(mats).amber)
    cap.position.y = PIVOT_Y
    this.group.add(cap)
    for (const sx of [-1, 1]) { const b = band(mats, 0.2, 0.5, 0.2); b.position.set(sx * 3.95, 0.4, 0); this.group.add(b) }
    this.pivot.position.y = PIVOT_Y
    for (const sx of [-1, 1]) {
      const rod = new THREE.Mesh(new THREE.BoxGeometry(0.04, ARM - 1.15, 0.04), mats.metal)
      rod.position.set(sx * 0.55, -(ARM - 1.15) / 2, 0)
      this.pivot.add(rod)
      this.rods.push(rod)
    }
    const v = SWING[(data.variant ?? 0) % SWING.length]
    this.period = data.periodSec ?? v.period
    this.material = mats.glass(v.w / 2, v.h / 2, true)
    this.size = { w: v.w, h: v.h }
    const blade = new THREE.Mesh(new THREE.BoxGeometry(v.w, v.h, 0.07), this.material)
    blade.position.y = -ARM
    blade.renderOrder = 2
    this.pivot.add(blade)
    this.group.add(this.pivot)
    this.units = [{
      id: this.id, kind: 'blade', intact: true, visual: blade, sheet: blade, w: v.w, h: v.h, t: 0.07,
      box: zBox(0, PIVOT_Y - ARM, -this.s, 0, v.w / 2 + 0.02, v.h / 2 + 0.02, 0.06), body: zBox(0, PIVOT_Y - ARM, -this.s, 0, v.w / 2, v.h / 2, 0.035), owner: this, material: this.material,
    }]
    this.update(0)
  }
  x(): number { return Math.sin(this.a) * ARM }
  /** the blade becomes a prism crystal in this outline (flat-topped: the rods hold its top edge) */
  setShape(kind: ShapeKind): void {
    const u = this.units[0]
    const pts = shapePts(kind, this.size.w / 2, this.size.h / 2)
    ;(u.sheet as THREE.Mesh).geometry = prismGeometry(pts, 0.12, 0.03)
    this.material.uniforms.uEdge.value = edgeVectors(pts)
    u.shape = pts
    u.t = 0.12
    const [x0, x1] = edgeSpan(pts, true)
    const rx = Math.min(0.55, Math.max(Math.abs(x0), Math.abs(x1)) * 0.8)
    this.rods.forEach((r, i) => { r.position.x = (i ? 1 : -1) * rx })
  }
  update(t: number): void {
    const P = this.period
    const a = 0.55 * Math.sin((2 * Math.PI * (t - this.data.crossingSec)) / P)
    this.a = a
    this.pivot.rotation.z = a
    for (const g of this.gears) g.m.rotation.z = a * 2.2 * g.k
    const c = Math.cos(a), s = Math.sin(a)
    for (const b of [this.units[0].box, this.units[0].body]) {
      b.cx = s * ARM; b.cy = PIVOT_Y - c * ARM
      b.ux = c; b.uy = s; b.vx = -s; b.vy = c
    }
  }
  reset(): void {
    for (const u of this.units) { u.intact = true; u.visual.visible = true }
    this.material.uniforms.uFade.value = 1
  }
}
