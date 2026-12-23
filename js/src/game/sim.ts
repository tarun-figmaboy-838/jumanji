// Projectile flight at a fixed 1/120 s step. Every ball is a 0.075 m sphere launched at 34 m/s under 9.8 m/s² (a vector:
// it turns in the gravity chambers). Each step sweeps the ball against intact glass (oriented boxes, swept in their own moving frame), opaque solids and the
// deck; the earliest contact wins. Crystals and boost rings are pierced: everything touched before the first
// blocking contact counts once. Glass is marked broken the moment it is touched, before any effect plays. A ball
// that has not stopped is removed after 1.8 s of flight. Guided balls (gate switches, the practice throw) follow a
// fixed curve and report their arrival.
import * as THREE from 'three'
import { sweepBox, sweepMoving, sweepSphere, type Box } from './collide.ts'
import { FLOOR_Y } from '../core/route.ts'

export const BALL_R = 0.075
export const LAUNCH_SPEED = 34
export const GRAVITY = 9.8 // Earth's, the same as the shards (5.5 made the balls float)
export const MAX_FLIGHT = 1.8
export const STEP = 1 / 120

export interface SimUnit { id: string; intact: boolean; box: Box; prev: Box; shape: number[] }
export interface SimPickup { id: string; alive: boolean; radius: number; group: THREE.Object3D }
export interface SimRing extends SimPickup { enabled: boolean }

export interface Guide { a: THREE.Vector3; c: THREE.Vector3; b: THREE.Vector3; dur: number; t: number; onArrive: (b: Ball) => void }
export interface Ball {
  p: THREE.Vector3
  v: THREE.Vector3
  age: number
  /** a Burst pulse ball (until its first glass contact) */
  pulse: boolean
  guide: Guide | null
  dead: boolean
  glassHits: number
  /** its true positions at the last TRAIL_N steps, newest first (x, y, z): the render interpolates from the newest and
   *  the trail is drawn through them */
  trail: Float32Array
  nTrail: number
}
/** steps of position history kept per ball */
export const TRAIL_N = 5
export interface SimHooks<U extends SimUnit, C extends SimPickup, R extends SimRing> {
  /** the ball met this glass at `at` (world) and `local` (the part's own u, v, w at contact). 'miss': it met an empty
   *  corner of the part's box and flies on; otherwise the glass broke (consumed once) and the ball goes on, slowed */
  glass(unit: U, at: THREE.Vector3, dir: THREE.Vector3, ball: Ball, local: number[]): 'miss' | void
  crystal(c: C, ball: Ball): void
  ring(r: R, ball: Ball): void
  bounce(at: THREE.Vector3, speed: number): void
  /** the ball met an opaque solid (before it bounces): 'stop' ends the ball there (a shot at a gate's drawings) */
  solid?(box: Box, at: THREE.Vector3, v: THREE.Vector3, ball: Ball): 'stop' | void
}

export class Sim<U extends SimUnit, C extends SimPickup, R extends SimRing> {
  balls: Ball[] = []
  /** gravity (m/s^2): straight down, except in a gravity chamber, where it turns with the drone (always 9.8 long) */
  gravity = new THREE.Vector3(0, -GRAVITY, 0)
  units: U[] = []
  crystals: C[] = []
  rings: R[] = []
  solids: Box[] = []
  /** is there floor under (x, z)? */
  deck: (x: number, z: number) => boolean = () => true
  /** the tunnel's side walls and roof, where z is inside the tunnel (null: open hall) */
  walls: { halfW: number; roof: number; inside: (z: number) => boolean } | null = null
  /** a free ball leaves the simulation (its flight time is up): where it was and how it moved */
  onExpire: ((p: THREE.Vector3, v: THREE.Vector3) => void) | null = null
  private pool: Ball[] = []

  private hooks: SimHooks<U, C, R>
  constructor(hooks: SimHooks<U, C, R>) { this.hooks = hooks }

  private take(): Ball {
    const b = this.pool.pop() ?? { p: new THREE.Vector3(), v: new THREE.Vector3(), age: 0, pulse: false, guide: null, dead: false, glassHits: 0, trail: new Float32Array(TRAIL_N * 3), nTrail: 0 }
    b.age = 0; b.pulse = false; b.guide = null; b.dead = false; b.glassHits = 0; b.nTrail = 0
    this.balls.push(b)
    return b
  }
  spawn(p: THREE.Vector3, v: THREE.Vector3, pulse = false): Ball {
    const b = this.take()
    b.p.copy(p); b.v.copy(v); b.pulse = pulse
    return b
  }
  /** a ball on a fixed quadratic curve a -> b (control point lifted), arriving after `dur` s */
  guided(a: THREE.Vector3, b: THREE.Vector3, dur: number, onArrive: (b: Ball) => void, lift = 0.18): Ball {
    const ball = this.take()
    const c = a.clone().lerp(b, 0.5)
    c.y += lift + a.distanceTo(b) * 0.04
    ball.guide = { a: a.clone(), b: b.clone(), c, dur, t: 0, onArrive }
    ball.p.copy(a)
    ball.v.copy(b).sub(a).divideScalar(dur)
    return ball
  }
  /** free balls still flying (guided ones excluded) */
  inFlight(): number { let n = 0; for (const b of this.balls) if (!b.dead && !b.guide) n++; return n }
  clear(): void { for (const b of this.balls) this.pool.push(b); this.balls.length = 0 }

  step(h: number): void {
    for (const b of this.balls) {
      if (b.dead) continue
      b.age += h
      // remember where it was before this step (for the render's interpolation and the trail; never read back here)
      b.trail.copyWithin(3, 0, (TRAIL_N - 1) * 3)
      b.trail[0] = b.p.x; b.trail[1] = b.p.y; b.trail[2] = b.p.z
      b.nTrail = Math.min(TRAIL_N, b.nTrail + 1)
      if (b.guide) { this.stepGuide(b, h); continue }
      if (b.age > MAX_FLIGHT || b.p.y < FLOOR_Y - 8) { if (b.p.y > FLOOR_Y - 8) this.onExpire?.(b.p, b.v); b.dead = true; continue }
      this.stepFree(b, h)
    }
    // compact
    let w = 0
    for (let i = 0; i < this.balls.length; i++) {
      const b = this.balls[i]
      if (b.dead) this.pool.push(b)
      else this.balls[w++] = b
    }
    this.balls.length = w
  }

  private stepGuide(b: Ball, h: number): void {
    const g = b.guide!
    g.t += h
    const k = Math.min(1, g.t / g.dur)
    const u = 1 - k
    const prev = _q.copy(b.p)
    b.p.set(0, 0, 0).addScaledVector(g.a, u * u).addScaledVector(g.c, 2 * u * k).addScaledVector(g.b, k * k)
    b.v.copy(b.p).sub(prev).divideScalar(h)
    if (k >= 1) { b.dead = true; g.onArrive(b) }
  }

  private stepFree(b: Ball, h: number): void {
    const p0 = b.p, v = b.v, g = this.gravity
    const p1 = _p1.set(p0.x + v.x * h + 0.5 * g.x * h * h, p0.y + v.y * h + 0.5 * g.y * h * h, p0.z + v.z * h + 0.5 * g.z * h * h)
    // earliest blocking contact
    let tBest = 2, kind = 0, nx = 0, ny = 0, nz = 0
    let unit: U | null = null
    let solid: Box | null = null
    for (const u of this.units) {
      if (!u.intact) continue
      const hit = sweepMoving(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z, BALL_R, u.prev, u.box, _lc)
      if (hit && hit.t < tBest) { tBest = hit.t; kind = 1; unit = u; nx = hit.nx; ny = hit.ny; nz = hit.nz; _local[0] = _lc[0]; _local[1] = _lc[1]; _local[2] = _lc[2] }
    }
    for (const s of this.solids) {
      const hit = sweepBox(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z, BALL_R, s)
      if (hit && hit.t < tBest) { tBest = hit.t; kind = 2; unit = null; solid = s; nx = hit.nx; ny = hit.ny; nz = hit.nz }
    }
    const fl = FLOOR_Y + BALL_R // the tunnel's floor (the drone floats on the section's centre line, well above it)
    if (p1.y < fl && v.y < 0 && p0.y >= fl - 1e-6) {
      const t = (p0.y - fl) / (p0.y - p1.y)
      const x = p0.x + (p1.x - p0.x) * t, z = p0.z + (p1.z - p0.z) * t
      if (t < tBest && this.deck(x, z)) { tBest = t; kind = 3; unit = null; nx = 0; ny = 1; nz = 0 }
    }
    // the tunnel's walls and roof (when inside it): a ball glances off them
    const W = this.walls
    if (W) {
      for (const sd of [-1, 1]) {
        const lim = W.halfW - BALL_R
        if (sd * p1.x > lim && sd * p0.x <= lim + 1e-6 && sd * v.x > 0 && W.inside(p0.z)) {
          const t = (lim - sd * p0.x) / (sd * (p1.x - p0.x))
          if (t < tBest) { tBest = t; kind = 4; unit = null; nx = -sd; ny = 0; nz = 0 }
        }
      }
      const top = W.roof - BALL_R
      if (p1.y > top && p0.y <= top + 1e-6 && v.y > 0 && W.inside(p0.z)) {
        const t = (top - p0.y) / (p1.y - p0.y)
        if (t < tBest) { tBest = t; kind = 4; unit = null; nx = 0; ny = -1; nz = 0 }
      }
    }
    const tLimit = Math.min(1, tBest)
    // pierced pickups before the blocking contact
    for (const c of this.crystals) {
      if (!c.alive) continue
      const cp = c.group.position
      const t = sweepSphere(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z, cp.x, cp.y, cp.z, c.radius + BALL_R)
      if (t !== null && t <= tLimit) this.hooks.crystal(c, b)
    }
    for (const r of this.rings) {
      if (!r.alive || !r.enabled) continue
      const rp = r.group.position
      const t = sweepSphere(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z, rp.x, rp.y, rp.z, r.radius + BALL_R)
      if (t !== null && t <= tLimit) this.hooks.ring(r, b)
    }
    if (kind === 0) {
      p0.copy(p1)
      v.addScaledVector(g, h)
      return
    }
    // move to the contact
    const t = Math.max(0, tBest)
    p0.set(p0.x + (p1.x - p0.x) * t, p0.y + (p1.y - p0.y) * t, p0.z + (p1.z - p0.z) * t)
    v.addScaledVector(g, h * t)
    if (kind === 1 && unit) {
      unit.intact = false // resolved before any effect
      _d.copy(v).normalize()
      b.glassHits++
      const res = this.hooks.glass(unit, _at.copy(p0), _d, b, _local)
      if (res === 'miss') {
        // an empty corner: finish the step as if nothing were there
        unit.intact = true
        b.glassHits--
        p0.copy(_p1)
        v.addScaledVector(g, h * (1 - t))
        return
      }
      b.pulse = false
      // through the glass, slowed
      v.multiplyScalar(0.55)
      return
    }
    if (kind === 2 && solid && this.hooks.solid?.(solid, _at.copy(p0), v, b) === 'stop') { b.dead = true; return }
    // bounce off an opaque solid or the deck
    const vn = v.x * nx + v.y * ny + v.z * nz
    if (vn < 0) {
      const e = kind === 3 ? 0.42 : 0.3
      v.x -= (1 + e) * vn * nx; v.y -= (1 + e) * vn * ny; v.z -= (1 + e) * vn * nz
      v.multiplyScalar(kind === 3 ? 0.78 : 0.7)
    }
    p0.x += nx * 0.003; p0.y += ny * 0.003; p0.z += nz * 0.003
    this.hooks.bounce(_at.copy(p0), Math.abs(vn))
  }
}
const _p1 = new THREE.Vector3(), _d = new THREE.Vector3(), _at = new THREE.Vector3(), _q = new THREE.Vector3()
const _lc = [0, 0, 0], _local = [0, 0, 0]
