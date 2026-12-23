// Every live projectile is drawn as a steel sphere (instanced) exactly the size of its 0.075 m collision sphere, so
// what the player sees touch the glass is what hits it, with electricity crawling over it: jagged arcs hugging the
// ball and an electric wave crackling back along its path (re-forked every 40 ms; held still with reduced motion). It
// is drawn between its last two simulation steps (the frame's
// interpolation), with a short tapered trail through its true recent positions to keep it readable in flight. Balls
// that come down on the deck keep rolling, slow to a stop and lie there until the camera has passed them (visual only).
import * as THREE from 'three'
import type { Materials } from './materials.ts'
import { BOLT_VERT, BOLT_FRAG } from './breach.ts'
import { BALL_R, TRAIL_N, type Ball } from '../game/sim.ts'
import { FLOOR_Y, TUNNEL_HALF_W } from '../core/route.ts'

export const MAX_BALLS = 72
/** drawn radius (m): the simulation's sphere */
export const BALL_VIS_R = BALL_R
/** the trail's segments per ball (through its history), each narrower and fainter than the last */
const SEGS = TRAIL_N - 1
const TAPER = 0.7
const MAX_REST = 40
const DECK_HALF = TUNNEL_HALF_W - 0.2

interface Rest { p: THREE.Vector3; v: THREE.Vector3; alive: boolean }

export class BallView {
  private spheres: THREE.InstancedMesh
  private pulses: THREE.InstancedMesh
  private trails: THREE.InstancedMesh
  /** the electricity over the live balls: soft camera-facing strips (white core in electric cyan), additive */
  private arcPos = new Float32Array(ARC_Q * 18)
  private arcSide = new Float32Array(ARC_Q * 6)
  private arcI = new Float32Array(ARC_Q * 6)
  private arcGeo = new THREE.BufferGeometry()
  private nq = 0
  /** the live balls drawn this frame: where (x, y, z), their heading (x, y, z) and their radius (negative: barely moving) */
  private live = new Float32Array(MAX_BALLS * 7)
  private nl = 0
  private m = new THREE.Matrix4()
  private q = new THREE.Quaternion()
  private sc = new THREE.Vector3()
  private n = 0
  private np = 0
  private nt = 0
  private rest: Rest[] = []
  private restNext = 0
  /** is there deck under (x, z)? */
  deck: (x: number, z: number) => boolean = () => true

  constructor(scene: THREE.Scene, mats: Materials) {
    const g = new THREE.SphereGeometry(BALL_VIS_R, 24, 16)
    this.spheres = new THREE.InstancedMesh(g, mats.forInstancing(mats.ball), MAX_BALLS + MAX_REST)
    this.pulses = new THREE.InstancedMesh(g, mats.ballPulse, MAX_BALLS)
    // a unit segment from its head (radius 1) to its tail (TAPER) along +z, scaled per instance
    const tg = new THREE.CylinderGeometry(1, TAPER, 1, 10, 1, true).translate(0, -0.5, 0).rotateX(-Math.PI / 2)
    const tm = new THREE.MeshBasicMaterial({ color: '#FFFFFF', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })
    this.trails = new THREE.InstancedMesh(tg, tm, MAX_BALLS * SEGS)
    this.trails.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_BALLS * SEGS * 3), 3)
    this.trails.instanceColor.setUsage(THREE.DynamicDrawUsage)
    for (const im of [this.spheres, this.pulses, this.trails]) { im.count = 0; im.frustumCulled = false; im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(im) }
    this.trails.renderOrder = 5
    this.arcGeo.setAttribute('position', new THREE.BufferAttribute(this.arcPos, 3))
    this.arcGeo.setAttribute('aSide', new THREE.BufferAttribute(this.arcSide, 1))
    this.arcGeo.setAttribute('aI', new THREE.BufferAttribute(this.arcI, 1))
    this.arcGeo.setDrawRange(0, 0)
    const arcs = new THREE.Mesh(this.arcGeo, new THREE.ShaderMaterial({
      vertexShader: BOLT_VERT, fragmentShader: BOLT_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uOp: { value: 1 }, uGlow: { value: new THREE.Color('#38E8FF') } },
    }))
    arcs.frustumCulled = false
    arcs.renderOrder = 6
    scene.add(arcs)
    for (let i = 0; i < MAX_REST; i++) this.rest.push({ p: new THREE.Vector3(), v: new THREE.Vector3(), alive: false })
  }

  /** a ball left the simulation on the deck: let it roll on as scenery */
  settle(p: THREE.Vector3, v: THREE.Vector3): void {
    if (Math.abs(p.x) > DECK_HALF - BALL_VIS_R || p.y > FLOOR_Y + 0.6 || p.y < FLOOR_Y - 0.3 || !this.deck(p.x, p.z)) return
    const r = this.rest[this.restNext]
    this.restNext = (this.restNext + 1) % MAX_REST
    r.p.set(p.x, FLOOR_Y + BALL_VIS_R, p.z)
    r.v.set(v.x, 0, v.z)
    r.alive = true
  }
  clearRest(): void { for (const r of this.rest) r.alive = false }

  begin(): void { this.n = 0; this.np = 0; this.nt = 0; this.nl = 0 }
  /** a live ball, drawn `alpha` of the way from its last step to this one */
  add(b: Ball, alpha: number): void {
    const pulse = b.pulse
    const im = pulse ? this.pulses : this.spheres
    const i = pulse ? this.np++ : this.n++
    if (i >= MAX_BALLS) return
    const t = b.trail
    const has = b.nTrail > 0
    _p.set(has ? t[0] + (b.p.x - t[0]) * alpha : b.p.x, has ? t[1] + (b.p.y - t[1]) * alpha : b.p.y, has ? t[2] + (b.p.z - t[2]) * alpha : b.p.z)
    // never drawn sunk into the deck
    if (_p.y < FLOOR_Y + BALL_VIS_R && _p.y > FLOOR_Y - 0.2) _p.y = FLOOR_Y + BALL_VIS_R
    this.m.makeTranslation(_p.x, _p.y, _p.z)
    if (pulse) this.m.scale(this.sc.setScalar(1.3))
    im.setMatrixAt(i, this.m)
    if (this.nl < MAX_BALLS) {
      const sp = b.v.length() || 1, o = this.nl * 7
      this.live.set([_p.x, _p.y, _p.z, b.v.x / sp, b.v.y / sp, b.v.z / sp, BALL_VIS_R * (pulse ? 1.3 : 1) * (sp > 4 ? 1 : -1)], o)
      this.nl++
    }
    // the trail: from the drawn ball back through the true positions, tapering and fading (only once it is moving)
    if (b.v.lengthSq() < 16) return
    let r = BALL_VIS_R * 0.85, c = 0.55
    _a.copy(_p)
    for (let k = 0; k < Math.min(SEGS, b.nTrail); k++) {
      if (this.nt >= MAX_BALLS * SEGS) return
      _b.set(t[k * 3], t[k * 3 + 1], t[k * 3 + 2])
      const len = _d.subVectors(_a, _b).length()
      if (len < 1e-4 || len > 2) break // a bounce off the deck or a jump: no streak across it
      this.q.setFromUnitVectors(_z, _d.multiplyScalar(-1 / len))
      this.sc.set(r, r, len)
      this.m.compose(_a, this.q, this.sc)
      this.trails.setMatrixAt(this.nt, this.m)
      this.trails.setColorAt(this.nt, _col.setRGB(c * 0.86, c * 0.94, c))
      this.nt++
      _a.copy(_b)
      r *= TAPER; c *= 0.62
    }
  }
  /** rolling balls: friction, the deck's edge, and the camera passing them (camZ) */
  end(dt: number, camZ: number): void {
    const k = Math.exp(-1.3 * dt)
    let n = Math.min(this.n, MAX_BALLS)
    for (const r of this.rest) {
      if (!r.alive) continue
      r.v.multiplyScalar(k)
      r.p.addScaledVector(r.v, dt)
      if (r.p.z > camZ + 1 || Math.abs(r.p.x) > DECK_HALF || !this.deck(r.p.x, r.p.z)) { r.alive = false; continue }
      this.m.makeTranslation(r.p.x, r.p.y, r.p.z)
      this.spheres.setMatrixAt(n++, this.m)
    }
    this.spheres.count = n
    this.pulses.count = Math.min(this.np, MAX_BALLS)
    this.trails.count = this.nt
    this.spheres.instanceMatrix.needsUpdate = true
    this.pulses.instanceMatrix.needsUpdate = true
    this.trails.instanceMatrix.needsUpdate = true
    if (this.trails.instanceColor) this.trails.instanceColor.needsUpdate = true
  }
  /** the electricity over this frame's live balls, in the plane facing the camera: three jagged arcs hugging each
   *  ball, two short sparks leaping off it, and a crackling wave back along its path while it flies */
  electric(camera: THREE.Camera, t: number, reduced: boolean): void {
    camera.updateMatrixWorld()
    const e = camera.matrixWorld.elements
    _rt.set(e[0], e[1], e[2]); _up.set(e[4], e[5], e[6])
    this.nq = 0
    const L = this.live
    for (let i = 0; i < this.nl; i++) {
      const o = i * 7, R = Math.abs(L[o + 6]), moving = L[o + 6] > 0
      _c.set(L[o], L[o + 1], L[o + 2])
      const seed = (reduced ? 0 : Math.floor(t / FORK)) * 7919 + i * 131
      // arcs over the ball
      for (let a = 0; a < 3; a++) {
        const a0 = hash(seed + a * 17) * Math.PI * 2, span = 1.3 + hash(seed + a * 23) * 1.2, n = 8
        const pts: [number, number][] = []
        for (let k = 0; k < n; k++) {
          const ang = a0 + (span * k) / (n - 1), rr = R * (1.08 + (k === 0 || k === n - 1 ? 0 : (hash(seed + a * 31 + k) - 0.3) * 0.55))
          pts.push([Math.cos(ang) * rr, Math.sin(ang) * rr])
        }
        this.strip(pts, R * 0.3, 1)
      }
      // sparks leaping off it
      for (let s = 0; s < 2; s++) {
        const ang = hash(seed + 97 + s * 13) * Math.PI * 2, len = R * (1.9 + hash(seed + 101 + s) * 1.4), j = (hash(seed + 103 + s) - 0.5) * R * 0.7
        const ca = Math.cos(ang), sa = Math.sin(ang)
        this.strip([[ca * R, sa * R], [ca * (R + len) * 0.55 - sa * j, sa * (R + len) * 0.55 + ca * j], [ca * (R + len), sa * (R + len)]], R * 0.24, 0.85)
      }
      // the wave back along its path (the heading seen on screen)
      if (moving) {
        const hx = L[o + 3] * _rt.x + L[o + 4] * _rt.y + L[o + 5] * _rt.z, hy = L[o + 3] * _up.x + L[o + 4] * _up.y + L[o + 5] * _up.z
        const hl = Math.hypot(hx, hy)
        if (hl > 0.15) {
          // a zigzag wave travelling back from the ball (its phase runs with time), roughened on each fork
          const dx = -hx / hl, dy = -hy / hl, len = Math.min(0.7, 0.18 + hl * 0.6), n = 14, pts: [number, number][] = [], ii: number[] = []
          const ph = reduced ? 0 : t * 38
          for (let k = 0; k < n; k++) {
            const f = k / (n - 1), env = k === 0 ? 0 : Math.min(1, f * 4) * (1 - f * 0.35)
            const jj = (Math.sin(f * Math.PI * 5 - ph) * 1.1 + (hash(seed + 211 + k) - 0.5) * 0.9) * R * env
            pts.push([dx * (R + len * f) - dy * jj, dy * (R + len * f) + dx * jj]); ii.push(1 - f * 0.8)
          }
          this.strip(pts, R * 0.3, 1, ii)
        }
      }
    }
    for (const n of ['position', 'aSide', 'aI']) (this.arcGeo.getAttribute(n) as THREE.BufferAttribute).needsUpdate = true
    this.arcGeo.setDrawRange(0, this.nq * 6)
  }
  /** one soft strip through 2D points (about the ball at _c, in the camera's plane), w wide */
  private strip(pts: [number, number][], w: number, inten: number, ii?: number[]): void {
    const n = pts.length, hw = w / 2, P = this.arcPos, S = this.arcSide, I = this.arcI
    for (let i = 1; i < n && this.nq < ARC_Q; i++, this.nq++) {
      const a = pts[i - 1], b = pts[i], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1
      const nx = (-dy / l) * hw, ny = (dx / l) * hw
      const v = (x: number, y: number) => [_c.x + _rt.x * x + _up.x * y, _c.y + _rt.y * x + _up.y * y, _c.z + _rt.z * x + _up.z * y]
      const q = this.nq * 18, i0 = inten * (ii ? ii[i - 1] : 1), i1 = inten * (ii ? ii[i] : 1)
      P.set([...v(a[0] + nx, a[1] + ny), ...v(a[0] - nx, a[1] - ny), ...v(b[0] - nx, b[1] - ny), ...v(a[0] + nx, a[1] + ny), ...v(b[0] - nx, b[1] - ny), ...v(b[0] + nx, b[1] + ny)], q)
      S.set([1, -1, -1, 1, -1, 1], this.nq * 6)
      I.set([i0, i0, i1, i0, i1, i1], this.nq * 6)
    }
  }
}
/** the most strips of electricity in a frame */
const ARC_Q = MAX_BALLS * 40
/** the electricity re-forks this often (s) */
const FORK = 0.04
function hash(n: number): number { const x = Math.sin(n * 12.9898 + 78.233) * 43758.5453; return x - Math.floor(x) }
const _rt = new THREE.Vector3(), _up = new THREE.Vector3(), _c = new THREE.Vector3()
const _z = new THREE.Vector3(0, 0, 1), _d = new THREE.Vector3(), _p = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3()
const _col = new THREE.Color()
