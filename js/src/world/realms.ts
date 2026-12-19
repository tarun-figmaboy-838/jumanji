// Every run is a CHAMBER: close block walls either side of the deck that step in and out like built architecture,
// a block ceiling with skylights where the light falls in, beams and coffers hanging from it, and a bulkhead wall
// round each question gate, so the gates are the doorways between chambers. The fog softens everything further down.
// Every realm has its own rhythm (block size, ceiling height, how often beams cross); the colour is the realm's pale
// solid shade from the sky. Walls and ceiling open up round every door and swinging hazard, so nothing that moves
// ever cuts into them. Only chambers near the camera are drawn.
import * as THREE from 'three'
import type { RouteLayout } from '../core/route.ts'
import { mulberry32 } from '../game/fracture.ts'

// per realm: block size (m), lowest and tallest wall top above the deck (m), chance of a beam across each bay
const RHYTHM = [
  { b: 1.3, ceil: 6.2, beam: 0.18 },
  { b: 1.1, ceil: 6.8, beam: 0.25 },
  { b: 1.6, ceil: 5.8, beam: 0.12 },
  { b: 1.2, ceil: 7.2, beam: 0.3 },
  { b: 1.4, ceil: 6.4, beam: 0.2 },
  { b: 1.0, ceil: 7.0, beam: 0.28 },
  { b: 1.5, ceil: 7.6, beam: 0.32 },
] as const
/** the bulkhead round a gate: from 1 m behind the door plane, 0.8 m thick, with an opening just round the frame */
const BULK = { z: 1.0, d: 0.8, halfW: 4.0, top: 3.9 }
/** the wall's face is never nearer the middle than this (m): the deck is 3.5 either side, door frames 3.95 */
const INNER = 4.15

export class Realms {
  private worlds: { group: THREE.Group; from: number; to: number }[] = []
  private mat = new THREE.MeshStandardMaterial({ color: '#FFFFFF', metalness: 0.05, roughness: 0.7 })

  constructor(scene: THREE.Scene, route: RouteLayout) {
    const box = new THREE.BoxGeometry(1, 1, 1)
    route.runs.forEach((r, k) => {
      const rh = RHYTHM[k % RHYTHM.length], rnd = mulberry32(7100 + k * 31)
      const mats: THREE.Matrix4[] = [], tints: number[] = []
      const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3()
      const put = (x: number, y0: number, y1: number, z0: number, len: number, w: number, tint: number) => {
        sc.set(w, y1 - y0, len)
        p.set(x, (y0 + y1) / 2, -(z0 + len / 2))
        mats.push(m.compose(p, q, sc).clone())
        tints.push(tint)
      }
      // every door's leaves move out to the side: keep the walls clear of them
      const clear = r.extras.map(e => [e.s - 3.2, e.s + 4.2] as const)
      const blocked = (a: number, b: number) => clear.some(([c, d]) => b > c && a < d)
      const from = r.gateS + BULK.z + BULK.d, to = r.nextGateS - 1.0
      const C = rh.ceil, span = INNER + rh.b * 3
      for (const side of [-1, 1]) {
        let s = from + rnd() * 0.5
        while (s < to) {
          const len = Math.min(to - s, rh.b * (1 + Math.floor(rnd() * 3)))
          if (len < 0.3) break
          if (blocked(s, s + len)) { s += 0.8; continue }
          // a bay: the face steps in or out a little; the wall runs up into the ceiling, the outer columns above it
          const face = INNER + (rnd() < 0.35 ? rh.b * 0.5 : 0) + rnd() * 0.25
          const t0 = 0.86 + rnd() * 0.16
          put(side * (face + rh.b / 2), -12, C + 0.2, s, len, rh.b, t0)
          put(side * (face + rh.b * 1.5), -12, C + rh.b * (0.6 + rnd() * 1.6), s, len, rh.b, t0 - 0.05)
          if (rnd() < 0.6) put(side * (face + rh.b * 2.5), -12, C + rh.b * (1.6 + rnd() * 2.4), s, len, rh.b, t0 - 0.1)
          // now and then a ledge or a pier stands out from the face
          if (rnd() < 0.3) put(side * (face - rh.b * 0.25), 2.6 + rnd() * 1.5, C, s + len * 0.2, len * 0.6, rh.b * 0.5, t0 + 0.04)
          s += len + (rnd() < 0.12 ? rh.b * (0.5 + rnd() * 0.8) : 0.02) // now and then a slot of light between bays
        }
      }
      // the ceiling: slabs across, a skylight every few bays (always over a door or a swinging hazard), coffers below
      for (let s = from; s < to; ) {
        const len = Math.min(to - s, rh.b * (2 + Math.floor(rnd() * 3)))
        if (len < 0.3) break
        if (blocked(s, s + len) || rnd() < 0.2) { s += len + rh.b * (0.6 + rnd()); continue } // a skylight
        put(0, C, C + 0.9, s, len, 2 * span, 0.84 + rnd() * 0.1)
        if (rnd() < 0.5) { const w = 1.6 + rnd() * 3, x = (rnd() - 0.5) * 3; put(x, C - 0.3 - rnd() * 0.5, C, s + len * 0.15, len * 0.7, w, 0.9) }
        s += len + 0.03
      }
      // beams across, below the ceiling (never over a door)
      for (let s = from + 6; s < to - 4; s += rh.b * 3 + rnd() * 6) {
        if (rnd() > rh.beam || blocked(s - 1, s + 2)) continue
        const y = C - 1.2 - rnd() * 0.8
        put(0, y, y + rh.b * 0.6, s, rh.b * (0.7 + rnd() * 0.6), 2 * span, 0.8 + rnd() * 0.1)
      }
      // the bulkhead round the gate this chamber ends at: the gate is the doorway to the next chamber
      const z0 = r.nextGateS + BULK.z
      put(-(BULK.halfW + 6), -12, C + 0.9, z0, BULK.d, 12, 0.9)
      put(BULK.halfW + 6, -12, C + 0.9, z0, BULK.d, 12, 0.9)
      put(0, BULK.top, C + 0.9, z0, BULK.d, 2 * BULK.halfW, 0.86)
      const im = new THREE.InstancedMesh(box, this.mat, mats.length)
      mats.forEach((M, i) => { im.setMatrixAt(i, M); im.setColorAt(i, new THREE.Color().setScalar(tints[i])) })
      im.frustumCulled = false
      const group = new THREE.Group()
      group.add(im)
      scene.add(group)
      this.worlds.push({ group, from: r.gateS, to: r.nextGateS })
    })
  }

  update(s: number, solid: THREE.Color): void {
    this.mat.color.copy(solid)
    // the faces turned to the deck are out of the light: a share of their own glow keeps them pale, as in a haze
    this.mat.emissive.copy(solid).multiplyScalar(0.36)
    for (const w of this.worlds) w.group.visible = w.to > s - 12 && w.from < s + 130
  }
}
