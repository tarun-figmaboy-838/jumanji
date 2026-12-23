// The opening flight: one continuous drone shot, 15 s, from high above the facility to the first-person pose.
//   0-3 s    aerial establishing: a three-quarter view of the whole facility fitted to the screen (the title's frame),
//            pulling back and up
//   3-6 s    orbit: tilting toward the horizon, a 35 degree curved orbit (foreground, middle and far depth)
//   6-9 s    descent: down toward the start zone, forward between the crystal clusters and through the crystal arches
//   9-12 s   the entrance: slowing to a hover far enough back to take in the citadel gate's height, looking up at it,
//            then pushing in as the gate unlocks
//   12-15 s  through the entrance, levelling, settling at 1.7 m with a 55 degree view: at rest, no reset after
// The position follows a centripetal Catmull-Rom curve sampled by arc length; how far along it the drone is at time
// t comes from a monotone cubic through the shot times (continuous speed, ease-in from rest, a real stop). The look
// target follows its own smooth curve; the camera's rotation chases it through a damped quaternion slerp and banks
// (at most 3 degrees) with its turn rate. Damping tightens over the last 1.5 s so the hand-off is exact.
import * as THREE from 'three'
import { EYE } from '../core/route.ts'

export interface Shot { t: number; p: [number, number, number]; l: [number, number, number]; fov: number }
export const FLIGHT: Shot[] = [
  // the first frame is the title's (fitted to the screen by fitShot: these are its 16:9 values)
  { t: 0, p: [30, 184, 5], l: [7.5, 0, -122.5], fov: 50 },
  { t: 1.5, p: [11.5, 210, 18], l: [2, 0, -118], fov: 51 },
  { t: 3, p: [-48, 183, 40], l: [-12, 0, -104], fov: 53 },
  { t: 4.5, p: [-58, 150, 92], l: [-40, 0, -60], fov: 54 },
  { t: 6, p: [8, 92, 104], l: [-28, 4, -36], fov: 52 },
  { t: 7.3, p: [10, 46, 92], l: [-6, 6, -10], fov: 50 },
  { t: 8.2, p: [5, 20, 60], l: [-1, 6, -6], fov: 49 },
  { t: 9, p: [1.6, 9, 38], l: [0, 9, -6], fov: 52 },
  { t: 10.2, p: [0.3, 5.2, 27], l: [0, 15.5, -4], fov: 62 },
  { t: 11.2, p: [0, 4.2, 18], l: [0, 9, -4], fov: 60 },
  { t: 12.2, p: [0, 2.6, 3.5], l: [0, 2.4, -12], fov: 57 },
  { t: 13.2, p: [0, 1.85, -3.6], l: [0, 1.75, -22], fov: 55.5 },
  { t: 15, p: [0, EYE, -8], l: [0, EYE, -30], fov: 55 },
]
/** reduced motion: a short, level glide from the plaza (the title fades into its first frame) */
export const FLIGHT_REDUCED: Shot[] = [
  { t: 0, p: [0, 3.2, 24], l: [0, 3.0, -8], fov: 55 },
  { t: 2.6, p: [0, 2.6, 10], l: [0, 2.4, -14], fov: 55 },
  { t: 4.6, p: [0, 1.9, -2], l: [0, 1.75, -22], fov: 55 },
  { t: 6, p: [0, EYE, -8], l: [0, EYE, -30], fov: 55 },
]
/** the entrance starts to unlock this long into each flight */
export const UNLOCK_AT = { full: 10.55, reduced: 1.2 }
/** the mission line is spoken from here */
export const MISSION_AT = { full: 9.3, reduced: 0.4 }
/** the HUD fades in from here */
export const HUD_AT = { full: 13.4, reduced: 4.8 }

/** Fritsch-Carlson monotone cubic through (x, y) pairs with zero end slopes: smooth, never overshoots */
export function monotone(xs: number[], ys: number[]): (x: number) => number {
  const n = xs.length
  const d: number[] = [], m: number[] = new Array(n).fill(0)
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]))
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue }
    const a = m[i] / d[i], b = m[i + 1] / d[i], h = a * a + b * b
    if (h > 9) { const t = 3 / Math.sqrt(h); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i] }
  }
  return (x: number) => {
    if (x <= xs[0]) return ys[0]
    if (x >= xs[n - 1]) return ys[n - 1]
    let i = 0
    while (i < n - 2 && x > xs[i + 1]) i++
    const h = xs[i + 1] - xs[i], t = (x - xs[i]) / h, t2 = t * t, t3 = t2 * t
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1]
  }
}

/** the establishing shot fitted to the screen: the camera keeps the shot's direction and moves along and across it
 *  until the facility's points fill `box` (left, top, right, bottom as fractions of the screen) as fully as they can
 *  without leaving it. `fov` is the vertical lens in degrees. Returns the fitted position and look target */
export function fitShot(pts: THREE.Vector3[], p: THREE.Vector3, l: THREE.Vector3, aspect: number, fov: number, box: [number, number, number, number]): { p: THREE.Vector3; l: THREE.Vector3 } {
  const back = p.clone().sub(l).normalize()
  _m.lookAt(p, l, _up)
  const right = new THREE.Vector3().setFromMatrixColumn(_m, 0), up = new THREE.Vector3().setFromMatrixColumn(_m, 1)
  const ty = Math.tan((fov * Math.PI) / 360), tx = ty * aspect
  // each point about the target: across (a), up (b) and toward the lens (c)
  const rel = pts.map(q => { _v0.copy(q).sub(l); return [_v0.dot(right), _v0.dot(up), _v0.dot(back)] })
  // the box in normalized device coordinates (y up)
  const X0 = 2 * box[0] - 1, X1 = 2 * box[2] - 1, Y0 = 1 - 2 * box[3], Y1 = 1 - 2 * box[1]
  const cx = (X0 + X1) / 2, cy = (Y0 + Y1) / 2
  let u = 0, v = 0
  /** with the lens at l + back d + right u + up v: the points' bounds on screen, or null if any is behind it */
  const bounds = (d: number) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    for (const [a, b, c] of rel) {
      const z = d - c
      if (z < 1) return null
      const x = (a - u) / (z * tx), y = (b - v) / (z * ty)
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y)
    }
    return [x0, y0, x1, y1]
  }
  /** centre the points in the box at distance d (a few passes: the shift is not uniform under perspective) */
  const centre = (d: number) => {
    for (let i = 0; i < 5; i++) {
      const b = bounds(d)
      if (!b) return null
      u += (((b[0] + b[2]) / 2 - cx) * d * tx); v += (((b[1] + b[3]) / 2 - cy) * d * ty)
    }
    return bounds(d)
  }
  const fits = (b: number[] | null) => !!b && b[2] - b[0] <= X1 - X0 && b[3] - b[1] <= Y1 - Y0
  let lo = 40, hi = 1600
  for (let i = 0; i < 24; i++) { const mid = (lo + hi) / 2; if (fits(centre(mid))) hi = mid; else lo = mid }
  centre(hi)
  const shift = right.multiplyScalar(u).addScaledVector(up, v)
  return { p: l.clone().addScaledVector(back, hi).add(shift), l: l.clone().add(shift) }
}

const _m = new THREE.Matrix4(), _up = new THREE.Vector3(0, 1, 0), _p = new THREE.Vector3(), _l = new THREE.Vector3(), _q = new THREE.Quaternion(), _v0 = new THREE.Vector3(), _v1 = new THREE.Vector3(), _z = new THREE.Vector3(0, 0, 1)

export class Flight {
  readonly duration: number
  private curve: THREE.CatmullRomCurve3
  private u: (t: number) => number
  private lx: (t: number) => number; private ly: (t: number) => number; private lz: (t: number) => number
  private fov: (t: number) => number
  readonly q = new THREE.Quaternion()
  private roll = 0
  private started = false
  /** shots: the flight; shift: how far the screen's fit moves the first frames (position, look), eased out by 4.5 s */
  constructor(readonly shots: Shot[], readonly shift: { p: THREE.Vector3; l: THREE.Vector3 } | null = null) {
    this.duration = shots[shots.length - 1].t
    this.curve = new THREE.CatmullRomCurve3(shots.map(s => new THREE.Vector3(...s.p)), false, 'centripetal')
    // arc length (0..1) of each shot's point along the curve
    const divs = 2000
    const L = this.curve.getLengths(divs), total = L[divs]
    const arc = shots.map((_, i) => {
      const f = (i / (shots.length - 1)) * divs, k = Math.floor(f), r = f - k
      return (L[Math.min(divs, k)] + (L[Math.min(divs, k + 1)] - L[Math.min(divs, k)]) * r) / total
    })
    const ts = shots.map(s => s.t)
    this.u = monotone(ts, arc)
    this.lx = monotone(ts, shots.map(s => s.l[0])); this.ly = monotone(ts, shots.map(s => s.l[1])); this.lz = monotone(ts, shots.map(s => s.l[2]))
    this.fov = monotone(ts, shots.map(s => s.fov))
  }
  /** where the drone is and what it looks at, t seconds in (no damping) */
  at(t: number, pos: THREE.Vector3, look: THREE.Vector3): number {
    const u = Math.max(0, Math.min(1, this.u(t)))
    this.curve.getPointAt(u, pos)
    look.set(this.lx(t), this.ly(t), this.lz(t))
    if (this.shift) {
      const k = Math.max(0, Math.min(1, (t - 1.5) / 3)), w = 1 - k * k * (3 - 2 * k)
      if (w > 0) { pos.addScaledVector(this.shift.p, w); look.addScaledVector(this.shift.l, w) }
    }
    return this.fov(t)
  }
  /** the exact rotation that looks from p at l, level */
  static aim(p: THREE.Vector3, l: THREE.Vector3, out: THREE.Quaternion): THREE.Quaternion {
    _m.lookAt(p, l, _up)
    return out.setFromRotationMatrix(_m)
  }
  /** place the camera for time t; h is the fixed step (damping), reduced: no bank. Returns the lens (vertical
   *  degrees, landscape): the view widens it for narrow screens */
  pose(t: number, h: number, cam: THREE.PerspectiveCamera, reduced: boolean): number {
    const fov = this.at(t, _p, _l)
    Flight.aim(_p, _l, _q)
    if (!this.started) { this.q.copy(_q); this.started = true; this.roll = 0 }
    // the bank: from the turn rate of the travel direction (horizontal), at most 3 degrees, eased
    let bank = 0
    if (!reduced && t > 0.05 && t < this.duration - 0.05) {
      this.at(t - 0.05, _v0, _l); this.at(t + 0.05, _v1, _l)
      const a = _v0.sub(_p).multiplyScalar(-1), b = _v1.sub(_p)
      const ya = Math.atan2(a.x, a.z), yb = Math.atan2(b.x, b.z)
      let dy = yb - ya
      dy = Math.atan2(Math.sin(dy), Math.cos(dy))
      const speed = (a.length() + b.length()) / 0.1
      bank = Math.max(-0.052, Math.min(0.052, -dy * 10 * Math.min(1, speed / 20)))
      this.at(t, _p, _l)
    }
    const left = this.duration - t
    const k = left < 1.5 ? 6 + (1 - left / 1.5) * 40 : 6
    this.roll += (bank - this.roll) * (1 - Math.exp(-h * 3))
    if (left < 1.5) this.roll *= Math.max(0, left / 1.5)
    this.q.slerp(_q, 1 - Math.exp(-h * k))
    if (t >= this.duration) this.q.copy(_q)
    cam.position.copy(_p)
    cam.quaternion.copy(this.q)
    if (Math.abs(this.roll) > 1e-5) cam.quaternion.multiply(_q.setFromAxisAngle(_z, this.roll))
    cam.updateMatrixWorld()
    return fov
  }
  reset(): void { this.started = false; this.roll = 0 }
}
