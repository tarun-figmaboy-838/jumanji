// The run hazards added to the kit's three obstacle kinds (all original designs, built here from primitives):
//  Sweepers and pendulums wear one of three machine builds (mech.ts: racks, pistons, gears turned by the motion,
//  warning bands); the dressing is visual only, never solid.
//  - sweeper: a long glass bar riding up and down two side posts, y = 1.62 + 1.05 sin(2 pi (t - tc) / P): it passes
//    eye height exactly as the camera crosses its plane.
//  - pendulum: a glass blade hung on two rods from a beam high over the deck, swinging across the lane,
//    angle = 0.55 sin(2 pi (t - tc) / P): it hangs straight down the middle at the crossing.
//  - roller: two or three long triangular glass bars stacked across the lane between two posts, each rolling on its
//    long axis (neighbours turn opposite ways). One always crosses at eye height, so it must be smashed to pass.
// Each breakable part is one GlassUnit; frames and posts are solids that balls bounce off.
import { gear, bolts, band, rack, piston, pistonTo, mechMats, lookOf } from './mech.ts'
import * as THREE from 'three'
import { axisBox, zBox, type Box } from '../game/collide.ts'
import type { PlacedExtra } from '../core/route.ts'
import type { Materials } from './materials.ts'
import { attachMarks, edgeSpan, edgeVectors, prismGeometry, shapePts, type ShapeKind } from './shapes.ts'
import type { GlassUnit, Obstacle } from './obstacles.ts'

function strip(mats: Materials, w: number, h: number, d: number, x: number, y: number, z: number): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mats.byName('Accent'))
  m.position.set(x, y, z)
  return m
}

let PRISM: THREE.BufferGeometry | null = null
/** the unit triangle prism, (0,0) (1,0) (0,1) and z -0.5..0.5, flat-shaded; every portal shutter piece is an
 *  affine copy of it (realms.ts) */
export function unitPrism(): THREE.BufferGeometry {
  if (PRISM) return PRISM
  const f = [[0, 0], [1, 0], [0, 1]], v: number[] = []
  const P = (k: number, z: number) => v.push(f[k][0], f[k][1], z)
  P(0, 0.5); P(1, 0.5); P(2, 0.5)
  P(0, -0.5); P(2, -0.5); P(1, -0.5)
  for (let k = 0; k < 3; k++) { const n = (k + 1) % 3; P(k, -0.5); P(n, -0.5); P(n, 0.5); P(k, -0.5); P(n, 0.5); P(k, 0.5) }
  PRISM = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(v, 3))
  PRISM.computeVertexNormals()
  return PRISM
}

export class SweeperObstacle implements Obstacle {
  readonly id: string
  readonly kind = 'sweeper' as const
  readonly s: number
  readonly group = new THREE.Group()
  readonly units: GlassUnit[]
  readonly solids: Box[] = []
  private mover = new THREE.Group()
  private y = 1.62
  private period = 2.8
  private barH = 0.44
  readonly material: THREE.ShaderMaterial
  /** machinery: gears on the carriages (turn as the bar rides), piston rods (reach up to the bar) */
  private gears: THREE.Mesh[] = []
  private rods: THREE.Mesh[] = []

  constructor(readonly data: PlacedExtra, mats: Materials) {
    this.id = data.id
    this.s = data.s
    this.group.position.z = -this.s
    // one of three builds: a rack-and-pinion lift, a pair of pistons that push the bar, or warning-banded posts
    const look = lookOf(this.id, data.look)
    for (const sx of [-1, 1]) {
      if (look === 0) { const rk = rack(mats, 3.1, -sx); rk.position.set(sx * 3.62, 1.65, 0.12); this.group.add(rk) }
      if (look === 1) {
        const p = piston(mats, 0.5, 0.13)
        p.group.position.set(sx * 3.3, 0, -0.22)
        this.group.add(p.group)
        this.rods.push(p.rod)
      }
      if (look === 2) for (const y of [0.35, 3.0]) { const b = band(mats, 0.2, 0.3, 0.2); b.position.set(sx * 3.62, y, 0); this.group.add(b) }
      if (look !== 1) {
        const g = gear(mats, 0.16, 10, 0.07)
        g.position.set(sx * 3.5, 0, 0.16)
        this.mover.add(g)
        this.gears.push(g)
      }
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.1, 3.3, 0.1), mats.rail)
      post.position.set(sx * 3.62, 1.65, 0)
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.06, 0.2), mats.metal)
      cap.position.set(sx * 3.62, 3.32, 0)
      this.group.add(post, cap, strip(mats, 0.02, 3.2, 0.02, sx * 3.56, 1.65, 0.06))
      this.solids.push(axisBox(sx * 3.62, 1.65, -this.s, 0.05, 1.65, 0.05))
      const collar = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.5, 0.2), mats.metal)
      collar.position.set(sx * 3.5, 0, 0)
      this.mover.add(collar)
    }
    const v = SWEEP[(data.variant ?? 0) % SWEEP.length]
    this.period = data.periodSec ?? v.period
    this.material = mats.glass(3.3, v.h / 2, true)
    this.barH = v.h
    const bar = new THREE.Mesh(new THREE.BoxGeometry(6.6, v.h, 0.08), this.material)
    bar.renderOrder = 2
    this.mover.add(bar)
    this.group.add(this.mover)
    this.units = [{
      id: this.id, kind: 'bar', intact: true, visual: bar, sheet: bar, w: 6.6, h: v.h, t: 0.08,
      box: axisBox(0, 1.62, -this.s, 3.32, v.h / 2 + 0.03, 0.06), body: axisBox(0, 1.62, -this.s, 3.3, v.h / 2, 0.04), owner: this, material: this.material,
    }]
    this.update(0)
  }
  x(): number { return 0 }
  /** the bar becomes a long prism crystal in this outline */
  setShape(kind: ShapeKind): void {
    const u = this.units[0]
    const pts = shapePts(kind, 3.3, this.barH / 2)
    ;(u.sheet as THREE.Mesh).geometry = prismGeometry(pts, 0.12, 0.03)
    attachMarks(u.sheet, pts, 0.12)
    this.material.uniforms.uEdge.value = edgeVectors(pts)
    u.shape = pts
    u.t = 0.12
  }
  update(t: number): void {
    const P = this.period
    this.y = 1.62 + 1.05 * Math.sin((2 * Math.PI * (t - this.data.crossingSec)) / P)
    this.mover.position.y = this.y
    this.gears.forEach((g, i) => { g.rotation.z = (i ? -1 : 1) * this.y / 0.16 })
    for (const r of this.rods) pistonTo(r, 0.5, this.y - 0.1)
    const u = this.units[0]
    u.box.cy = this.y; u.body.cy = this.y
  }
  reset(): void {
    for (const u of this.units) { u.intact = true; u.visual.visible = true }
    this.material.uniforms.uFade.value = 1
  }
}

/** each roller's stack: bar heights (one at eye height, 1.7 m), bar radius (m), roll speed (rad/s) */
const ROLL = [
  { ys: [0.85, 1.7, 2.55], r: 0.24, spin: 1.8 },
  { ys: [1.7, 2.62], r: 0.3, spin: -1.4 },
  { ys: [0.88, 1.7], r: 0.27, spin: 2.2 },
]
let rollGeo: Map<number, THREE.BufferGeometry> | null = null
/** a long triangular prism along x (6.6 m), flat-shaded so its three faces catch the light as it rolls */
function rollBar(r: number): THREE.BufferGeometry {
  rollGeo ??= new Map()
  let g = rollGeo.get(r)
  if (!g) {
    g = new THREE.CylinderGeometry(r, r, 6.6, 3, 1).rotateZ(Math.PI / 2).toNonIndexed()
    g.computeVertexNormals()
    rollGeo.set(r, g)
  }
  return g
}

export class RollerObstacle implements Obstacle {
  readonly id: string
  readonly kind = 'roller' as const
  readonly s: number
  readonly group = new THREE.Group()
  readonly units: GlassUnit[] = []
  readonly solids: Box[] = []
  private bars: { mesh: THREE.Mesh; dir: number }[] = []
  private hubs: THREE.Mesh[] = []
  private spin = 1.8

  constructor(readonly data: PlacedExtra, mats: Materials) {
    this.id = data.id
    this.s = data.s
    this.group.position.z = -this.s
    const v = ROLL[(data.variant ?? 0) % ROLL.length]
    this.spin = v.spin
    const look = lookOf(this.id, data.look)
    for (const sx of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 3.3, 0.12), mats.rail)
      post.position.set(sx * 3.62, 1.65, 0)
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.06, 0.22), mats.metal)
      cap.position.set(sx * 3.62, 3.32, 0)
      this.group.add(post, cap, strip(mats, 0.02, 3.2, 0.02, sx * 3.55, 1.65, 0.07))
      if (look === 2) for (const y of [0.3, 3.05]) { const b = band(mats, 0.22, 0.28, 0.22); b.position.set(sx * 3.62, y, 0); this.group.add(b) }
      this.solids.push(axisBox(sx * 3.62, 1.65, -this.s, 0.06, 1.65, 0.06))
    }
    v.ys.forEach((y, i) => {
      const material = mats.glass(3.3, v.r, true)
      const mesh = new THREE.Mesh(rollBar(v.r), material)
      mesh.position.y = y
      mesh.renderOrder = 2
      this.group.add(mesh)
      this.bars.push({ mesh, dir: i % 2 ? -1 : 1 })
      // a geared hub at each end turns with its bar (one of three builds: steel gears, dark gears, plain collars)
      for (const sx of [-1, 1]) {
        const hold = new THREE.Group()
        hold.position.set(sx * 3.46, y, 0)
        hold.rotation.y = Math.PI / 2
        const hub = look === 1 ? new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.12, 8).rotateX(Math.PI / 2), mats.metal) : gear(mats, 0.15, 8, 0.07, look === 2)
        hold.add(hub)
        this.group.add(hold)
        this.hubs.push(hub)
      }
      this.units.push({
        id: `${this.id}B${i + 1}`, kind: 'bar', intact: true, visual: mesh, sheet: mesh, w: 6.6, h: v.r * 2, t: v.r * 2,
        box: axisBox(0, y, -this.s, 3.32, v.r + 0.03, v.r + 0.03), body: axisBox(0, y, -this.s, 3.3, v.r * 0.8, v.r * 0.8), owner: this, material,
      })
    })
    this.update(0)
  }
  x(): number { return 0 }
  update(t: number): void {
    this.bars.forEach((b, i) => {
      const a = b.dir * this.spin * t
      b.mesh.rotation.x = a
      this.hubs[2 * i].rotation.z = a; this.hubs[2 * i + 1].rotation.z = -a
    })
  }
  reset(): void {
    for (const u of this.units) { u.intact = true; u.visual.visible = true; u.material.uniforms.uFade.value = 1 }
  }
}

const PIVOT_Y = 5.6, ARM = 3.3
/** each sweeper and pendulum on the course has its own size and rhythm */
const SWEEP = [{ h: 0.44, period: 2.8 }, { h: 0.62, period: 2.5 }, { h: 0.34, period: 3.1 }, { h: 0.52, period: 2.6 }]
const SWING = [{ w: 1.52, h: 2.32, period: 3.2 }, { w: 2.1, h: 1.9, period: 2.9 }, { w: 1.2, h: 2.64, period: 3.5 }]
export class PendulumObstacle implements Obstacle {
  readonly id: string
  readonly kind = 'pendulum' as const
  readonly s: number
  readonly group = new THREE.Group()
  readonly units: GlassUnit[]
  readonly solids: Box[] = []
  private pivot = new THREE.Group()
  private a = 0
  private period = 3.2
  private rods: THREE.Mesh[] = []
  private size = { w: 1.52, h: 2.32 }
  readonly material: THREE.ShaderMaterial
  /** gears driven by the swing (rotation = angle x ratio) */
  private gears: { m: THREE.Object3D; k: number }[] = []

  constructor(readonly data: PlacedExtra, mats: Materials) {
    this.id = data.id
    this.s = data.s
    this.group.position.z = -this.s
    // a beam high over the deck on two tall posts
    const beam = new THREE.Mesh(new THREE.BoxGeometry(8.2, 0.3, 0.34), mats.rail)
    beam.position.set(0, PIVOT_Y + 0.2, 0)
    this.group.add(beam, strip(mats, 7.8, 0.03, 0.03, 0, PIVOT_Y + 0.03, 0.18))
    for (const sx of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, PIVOT_Y + 0.35, 0.14), mats.rail)
      post.position.set(sx * 3.95, (PIVOT_Y + 0.35) / 2, 0)
      this.group.add(post)
      this.solids.push(axisBox(sx * 3.95, (PIVOT_Y + 0.35) / 2, -this.s, 0.07, (PIVOT_Y + 0.35) / 2, 0.07))
    }
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.4, 20).rotateX(Math.PI / 2), mats.metal)
    hub.position.y = PIVOT_Y
    this.group.add(hub)
    // the drive: a big gear on the pivot turning with the swing, and (one of three builds) a drive gear on the beam,
    // a pair of idlers either side, or a bolted flywheel; warning bands low on the posts
    const look = lookOf(this.id, data.look)
    const R = look === 2 ? 0.5 : 0.42
    const big = gear(mats, R, look === 2 ? 16 : 13, 0.08)
    big.position.set(0, PIVOT_Y, -0.26)
    this.group.add(big); this.gears.push({ m: big, k: 1 })
    const pair = look === 1 ? [-1, 1] : look === 0 ? [1] : []
    for (const sx of pair) {
      const r2 = 0.2, g = gear(mats, r2, 8, 0.07, true)
      g.position.set(sx * (R + r2 + 0.03), PIVOT_Y + 0.04, -0.26)
      this.group.add(g); this.gears.push({ m: g, k: -R / r2 })
    }
    if (look === 2) { const b = bolts(mats, R * 0.62, 6); b.position.set(0, PIVOT_Y, -0.2); this.group.add(b); this.gears.push({ m: b, k: 1 }) }
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.46, 16).rotateX(Math.PI / 2), mechMats(mats).neon)
    cap.position.y = PIVOT_Y
    this.group.add(cap)
    for (const sx of [-1, 1]) { const b = band(mats, 0.2, 0.5, 0.2); b.position.set(sx * 3.95, 0.4, 0); this.group.add(b) }
    this.pivot.position.y = PIVOT_Y
    for (const sx of [-1, 1]) {
      const rod = new THREE.Mesh(new THREE.BoxGeometry(0.04, ARM - 1.15, 0.04), mats.metal)
      rod.position.set(sx * 0.55, -(ARM - 1.15) / 2, 0)
      this.pivot.add(rod)
      this.rods.push(rod)
    }
    const v = SWING[(data.variant ?? 0) % SWING.length]
    this.period = data.periodSec ?? v.period
    this.material = mats.glass(v.w / 2, v.h / 2, true)
    this.size = { w: v.w, h: v.h }
    const blade = new THREE.Mesh(new THREE.BoxGeometry(v.w, v.h, 0.07), this.material)
    blade.position.y = -ARM
    blade.renderOrder = 2
    this.pivot.add(blade)
    this.group.add(this.pivot)
    this.units = [{
      id: this.id, kind: 'blade', intact: true, visual: blade, sheet: blade, w: v.w, h: v.h, t: 0.07,
      box: zBox(0, PIVOT_Y - ARM, -this.s, 0, v.w / 2 + 0.02, v.h / 2 + 0.02, 0.06), body: zBox(0, PIVOT_Y - ARM, -this.s, 0, v.w / 2, v.h / 2, 0.035), owner: this, material: this.material,
    }]
    this.update(0)
  }
  x(): number { return Math.sin(this.a) * ARM }
  /** the blade becomes a prism crystal in this outline (flat-topped: the rods hold its top edge) */
  setShape(kind: ShapeKind): void {
    const u = this.units[0]
    const pts = shapePts(kind, this.size.w / 2, this.size.h / 2)
    ;(u.sheet as THREE.Mesh).geometry = prismGeometry(pts, 0.12, 0.03)
    attachMarks(u.sheet, pts, 0.12)
    this.material.uniforms.uEdge.value = edgeVectors(pts)
    u.shape = pts
    u.t = 0.12
    const [x0, x1] = edgeSpan(pts, true)
    const rx = Math.min(0.55, Math.max(Math.abs(x0), Math.abs(x1)) * 0.8)
    this.rods.forEach((r, i) => { r.position.x = (i ? 1 : -1) * rx })
  }
  update(t: number): void {
    const P = this.period
    const a = 0.55 * Math.sin((2 * Math.PI * (t - this.data.crossingSec)) / P)
    this.a = a
    this.pivot.rotation.z = a
    for (const g of this.gears) g.m.rotation.z = a * 2.2 * g.k
    const c = Math.cos(a), s = Math.sin(a)
    for (const b of [this.units[0].box, this.units[0].body]) {
      b.cx = s * ARM; b.cy = PIVOT_Y - c * ARM
      b.ux = c; b.uy = s; b.vx = -s; b.vy = c
    }
  }
  reset(): void {
    for (const u of this.units) { u.intact = true; u.visual.visible = true }
    this.material.uniforms.uFade.value = 1
  }
}
