// Camera and motion tools for the cinematics: the title's establishing frame fitted to the screen, and the splines
// the opening story ("The Only Way In", js/src/game/intro.ts) is shot on. A Path follows a centripetal Catmull-Rom
// curve sampled by arc length; how far along it a body is at time t comes from a monotone cubic through the keys'
// times (continuous speed, eased from and to rest, real stops, never an overshoot the keys do not ask for). A Track is
// a monotone cubic through scalar keys (look blends, lenses). The camera that rides them (intro.ts) aims through a
// damped quaternion and banks at most 3 degrees with its turn rate.
import * as THREE from 'three'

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


export type V3 = [number, number, number]

/** a position over time: keys { t, p } on a centripetal Catmull-Rom curve, timed by a monotone cubic over arc length */
export class Path {
  readonly t0: number
  readonly t1: number
  private curve: THREE.CatmullRomCurve3 | null
  private u: (t: number) => number
  private fixed = new THREE.Vector3()
  constructor(keys: { t: number; p: V3 }[]) {
    this.t0 = keys[0].t
    this.t1 = keys[keys.length - 1].t
    if (keys.length < 2) { this.curve = null; this.fixed.set(...keys[0].p); this.u = () => 0; return }
    // a hold (the same point twice) is nudged a millimetre so the curve stays defined
    const pts = keys.map((k, i) => new THREE.Vector3(...k.p).addScalar(i * 1e-4))
    this.curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal')
    const divs = 40 * keys.length
    const L = this.curve.getLengths(divs), total = Math.max(1e-6, L[divs])
    const arc = keys.map((_, i) => {
      const f = (i / (keys.length - 1)) * divs, k = Math.floor(f), r = f - k
      return (L[Math.min(divs, k)] + (L[Math.min(divs, k + 1)] - L[Math.min(divs, k)]) * r) / total
    })
    for (let i = 1; i < arc.length; i++) arc[i] = Math.max(arc[i], arc[i - 1])
    this.u = monotone(keys.map(k => k.t), arc)
  }
  at(t: number, out: THREE.Vector3): THREE.Vector3 {
    if (!this.curve) return out.copy(this.fixed)
    return this.curve.getPointAt(Math.max(0, Math.min(1, this.u(t))), out)
  }
}

/** a scalar over time through keys [t, value] (monotone: eased, no overshoot) */
export class Track {
  private f: (t: number) => number
  constructor(keys: [number, number][]) {
    this.f = keys.length < 2 ? () => keys[0][1] : monotone(keys.map(k => k[0]), keys.map(k => k[1]))
  }
  at(t: number): number { return this.f(t) }
}

/** three monotone tracks: a point over time that eases between its keys without a curve (look targets) */
export class Point3 {
  private x: Track; private y: Track; private z: Track
  constructor(keys: { t: number; v: V3 }[]) {
    this.x = new Track(keys.map(k => [k.t, k.v[0]])); this.y = new Track(keys.map(k => [k.t, k.v[1]])); this.z = new Track(keys.map(k => [k.t, k.v[2]]))
  }
  at(t: number, out: THREE.Vector3): THREE.Vector3 { return out.set(this.x.at(t), this.y.at(t), this.z.at(t)) }
}

const _m = new THREE.Matrix4(), _up = new THREE.Vector3(0, 1, 0), _v0 = new THREE.Vector3()
/** the level rotation that looks from p at l */
export function aim(p: THREE.Vector3, l: THREE.Vector3, out: THREE.Quaternion): THREE.Quaternion {
  _m.lookAt(p, l, _up)
  return out.setFromRotationMatrix(_m)
}
