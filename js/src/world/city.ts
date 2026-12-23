// The crystal city's floating districts: the title's city round the facility (facility.ts) and the city the drone
// flies out over at the end (exitCity.ts) are built by the same hand. Each district stands on a faceted rock coming to
// a point below, flat on top with a lit rim, and carries a skyline in one hue: a tall central tower and needle,
// stepped, sky-deck and blade towers graded round it, every one with lit floor bands, its edges cut in light and a
// beacon on its roof, and sky bridges from the centre. Everything merges into four draw calls (rocks, towers, light
// bands, edge lines); the towers and rocks are solid crystal (never see-through).
import * as THREE from 'three'
import { COL } from './palette.ts'
import { merge, paint } from './tunnel.ts'
import { solidCrystal } from './crystal.ts'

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

  /** one section of a tower: a prism of `seg` sides from y0 to y1 (radius r0 at its foot, r1 at its head, stretched
   *  sx by sz), lit floor bands every 2.6 m, its edges in light */
  private section(x: number, z: number, y0: number, y1: number, r0: number, r1: number, seg: number, turn: number, sx: number, sz: number, hue: string, band: string, bands = true): void {
    const h = y1 - y0
    const geo = new THREE.CylinderGeometry(r1, r0, h, seg).rotateY(Math.PI / seg).scale(sx, 1, sz).rotateY(turn).translate(x, y0 + h / 2, z)
    const eg = new THREE.EdgesGeometry(geo, 25), ea = eg.getAttribute('position')
    for (let i = 0; i < ea.count; i++) this.edgePos.push(ea.getX(i), ea.getY(i), ea.getZ(i))
    eg.dispose()
    this.bodyGeo.push(paint(geo, hue))
    if (bands) for (let y = y0 + 1.8; y < y1 - 1; y += 2.6) {
      const r = (r0 + (r1 - r0) * ((y - y0) / h)) * 1.03 + 0.05
      this.bandGeo.push(paint(new THREE.CylinderGeometry(r, r, 0.26, seg, 1, true).rotateY(Math.PI / seg).scale(sx, 1, sz).rotateY(turn).translate(x, y, z), band))
    }
  }
  private lamp(x: number, y: number, z: number, k = 1): void { this.bandGeo.push(paint(new THREE.OctahedronGeometry(0.55 * k, 0).scale(1, 1.6, 1).translate(x, y, z), '#F4FCFF')) }
  private tower(x: number, z: number, y: number, h: number, r: number, kind: number, [hue, crown, band]: string[]): number {
    const rnd = this.rnd
    const turn = rnd() * Math.PI
    if (kind === 0) { // needle: a hex shaft tapering into a long point
      this.section(x, z, y, y + h * 0.8, r, r * 0.78, 6, turn, 1, 1, hue, band)
      this.section(x, z, y + h * 0.8, y + h, r * 0.78, 0.02, 6, turn, 1, 1, crown, band, false)
      this.lamp(x, y + h + 0.9, z)
    } else if (kind === 1) { // stepped: three setbacks, an antenna
      this.section(x, z, y, y + h * 0.5, r, r * 0.95, 8, turn, 1, 1, hue, band)
      this.section(x, z, y + h * 0.5, y + h * 0.78, r * 0.74, r * 0.7, 8, turn, 1, 1, hue, band)
      this.section(x, z, y + h * 0.78, y + h * 0.9, r * 0.5, r * 0.46, 8, turn, 1, 1, crown, band)
      this.bodyGeo.push(paint(new THREE.CylinderGeometry(0.1, 0.16, h * 0.14, 4).translate(x, y + h * 0.97, z), '#E8F6FF'))
      this.lamp(x, y + h * 1.04 + 0.6, z, 0.8)
    } else if (kind === 2) { // sky deck: a slim shaft, a wide disc deck near the top, a short spire
      this.section(x, z, y, y + h * 0.7, r * 0.62, r * 0.5, 8, turn, 1, 1, hue, band)
      this.bodyGeo.push(paint(new THREE.CylinderGeometry(r * 1.45, r * 0.6, h * 0.08, 16).translate(x, y + h * 0.74, z), crown))
      this.bandGeo.push(paint(new THREE.CylinderGeometry(r * 1.47, r * 1.47, 0.34, 16, 1, true).translate(x, y + h * 0.765, z), band))
      this.section(x, z, y + h * 0.78, y + h * 0.9, r * 0.4, r * 0.3, 8, turn, 1, 1, hue, band)
      this.section(x, z, y + h * 0.9, y + h, r * 0.3, 0.02, 8, turn, 1, 1, crown, band, false)
      this.lamp(x, y + h + 0.8, z, 0.8)
    } else { // blade: a slim slab with a slanted crown
      this.section(x, z, y, y + h * 0.88, r, r, 4, turn, 1.5, 0.62, hue, band)
      this.section(x, z, y + h * 0.88, y + h, r, r * 0.35, 4, turn, 1.5, 0.62, crown, band, false)
    }
    return turn
  }

  /** one district: the rock (a bevelled top slab, then a faceted point down), its lit rim, the central tower, then a
   *  ring of lower towers (graded down, alternate kinds, `nth` staggering them) with sky bridges to every other one */
  district(o: Isle, spin: number, look: string[], nth: number): void {
    const rnd = this.rnd, { x: cx, z: cz, R, top, H0 } = o
    this.rockGeo.push(paint(new THREE.CylinderGeometry(R * 0.96, R, 1.2, 10).rotateY(spin).translate(cx, top - 0.6, cz), '#1E3768'))
    this.rockGeo.push(paint(new THREE.CylinderGeometry(R, R * 0.55, 3, 10).rotateY(spin).translate(cx, top - 2.7, cz), '#203F78'))
    this.rockGeo.push(paint(new THREE.CylinderGeometry(R * 0.55, 0, R * 1.5, 10).rotateY(spin).translate(cx, top - 4.2 - R * 0.75, cz), '#24346E'))
    this.bandGeo.push(paint(new THREE.CylinderGeometry(R + 0.08, R + 0.08, 0.3, 10, 1, true).rotateY(spin).translate(cx, top - 0.35, cz), look[2]))
    this.tower(cx, cz, top, H0, R * 0.2, Math.floor(rnd() * 3), look)
    const n = 5 + Math.floor(rnd() * 3)
    for (let i = 0; i < n; i++) {
      const ang = spin + (i / n) * Math.PI * 2 + (rnd() - 0.5) * 0.3, rr = R * (0.55 + 0.15 * (i % 2))
      const tx = cx + Math.cos(ang) * rr, tz = cz + Math.sin(ang) * rr
      const h = H0 * (0.32 + 0.4 * rnd()), r = R * (0.1 + 0.05 * rnd())
      this.tower(tx, tz, top, h, r, (i + nth) % 4, look)
      // a sky bridge from the centre to every other tower, a little under the lower one's head
      if (i % 2 === 0) {
        const L = rr - R * 0.2 - r, y = top + h * (0.45 + 0.2 * rnd())
        const mid = new THREE.Vector3(cx + Math.cos(ang) * (R * 0.2 + L / 2), y, cz + Math.sin(ang) * (R * 0.2 + L / 2))
        this.bodyGeo.push(paint(new THREE.BoxGeometry(L, 0.7, 1.1).rotateY(-ang).translate(mid.x, mid.y, mid.z), '#1B3A6E'))
        this.bandGeo.push(paint(new THREE.BoxGeometry(L, 0.12, 0.3).rotateY(-ang).translate(mid.x, mid.y + 0.41, mid.z), look[2]))
      }
    }
  }

  /** the city in four draw calls: the rocks and the towers in solid crystal, the light bands in `lightMat`, the
   *  edges in fine light. Returns them with everything to dispose */
  build(lightMat: THREE.Material): { meshes: THREE.Object3D[]; disposables: { dispose(): void }[] } {
    const rockMat = solidCrystal('#FFFFFF', 0.55, true), cityMat = solidCrystal('#FFFFFF', 0.72, true)
    const cityEdges = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(this.edgePos, 3))
    const edgeMat = new THREE.LineBasicMaterial({ color: '#CFF4FF', transparent: true, opacity: 0.55, fog: true })
    const rocks = new THREE.Mesh(merge(this.rockGeo), rockMat), towers = new THREE.Mesh(merge(this.bodyGeo), cityMat), bands = new THREE.Mesh(merge(this.bandGeo), lightMat)
    this.rockGeo = []; this.bodyGeo = []; this.bandGeo = []; this.edgePos = []
    return { meshes: [rocks, towers, bands, new THREE.LineSegments(cityEdges, edgeMat)], disposables: [rockMat, cityMat, edgeMat, cityEdges, rocks.geometry, towers.geometry, bands.geometry] }
  }
}
