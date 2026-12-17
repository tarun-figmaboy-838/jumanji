// Contact-driven fracture for one sheet (a rectangle, optionally cut to a convex prism outline) (pane, shutter or a single rotor arm), in sheet-local metres.
// Rays leave the impact point at uneven angles; rings cross them at uneven radii. Neighbouring cells share the
// same ray and ring vertices, so their boundaries match exactly. Every cell is clipped to the rectangle: small
// near the impact, larger towards the edges. Between 12 and 24 cells. Pure maths (the Node tests import it).

export interface Cell {
  /** polygon, counter-clockwise, flat [x0, y0, x1, y1, ...] in sheet-local metres */
  pts: number[]
  cx: number; cy: number
  /** ring index (0 = touching the impact) and centroid distance from the impact */
  ring: number; dist: number; area: number
}
export interface Fracture {
  cells: Cell[]
  /** crack lines from the impact outward: [x0, y0, x1, y1, distance] per segment, sorted by distance */
  cracks: number[][]
  hx: number; hy: number
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function clipPoly(pts: number[], hw: number, hh: number): number[] {
  // Sutherland-Hodgman against the four edges of [-hw, hw] x [-hh, hh]
  let out = pts
  const edges: [number, number, number][] = [[0, -1, hw], [0, 1, hw], [1, -1, hh], [1, 1, hh]] // axis, sign, limit: keep sign*p[axis] <= limit
  for (const [ax, sg, lim] of edges) {
    const inp = out
    out = []
    const n = inp.length / 2
    if (!n) break
    for (let i = 0; i < n; i++) {
      const ax0 = inp[i * 2], ay0 = inp[i * 2 + 1]
      const j = (i + 1) % n
      const ax1 = inp[j * 2], ay1 = inp[j * 2 + 1]
      const v0 = sg * (ax === 0 ? ax0 : ay0) - lim, v1 = sg * (ax === 0 ? ax1 : ay1) - lim
      const in0 = v0 <= 0, in1 = v1 <= 0
      if (in0) out.push(ax0, ay0)
      if (in0 !== in1) {
        const k = v0 / (v0 - v1)
        out.push(ax0 + (ax1 - ax0) * k, ay0 + (ay1 - ay0) * k)
      }
    }
  }
  return out
}
function polyArea(p: number[]): number {
  let a = 0
  const n = p.length / 2
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; a += p[i * 2] * p[j * 2 + 1] - p[j * 2] * p[i * 2 + 1] }
  return a / 2
}
function clipSeg(x0: number, y0: number, x1: number, y1: number, hw: number, hh: number): number[] | null {
  // Liang-Barsky
  let t0 = 0, t1 = 1
  const dx = x1 - x0, dy = y1 - y0
  const p = [-dx, dx, -dy, dy], q = [x0 + hw, hw - x0, y0 + hh, hh - y0]
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) { if (q[i] < 0) return null; continue }
    const r = q[i] / p[i]
    if (p[i] < 0) { if (r > t1) return null; if (r > t0) t0 = r } else { if (r < t0) return null; if (r < t1) t1 = r }
  }
  return [x0 + dx * t0, y0 + dy * t0, x0 + dx * t1, y0 + dy * t1]
}

/** Sutherland-Hodgman against a convex counter-clockwise outline (flat [x, y, ...]) */
function clipConvex(pts: number[], poly: number[]): number[] {
  let out = pts
  const m = poly.length / 2
  for (let e = 0; e < m && out.length >= 6; e++) {
    const f = (e + 1) % m
    const ex = poly[e * 2], ey = poly[e * 2 + 1], dx = poly[f * 2] - ex, dy = poly[f * 2 + 1] - ey
    const side = (x: number, y: number) => dx * (y - ey) - dy * (x - ex) // >= 0 inside
    const inp = out
    out = []
    const n = inp.length / 2
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n
      const x0 = inp[i * 2], y0 = inp[i * 2 + 1], x1 = inp[j * 2], y1 = inp[j * 2 + 1]
      const v0 = side(x0, y0), v1 = side(x1, y1)
      if (v0 >= 0) out.push(x0, y0)
      if ((v0 >= 0) !== (v1 >= 0)) { const k = v0 / (v0 - v1); out.push(x0 + (x1 - x0) * k, y0 + (y1 - y0) * k) }
    }
  }
  return out
}
/** Cyrus-Beck: the part of a segment inside a convex counter-clockwise outline */
function clipSegConvex(sg: number[] | null, poly: number[]): number[] | null {
  if (!sg) return null
  const [x0, y0, x1, y1] = sg
  const dx = x1 - x0, dy = y1 - y0
  let t0 = 0, t1 = 1
  const m = poly.length / 2
  for (let e = 0; e < m; e++) {
    const f = (e + 1) % m
    const ex = poly[e * 2], ey = poly[e * 2 + 1], ux = poly[f * 2] - ex, uy = poly[f * 2 + 1] - ey
    const a = ux * (y0 - ey) - uy * (x0 - ex) // inside value at t = 0
    const b = ux * dy - uy * dx // its change per t
    if (b === 0) { if (a < 0) return null; continue }
    const t = -a / b
    if (b > 0) t0 = Math.max(t0, t); else t1 = Math.min(t1, t)
    if (t0 > t1) return null
  }
  return [x0 + dx * t0, y0 + dy * t0, x0 + dx * t1, y0 + dy * t1]
}

const RING_SETS = [
  [0.05, 0.16, 0.37, 0.85, 7],
  [0.07, 0.24, 0.6, 7],
  [0.045, 0.14, 0.3, 0.6, 1.2, 7],
  [0.1, 0.4, 7],
]
const RAY_COUNTS = [7, 6, 8, 5, 9, 10, 4]

/** `poly`: the sheet's prism outline (convex, counter-clockwise); cells and cracks are clipped to it too */
export function fracture(w: number, h: number, hitX: number, hitY: number, seed: number, minCells = 12, maxCells = 24, shape?: number[]): Fracture {
  const hw = w / 2, hh = h / 2
  const hx = Math.max(-hw * 0.98, Math.min(hw * 0.98, hitX))
  const hy = Math.max(-hh * 0.98, Math.min(hh * 0.98, hitY))
  // work in a space where the sheet is no more than 2:1, so long thin arms still break into sensible cells
  const ax = Math.max(1, w / h / 2), ay = Math.max(1, h / w / 2)
  const nw = w / ax, nh = h / ay
  const m = Math.min(nw, nh)
  let best: Fracture | null = null, bestErr = Infinity
  for (const rings of RING_SETS) {
    for (const N of RAY_COUNTS) {
      const rnd = mulberry32(seed * 7919 + N * 131 + rings.length)
      const base = rnd() * Math.PI * 2
      const ang: number[] = []
      for (let k = 0; k < N; k++) ang.push(base + (k + (rnd() - 0.5) * 0.6) * ((Math.PI * 2) / N))
      // shared vertices V[k][j] in sheet-local metres
      const V: number[][][] = []
      for (let k = 0; k < N; k++) {
        const row: number[][] = []
        for (let j = 0; j < rings.length; j++) {
          const r = rings[j] * m * (j === rings.length - 1 ? 1 : 0.82 + rnd() * 0.36)
          const a = ang[k] + (j ? (rnd() - 0.5) * 0.12 : 0)
          row.push([hx + Math.cos(a) * r * ax, hy + Math.sin(a) * r * ay])
        }
        V.push(row)
      }
      const cells: Cell[] = []
      for (let j = 0; j < rings.length; j++) {
        for (let k = 0; k < N; k++) {
          const k1 = (k + 1) % N
          const poly = j === 0
            ? [hx, hy, V[k][0][0], V[k][0][1], V[k1][0][0], V[k1][0][1]]
            : [V[k][j - 1][0], V[k][j - 1][1], V[k1][j - 1][0], V[k1][j - 1][1], V[k1][j][0], V[k1][j][1], V[k][j][0], V[k][j][1]]
          let c = clipPoly(poly, hw, hh)
          if (shape) c = clipConvex(c, shape)
          if (c.length < 6) continue
          let area = polyArea(c)
          if (area < 0) { // keep counter-clockwise
            const r: number[] = []
            for (let i = c.length / 2 - 1; i >= 0; i--) r.push(c[i * 2], c[i * 2 + 1])
            c = r; area = -area
          }
          if (area < w * h * 0.0004) continue
          let cx = 0, cy = 0
          for (let i = 0; i < c.length; i += 2) { cx += c[i]; cy += c[i + 1] }
          cx /= c.length / 2; cy /= c.length / 2
          cells.push({ pts: c, cx, cy, ring: j, dist: Math.hypot(cx - hx, cy - hy), area })
        }
      }
      const err = cells.length < minCells ? minCells - cells.length : cells.length > maxCells ? cells.length - maxCells : 0
      if (err < bestErr) {
        const cracks: number[][] = []
        for (let k = 0; k < N; k++) {
          let px = hx, py = hy
          for (let j = 0; j < rings.length - 1; j++) {
            const s = shape ? clipSegConvex(clipSeg(px, py, V[k][j][0], V[k][j][1], hw, hh), shape) : clipSeg(px, py, V[k][j][0], V[k][j][1], hw, hh)
            if (s) cracks.push([...s, Math.hypot((s[0] + s[2]) / 2 - hx, (s[1] + s[3]) / 2 - hy)])
            px = V[k][j][0]; py = V[k][j][1]
          }
          for (let j = 0; j < Math.min(3, rings.length - 1); j++) {
            const k1 = (k + 1) % N
            const s = shape ? clipSegConvex(clipSeg(V[k][j][0], V[k][j][1], V[k1][j][0], V[k1][j][1], hw, hh), shape) : clipSeg(V[k][j][0], V[k][j][1], V[k1][j][0], V[k1][j][1], hw, hh)
            if (s) cracks.push([...s, Math.hypot((s[0] + s[2]) / 2 - hx, (s[1] + s[3]) / 2 - hy)])
          }
        }
        cracks.sort((a, b) => a[4] - b[4])
        best = { cells, cracks, hx, hy }
        bestErr = err
      }
      if (err === 0) return best as Fracture
    }
  }
  return best as Fracture
}
