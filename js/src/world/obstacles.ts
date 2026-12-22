// Breakable obstacles built from the kit's GLBs, all freestanding on the open deck:
//  - pane: pane.glb as exported (the sheet stands on two clamp feet);
//  - shutter: the same sheet with its feet hidden, hung from a slender trolley on a thin overhead rail carried by two
//    slim posts (no frame around the glass), x = dir * 1.12 * sin(2 pi t / 3.8);
//  - rotor: two arm.glb clones 180 degrees apart on a small hub at x -2.45, y 2.30 (outside the lane), turning once
//    every 4.4 s, phased so the approaching arm would sweep the lane centre at the crossing time (-14 degrees).
// Each breakable sheet or arm is one GlassUnit with its own collision box; opaque parts are `solids`.
import { gear, gearGeometry, bolts, band, rack, mechMats, lookOf } from './mech.ts'
import * as THREE from 'three'
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { axisBox, zBox, type Box } from '../game/collide.ts'
import { rotorAngle, shutterX, type PlacedObstacle, type PlacedExtra } from '../core/route.ts'
import { dress, type Materials } from './materials.ts'
import { attachMarks, edgeSpan, edgeVectors, prismGeometry, shapePts, type ShapeKind } from './shapes.ts'

export type UnitKind = 'pane' | 'shutter' | 'arm' | 'bar' | 'blade'
export interface GlassUnit {
  id: string
  kind: UnitKind
  intact: boolean
  /** what disappears when it breaks */
  visual: THREE.Object3D
  /** the glass mesh (its world matrix places the fracture) and its full size in its own axes */
  sheet: THREE.Mesh
  w: number; h: number; t: number
  /** collision volume for balls (a little generous on arms) and for the player (the real size) */
  box: Box
  body: Box
  owner: Obstacle
  material: THREE.ShaderMaterial
  /** prism outline in the sheet's own metres (the box's u, v axes); balls pass its empty corners */
  shape?: number[]
}
export interface Obstacle {
  id: string
  kind: 'pane' | 'shutter' | 'rotor' | 'sweeper' | 'pendulum' | 'roller'
  s: number
  data: PlacedObstacle | PlacedExtra
  group: THREE.Group
  units: GlassUnit[]
  solids: Box[]
  update(t: number): void
  reset(): void
  /** x of the moving part (for sound panning) */
  x(): number
  /** a ball hit this unit: true when it holds (a shielded or tough part) and the ball bounces off */
  absorb?(u: GlassUnit): boolean
  /** cut its glass to this prism outline */
  setShape?(kind: ShapeKind): void
  /** it stands in the open sky with no deck under it: on a floating island of its own (ground shadows go) */
  openAir?(): void
}

const SHEET_HALF = { x: 2.11, y: 1.28, z: 0.041 }
/** prism thickness: solid crystal, not a thin sheet */
const PRISM_T = 0.16

/** a clamp foot for a prism pane: a dark base, a pale clamp and a thin lit line (geometry shared) */
let FOOT_GEO: THREE.BoxGeometry[] | null = null
function footModel(mats: Materials): THREE.Group {
  FOOT_GEO ??= [new THREE.BoxGeometry(0.52, 0.05, 0.44), new THREE.BoxGeometry(0.36, 0.17, 0.3), new THREE.BoxGeometry(0.3, 0.014, 0.31)]
  const g = new THREE.Group()
  const base = new THREE.Mesh(FOOT_GEO[0], mats.byName('Cobalt')); base.position.y = 0.025
  const clamp = new THREE.Mesh(FOOT_GEO[1], mats.byName('Pearl')); clamp.position.y = 0.135
  const line = new THREE.Mesh(FOOT_GEO[2], mats.byName('Accent')); line.position.y = 0.2
  g.add(base, clamp, line)
  return g
}

function findNode(root: THREE.Object3D, name: string): THREE.Object3D {
  const n = root.getObjectByName(name)
  if (!n) throw new Error('GLB is missing node ' + name)
  return n
}

function shadowQuad(mats: Materials, w: number, d: number): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), mats.shadow)
  m.position.y = 0.004
  m.renderOrder = 1
  return m
}

/** the small island a pane rides in the open sky: a slab of deck (top level with the deck, lit edges like the
 *  track's) over a tapered crystal keel that ends in a glowing point, so it reads as a floating piece of the course */
const ISLAND = { w: 5.0, d: 1.5, t: 0.2, keel: 1.1 }
let islandParts: { slab: THREE.BufferGeometry; keel: THREE.BufferGeometry; edge: THREE.BufferGeometry; tip: THREE.BufferGeometry } | null = null
function floatingIsland(mats: Materials, w: number = ISLAND.w, d: number = ISLAND.d): THREE.Group {
  if (!islandParts) {
    // a square frustum turned to face the slab's sides, stretched to its outline, flat-shaded
    const keel = new THREE.CylinderGeometry(Math.SQRT2 / 2, 0.1, ISLAND.keel, 4, 1).rotateY(Math.PI / 4).toNonIndexed()
    keel.scale(ISLAND.w * 0.94, 1, ISLAND.d * 0.9)
    keel.translate(0, -ISLAND.t - ISLAND.keel / 2, 0)
    keel.computeVertexNormals()
    islandParts = {
      slab: new THREE.BoxGeometry(ISLAND.w, ISLAND.t, ISLAND.d).translate(0, -ISLAND.t / 2, 0),
      keel,
      edge: new THREE.BoxGeometry(ISLAND.w, 0.03, 0.06),
      tip: new THREE.OctahedronGeometry(0.16, 0).scale(1, 1.6, 1).translate(0, -ISLAND.t - ISLAND.keel - 0.12, 0),
    }
  }
  const g = new THREE.Group()
  const accent = mats.byName('Accent')
  // other sizes stretch the slab, keel and edges (not the tip)
  const kx = w / ISLAND.w, kz = d / ISLAND.d
  const slab = new THREE.Mesh(islandParts.slab, mats.byName('Glacier')), keel = new THREE.Mesh(islandParts.keel, mats.byName('Facet'))
  slab.scale.set(kx, 1, kz); keel.scale.set(kx, 1, kz)
  g.add(slab, keel)
  for (const sz of [-1, 1]) {
    const e = new THREE.Mesh(islandParts.edge, accent)
    e.position.set(0, -0.03, sz * (d / 2 + 0.01))
    e.scale.x = kx
    g.add(e)
  }
  g.add(new THREE.Mesh(islandParts.tip, accent))
  return g
}

export class PaneObstacle implements Obstacle {
  readonly id: string
  readonly kind: 'pane' | 'shutter'
  readonly s: number
  readonly group = new THREE.Group()
  readonly mover = new THREE.Group()
  readonly units: GlassUnit[]
  readonly solids: Box[] = []
  private cx: number
  private curX = 0
  private feetBoxes: Box[] = []
  readonly material: THREE.ShaderMaterial
  private sheet: THREE.Mesh
  private paneNode: THREE.Object3D
  private feetNode: THREE.Object3D
  private feet: THREE.Object3D[] = []
  private footShadows: THREE.Mesh[] = []
  /** floating in the open sky (no deck): it stands on its own small island of deck that bobs gently; the boxes'
   *  rest heights for the bob (glass, feet, island) */
  private air = false
  private boxY = 0
  private bodyY = 0
  private footY = 0.112
  private islandBox: Box | null = null
  /** the hanging shutter's two posts: post, foot, ground shadow, solid box */
  private stands: { post: THREE.Mesh; foot: THREE.Mesh; sh: THREE.Mesh; box: Box }[] = []
  private hangers: THREE.Mesh[][] = [[], []]
  /** the trolley's gear rollers (they turn as it slides) */
  private rollers: THREE.Mesh[] = []
  private mats: Materials

  constructor(readonly data: PlacedObstacle, gltf: GLTF, mats: Materials, ownMaterial = false) {
    this.id = data.id
    this.kind = data.kind === 'shutter' ? 'shutter' : 'pane'
    this.s = data.s
    this.cx = this.kind === 'pane' ? data.centerXM ?? 0 : 0
    const root = gltf.scene.clone(true)
    dress(root, mats)
    const pane = findNode(root, 'Pane')
    const feet = findNode(root, 'Feet')
    const sheet = findNode(root, 'Sheet') as THREE.Mesh
    this.sheet = sheet; this.paneNode = pane; this.feetNode = feet; this.mats = mats
    this.material = mats.glass(SHEET_HALF.x, SHEET_HALF.y, ownMaterial)
    sheet.material = this.material
    sheet.renderOrder = 2
    this.group.position.set(0, 0, -this.s)
    this.group.add(this.mover)
    this.mover.add(pane)
    if (this.kind === 'pane') {
      this.mover.add(feet)
      for (const sx of [-1, 1]) {
        const sh = shadowQuad(mats, 0.95, 0.75)
        sh.position.x = sx * 1.97
        this.mover.add(sh)
        this.footShadows.push(sh)
      }
    } else {
      // a slender trolley over the sheet, hangers to a thin rail on two slim posts
      const trolley = new THREE.Mesh(new THREE.BoxGeometry(3.9, 0.07, 0.12), mats.rail)
      trolley.position.set(0, 2.83, 0)
      this.mover.add(trolley)
      for (const sx of [-1, 1]) {
        const clamp = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.2, 0.17), mats.metal)
        clamp.position.set(sx * 1.55, 2.72, 0)
        const hanger = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.26, 0.05), mats.metal)
        hanger.position.set(sx * 1.55, 2.98, 0)
        const wheel = new THREE.Mesh(gearGeometry(0.11, 10, 0.08), mechMats(mats).steel)
        this.rollers.push(wheel)
        wheel.position.set(sx * 1.55, 3.12, 0)
        this.mover.add(clamp, hanger, wheel)
        this.hangers[sx < 0 ? 0 : 1].push(clamp, hanger, wheel)
      }
      const rail = new THREE.Mesh(new THREE.BoxGeometry(7.3, 0.07, 0.09), mats.rail)
      rail.position.set(0, 3.2, 0)
      const railTop = new THREE.Mesh(new THREE.BoxGeometry(7.3, 0.012, 0.1), mats.byName('Accent'))
      railTop.position.set(0, 3.24, 0)
      this.group.add(rail, railTop)
      // one of three builds: a toothed rack under the rail, a motor with a warning band at its end, or both
      const look = lookOf(this.id, data.look)
      if (look !== 1) { const rk = rack(mats, 7.0, 1); rk.rotation.z = -Math.PI / 2; rk.position.set(0, 3.1, -0.1); this.group.add(rk) }
      if (look !== 0) {
        const motor = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.4, 0.34), mechMats(mats).dark)
        motor.position.set(-3.62, 3.2, -0.05)
        const mg = gear(mats, 0.16, 8, 0.06)
        mg.position.set(-3.62, 3.2, 0.14)
        this.rollers.push(mg)
        const mb = band(mats, 0.44, 0.12, 0.36)
        mb.position.set(-3.62, 2.94, -0.05)
        this.group.add(motor, mg, mb)
      }
      for (const sx of [-1, 1]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.07, 3.24, 0.07), mats.rail)
        post.position.set(sx * 3.62, 1.62, 0)
        const foot = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.05, 0.26), mats.metal)
        foot.position.set(sx * 3.62, 0.025, 0)
        const sh = shadowQuad(mats, 0.6, 0.6)
        sh.position.x = sx * 3.62
        this.group.add(post, foot, sh)
        const box = axisBox(sx * 3.62, 1.62, -this.s, 0.05, 1.62, 0.05)
        this.solids.push(box)
        this.stands.push({ post, foot, sh, box })
      }
      this.solids.push(axisBox(0, 3.2, -this.s, 3.65, 0.04, 0.05))
    }
    if (this.kind === 'pane') {
      for (const sx of [-1, 1]) this.feetBoxes.push(axisBox(this.cx + sx * 1.97, 0.112, -this.s, 0.2, 0.115, 0.2))
      this.solids.push(...this.feetBoxes)
    }
    const unit: GlassUnit = {
      id: this.id, kind: this.kind, intact: true, visual: pane, sheet, w: SHEET_HALF.x * 2, h: SHEET_HALF.y * 2, t: SHEET_HALF.z * 2,
      box: axisBox(0, 1.41, -this.s, SHEET_HALF.x + 0.02, SHEET_HALF.y + 0.02, PRISM_T / 2),
      body: axisBox(0, 1.41, -this.s, SHEET_HALF.x, SHEET_HALF.y, PRISM_T / 2),
      owner: this, material: this.material,
    }
    this.units = [unit]
    this.update(0)
  }
  x(): number { return this.curX }
  openAir(): void {
    // a standing pane keeps its feet and rides its own small island of deck, bobbing gently in the open; a hanging
    // shutter's gantry stands on a long island of its own, under both posts (posts dangling into the drop looked
    // detached)
    if (this.kind === 'pane') {
      this.air = true
      const u = this.units[0]
      this.boxY = u.box.cy; this.bodyY = u.body.cy
      this.mover.add(floatingIsland(this.mats))
      this.islandBox = axisBox(this.cx, -ISLAND.t / 2, -this.s, ISLAND.w / 2, ISLAND.t / 2, ISLAND.d / 2)
      this.solids.push(this.islandBox)
    }
    if (this.stands.length) {
      const w = 3.62 * 2 + 0.6, d = 0.9
      this.group.add(floatingIsland(this.mats, w, d))
      this.solids.push(axisBox(0, -ISLAND.t / 2, -this.s, w / 2, ISLAND.t / 2, d / 2))
      for (const st of this.stands) st.sh.visible = false
    }
  }

  /** cut the sheet to a prism: a thick bevelled crystal in that outline; feet go under its base, hangers on its top */
  setShape(kind: ShapeKind): void {
    const pts = shapePts(kind, SHEET_HALF.x, SHEET_HALF.y)
    const u = this.units[0]
    u.shape = pts
    u.t = PRISM_T
    this.sheet.geometry = prismGeometry(pts, PRISM_T)
    this.material.uniforms.uEdge.value = edgeVectors(pts)
    attachMarks(this.sheet, pts, PRISM_T)
    // the kit's rectangular rim goes: the prism's bevel is its edge now
    for (const c of this.paneNode.children) if (c !== this.sheet) c.visible = false
    if (this.kind === 'pane') {
      const [x0, x1] = edgeSpan(pts, false)
      const fx = [x0 + (x1 - x0) * 0.13, x1 - (x1 - x0) * 0.13]
      this.feetNode.visible = false
      if (!this.feet.length) for (let i = 0; i < 2; i++) { const f = footModel(this.mats); this.mover.add(f); this.feet.push(f) }
      fx.forEach((x, i) => {
        this.feet[i].position.x = x
        this.footShadows[i].position.x = x
        this.feetBoxes[i].cx = this.cx + x
      })
    } else {
      const [x0, x1] = edgeSpan(pts, true)
      const hx = [x0 + (x1 - x0) * 0.12, x1 - (x1 - x0) * 0.12]
      this.hangers.forEach((list, i) => { for (const m of list) m.position.x = hx[i] })
    }
  }
  update(t: number): void {
    const x = this.kind === 'shutter' ? shutterX(this.data, t) : this.cx
    this.curX = x
    this.mover.position.x = x
    for (const r of this.rollers) r.rotation.z = -x / 0.11
    const u = this.units[0]
    u.box.cx = x; u.body.cx = x
    // floating in the open sky: a gentle bob on its island (the glass, feet and island boxes ride with it)
    if (this.air) {
      const dy = 0.16 * Math.sin((2 * Math.PI * t) / 2.8 + this.s * 0.37)
      this.mover.position.y = dy
      u.box.cy = this.boxY + dy; u.body.cy = this.bodyY + dy
      for (const b of this.feetBoxes) b.cy = this.footY + dy
      if (this.islandBox) this.islandBox.cy = -ISLAND.t / 2 + dy
    }
  }
  reset(): void {
    for (const u of this.units) { u.intact = true; u.visual.visible = true }
    this.material.uniforms.uFade.value = 1
    this.material.uniforms.uSweep.value = -99
    this.material.uniforms.uGlow.value = 0
  }
}

export class RotorObstacle implements Obstacle {
  readonly id: string
  readonly kind = 'rotor' as const
  readonly s: number
  readonly group = new THREE.Group()
  readonly units: GlassUnit[] = []
  readonly solids: Box[] = []
  private pivots: THREE.Group[] = []
  readonly hubX: number
  readonly hubY: number
  /** last time each arm crossed the lane line (for the swish) */
  crossed: [number, number] = [-1, -1]
  onSwish: ((arm: number) => void) | null = null
  private stand!: { post: THREE.Mesh; foot: THREE.Mesh; sh: THREE.Mesh }
  private postBox!: Box
  private lastA: number[] = [NaN, NaN]
  private arms: THREE.Object3D[] = []
  private blades: THREE.Mesh[] = []
  private glass: THREE.ShaderMaterial
  /** machinery that turns with arm 0 (rotation = angle x ratio) */
  private gears: { m: THREE.Object3D; k: number }[] = []

  constructor(readonly data: PlacedObstacle, gltf: GLTF, private mats: Materials) {
    this.id = data.id
    this.s = data.s
    this.hubX = data.hubXM ?? -2.45
    this.hubY = data.hubYM ?? 2.3
    this.group.position.set(0, 0, -this.s)
    const glass = mats.glass(1.535, 0.185, true) // its own: every rotor gets its own prism cut and tint
    this.glass = glass
    // hub, a short axle back to a thin post standing behind the arm plane (outside the lane)
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.26, 24).rotateX(Math.PI / 2), mats.metal)
    hub.position.set(this.hubX, this.hubY, 0)
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.3, 16).rotateX(Math.PI / 2), mats.byName('Accent'))
    cap.position.set(this.hubX, this.hubY, 0.02)
    const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.8, 12).rotateX(Math.PI / 2), mats.rail)
    axle.position.set(this.hubX, this.hubY, -0.42)
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, this.hubY + 0.1, 0.08), mats.rail)
    post.position.set(this.hubX, (this.hubY + 0.1) / 2, -0.8)
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.05, 0.3), mats.metal)
    foot.position.set(this.hubX, 0.025, -0.8)
    const sh = shadowQuad(mats, 0.7, 0.7)
    sh.position.set(this.hubX, 0, -0.8)
    this.group.add(hub, cap, axle, post, foot, sh)
    this.stand = { post, foot, sh }
    // the machine behind the arms: a big gear on the axle (one of three builds), a drive gear or bolt ring, a bolted
    // motor housing on the post and a warning band at its foot
    const look = lookOf(this.id, data.look), mm = mechMats(mats)
    const R = look === 1 ? 0.5 : 0.4
    const big = gear(mats, R, look === 1 ? 18 : 14, 0.08)
    big.position.set(this.hubX, this.hubY, -0.17)
    this.group.add(big); this.gears.push({ m: big, k: 1 })
    if (look !== 1) {
      const r2 = look === 0 ? 0.22 : 0.16, dist = R + r2 + 0.03, at = look === 0 ? -2.3 : 2.6
      const small = gear(mats, r2, look === 0 ? 9 : 7, 0.07, true)
      small.position.set(this.hubX + Math.cos(at) * dist, this.hubY + Math.sin(at) * dist, -0.17)
      this.group.add(small); this.gears.push({ m: small, k: -R / r2 })
    }
    if (look === 2) { const b = bolts(mats, R * 0.62, 6); b.position.set(this.hubX, this.hubY, -0.12); this.group.add(b); this.gears.push({ m: b, k: 1 }) }
    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.56, 0.3), mm.dark)
    housing.position.set(this.hubX, this.hubY, -0.6)
    const hb = bolts(mats, 0.22, 4, 0.03)
    hb.position.set(this.hubX, this.hubY, -0.44)
    const warn = band(mats, 0.14, 0.6, 0.14)
    warn.position.set(this.hubX, 0.35, -0.8)
    this.group.add(housing, hb, warn)
    this.postBox = axisBox(this.hubX, this.hubY / 2, -this.s - 0.8, 0.05, this.hubY / 2 + 0.05, 0.05)
    this.solids.push(axisBox(this.hubX, this.hubY, -this.s, 0.17, 0.17, 0.14), this.postBox)
    const ids = data.armIds ?? [this.id + 'a', this.id + 'b']
    for (let k = 0; k < 2; k++) {
      const pivot = new THREE.Group()
      pivot.position.set(this.hubX, this.hubY, 0)
      const arm = findNode(gltf.scene, 'Arm').clone(true)
      dress(arm, mats)
      const blade = findNode(arm, 'Blade') as THREE.Mesh
      blade.material = glass
      blade.renderOrder = 2
      this.arms.push(arm); this.blades.push(blade)
      pivot.add(arm)
      this.group.add(pivot)
      this.pivots.push(pivot)
      this.units.push({
        id: ids[k], kind: 'arm', intact: true, visual: arm, sheet: blade, w: 3.07, h: 0.37, t: 0.14,
        // the hit box reaches past the blade on every side (game.ts ARM_HIT_MARGIN); the body is the blade itself
        box: zBox(0, 0, -this.s, 0, 2.1, 0.78, 0.1), body: zBox(0, 0, -this.s, 0, 1.6, 0.185, 0.07), owner: this, material: glass,
      })
    }
    this.update(0)
  }
  x(): number { return this.hubX }
  openAir(): void {
    // the wheel's post stands on a small island of its own behind it (a post into the drop looked detached)
    this.stand.sh.visible = false
    const isl = floatingIsland(this.mats, 1.3, 1.1)
    isl.position.set(this.hubX, 0, -0.8)
    this.group.add(isl)
    this.solids.push(axisBox(this.hubX, -ISLAND.t / 2, -this.s + 0.8, 0.65, ISLAND.t / 2, 0.55))
  }
  /** each arm becomes a long prism crystal in this outline (the kit's rectangular trims go) */
  setShape(kind: ShapeKind): void {
    const pts = shapePts(kind, 1.535, 0.185)
    const geo = prismGeometry(pts, 0.14, 0.03)
    this.glass.uniforms.uEdge.value = edgeVectors(pts)
    this.blades.forEach((b, k) => {
      b.geometry = geo
      attachMarks(b, pts, 0.14)
      for (const c of this.arms[k].children) if (c !== b) c.visible = false
      this.units[k].shape = pts
    })
  }
  update(t: number): void {
    const a0 = rotorAngle(this.data, t, 0)
    for (const g of this.gears) g.m.rotation.z = a0 * g.k
    for (let k = 0; k < 2; k++) {
      const a = rotorAngle(this.data, t, k)
      this.pivots[k].rotation.z = a
      const c = Math.cos(a), s = Math.sin(a)
      // blade centre 1.715 m along the arm (it spans 0.18 .. 3.25 m from the hub)
      for (const b of [this.units[k].box, this.units[k].body]) {
        b.cx = this.hubX + c * 1.715; b.cy = this.hubY + s * 1.715
        b.ux = c; b.uy = s; b.vx = -s; b.vy = c
      }
      // swish as an arm passes the lane line
      const prev = this.lastA[k]
      const lane = -0.24 // radians: pointing across the lane at eye height
      const wrap = (v: number) => ((v % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)
      if (!Number.isNaN(prev) && this.units[k].intact) {
        const p = wrap(prev - lane), n = wrap(a - lane)
        if (p < 0.5 && n > Math.PI * 2 - 0.5) this.onSwish?.(k)
      }
      this.lastA[k] = a
    }
  }
  reset(): void {
    for (const u of this.units) { u.intact = true; u.visual.visible = true }
    this.lastA = [NaN, NaN]
  }
}
