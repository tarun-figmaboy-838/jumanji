// The crystal city's floating districts: the title's city round the facility (facility.ts) and the city the drone
// flies out over at the end (exitCity.ts) are built by the same hand. Each district stands on a faceted rock coming to
// a point below, held up by the levitation crystal glowing at that point, flat on top with a lit rim, and is a real
// city in one hue, built of crystal and trimmed in the citadel gate's gold: a landmark at its heart (a setback
// skyscraper on a podium, or a sky-deck needle), a ring of buildings round it (square setback towers with flat roofs
// and masts, domed halls, twin slab towers joined by sky bridges, sky-deck needles, terraced halls, round towers with a
// cut crystal crown), sky bridges from the landmark, low blocks filling the streets between them, a lit ring road and
// avenues on the ground, and a few small crystals growing at the rim. Every building has lit floors (each lit a little
// differently, so the floors read as windows), its edges cut in fine light, gold cornices at its setbacks, beacons on
// the tallest tips. Sky bridges join each district to its neighbours (slim crystal decks at street level, lit rails, a
// gold arch under a long span) and the city's traffic runs along them, a lane each way. Everything merges into six
// draw calls (rocks, crystal bodies, gold, light, edge lines, traffic); the bodies are realistic polished solid crystal
// (crystal.ts realCrystal), never see-through.
import * as THREE from 'three'
import { COL } from './palette.ts'
import { merge, paint } from './tunnel.ts'
import { solidCrystal, realCrystal, realGold } from './crystal.ts'

/** a district's body, its crown and its light bands: sapphire, violet, teal */
export const HUES = [['#2E5FC0', '#8CC4FF', COL.cyan], ['#5B3FC8', '#C3B2FF', '#C9B8FF'], ['#1C7F9A', '#9FF0FF', '#7DF9E0']]

/** a district: centre (x, z), rock radius R, the top of its slab, its landmark's height */
export interface Isle { x: number; z: number; R: number; top: number; H0: number }

/** one building's frame: where it stands, the foot and height its colour is graded over, its district's look and its
 *  own shade (so neighbours read apart), the step between its lit floors (0: none) */
interface Bld { x: number; z: number; y: number; H: number; look: string[]; shade: number; step: number }

export class CityBuilder {
  private rockGeo: THREE.BufferGeometry[] = []
  private bodyGeo: THREE.BufferGeometry[] = []
  private goldGeo: THREE.BufferGeometry[] = []
  private bandGeo: THREE.BufferGeometry[] = []
  private edgePos: number[] = []
  /** the traffic's lanes: [ax, ay, az, bx, by, bz] each, one way */
  private lanes: number[][] = []

  /** every random draw comes from rnd, in a fixed order (the same seed builds the same city) */
  constructor(private rnd: () => number) {}

  private edges(g: THREE.BufferGeometry): void {
    const eg = new THREE.EdgesGeometry(g, 25), ea = eg.getAttribute('position')
    for (let i = 0; i < ea.count; i++) this.edgePos.push(ea.getX(i), ea.getY(i), ea.getZ(i))
    eg.dispose()
  }
  /** colour a body from its district's hue at the building's foot to its crown colour at its head */
  private grade(g: THREE.BufferGeometry, b: Bld): THREE.BufferGeometry {
    const c0 = new THREE.Color(b.look[0]).multiplyScalar(b.shade), c1 = new THREE.Color(b.look[1]).multiplyScalar(0.7 + 0.3 * b.shade)
    const p = g.getAttribute('position'), a = new Float32Array(p.count * 3), c = new THREE.Color()
    for (let i = 0; i < p.count; i++) { c.lerpColors(c0, c1, Math.pow(Math.min(1, Math.max(0, (p.getY(i) - b.y) / b.H)), 1.3)); a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b }
    g.setAttribute('color', new THREE.BufferAttribute(a, 3))
    return g
  }
  /** a body in crystal, its edges cut in light */
  private body(g: THREE.BufferGeometry, b: Bld): void { this.grade(g, b); this.edges(g); this.bodyGeo.push(g) }
  /** a prism of `seg` sides (flat-sided toward the axes), stretched sx by sz, turned `turn` */
  private prismGeo(r0: number, r1: number, h: number, seg: number, turn: number, sx: number, sz: number): THREE.BufferGeometry {
    return new THREE.CylinderGeometry(r1, r0, h, seg).rotateY(Math.PI / seg).scale(sx, 1, sz).rotateY(turn)
  }
  /** one section of a building from y0 to y1 (radius r0 at its foot, r1 at its head), with its lit floors */
  private section(b: Bld, x: number, z: number, y0: number, y1: number, r0: number, r1: number, seg: number, turn = 0, sx = 1, sz = 1): void {
    const h = y1 - y0
    this.body(this.prismGeo(r0, r1, h, seg, turn, sx, sz).translate(x, y0 + h / 2, z), b)
    if (!b.step) return
    for (let y = y0 + b.step * 0.7; y < y1 - b.step * 0.45; y += b.step) {
      const r = (r0 + (r1 - r0) * ((y - y0) / h)) * 1.025 + 0.04
      this.bandGeo.push(paint(new THREE.CylinderGeometry(r, r, Math.min(0.5, b.step * 0.16), seg, 1, true).rotateY(Math.PI / seg).scale(sx, 1, sz).rotateY(turn).translate(x, y, z), b.look[2], 0.45 + 0.55 * this.rnd()))
    }
  }
  /** a gold cornice: a solid ledge a little proud of the section under it */
  private cornice(x: number, z: number, y: number, r: number, seg: number, turn = 0, sx = 1, sz = 1, t = 0.45): void {
    this.goldGeo.push(this.prismGeo(r * 1.07 + 0.12, r * 1.07 + 0.12, t, seg, turn, sx, sz).translate(x, y + t / 2, z))
  }
  private lamp(x: number, y: number, z: number, k = 1): void { this.bandGeo.push(paint(new THREE.OctahedronGeometry(0.55 * k, 0).scale(1, 1.6, 1).translate(x, y, z), '#F4FCFF')) }
  /** a mast on a flat roof: a gold stem, a beacon on top */
  private mast(x: number, y: number, z: number, h: number): void {
    this.goldGeo.push(new THREE.CylinderGeometry(0.1, 0.22, h, 6).translate(x, y + h / 2, z))
    this.lamp(x, y + h + 0.5, z, 0.7)
  }
  /** a cut crystal point: `seg` facets narrowing from r to a tip over h */
  private point(b: Bld, x: number, z: number, y: number, h: number, r: number, seg: number, turn = 0, sx = 1, sz = 1): void {
    this.body(new THREE.ConeGeometry(r, h, seg).rotateY(Math.PI / seg).scale(sx, 1, sz).rotateY(turn).translate(x, y + h / 2, z), b)
  }
  /** one small crystal growing out of the ground, leaning `lean` rad out toward the bearing `dir` */
  private crystal(b: Bld, x: number, y: number, z: number, h: number, r: number, lean: number, dir: number, turn: number): void {
    const hs = h * 0.6, lay = (g: THREE.BufferGeometry) => g.rotateY(turn).rotateZ(-lean).rotateY(-dir).translate(x, y, z)
    for (const g of [new THREE.CylinderGeometry(r * 0.86, r, hs, 6).translate(0, hs / 2, 0), new THREE.ConeGeometry(r * 0.86, h - hs, 6).translate(0, hs + (h - hs) / 2, 0)]) {
      this.grade(lay(g), b)
      this.bodyGeo.push(g)
    }
  }

  // ---- the buildings (each stands with its foot at b.y)

  /** a setback skyscraper: three tiers stepping in, a gold cornice at each setback, then a cut crystal crown with a
   *  beacon (`crown`) or a flat roof with a mast */
  private setback(b: Bld, h: number, r: number, seg: number, turn: number, crown: boolean): void {
    const { x, z, y } = b
    const tiers: [number, number, number, number][] = [[0, 0.48, 1, 0.96], [0.48, 0.72, 0.8, 0.76], [0.72, 0.86, 0.6, 0.56]]
    for (const [f0, f1, k0, k1] of tiers) {
      this.section(b, x, z, y + h * f0, y + h * f1, r * k0, r * k1, seg, turn)
      this.cornice(x, z, y + h * f1, r * k1, seg, turn)
    }
    if (crown) {
      this.point(b, x, z, y + h * 0.86 + 0.45, h * 0.14, r * 0.56 * 1.07, seg, turn)
      this.lamp(x, y + h + 1.2, z)
    } else this.mast(x, y + h * 0.86 + 0.45, z, h * 0.1)
  }
  /** a domed hall: a podium, a drum with its floors, a gold cornice, a faceted crystal dome, a gold lantern and a spire */
  private domeHall(b: Bld, r: number, turn: number): void {
    const { x, z, y } = b, yp = y + r * 0.7, yd = yp + 0.35 + r * 2.1
    this.section(b, x, z, y, yp, r * 1.3, r * 1.26, 8, turn)
    this.cornice(x, z, yp, r * 1.26, 8, turn, 1, 1, 0.35)
    this.section(b, x, z, yp + 0.35, yd, r, r * 0.97, 12, turn)
    this.cornice(x, z, yd, r * 0.97, 12, turn)
    this.body(new THREE.SphereGeometry(r * 0.98, 12, 4, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 1.15, 1).rotateY(turn).translate(x, yd + 0.45, z), b)
    const yl = yd + 0.45 + r * 1.1
    this.goldGeo.push(new THREE.CylinderGeometry(r * 0.2, r * 0.24, r * 0.5, 8).translate(x, yl + r * 0.2, z))
    this.point(b, x, z, yl + r * 0.45, r * 1.3, r * 0.16, 6, turn)
    this.lamp(x, yl + r * 1.9, z, 0.7)
  }
  /** twin slab towers, side by side across the bearing `ang`, joined by two sky bridges, each ending in a cut crown */
  private twins(b: Bld, h: number, r: number, ang: number): void {
    const tx = -Math.sin(ang), tz = Math.cos(ang), off = r * 0.95
    for (const k of [-1, 1]) {
      const hh = h * (k < 0 ? 1 : 0.84), px = b.x + tx * k * off, pz = b.z + tz * k * off
      this.section(b, px, pz, b.y, b.y + hh * 0.9, r, r * 0.95, 4, -ang, 1.5, 0.5)
      this.cornice(px, pz, b.y + hh * 0.9, r * 0.95, 4, -ang, 1.5, 0.5, 0.35)
      this.point(b, px, pz, b.y + hh * 0.9 + 0.35, hh * 0.1, r * 0.95, 4, -ang, 1.5, 0.5)
    }
    for (const f of [0.42, 0.68]) {
      const y = b.y + h * f
      this.body(new THREE.BoxGeometry(r * 0.9, 1, off * 2).rotateY(-ang).translate(b.x, y, b.z), b)
      this.bandGeo.push(paint(new THREE.BoxGeometry(r * 0.92, 0.18, off * 2).rotateY(-ang).translate(b.x, y + 0.1, b.z), b.look[2], 0.9))
    }
  }
  /** a sky-deck needle: a slim shaft with its floors, a wide crystal deck ringed in gold and light, a short shaft and
   *  a long cut point with a beacon */
  private needle(b: Bld, h: number, r: number, turn: number): void {
    const { x, z, y } = b
    this.section(b, x, z, y, y + h * 0.68, r * 0.62, r * 0.5, 8, turn)
    this.body(new THREE.CylinderGeometry(r * 1.45, r * 0.55, h * 0.07, 16).translate(x, y + h * 0.715, z), b)
    this.goldGeo.push(new THREE.CylinderGeometry(r * 1.5, r * 1.5, 0.4, 16).translate(x, y + h * 0.75 + 0.2, z))
    this.bandGeo.push(paint(new THREE.CylinderGeometry(r * 1.47, r * 1.47, 0.32, 16, 1, true).translate(x, y + h * 0.725, z), b.look[2]))
    this.section(b, x, z, y + h * 0.75 + 0.4, y + h * 0.84, r * 0.4, r * 0.34, 8, turn)
    this.point(b, x, z, y + h * 0.84, h * 0.16, r * 0.34, 8, turn)
    this.lamp(x, y + h + 0.9, z, 0.8)
  }
  /** a terraced hall: four square terraces stepping in, each edged in light, a small crystal on the top terrace */
  private terraces(b: Bld, h: number, r: number, turn: number): void {
    const { x, z, y } = b
    for (let i = 0; i < 4; i++) {
      const k = 1 - i * 0.2, y1 = y + (h * (i + 1)) / 4
      this.section(b, x, z, y + (h * i) / 4, y1, r * k, r * k, 4, turn)
      this.bandGeo.push(paint(this.prismGeo(r * k * 1.03 + 0.06, r * k * 1.03 + 0.06, 0.25, 4, turn, 1, 1).translate(x, y1 - 0.1, z), b.look[2], 0.85))
    }
    this.crystal(b, x, y + h - 0.2, z, r * 1.2, r * 0.18, 0, 0, turn)
  }
  /** a round tower: a faceted drum tapering gently, a gold cornice and a cut crystal crown with a beacon */
  private round(b: Bld, h: number, r: number, turn: number): void {
    const { x, z, y } = b
    this.section(b, x, z, y, y + h * 0.82, r, r * 0.84, 16, turn)
    this.cornice(x, z, y + h * 0.82, r * 0.84, 16, turn)
    this.point(b, x, z, y + h * 0.82 + 0.45, h * 0.18, r * 0.84 * 1.07, 8, turn)
    this.lamp(x, y + h + 1, z, 0.8)
  }
  /** a low block: a square or long block with a lit floor or two and a lit parapet round its flat roof */
  private block(b: Bld, h: number, r: number, turn: number, sx: number): void {
    const { x, z, y } = b
    this.section(b, x, z, y, y + h, r, r, 4, turn, sx, 1)
    this.bandGeo.push(paint(this.prismGeo(r * 1.04 + 0.05, r * 1.04 + 0.05, 0.22, 4, turn, sx, 1).translate(x, y + h - 0.05, z), b.look[2], 0.6 + 0.3 * this.rnd()))
  }

  /** one district: the rock (a bevelled top slab, then a faceted point down) and its lit rim, the lit ring road and
   *  avenues on its ground, the landmark at its heart, a ring of buildings round it (graded down, kinds staggered by
   *  `nth`) with sky bridges from the landmark to the towers, low blocks filling the streets and a few small crystals
   *  at the rim. `far` districts (seen small, from far off) leave out the low blocks and space their floors wider */
  /** the capital's crown spire (the landmark seen from the title's approach and ended on at the finale): a podium, a
   *  three-sided shaft in three twisting tiers between gold cornices, three tall buttress fins leaning in to it, a gold
   *  halo ring high up and a crown of three crystal points flaring out round the long central point and its beacon.
   *  Built without random draws (its look is the same wherever it is built) */
  private crownSpire(b: Bld, R: number, h: number, spin: number): void {
    const { x, z, y } = b
    const bands = (y0: number, y1: number, r0: number, r1: number, seg: number, turn: number) => {
      let i = 0
      for (let yy = y0 + 2.2; yy < y1 - 1.6; yy += 3.2, i++) {
        const r = (r0 + (r1 - r0) * ((yy - y0) / (y1 - y0))) * 1.03 + 0.05
        this.bandGeo.push(paint(new THREE.CylinderGeometry(r, r, 0.42, seg, 1, true).rotateY(Math.PI / seg + turn).translate(x, yy, z), b.look[2], 0.55 + 0.45 * (((i * 7) % 5) / 4)))
      }
    }
    const podH = Math.max(3, h * 0.05)
    this.body(this.prismGeo(R * 0.36, R * 0.34, podH, 8, spin, 1, 1).translate(x, y + podH / 2, z), b)
    this.cornice(x, z, y + podH, R * 0.34, 8, spin, 1, 1, 0.4)
    let y0 = y + podH + 0.4
    const tiers: [number, number, number][] = [[0.42, 0.26, 0.2], [0.24, 0.2, 0.15], [0.16, 0.15, 0.1]]
    tiers.forEach(([f, r0, r1], i) => {
      const y1 = y0 + h * f, turn = spin + i * 0.35
      this.body(this.prismGeo(R * r0, R * r1, y1 - y0, 3, turn, 1, 1).translate(x, (y0 + y1) / 2, z), b)
      bands(y0, y1, R * r0, R * r1, 3, turn)
      this.cornice(x, z, y1, R * r1, 3, turn, 1, 1, 0.5)
      y0 = y1 + 0.5
    })
    // the fins: tall slabs at the three corners, leaning in to the shaft
    for (let k = 0; k < 3; k++) {
      const a = spin + (k / 3) * Math.PI * 2, fh = h * 0.5
      const g = new THREE.BoxGeometry(0.7, fh, R * 0.2).translate(0, fh / 2, 0).rotateX(0.07).translate(0, 0, R * 0.36).rotateY(-a + Math.PI / 2).translate(x, y + podH, z)
      this.body(g, b)
    }
    // the halo, the crown of three points and the long central point with its beacon
    const yh = y0 + 0.4
    this.goldGeo.push(new THREE.TorusGeometry(R * 0.2, 0.32, 6, 30).rotateX(Math.PI / 2).translate(x, yh, z))
    this.bandGeo.push(paint(new THREE.TorusGeometry(R * 0.2, 0.12, 4, 30).rotateX(Math.PI / 2).translate(x, yh - 0.45, z), '#F4FCFF'))
    for (let k = 0; k < 3; k++) {
      const a = spin + (k / 3) * Math.PI * 2 + Math.PI / 3
      this.body(new THREE.ConeGeometry(R * 0.06, h * 0.13, 6).translate(0, h * 0.065, 0).rotateZ(-0.32).rotateY(-a).translate(x + Math.cos(a) * R * 0.08, yh, z + Math.sin(a) * R * 0.08), b)
    }
    this.point(b, x, z, yh - 0.2, h * 0.22, R * 0.09, 6, spin)
    this.lamp(x, yh + h * 0.22 + 1.4, z, 1.5)
  }

  district(o: Isle, spin: number, look: string[], nth: number, far = false, crown = false): void {
    const rnd = this.rnd, { x: cx, z: cz, R, top, H0 } = o
    this.rockGeo.push(paint(new THREE.CylinderGeometry(R * 0.96, R, 1.2, 10).rotateY(spin).translate(cx, top - 0.6, cz), '#1E3768'))
    this.rockGeo.push(paint(new THREE.CylinderGeometry(R, R * 0.55, 3, 10).rotateY(spin).translate(cx, top - 2.7, cz), '#203F78'))
    this.rockGeo.push(paint(new THREE.CylinderGeometry(R * 0.55, 0, R * 1.5, 10).rotateY(spin).translate(cx, top - 4.2 - R * 0.75, cz), '#24346E'))
    this.bandGeo.push(paint(new THREE.CylinderGeometry(R + 0.08, R + 0.08, 0.3, 10, 1, true).rotateY(spin).translate(cx, top - 0.35, cz), look[2]))
    // what holds it up: a levitation crystal glowing at the rock's point (the light under every island)
    const tip = top - 4.2 - R * 1.5
    this.bandGeo.push(paint(new THREE.OctahedronGeometry(1, 0).scale(R * 0.12, R * 0.42, R * 0.12).rotateY(spin).translate(cx, tip + R * 0.12, cz), look[1]))
    this.bandGeo.push(paint(new THREE.CylinderGeometry(R * 0.2, R * 0.2, 0.3, 10, 1, true).rotateY(spin).translate(cx, tip + R * 0.42, cz), look[2], 0.8))
    const y0 = top - 0.3
    const bld = (x: number, z: number, H: number): Bld => ({ x, z, y: y0, H, look, shade: 0.82 + 0.3 * rnd(), step: Math.min(5, Math.max(2.8, H / 18)) * (far ? 1.6 : 1) })
    const used: { x: number; z: number; r: number }[] = []
    // the ground: a lit ring road, and avenues out from the landmark to it between the ring's buildings
    const n = 6 + Math.floor(rnd() * 3), road = R * 0.8
    this.bandGeo.push(paint(new THREE.RingGeometry(road - 0.3, road + 0.3, 40).rotateX(-Math.PI / 2).translate(cx, top + 0.03, cz), look[2], 0.55))
    const avenues: number[] = []
    for (let i = 0; i < n; i += 2) {
      const a = spin + ((i + 0.5) / n) * Math.PI * 2, r0 = R * 0.34, L = road - r0
      avenues.push(a)
      this.bandGeo.push(paint(new THREE.PlaneGeometry(L, 0.45).rotateX(-Math.PI / 2).translate(r0 + L / 2, 0, 0).rotateY(-a).translate(cx, top + 0.035, cz), look[2], 0.45))
    }
    // the landmark: a setback skyscraper on a podium, or (every third district) a sky-deck needle
    const lb = bld(cx, cz, H0), rL = R * 0.21, podH = Math.max(3, H0 * 0.05)
    // (the capital's crown spire takes the landmark's place: the landmark is still laid out and dropped, so every
    // random draw after it, and so the rest of the city, is just as it was)
    const mark = [this.bodyGeo.length, this.bandGeo.length, this.goldGeo.length, this.edgePos.length]
    if (nth % 3 === 2) { this.needle(lb, H0, rL * 1.1, spin); used.push({ x: cx, z: cz, r: rL * 1.7 }) } else {
      this.section(lb, cx, cz, y0, y0 + podH, R * 0.32, R * 0.31, 8, spin)
      this.cornice(cx, cz, y0 + podH, R * 0.31, 8, spin, 1, 1, 0.35)
      this.setback({ ...lb, y: y0 + podH + 0.35 }, H0 * 0.95, rL, 8, spin, true)
      used.push({ x: cx, z: cz, r: R * 0.36 })
    }
    if (crown) {
      for (const g of [...this.bodyGeo.splice(mark[0]), ...this.bandGeo.splice(mark[1]), ...this.goldGeo.splice(mark[2])]) g.dispose()
      this.edgePos.length = mark[3]
      this.crownSpire(lb, R, H0 * 1.3, spin)
    }
    // the ring of buildings round it
    for (let i = 0; i < n; i++) {
      const ang = spin + (i / n) * Math.PI * 2 + (rnd() - 0.5) * 0.2, rr = R * (0.56 + 0.08 * (i % 2))
      const tx = cx + Math.cos(ang) * rr, tz = cz + Math.sin(ang) * rr
      const h = H0 * (0.3 + 0.38 * rnd()), r = R * (0.1 + 0.04 * rnd()), b = bld(tx, tz, h)
      const kind = (i + nth) % 6
      if (kind === 0) this.setback(b, h, r, 4, -ang, false)
      else if (kind === 1) { b.H = r * 8; this.domeHall(b, r * 1.25, spin) }
      else if (kind === 2) this.twins(b, h * 1.1, r * 0.95, ang)
      else if (kind === 3) this.needle(b, h * 1.15, r * 0.9, rnd() * Math.PI)
      else if (kind === 4) { b.H = h * 0.36; this.terraces(b, h * 0.36, r * 1.35, -ang) }
      else this.round(b, h, r * 0.9, rnd() * Math.PI)
      used.push({ x: tx, z: tz, r: r * [1.3, 1.7, 2.1, 1.4, 1.5, 1.2][kind] })
      // a sky bridge from the landmark to every other tower (not to the low halls), a little under the lower one's head
      if (i % 2 === 0 && kind !== 1 && kind !== 4) {
        const L = rr - R * 0.2 - r, y = y0 + h * (0.42 + 0.15 * rnd())
        const mx = cx + Math.cos(ang) * (R * 0.2 + L / 2), mz = cz + Math.sin(ang) * (R * 0.2 + L / 2)
        this.body(new THREE.BoxGeometry(L, 0.8, 1.2).rotateY(-ang).translate(mx, y, mz), lb)
        this.bandGeo.push(paint(new THREE.BoxGeometry(L, 0.14, 0.34).rotateY(-ang).translate(mx, y + 0.46, mz), look[2]))
      }
    }
    // low blocks in the streets: off the ring road, the avenues and every building
    if (!far) for (let k = 0, tries = 0; k < 16 && tries < 160; tries++) {
      const a = rnd() * Math.PI * 2, d = R * (0.36 + 0.52 * rnd()), fr = 0.75 + 0.6 * rnd(), sx = 1 + 0.6 * rnd()
      const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d, foot = fr * 0.71 * sx
      if (d + foot > R * 0.93 || Math.abs(d - road) < foot + 0.5) continue
      if (avenues.some(v => Math.cos(a - v) > 0 && Math.abs(Math.sin(a - v)) * d < foot + 0.4)) continue
      if (used.some(u => Math.hypot(u.x - x, u.z - z) < u.r + foot + 0.3)) continue
      used.push({ x, z, r: foot })
      const h = 1.8 + rnd() * (d < road ? 6 : 3.5), b = bld(x, z, h)
      b.step = h > 4 ? 2.6 : 0
      this.block(b, h, fr, -a, sx)
      k++
    }
    // a few small crystals growing at the rim, leaning out
    for (let k = 0; k < 6; k++) {
      const a = spin + ((k + 0.25) / 6) * Math.PI * 2 + (rnd() - 0.5) * 0.4, rr = R * (0.88 + 0.05 * rnd())
      this.crystal(bld(0, 0, 6), cx + Math.cos(a) * rr, y0, cz + Math.sin(a) * rr, 2 + 3 * rnd(), 0.45 + 0.35 * rnd(), 0.3 + 0.2 * rnd(), a, rnd() * Math.PI)
    }
  }

  /** sky bridges joining the districts into one city: each district to its nearest neighbours (at most `per`, within
   *  `maxD` m, rock tops within `maxDy` m), never across another district. Each is a slim crystal deck from rim to rim at
   *  street level, lit rails along both edges, a gold arch under a long span, and a lane each way for the traffic */
  links(isles: Isle[], per = 2, maxD = 120, maxDy = 14): void {
    const done = new Set<string>()
    isles.forEach((a, i) => {
      const near = isles.map((b, j) => ({ j, d: Math.hypot(b.x - a.x, b.z - a.z) - a.R - b.R }))
        .filter(o => o.j !== i && o.d < maxD && Math.abs(isles[o.j].top - a.top) < maxDy).sort((p, q) => p.d - q.d).slice(0, per)
      for (const { j } of near) {
        const key = Math.min(i, j) + ':' + Math.max(i, j)
        if (done.has(key)) continue
        const b = isles[j], dx = b.x - a.x, dz = b.z - a.z, L0 = Math.hypot(dx, dz), ux = dx / L0, uz = dz / L0
        // never through a third district
        const blocked = isles.some((c, k) => {
          if (k === i || k === j) return false
          const t = Math.max(0, Math.min(L0, (c.x - a.x) * ux + (c.z - a.z) * uz))
          return Math.hypot(a.x + ux * t - c.x, a.z + uz * t - c.z) < c.R + 6
        })
        if (blocked) continue
        done.add(key)
        this.bridge(a, b, HUES[(i + j) % 3])
      }
    })
  }
  private bridge(a: Isle, b: Isle, look: string[]): void {
    const dx = b.x - a.x, dz = b.z - a.z, D = Math.hypot(dx, dz), ux = dx / D, uz = dz / D
    const A = new THREE.Vector3(a.x + ux * a.R * 0.97, a.top - 0.2, a.z + uz * a.R * 0.97), B = new THREE.Vector3(b.x - ux * b.R * 0.97, b.top - 0.2, b.z - uz * b.R * 0.97)
    const L = A.distanceTo(B), mid = A.clone().add(B).multiplyScalar(0.5)
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), B.clone().sub(A).normalize())
    const lay = (g: THREE.BufferGeometry, off: THREE.Vector3) => g.applyQuaternion(q).translate(mid.x + off.x, mid.y + off.y, mid.z + off.z)
    const bl: Bld = { x: mid.x, z: mid.z, y: Math.min(A.y, B.y) - 1, H: 2, look, shade: 0.9, step: 0 }
    this.body(lay(new THREE.BoxGeometry(3.4, 0.7, L), new THREE.Vector3(0, -0.35, 0)), bl)
    const side = new THREE.Vector3(uz, 0, -ux)
    for (const k of [-1, 1]) this.bandGeo.push(paint(lay(new THREE.BoxGeometry(0.16, 0.22, L), side.clone().multiplyScalar(k * 1.62).setY(0.1)), look[2], 0.85))
    // a gold arch under a long span: a shallow curve from end to end, dipping a tenth of the span
    if (L > 26) {
      const N = 10, sag = L * 0.1
      for (let n = 0; n < N; n++) {
        const t0 = n / N, t1 = (n + 1) / N, p0 = A.clone().lerp(B, t0), p1 = A.clone().lerp(B, t1)
        p0.y -= 1.2 + sag * Math.sin(Math.PI * t0); p1.y -= 1.2 + sag * Math.sin(Math.PI * t1)
        const seg = p1.clone().sub(p0), m = p0.clone().add(p1).multiplyScalar(0.5)
        this.goldGeo.push(new THREE.BoxGeometry(0.5, 0.5, seg.length() + 0.1).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), seg.normalize())).translate(m.x, m.y, m.z))
        // hangers up to the deck at every other joint
        if (n % 2 === 1) { const h = 1.2 + sag * Math.sin(Math.PI * t1) - 0.7; this.goldGeo.push(new THREE.BoxGeometry(0.18, h, 0.18).translate(p1.x, p1.y + h / 2, p1.z)) }
      }
    }
    // the traffic: a lane each way, just over the deck
    for (const k of [-1, 1]) {
      const o = side.clone().multiplyScalar(k * 0.8).setY(0.45), p = A.clone().add(o), r = B.clone().add(o)
      this.lanes.push(k < 0 ? [p.x, p.y, p.z, r.x, r.y, r.z] : [r.x, r.y, r.z, p.x, p.y, p.z])
    }
  }

  /** the city in six draw calls: the rocks, the crystal bodies, the gold, the lights in `lightMat`, the edges in fine
   *  light and the bridges' traffic. Returns them with everything to dispose, and `traffic(t)` to move the traffic to
   *  time t (s) */
  build(lightMat: THREE.Material): { meshes: THREE.Object3D[]; disposables: { dispose(): void }[]; traffic: (t: number) => void } {
    const rockMat = solidCrystal('#FFFFFF', 0.55, true), cityMat = realCrystal(undefined, true), goldMat = realGold()
    const cityEdges = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(this.edgePos, 3))
    const edgeMat = new THREE.LineBasicMaterial({ color: '#CFF4FF', transparent: true, opacity: 0.4, fog: true })
    const rocks = new THREE.Mesh(merge(this.rockGeo), rockMat), towers = new THREE.Mesh(merge(this.bodyGeo), cityMat)
    const gold = new THREE.Mesh(merge(this.goldGeo.map(g => paint(g, '#FFFFFF'))), goldMat), bands = new THREE.Mesh(merge(this.bandGeo), lightMat)
    // the traffic on the bridges: lights spaced along every lane, all moving on at their lane's pace (one draw call)
    const cars: { a: number[]; L: number; v: number; f0: number }[] = []
    for (const ln of this.lanes) {
      const L = Math.hypot(ln[3] - ln[0], ln[4] - ln[1], ln[5] - ln[2]), n = Math.max(1, Math.round(L / 16)), v = 8 + this.rnd() * 4
      for (let k = 0; k < n; k++) cars.push({ a: ln, L, v, f0: (k + this.rnd() * 0.5) / n })
    }
    const carGeo = new THREE.BoxGeometry(0.5, 0.35, 2.6), carMat = new THREE.MeshBasicMaterial({ color: '#E8FBFF', fog: true })
    const traffic = new THREE.InstancedMesh(carGeo, carMat, Math.max(1, cars.length))
    traffic.count = cars.length
    traffic.frustumCulled = false
    const M = new THREE.Matrix4(), P = new THREE.Vector3(), Q = new THREE.Quaternion(), S = new THREE.Vector3(1, 1, 1), Z = new THREE.Vector3(0, 0, 1), D = new THREE.Vector3()
    const place = (t: number) => {
      cars.forEach((c, i) => {
        const f = (c.f0 + (t * c.v) / c.L) % 1, a = c.a
        D.set(a[3] - a[0], a[4] - a[1], a[5] - a[2])
        P.set(a[0] + D.x * f, a[1] + D.y * f, a[2] + D.z * f)
        Q.setFromUnitVectors(Z, D.normalize())
        traffic.setMatrixAt(i, M.compose(P, Q, S))
      })
      traffic.instanceMatrix.needsUpdate = true
    }
    place(0)
    this.rockGeo = []; this.bodyGeo = []; this.goldGeo = []; this.bandGeo = []; this.edgePos = []; this.lanes = []
    return {
      meshes: [rocks, towers, gold, bands, new THREE.LineSegments(cityEdges, edgeMat), traffic],
      disposables: [rockMat, cityMat, goldMat, edgeMat, cityEdges, rocks.geometry, towers.geometry, gold.geometry, bands.geometry, carGeo, carMat],
      traffic: place,
    }
  }
}
