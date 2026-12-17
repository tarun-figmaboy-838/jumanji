// Swept-sphere tests used by the fixed 1/120 s simulation. Plain numbers (no engine types) so the tests can run
// them in Node. A ball is a moving sphere; every obstacle is an oriented box (a pane, a shutter, a single rotor
// arm, a foot clamp, a gate leaf) or a sphere (crystals, boost rings).

export interface Box {
  /** centre */
  cx: number; cy: number; cz: number
  /** unit axes: u (local x), v (local y), w (local z) */
  ux: number; uy: number; uz: number
  vx: number; vy: number; vz: number
  wx: number; wy: number; wz: number
  /** half extents along u, v, w */
  hu: number; hv: number; hw: number
}
export interface Hit { t: number; nx: number; ny: number; nz: number }

export function axisBox(cx: number, cy: number, cz: number, hu: number, hv: number, hw: number): Box {
  return { cx, cy, cz, ux: 1, uy: 0, uz: 0, vx: 0, vy: 1, vz: 0, wx: 0, wy: 0, wz: 1, hu, hv, hw }
}
/** a box turned by angle a (radians) about the world Z axis (rotor arms) */
export function zBox(cx: number, cy: number, cz: number, a: number, hu: number, hv: number, hw: number): Box {
  const c = Math.cos(a), s = Math.sin(a)
  return { cx, cy, cz, ux: c, uy: s, uz: 0, vx: -s, vy: c, vz: 0, wx: 0, wy: 0, wz: 1, hu, hv, hw }
}

/** Earliest time t in [0,1] at which a sphere of radius r moving p0 -> p1 touches the box (box grown by r). */
export function sweepBox(p0x: number, p0y: number, p0z: number, p1x: number, p1y: number, p1z: number, r: number, b: Box): Hit | null {
  const dx = p0x - b.cx, dy = p0y - b.cy, dz = p0z - b.cz
  const ex = p1x - p0x, ey = p1y - p0y, ez = p1z - p0z
  const o = [dx * b.ux + dy * b.uy + dz * b.uz, dx * b.vx + dy * b.vy + dz * b.vz, dx * b.wx + dy * b.wy + dz * b.wz]
  const d = [ex * b.ux + ey * b.uy + ez * b.uz, ex * b.vx + ey * b.vy + ez * b.vz, ex * b.wx + ey * b.wy + ez * b.wz]
  const h = [b.hu + r, b.hv + r, b.hw + r]
  let tmin = 0, tmax = 1, axis = -1, sign = 0
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-12) {
      if (o[i] < -h[i] || o[i] > h[i]) return null
      continue
    }
    let t1 = (-h[i] - o[i]) / d[i], t2 = (h[i] - o[i]) / d[i]
    let s = -1
    if (t1 > t2) { const tt = t1; t1 = t2; t2 = tt; s = 1 }
    if (t1 > tmin) { tmin = t1; axis = i; sign = s }
    if (t2 < tmax) tmax = t2
    if (tmin > tmax) return null
  }
  if (axis < 0) {
    // started inside: report an immediate contact facing back along the motion
    const len = Math.hypot(ex, ey, ez) || 1
    return { t: 0, nx: -ex / len, ny: -ey / len, nz: -ez / len }
  }
  const ax = axis === 0 ? [b.ux, b.uy, b.uz] : axis === 1 ? [b.vx, b.vy, b.vz] : [b.wx, b.wy, b.wz]
  return { t: tmin, nx: ax[0] * sign, ny: ax[1] * sign, nz: ax[2] * sign }
}

/** Earliest t in [0,1] at which a point moving p0 -> p1 comes within R of centre c; null if it never does. */
export function sweepSphere(p0x: number, p0y: number, p0z: number, p1x: number, p1y: number, p1z: number, cx: number, cy: number, cz: number, R: number): number | null {
  const mx = p0x - cx, my = p0y - cy, mz = p0z - cz
  const dx = p1x - p0x, dy = p1y - p0y, dz = p1z - p0z
  const a = dx * dx + dy * dy + dz * dz
  const b = mx * dx + my * dy + mz * dz
  const c = mx * mx + my * my + mz * mz - R * R
  if (c <= 0) return 0
  if (a < 1e-12 || b > 0) return null
  const disc = b * b - a * c
  if (disc < 0) return null
  const t = (-b - Math.sqrt(disc)) / a
  return t >= 0 && t <= 1 ? t : null
}

/** Is a sphere (centre p, radius r) touching the box? */
export function sphereBox(px: number, py: number, pz: number, r: number, b: Box): boolean {
  const dx = px - b.cx, dy = py - b.cy, dz = pz - b.cz
  const u = Math.max(-b.hu, Math.min(b.hu, dx * b.ux + dy * b.uy + dz * b.uz))
  const v = Math.max(-b.hv, Math.min(b.hv, dx * b.vx + dy * b.vy + dz * b.vz))
  const w = Math.max(-b.hw, Math.min(b.hw, dx * b.wx + dy * b.wy + dz * b.wz))
  const qx = b.cx + b.ux * u + b.vx * v + b.wx * w - px
  const qy = b.cy + b.uy * u + b.vy * v + b.wy * w - py
  const qz = b.cz + b.uz * u + b.vz * v + b.wz * w - pz
  return qx * qx + qy * qy + qz * qz <= r * r
}

/** distance from a point to the closest point of a box (0 inside) */
export function boxDistance(px: number, py: number, pz: number, b: Box): number {
  const dx = px - b.cx, dy = py - b.cy, dz = pz - b.cz
  const lu = dx * b.ux + dy * b.uy + dz * b.uz, lv = dx * b.vx + dy * b.vy + dz * b.vz, lw = dx * b.wx + dy * b.wy + dz * b.wz
  const ou = Math.max(0, Math.abs(lu) - b.hu), ov = Math.max(0, Math.abs(lv) - b.hv), ow = Math.max(0, Math.abs(lw) - b.hw)
  return Math.hypot(ou, ov, ow)
}

/** the point of a box in its own coordinates (u, v) where a world point projects (for fracture origins) */
export function boxLocal(px: number, py: number, pz: number, b: Box): [number, number, number] {
  const dx = px - b.cx, dy = py - b.cy, dz = pz - b.cz
  return [dx * b.ux + dy * b.uy + dz * b.uz, dx * b.vx + dy * b.vy + dz * b.vz, dx * b.wx + dy * b.wy + dz * b.wz]
}
