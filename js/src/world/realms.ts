// Every run is a CHAMBER, closed on all sides like a room: a pale floor out to the walls (with a real pit wherever the
// deck has a gap), block walls either side that step in and out like built architecture, a solid ceiling with glowing
// light panels set into it, beams across, and a bulkhead round each question gate, so the gates are the doorways
// between rooms. A long run passes through more rooms: a doorway every 40-50 m, wherever nothing is close by. Round every moving door the room widens into an alcove (walls pushed back, ceiling raised) so the
// leaves have space to slide, lift and swing, and the room stays closed. Every realm has its own rhythm (block size,
// ceiling height, how often beams cross); the colour is the realm's pale solid shade. Only rooms near the camera draw.
import * as THREE from 'three'
import type { RouteLayout } from '../core/route.ts'
import { mulberry32 } from '../game/fracture.ts'

// per realm: block size (m), ceiling height above the deck (m), chance of a beam across each bay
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
/** round a moving door: the alcove's back wall (m from the middle; slid leaves reach 7.25) and its lowest ceiling
 *  (raised leaves reach 7.05) */
const ALCOVE = { face: 7.7, ceil: 7.6 }
/** pieces are short so the course's bend (a per-vertex shift) curves them smoothly */
const FLOOR_STEP = 2.6

/** a doorway between rooms inside a run: a thick wall with an opening just inside the room walls */
const PORTAL = { d: 0.8, halfW: 3.9, top: 4.6, every: 40, clear: 3.0 }

export class Realms {
  private worlds: { group: THREE.Group; from: number; to: number }[] = []
  /** where every doorway between rooms stands (s, m), in order */
  readonly doorways: number[] = []
  private mat = new THREE.MeshStandardMaterial({ color: '#FFFFFF', metalness: 0.05, roughness: 0.7 })
  private lamp = new THREE.MeshStandardMaterial({ color: '#FFFFFF', emissive: new THREE.Color('#FFFFFF'), emissiveIntensity: 0.95, roughness: 0.4 })

  constructor(scene: THREE.Scene, route: RouteLayout) {
    const box = new THREE.BoxGeometry(1, 1, 1)
    route.runs.forEach((r, k) => {
      const rh = RHYTHM[k % RHYTHM.length], rnd = mulberry32(7100 + k * 31)
      const mats: THREE.Matrix4[] = [], tints: number[] = [], lamps: THREE.Matrix4[] = []
      const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3()
      const at = (x: number, y0: number, y1: number, z0: number, len: number, w: number) => {
        sc.set(w, y1 - y0, len)
        p.set(x, (y0 + y1) / 2, -(z0 + len / 2))
        return m.compose(p, q, sc).clone()
      }
      const put = (x: number, y0: number, y1: number, z0: number, len: number, w: number, tint: number) => {
        mats.push(at(x, y0, y1, z0, len, w)); tints.push(tint)
      }
      const light = (x: number, y0: number, y1: number, z0: number, len: number, w: number) => lamps.push(at(x, y0, y1, z0, len, w))
      const from = r.gateS + BULK.z + BULK.d, to = r.nextGateS + BULK.z
      const C = rh.ceil, C2 = Math.max(C, ALCOVE.ceil), span = ALCOVE.face + rh.b * 2
      // every door's leaves move out to the side, up or down: an alcove round each, merged where they overlap
      const zones: [number, number][] = []
      for (const e of [...r.extras].sort((a, b) => a.s - b.s)) {
        const a = Math.max(from, e.s - 3.2), b = Math.min(to, e.s + 4.2)
        if (b <= a) continue
        const last = zones[zones.length - 1]
        if (last && a <= last[1] + 1.5) last[1] = Math.max(last[1], b)
        else zones.push([a, b])
      }
      const inZone = (a: number, b: number) => zones.some(([c, d]) => b > c && a < d)
      // the floor, flush under the deck's top, out past the walls; none where the deck itself has a gap
      for (const [a0, b0] of route.segments) {
        const a = Math.max(a0, from), b = Math.min(b0, to)
        for (let s = a; s < b - 0.05; s += FLOOR_STEP) put(0, -0.7, -0.03, s, Math.min(FLOOR_STEP, b - s) + 0.01, 2 * span, 0.8)
      }
      // the free stretches between alcoves
      const free: [number, number][] = []
      let cur = from
      for (const [a, b] of zones) { if (a > cur) free.push([cur, a]); cur = b }
      if (cur < to) free.push([cur, to])
      for (const side of [-1, 1]) {
        for (const [fa, fb] of free) {
          let s = fa
          while (s < fb - 0.05) {
            const len = Math.min(fb - s, rh.b * (1 + Math.floor(rnd() * 3)))
            // a bay: the face steps in or out a little and runs up into the ceiling
            const face = INNER + (rnd() < 0.35 ? rh.b * 0.5 : 0) + rnd() * 0.25
            const t0 = 0.86 + rnd() * 0.16
            put(side * (face + rh.b), -12, C + 0.9, s, len, rh.b * 2, t0)
            // now and then a ledge or a pier stands out from the face
            if (rnd() < 0.3 && len > 1.2) put(side * (face - rh.b * 0.25), 2.6 + rnd() * 1.5, C, s + len * 0.2, len * 0.6, rh.b * 0.5, t0 + 0.04)
            s += len
            // now and then a lit slot: the wall steps back and a tall light stands in the recess
            if (rnd() < 0.14 && s < fb - 1) {
              const w = Math.min(fb - s, rh.b * (0.5 + rnd() * 0.6)), back = INNER + rh.b * 0.9
              put(side * (back + rh.b), -12, C + 0.9, s, w, rh.b * 2, 0.8)
              light(side * (back - 0.02), 0.4, C - 0.4, s + w * 0.3, w * 0.4, 0.06)
              s += w
            }
          }
        }
        // each alcove: its back wall, and the jambs that close it at both ends
        for (const [a, b] of zones) {
          put(side * (ALCOVE.face + rh.b), -12, C2 + 0.9, a, b - a, rh.b * 2, 0.84)
          for (const z of [a - 0.6, b]) put(side * (INNER + ALCOVE.face + rh.b * 2) / 2, -12, C2 + 0.9, z, 0.6, ALCOVE.face + rh.b * 2 - INNER, 0.9)
        }
      }
      // the ceiling: solid slabs, a light panel set into every few, coffers below; raised over each alcove
      for (let s = from; s < to - 0.05; ) {
        const len = Math.min(to - s, rh.b * (2 + Math.floor(rnd() * 3)))
        if (inZone(s, s + len)) {
          const z = zones.find(([c, d]) => s + len > c && s < d)!
          if (s < z[0]) put(0, C, C + 0.9, s, z[0] - s, 2 * span, 0.86)
          put(0, C2, C2 + 0.9, z[0], z[1] - z[0], 2 * span, 0.86)
          light(0, C2 - 0.04, C2, z[0] + 0.8, z[1] - z[0] - 1.6, 3.2)
          if (C2 > C) for (const e of [z[0] - 0.6, z[1]]) put(0, C, C2 + 0.9, e, 0.6, 2 * span, 0.9) // the lips where it steps up
          s = z[1] + 0.6
          continue
        }
        put(0, C, C + 0.9, s, len, 2 * span, 0.84 + rnd() * 0.1)
        if (rnd() < 0.3) light(0, C - 0.04, C, s + len * 0.2, len * 0.6, 2.4 + rnd() * 2)
        else if (rnd() < 0.5) { const w = 1.6 + rnd() * 3, x = (rnd() - 0.5) * 3; put(x, C - 0.3 - rnd() * 0.5, C, s + len * 0.15, len * 0.7, w, 0.9) }
        s += len
      }
      // beams across, below the ceiling (never over a door)
      for (let s = from + 6; s < to - 4; s += rh.b * 3 + rnd() * 6) {
        if (rnd() > rh.beam || inZone(s - 1, s + 2)) continue
        const y = C - 1.2 - rnd() * 0.8
        put(0, y, y + rh.b * 0.6, s, rh.b * (0.7 + rnd() * 0.6), 2 * span, 0.8 + rnd() * 0.1)
      }
      // doorways between the rooms of a long run, wherever nothing stands within reach of the wall
      const busy = [...r.obstacles.map(o => o.s), ...r.extras.map(x => x.s), ...r.crystals.map(c => c.s), ...(r.boost ? [r.boost.s] : [])]
      for (let want = from + PORTAL.every; want < to - 30; ) {
        let at = -1
        for (let d = 0; d <= 14 && at < 0; d += 0.5) {
          for (const c of [want + d, want - d]) {
            if (at < 0 && c > from + 20 && c < to - 20 && !inZone(c - 2, c + 2) && busy.every(b => Math.abs(b - c) > PORTAL.clear)) at = c
          }
        }
        if (at < 0) { want += 8; continue }
        const z = at - PORTAL.d / 2, side = span - PORTAL.halfW
        put(-(PORTAL.halfW + side / 2), -12, C + 0.9, z, PORTAL.d, side, 0.78)
        put(PORTAL.halfW + side / 2, -12, C + 0.9, z, PORTAL.d, side, 0.78)
        put(0, PORTAL.top, C + 0.9, z, PORTAL.d, 2 * PORTAL.halfW, 0.76)
        this.doorways.push(at)
        want = at + PORTAL.every
      }
      // the bulkhead round the gate this chamber ends at: the gate is the doorway to the next chamber
      const z0 = r.nextGateS + BULK.z
      put(-(BULK.halfW + 6), -12, C + 0.9, z0, BULK.d, 12, 0.9)
      put(BULK.halfW + 6, -12, C + 0.9, z0, BULK.d, 12, 0.9)
      put(0, BULK.top, C + 0.9, z0, BULK.d, 2 * BULK.halfW, 0.86)
      const group = new THREE.Group()
      const im = new THREE.InstancedMesh(box, this.mat, mats.length)
      mats.forEach((M, i) => { im.setMatrixAt(i, M); im.setColorAt(i, new THREE.Color().setScalar(tints[i])) })
      im.frustumCulled = false
      group.add(im)
      if (lamps.length) {
        const lm = new THREE.InstancedMesh(box, this.lamp, lamps.length)
        lamps.forEach((M, i) => lm.setMatrixAt(i, M))
        lm.frustumCulled = false
        group.add(lm)
      }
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
