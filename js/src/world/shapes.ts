// Prism shapes for the breakable obstacles: each sheet, bar or blade is a solid crystal prism with a convex outline
// (triangles above all: this is a triangle game) instead of a plain rectangle. The outline is a counter-clockwise polygon, flat
// [x0, y0, x1, y1, ...], in the sheet's own metres, centred on the sheet. It shapes the mesh (extruded, with a
// bevelled edge that catches the light), the glass shader's edge lines, where balls break it (they pass the empty
// corners) and the shards it breaks into.
import * as THREE from 'three'

export type ShapeKind = 'rect' | 'tri' | 'triS' | 'triSL' | 'triR' | 'triRL' | 'triE' | 'triDown' | 'triDownS' | 'triDownSL' | 'triDownR' | 'wedge' | 'hex' | 'oct' | 'trap' | 'trapDown' | 'house' | 'gem' | 'para' | 'diamond'

export function shapePts(kind: ShapeKind, hx: number, hy: number): number[] {
  switch (kind) {
    case 'tri': return [-hx, -hy, hx, -hy, 0, hy]
    case 'triDown': return [0, -hy, hx, hy, -hx, hy]
    case 'triS': return [-hx, -hy, hx, -hy, hx * 0.3, hy] // tip leaning right
    case 'triSL': return [-hx, -hy, hx, -hy, -hx * 0.3, hy] // tip leaning left
    case 'triR': return [-hx, -hy, hx, -hy, -hx, hy] // a right angle at the lower left
    case 'triRL': return [-hx, -hy, hx, -hy, hx, hy] // a right angle at the lower right
    case 'triE': { const a = Math.min(2 * hx, (2 * hy) / 0.8660254); return [-a / 2, -hy, a / 2, -hy, 0, -hy + a * 0.8660254] } // equilateral
    case 'triDownR': return [-hx, -hy, hx, hy, -hx, hy] // point down, a right angle at the upper left
    case 'triDownS': return [hx * 0.3, -hy, hx, hy, -hx, hy]
    case 'triDownSL': return [-hx * 0.3, -hy, hx, hy, -hx, hy]
    case 'wedge': return [-hx, -hy, hx, 0, -hx, hy] // a long blade, wide at the hub, its tip outward
    case 'hex': { const c = Math.min(hx * 0.3, hy * 0.8); return [-hx, 0, -hx + c, -hy, hx - c, -hy, hx, 0, hx - c, hy, -hx + c, hy] }
    case 'oct': { const c = Math.min(hx, hy) * 0.42; return [-hx + c, -hy, hx - c, -hy, hx, -hy + c, hx, hy - c, hx - c, hy, -hx + c, hy, -hx, hy - c, -hx, -hy + c] }
    case 'trap': { const t = hx * 0.42; return [-hx, -hy, hx, -hy, hx - t, hy, -hx + t, hy] }
    case 'trapDown': { const t = hx * 0.42; return [-hx + t, -hy, hx - t, -hy, hx, hy, -hx, hy] }
    case 'house': { const s = hy * 0.12; return [-hx, -hy, hx, -hy, hx, s, 0, hy, -hx, s] }
    case 'gem': { const s = -hy * 0.12; return [0, -hy, hx, s, hx, hy, -hx, hy, -hx, s] }
    case 'para': { const k = Math.min(hx * 0.28, hy * 1.2); return [-hx, -hy, hx - k, -hy, hx, hy, -hx + k, hy] }
    case 'diamond': return [0, -hy, hx, 0, 0, hy, -hx, 0]
    default: return [-hx, -hy, hx, -hy, hx, hy, -hx, hy]
  }
}

/** is (u, v) inside the outline, allowing `margin` metres outside it */
export function insideShape(pts: number[], u: number, v: number, margin = 0): boolean {
  const n = pts.length / 2
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    const x0 = pts[i * 2], y0 = pts[i * 2 + 1], dx = pts[j * 2] - x0, dy = pts[j * 2 + 1] - y0
    const len = Math.hypot(dx, dy) || 1
    // counter-clockwise: the inside is on the left of each edge
    if ((dx * (v - y0) - dy * (u - x0)) / len < -margin) return false
  }
  return true
}

export const MAX_EDGES = 8
/** the outline's edges for the glass shader: outward normal (x, y) and offset (z); unused slots never count */
export function edgeVectors(pts: number[]): THREE.Vector3[] {
  const out: THREE.Vector3[] = []
  const n = pts.length / 2
  for (let i = 0; i < n && i < MAX_EDGES; i++) {
    const j = (i + 1) % n
    const x0 = pts[i * 2], y0 = pts[i * 2 + 1], dx = pts[j * 2] - x0, dy = pts[j * 2 + 1] - y0
    const len = Math.hypot(dx, dy) || 1
    const nx = dy / len, ny = -dx / len
    out.push(new THREE.Vector3(nx, ny, nx * x0 + ny * y0))
  }
  while (out.length < MAX_EDGES) out.push(new THREE.Vector3(0, 0, 1000))
  return out
}

/** a solid prism: the outline extruded `depth` deep, centred on z = 0, its rim bevelled (inside the outline) */
export function prismGeometry(pts: number[], depth: number, bevel = 0.035): THREE.BufferGeometry {
  const s = new THREE.Shape()
  s.moveTo(pts[0], pts[1])
  for (let i = 2; i < pts.length; i += 2) s.lineTo(pts[i], pts[i + 1])
  s.closePath()
  const b = Math.min(bevel, depth * 0.3)
  const g = new THREE.ExtrudeGeometry(s, { depth: depth - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 1, steps: 1, curveSegments: 1 })
  g.translate(0, 0, -(depth - 2 * b) / 2)
  return g
}

/** x extent of the outline along its lowest (or highest) edge: where feet or hangers can hold it */
export function edgeSpan(pts: number[], top: boolean): [number, number] {
  let y = top ? -Infinity : Infinity
  for (let i = 1; i < pts.length; i += 2) y = top ? Math.max(y, pts[i]) : Math.min(y, pts[i])
  let x0 = Infinity, x1 = -Infinity
  for (let i = 0; i < pts.length; i += 2) if (Math.abs(pts[i + 1] - y) < 1e-6) { x0 = Math.min(x0, pts[i]); x1 = Math.max(x1, pts[i]) }
  return [x0, x1]
}

/** flat strips (thin quads at z) along segments [x0, y0, x1, y1], merged into one geometry */
export function stripGeometry(segs: number[][], w: number, z: number): THREE.BufferGeometry {
  const pos: number[] = []
  for (const [ax, ay, bx, by] of segs) {
    const l = Math.hypot(bx - ax, by - ay) || 1, nx = (-(by - ay) / l) * w / 2, ny = ((bx - ax) / l) * w / 2
    pos.push(ax - nx, ay - ny, z, bx - nx, by - ny, z, bx + nx, by + ny, z, ax - nx, ay - ny, z, bx + nx, by + ny, z, ax + nx, ay + ny, z)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.computeVertexNormals()
  return g
}

