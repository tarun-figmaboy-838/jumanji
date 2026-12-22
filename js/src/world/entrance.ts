// The free entrance on the opening approach (after Play, before the practice pane). An original wall of bevelled
// block segments with a stepped silhouette: each row is one left/right pair, and the seam steps from row to row so
// the two halves interlock. As the camera approaches, the pairs retract outward on floor tracks, eye-level pair
// first: 0.45 s each, 65 ms apart, 0.775 s in all. It is not glass and not a target: no tap, no stock.
// The camera may cross only once clear() confirms every pair has stopped outside the travel corridor.
import * as THREE from 'three'
import type { Materials } from './materials.ts'
import { prismGeometry } from './shapes.ts'
import { EYE } from '../core/route.ts'

/** bottom to top: [half-width of the wall at this row, seam offset] */
const ROWS: [number, number][] = [[3.55, 0.3], [3.55, -0.3], [3.1, 0.3], [2.6, -0.3], [2.0, 0.3], [1.3, -0.3]]
const ROW_H = 0.6, GAP = 0.035, DEPTH = 0.62
/** every pair slides this far outward */
export const ENTRANCE_TRAVEL = 3.4
/** the travel corridor the open pairs must clear (half-width, m) */
export const ENTRANCE_CLEAR = 1.0
export const ENTRANCE_SLIDE = 0.45
export const ENTRANCE_STAGGER = 0.065

interface Pair { left: THREE.Group; right: THREE.Group; seam: number; delay: number }

/** ease-in-out over one pair's slide (0..1) */
export function pairOffset(t: number, delay: number, slide: number): number {
  const x = Math.max(0, Math.min(1, (t - delay) / slide))
  return ENTRANCE_TRAVEL * (x < 0.5 ? 2 * x * x : 1 - 2 * (1 - x) * (1 - x))
}

export class Entrance {
  readonly group = new THREE.Group()
  readonly s: number
  state: 'closed' | 'opening' | 'open' = 'closed'
  private pairs: Pair[] = []
  private t = 0
  private slide = ENTRANCE_SLIDE
  private stagger = ENTRANCE_STAGGER
  private geos: THREE.BufferGeometry[] = []

  constructor(mats: Materials, s: number) {
    this.s = s
    this.group.position.z = -s
    // dark glass-metal blocks, each lined with neon along its top edge (the game's futuristic doors)
    const stone = new THREE.MeshStandardMaterial({ color: '#16295C', metalness: 0.45, roughness: 0.3, emissive: new THREE.Color('#0B1840'), emissiveIntensity: 0.7 })
    const neon = new THREE.MeshBasicMaterial({ color: '#5FE8FF' })
    const edge = mats.byName('Edge')
    const block = (x0: number, x1: number, y0: number, y1: number): THREE.Mesh => {
      const g = prismGeometry([x0, y0, x1, y0, x1, y1, x0, y1], DEPTH, 0.06)
      this.geos.push(g)
      return new THREE.Mesh(g, stone)
    }
    // eye-level pair first, then outward by height
    const order = ROWS.map((_, r) => r).sort((a, b) => Math.abs((a + 0.5) * ROW_H - EYE) - Math.abs((b + 0.5) * ROW_H - EYE))
    ROWS.forEach(([hw, seam], r) => {
      const y0 = r * ROW_H + GAP / 2, y1 = (r + 1) * ROW_H - GAP / 2
      const left = new THREE.Group(), right = new THREE.Group()
      left.add(block(-hw, seam - GAP / 2, y0, y1))
      right.add(block(seam + GAP / 2, hw, y0, y1))
      for (const [grp, x0, x1] of [[left, -hw + 0.08, seam - GAP / 2 - 0.08], [right, seam + GAP / 2 + 0.08, hw - 0.08]] as [THREE.Group, number, number][]) {
        const lg = new THREE.BoxGeometry(x1 - x0, 0.035, 0.02)
        this.geos.push(lg)
        const line = new THREE.Mesh(lg, neon)
        line.position.set((x0 + x1) / 2, y1 - 0.07, DEPTH / 2 + 0.012)
        grp.add(line)
      }
      // a lit strip on each inner edge: the stepped seam reads as one interlocking line
      for (const [grp, x] of [[left, seam - GAP / 2 - 0.03], [right, seam + GAP / 2 + 0.03]] as [THREE.Group, number][]) {
        const sg = new THREE.BoxGeometry(0.05, y1 - y0 - 0.1, 0.02)
        this.geos.push(sg)
        const strip = new THREE.Mesh(sg, edge)
        strip.position.set(x, (y0 + y1) / 2, DEPTH / 2 + 0.012)
        grp.add(strip)
      }
      this.group.add(left, right)
      this.pairs.push({ left, right, seam, delay: order.indexOf(r) * ENTRANCE_STAGGER })
    })
    // the floor tracks the pairs run on (flat, never in the way)
    const tg = new THREE.BoxGeometry(ENTRANCE_TRAVEL + 3.6, 0.02, 0.06)
    this.geos.push(tg)
    for (const side of [-1, 1]) for (const z of [-DEPTH / 2 + 0.08, DEPTH / 2 - 0.08]) {
      const track = new THREE.Mesh(tg, edge)
      track.position.set(side * (0.2 + (ENTRANCE_TRAVEL + 3.6) / 2), 0.01, z)
      this.group.add(track)
    }
  }

  /** start the slide (the camera is approaching) */
  open(reduced: boolean): void {
    if (this.state !== 'closed') return
    this.slide = reduced ? 0.25 : ENTRANCE_SLIDE
    this.stagger = reduced ? 0 : ENTRANCE_STAGGER
    this.t = 0
    this.state = 'opening'
  }
  /** total opening time in seconds */
  get duration(): number { return this.slide + this.stagger * (this.pairs.length - 1) }
  update(dt: number): void {
    if (this.state !== 'opening') return
    this.t += dt
    this.pose()
    if (this.t >= this.duration) { this.state = 'open'; this.pose() }
  }
  private pose(): void {
    const full = this.state === 'open'
    for (const p of this.pairs) {
      const delay = this.stagger === 0 ? 0 : p.delay
      const off = full ? ENTRANCE_TRAVEL : pairOffset(this.t, delay, this.slide)
      p.left.position.x = -off
      p.right.position.x = off
    }
  }
  setOpen(): void { this.state = 'open'; this.t = this.duration; this.pose() }
  setClosed(): void { this.state = 'closed'; this.t = 0; for (const p of this.pairs) { p.left.position.x = 0; p.right.position.x = 0 } }
  /** every pair has stopped and stands outside the travel corridor */
  clear(): boolean {
    if (this.state !== 'open') return false
    return this.pairs.every(p => p.seam - GAP / 2 + p.left.position.x <= -ENTRANCE_CLEAR && p.seam + GAP / 2 + p.right.position.x >= ENTRANCE_CLEAR)
  }
  dispose(): void { for (const g of this.geos) g.dispose() }
}
