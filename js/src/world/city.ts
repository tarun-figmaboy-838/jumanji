// The crystal city's floating districts: the title's city round the facility (facility.ts) and the city the drone
// flies out over at the end (exitCity.ts) are built by the same hand. Each district stands on a faceted rock coming to
// a point below, flat on top with a lit rim, and grows like a crystal cluster in one hue: the tallest crystal at its
// heart with lower ones leaning out from its root, a ring of spires, clusters of three and blades round it, crystal
// sky bridges from the heart and a fringe of small crystals round the rim. Every crystal is a cut hexagonal (or flat)
// prism with a faceted point, its colour clearing toward the point, a lit collar under its point, its edges in fine
// light, lamps on the tallest tips. Everything merges into four draw calls (rocks, crystals, light, edge lines); the
// crystals are realistic polished solid crystal (crystal.ts realCrystal), never see-through.
import * as THREE from 'three'
import { COL } from './palette.ts'
import { merge, paint } from './tunnel.ts'
import { solidCrystal, realCrystal } from './crystal.ts'

/** a district's body, its crown and its light bands: sapphire, violet, teal */
export const HUES = [['#2E5FC0', '#8CC4FF', COL.cyan], ['#5B3FC8', '#C3B2FF', '#C9B8FF'], ['#1C7F9A', '#9FF0FF', '#7DF9E0']]

/** a district: centre (x, z), rock radius R, the top of its slab, its central tower's height */
export interface Isle { x: number; z: number; R: number; top: number; H0: number }

export class CityBuilder {
  private rockGeo: THREE.BufferGeometry[] = []
  private bodyGeo: THREE.BufferGeometry[] = []
  private bandGeo: THREE.BufferGeometry[] = []
  private edgePos: number[] = []

  /** every random draw comes from rnd, in a fixed order (the same seed builds the same city) */
  constructor(private rnd: () => number) {}

  /** one crystal: a prism of `seg` sides rising h from its foot (x, y, z), radius r narrowing to 0.86 r, into a cut
   *  point `pt` of its height; stretched sx by sz, turned `turn` about its own axis, then leaning `lean` rad out toward
   *  the bearing `dir`. Its colour runs from the district's hue at the foot to its crown colour at the point; its edges
   *  are cut in fine light, a lit collar rings the point's foot (and a tall one's middle), a lamp may sit on its tip */
  private crystal(x: number, y: number, z: number, h: number, r: number, seg: number, lean: number, dir: number, [hue, crown, band]: string[],
    o: { pt?: number; sx?: number; sz?: number; turn?: number; edges?: boolean; collar?: boolean; lamp?: boolean } = {}): void {
    const pt = o.pt ?? 0.26, sx = o.sx ?? 1, sz = o.sz ?? 1, turn = o.turn ?? 0, hs = h * (1 - pt)
    const place = (g: THREE.BufferGeometry) => g.scale(sx, 1, sz).rotateY(turn).rotateZ(-lean).rotateY(-dir).translate(x, y, z)
    const c0 = new THREE.Color(hue), c1 = new THREE.Color(crown)
    const grade = (g: THREE.BufferGeometry) => {
      const p = g.getAttribute('position'), a = new Float32Array(p.count * 3), c = new THREE.Color()
      for (let i = 0; i < p.count; i++) { c.lerpColors(c0, c1, Math.pow(Math.min(1, Math.max(0, p.getY(i) / h)), 1.4)); a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b }
      g.setAttribute('color', new THREE.BufferAttribute(a, 3))
      return g
    }
    const parts = [
      new THREE.CylinderGeometry(r * 0.86, r, hs, seg).rotateY(Math.PI / seg).translate(0, hs / 2, 0),
      new THREE.ConeGeometry(r * 0.86, h * pt, seg).rotateY(Math.PI / seg).translate(0, hs + (h * pt) / 2, 0),
    ]
    for (const g of parts) {
      place(grade(g))
      if (o.edges !== false) {
        const eg = new THREE.EdgesGeometry(g, 25), ea = eg.getAttribute('position')
        for (let i = 0; i < ea.count; i++) this.edgePos.push(ea.getX(i), ea.getY(i), ea.getZ(i))
        eg.dispose()
      }
      this.bodyGeo.push(g)
    }
    if (o.collar !== false) for (const f of h > 30 ? [0.55, 1] : [1]) {
      const yy = hs * f - 0.3, rr = (r + (r * 0.86 - r) * f) * 1.04 + 0.05
      this.bandGeo.push(paint(place(new THREE.CylinderGeometry(rr, rr, 0.3, seg, 1, true).rotateY(Math.PI / seg).translate(0, yy, 0)), band))
    }
    if (o.lamp) this.bandGeo.push(paint(new THREE.OctahedronGeometry(0.55, 0).scale(1, 1.6, 1).translate(0, h + 0.9, 0).rotateZ(-lean).rotateY(-dir).translate(x, y, z), '#F4FCFF'))
  }

  /** one district: the rock (a bevelled top slab, then a faceted point down) and its lit rim; at its heart the tallest
   *  crystal with a cluster of lower ones leaning out from its root; a ring of lower spires, clusters of three and
   *  blades round it (graded down, kinds staggered by `nth`) with crystal sky bridges to every other one; and a fringe
   *  of small crystals leaning out round the rim */
  district(o: Isle, spin: number, look: string[], nth: number): void {
    const rnd = this.rnd, { x: cx, z: cz, R, top, H0 } = o
    this.rockGeo.push(paint(new THREE.CylinderGeometry(R * 0.96, R, 1.2, 10).rotateY(spin).translate(cx, top - 0.6, cz), '#1E3768'))
    this.rockGeo.push(paint(new THREE.CylinderGeometry(R, R * 0.55, 3, 10).rotateY(spin).translate(cx, top - 2.7, cz), '#203F78'))
    this.rockGeo.push(paint(new THREE.CylinderGeometry(R * 0.55, 0, R * 1.5, 10).rotateY(spin).translate(cx, top - 4.2 - R * 0.75, cz), '#24346E'))
    this.bandGeo.push(paint(new THREE.CylinderGeometry(R + 0.08, R + 0.08, 0.3, 10, 1, true).rotateY(spin).translate(cx, top - 0.35, cz), look[2]))
    const y0 = top - 0.4, r0 = R * 0.2
    this.crystal(cx, y0, cz, H0, r0, 6, 0, 0, look, { turn: spin, lamp: true })
    for (let i = 0; i < 4; i++) {
      const a = spin + 0.4 + (i / 4) * Math.PI * 2 + (rnd() - 0.5) * 0.5
      this.crystal(cx + Math.cos(a) * r0 * 0.9, y0, cz + Math.sin(a) * r0 * 0.9, H0 * (0.4 + 0.3 * rnd()), r0 * (0.55 + 0.2 * rnd()), 6, 0.12 + 0.14 * rnd(), a, look, { turn: rnd() * Math.PI })
    }
    const n = 5 + Math.floor(rnd() * 3)
    for (let i = 0; i < n; i++) {
      const ang = spin + (i / n) * Math.PI * 2 + (rnd() - 0.5) * 0.3, rr = R * (0.55 + 0.15 * (i % 2))
      const tx = cx + Math.cos(ang) * rr, tz = cz + Math.sin(ang) * rr
      const h = H0 * (0.32 + 0.4 * rnd()), r = R * (0.1 + 0.05 * rnd())
      const kind = (i + nth) % 3
      if (kind === 0) this.crystal(tx, y0, tz, h, r, 6, 0, 0, look, { turn: rnd() * Math.PI, lamp: true })
      else if (kind === 1) {
        this.crystal(tx, y0, tz, h, r, 6, 0.05, ang, look, { turn: rnd() * Math.PI, lamp: true })
        for (const k of [-1, 1]) this.crystal(tx, y0, tz, h * (0.5 + 0.15 * rnd()), r * 0.7, 6, 0.22, ang + k * 1.2, look, { turn: rnd() * Math.PI })
      } else this.crystal(tx, y0, tz, h * 0.85, r, 4, 0, 0, look, { turn: -ang, sx: 1.5, sz: 0.62, pt: 0.2 })
      // a crystal sky bridge from the heart to every other tower, a little under the lower one's head
      if (i % 2 === 0) {
        const L = rr - R * 0.2 - r, y = top + h * (0.4 + 0.15 * rnd())
        const mid = new THREE.Vector3(cx + Math.cos(ang) * (R * 0.2 + L / 2), y, cz + Math.sin(ang) * (R * 0.2 + L / 2))
        this.bodyGeo.push(paint(new THREE.BoxGeometry(L, 0.7, 1.1).rotateY(-ang).translate(mid.x, mid.y, mid.z), look[0]))
        this.bandGeo.push(paint(new THREE.BoxGeometry(L, 0.12, 0.3).rotateY(-ang).translate(mid.x, mid.y + 0.41, mid.z), look[2]))
      }
    }
    for (let k = 0; k < 12; k++) {
      const a = spin + (k / 12) * Math.PI * 2 + (rnd() - 0.5) * 0.3, rr = R * (0.8 + 0.08 * rnd())
      this.crystal(cx + Math.cos(a) * rr, y0, cz + Math.sin(a) * rr, 2 + 3.5 * rnd(), 0.5 + 0.4 * rnd(), 6, 0.3 + 0.2 * rnd(), a, look, { pt: 0.4, edges: false, collar: false, turn: rnd() * Math.PI })
    }
  }

  /** the city in four draw calls: the rocks and the crystals, the light bands in `lightMat`, the
   *  edges in fine light. Returns them with everything to dispose */
  build(lightMat: THREE.Material): { meshes: THREE.Object3D[]; disposables: { dispose(): void }[] } {
    const rockMat = solidCrystal('#FFFFFF', 0.55, true), cityMat = realCrystal(undefined, true)
    const cityEdges = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(this.edgePos, 3))
    const edgeMat = new THREE.LineBasicMaterial({ color: '#CFF4FF', transparent: true, opacity: 0.4, fog: true })
    const rocks = new THREE.Mesh(merge(this.rockGeo), rockMat), towers = new THREE.Mesh(merge(this.bodyGeo), cityMat), bands = new THREE.Mesh(merge(this.bandGeo), lightMat)
    this.rockGeo = []; this.bodyGeo = []; this.bandGeo = []; this.edgePos = []
    return { meshes: [rocks, towers, bands, new THREE.LineSegments(cityEdges, edgeMat)], disposables: [rockMat, cityMat, edgeMat, cityEdges, rocks.geometry, towers.geometry, bands.geometry] }
  }
}
