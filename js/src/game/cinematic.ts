// The opening flight: one continuous drone shot, 15 s, from high above the facility to the first-person pose.
//   0-3 s    aerial establishing: near-vertical over the whole facility, pulling back and up
//   3-6 s    orbit: tilting toward the horizon, a 35 degree curved orbit (foreground, middle and far depth)
//   6-9 s    descent: down toward the start zone, forward between the glass monoliths and through the lit frames
//   9-12 s   the entrance: slowing to a hover that widens to show its scale, then pushing in as the gate unlocks
//   12-15 s  through the entrance, levelling, settling at 1.7 m with a 55 degree view: at rest, no reset after
// The position follows a centripetal Catmull-Rom curve sampled by arc length; how far along it the drone is at time
// t comes from a monotone cubic through the shot times (continuous speed, ease-in from rest, a real stop). The look
// target follows its own smooth curve; the camera's rotation chases it through a damped quaternion slerp and banks
// (at most 3 degrees) with its turn rate. Damping tightens over the last 1.5 s so the hand-off is exact.
import * as THREE from 'three'
import { EYE } from '../core/route.ts'

export interface Shot { t: number; p: [number, number, number]; l: [number, number, number]; fov: number }
export const FLIGHT: Shot[] = [
  { t: 0, p: [-78, 175, -70], l: [-74, 0, -108], fov: 50 },
  { t: 1.5, p: [-84, 188, -38], l: [-74, 0, -106], fov: 52 },
  { t: 3, p: [-92, 200, 2], l: [-72, 0, -100], fov: 54 },
  { t: 4.5, p: [-58, 150, 62], l: [-58, 0, -82], fov: 54 },
  { t: 6, p: [8, 92, 104], l: [-28, 4, -36], fov: 52 },
  { t: 7.3, p: [10, 46, 92], l: [-6, 6, -10], fov: 50 },
  { t: 8.2, p: [5, 20, 60], l: [-1, 6, -6], fov: 49 },
  { t: 9, p: [1.6, 8, 32], l: [0, 4.5, -6], fov: 50 },
  { t: 10.2, p: [0.3, 4.2, 17], l: [0, 4.6, -4], fov: 55 },
  { t: 11.2, p: [0, 4.0, 13], l: [0, 7.0, -4], fov: 60 },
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
/** the mission line and its facets are shown from here */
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
  constructor(readonly shots: Shot[]) {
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
