// The six obstacle families of the brief, built in code (no imported models), each one an assembly a player can read:
// dark unbreakable mounts, lit guides, and one breakable glass part (two on a hub) that crosses the lane.
//   C  pane on a magnetic floor cradle (Run 06: a full-width sacrificial sheet filling the opening)
//   L R  a cantilever pane clamped to the left or right wall, its tip across the lane
//   S  shutter: a magnetic carriage on an overhead rail slides a bevelled plate across the lane
//   V  sweeper: a translucent wedge rides two synced guide shoes up and down the walls; a lead strip shows its way
//   P  pendulum: a faceted triangular mass on a rod from a visible pivot (the rod and pivot stay through impact)
//   D  drop: a latched carriage between two guides; it warns, falls 1.2 m, brakes on a bright catch and holds in
//      the lane; a recovery motor lifts a missed weight back
//   H  hub: two opposed vanes on a fixed side hub, each breakable on its own; the clear hub cover never scores
// Every glass part is a GlassUnit with an oriented collision box at the end of the step (box) and at its start (prev),
// so a moving part is met where it really is when the ball arrives (swept in the part's own frame).
import * as THREE from 'three'
import { type Box } from '../game/collide.ts'
import { EYE, shutterX, sweeperY, pendulumTheta, PEND, dropY, dropWarn, DROP, DROP_UP_Y, hubAngle, HUB, TUNNEL_HALF_W, TUNNEL_H, TUNNEL_K, type PlacedObstacle } from '../core/route.ts'
import type { ObstacleKind } from '../core/data.ts'
import type { Materials } from './materials.ts'
import { edgeVectors, prismGeometry, shapePts, type ShapeKind } from './shapes.ts'
import { box, merge } from './tunnel.ts'

export type UnitKind = 'pane' | 'plate' | 'wedge' | 'mass' | 'core' | 'vane' | 'target'
export interface GlassUnit {
  id: string
  kind: UnitKind
  intact: boolean
  /** what disappears when it breaks */
  visual: THREE.Object3D
  /** the glass mesh (its world matrix places the fracture) and its outline's size */
  sheet: THREE.Mesh
  w: number; h: number; t: number
  /** collision volume now (end of this step) and at the start of this step */
  box: Box
  prev: Box
  /** the player's volume test uses the same real size */
  body: Box
  owner: Obstacle
  material: THREE.ShaderMaterial
  /** convex outline in the box's own (u, v) metres: balls and the drone pass its empty corners */
  shape: number[]
}
export interface Obstacle {
  id: string
  kind: ObstacleKind | 'target'
  code: string
  s: number
  data: PlacedObstacle | null
  group: THREE.Group
  units: GlassUnit[]
  /** opaque parts (the ball bounces off them; they never score) */
  solids: Box[]
  update(t: number): void
  /** where a glass part's box will be at course time t (no side effects: the aim leads moving parts with it) */
  boxAt(u: GlassUnit, t: number, out: Box): Box
  reset(): void
  /** x of the moving part (sound panning) */
  x(): number
}

const GLASS_T = 0.16
export const copyBox = (d: Box, s: Box): Box => Object.assign(d, s)
function zb(cx: number, cy: number, cz: number, a: number, hu: number, hv: number, hw: number, out?: Box): Box {
  const c = Math.cos(a), s = Math.sin(a)
  const b = out ?? ({} as Box)
  b.cx = cx; b.cy = cy; b.cz = cz; b.ux = c; b.uy = s; b.uz = 0; b.vx = -s; b.vy = c; b.vz = 0; b.wx = 0; b.wy = 0; b.wz = 1
  b.hu = hu; b.hv = hv; b.hw = hw
  return b
}
const bounds = (pts: number[]) => {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
  for (let i = 0; i < pts.length; i += 2) { x0 = Math.min(x0, pts[i]); x1 = Math.max(x1, pts[i]); y0 = Math.min(y0, pts[i + 1]); y1 = Math.max(y1, pts[i + 1]) }
  return { hx: (x1 - x0) / 2, hy: (y1 - y0) / 2 }
}

/** shared materials for every machine: graphite mounts (vertex shaded) and lit strips */
interface Kit { frame: THREE.MeshStandardMaterial; light: THREE.MeshBasicMaterial; cover: THREE.MeshStandardMaterial }
const kits = new WeakMap<Materials, Kit>()
export function machineKit(mats: Materials): Kit {
  let k = kits.get(mats)
  if (!k) {
    k = {
      frame: mats.std({ vertexColors: true, roughness: 0.38, metalness: 0.4, emissive: new THREE.Color('#0A1C34'), emissiveIntensity: 1 }),
      light: new THREE.MeshBasicMaterial({ vertexColors: true, fog: true }),
      cover: mats.std({ color: '#9FDDF5', roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.22, depthWrite: false }),
    }
    kits.set(mats, k)
  }
  return k
}
const GR = '#22476E', GR_D = '#132B48', GR_L = '#2E5A88'

/** the common parts of every machine */
abstract class Machine implements Obstacle {
  readonly group = new THREE.Group()
  readonly units: GlassUnit[] = []
  readonly solids: Box[] = []
  protected kit: Kit
  readonly id: string
  readonly kind: ObstacleKind | 'target'
  readonly code: string
  readonly s: number
  readonly data: PlacedObstacle | null
  protected mats: Materials
  constructor(id: string, kind: ObstacleKind | 'target', code: string, s: number, data: PlacedObstacle | null, mats: Materials) {
    this.id = id; this.kind = kind; this.code = code; this.s = s; this.data = data; this.mats = mats
    this.group.position.z = -s
    this.kit = machineKit(mats)
  }
  /** a static opaque assembly (merged), registered as solids where given */
  protected frame(parts: THREE.BufferGeometry[], parent: THREE.Object3D = this.group): THREE.Mesh {
    const m = new THREE.Mesh(merge(parts), this.kit.frame)
    parent.add(m)
    return m
  }
  protected lights(parts: THREE.BufferGeometry[], parent: THREE.Object3D = this.group, mat: THREE.Material = this.kit.light): THREE.Mesh {
    const m = new THREE.Mesh(merge(parts), mat)
    parent.add(m)
    return m
  }
  /** an axis-aligned solid in world space (x, y, half sizes), at this machine's depth */
  protected solid(x: number, y: number, hx: number, hy: number, hz: number, dz = 0): Box {
    const b = zb(x, y, -this.s + dz, 0, hx, hy, hz)
    this.solids.push(b)
    return b
  }
  /** a glass part with its own material (tint, focus and sweep are per part); its face is clean (no marks) */
  protected glass(id: string, kind: UnitKind, pts: number[], parent: THREE.Object3D, pattern = 0): GlassUnit {
    const { hx, hy } = bounds(pts)
    const mat = this.mats.glass(hx, hy, true)
    mat.uniforms.uEdge.value = edgeVectors(pts)
    mat.uniforms.uPattern.value = pattern
    const mesh = new THREE.Mesh(prismGeometry(pts, GLASS_T), mat)
    mesh.renderOrder = 4
    parent.add(mesh)
    const b = zb(0, 0, -this.s, 0, hx, hy, GLASS_T / 2)
    const u: GlassUnit = { id, kind, intact: true, visual: mesh, sheet: mesh, w: hx * 2, h: hy * 2, t: GLASS_T, box: b, prev: { ...b }, body: b, owner: this, material: mat, shape: pts }
    this.units.push(u)
    return u
  }
  /** place a glass part: its mesh (relative to the group) and its box (world) */
  protected place(u: GlassUnit, x: number, y: number, a: number, first = false): void {
    u.sheet.position.set(x, y, 0)
    u.sheet.rotation.z = a
    if (!first) copyBox(u.prev, u.box)
    zb(x, y, -this.s, a, u.w / 2, u.h / 2, GLASS_T / 2, u.box)
    if (first) copyBox(u.prev, u.box)
  }
  reset(): void { for (const u of this.units) { u.intact = true; u.visual.visible = true } }
  abstract update(t: number): void
  /** fixed parts stay where they are */
  boxAt(u: GlassUnit, _t: number, out: Box): Box { return copyBox(out, u.box) }
  x(): number { return 0 }
}

// ---------------------------------------------------------------------------------------------------- C L R
/** C: an upright triangle on a magnetic floor cradle with a roof emitter; L/R: a wall-clamped cantilever triangle
 *  whose tip reaches across the lane; Run 06's C: one sheet filling the whole opening (corner clamps only) */
export class Pane extends Machine {
  readonly unit: GlassUnit
  constructor(o: PlacedObstacle, mats: Materials, shape?: ShapeKind) {
    super(o.id, 'pane', o.code, o.s, o, mats)
    const side = o.side ?? 0
    if (o.full) {
      // the opening, a little inside the tunnel's outline: chamfered top corners
      const W = TUNNEL_HALF_W - 0.06, top = TUNNEL_H - 0.08, c = 0.7, cy = top / 2
      const pts = [-W, -cy + 0.02, W, -cy + 0.02, W, top - c - cy, W - c, cy, -W + c, cy, -W, top - c - cy]
      this.unit = this.glass(o.unitIds[0], 'pane', pts, this.group, 1 + (o.look ?? 0))
      this.place(this.unit, 0, cy, 0, true)
      const parts: THREE.BufferGeometry[] = []
      for (const [x, y] of [[-W, 0.3], [W, 0.3], [-W + 0.3, top - 0.35], [W - 0.3, top - 0.35]]) {
        parts.push(box(0.5, 0.5, 0.42, x, y, 0, GR))
        this.solid(x, y, 0.25, 0.25, 0.21)
      }
      this.frame(parts)
      this.lights([[-W, 0.3], [W, 0.3], [-W + 0.3, top - 0.35], [W - 0.3, top - 0.35]].map(([x, y]) => box(0.3, 0.05, 0.44, x, y + 0.18, 0, '#65E8FF')))
      return
    }
    if (side === 0) {
      const kind = shape ?? 'tri'
      const pts = shapePts(kind, 1.9, 1.45)
      this.unit = this.glass(o.unitIds[0], 'pane', pts, this.group)
      this.place(this.unit, 0, 1.9, 0, true)
      // the cradle under it, and the emitter in the roof above: a faint field line between
      this.frame([box(2.4, 0.36, 0.56, 0, 0.18, 0, GR), box(2.0, 0.08, 0.4, 0, 0.4, 0, GR_D), box(0.9, 0.24, 0.5, 0, TUNNEL_H - 0.12, 0, GR)])
      this.solid(0, 0.22, 1.2, 0.22, 0.28)
      this.lights([box(1.8, 0.04, 0.58, 0, 0.3, 0, '#65E8FF'), box(0.025, TUNNEL_H - 0.24 - 3.36, 0.025, 0, (3.36 + TUNNEL_H - 0.24) / 2, 0, '#65E8FF', 0, 0.5)])
      return
    }
    // a cantilever: its vertical edge in a clamp on the wall (as tall as the tunnel allows), its tip 1.4 m past the
    // lane centre at eye height
    const wall = TUNNEL_HALF_W - 0.1, tip = -1.4, y0 = 0.5, y1 = 4.1 * TUNNEL_K
    const hx = (wall - tip) / 2, hy = (y1 - y0) / 2, cy = (y0 + y1) / 2
    const tv = EYE - cy
    const pts = side < 0 ? [-hx, -hy, hx, tv, -hx, hy] : [hx, -hy, hx, hy, -hx, tv]
    this.unit = this.glass(o.unitIds[0], 'pane', pts, this.group)
    this.place(this.unit, side * (wall - hx), cy, 0, true)
    const cx = side * (TUNNEL_HALF_W - 0.12)
    const ct = y1 + 0.3, ch = ct - 0.2, cm = (ct + 0.2) / 2
    this.frame([box(0.3, ch, 0.5, cx, cm, 0, GR), box(0.5, 0.3, 0.7, cx, 0.15, 0, GR_D), box(0.5, 0.3, 0.7, cx, ct + 0.05, 0, GR_D)])
    this.solid(cx, cm, 0.15, ch / 2, 0.25)
    this.lights([box(0.04, ch - 0.6, 0.52, cx - side * 0.16, cm, 0, '#65E8FF')])
  }
  update(): void { /* fixed */ }
}

// ---------------------------------------------------------------------------------------------------- S
/** S: an overhead rail across the tunnel; a magnetic carriage slides a bevelled plate (1.12 m either side, 3.8 s) */
export class Shutter extends Machine {
  readonly unit: GlassUnit
  private carriage = new THREE.Group()
  private moving: Box
  private cx = 0
  private o: PlacedObstacle
  constructor(o: PlacedObstacle, mats: Materials, depthOffset = 0) {
    super(o.id, 'shutter', o.code, o.s, o, mats)
    this.o = o
    const railY = TUNNEL_H - 0.42 - depthOffset * 0.3
    this.frame([box(TUNNEL_HALF_W * 2, 0.22, 0.34, 0, railY, 0, GR), box(TUNNEL_HALF_W * 2, 0.1, 0.5, 0, railY + 0.16, 0, GR_D)])
    this.solid(0, railY, TUNNEL_HALF_W, 0.11, 0.17)
    this.lights([box(TUNNEL_HALF_W * 2 - 0.2, 0.03, 0.36, 0, railY - 0.12, 0, '#65E8FF', 0, 0.7)])
    // the carriage with its two hangers
    this.frame([box(1.0, 0.3, 0.62, 0, railY - 0.26, 0, GR_L), box(0.08, railY - 0.41 - 3.72, 0.08, -0.6, (railY - 0.41 + 3.72) / 2, 0, GR_D), box(0.08, railY - 0.41 - 3.72, 0.08, 0.6, (railY - 0.41 + 3.72) / 2, 0, GR_D)], this.carriage)
    this.lights([box(0.7, 0.04, 0.64, 0, railY - 0.18, 0, '#998BFF')], this.carriage)
    this.group.add(this.carriage)
    this.moving = this.solid(0, railY - 0.26, 0.5, 0.15, 0.31)
    this.unit = this.glass(o.unitIds[0], 'plate', shapePts('oct', 1.25, 1.3), this.carriage)
    this.place(this.unit, 0, 2.42, 0, true)
    this.update(0)
    copyBox(this.unit.prev, this.unit.box)
  }
  update(t: number): void {
    const x = shutterX(this.o, t)
    this.cx = x
    this.carriage.position.x = x
    this.moving.cx = x
    // the glass's box in world space (the carriage carries the mesh)
    copyBox(this.unit.prev, this.unit.box)
    zb(x, 2.42, -this.s, 0, this.unit.w / 2, this.unit.h / 2, GLASS_T / 2, this.unit.box)
  }
  boxAt(u: GlassUnit, t: number, out: Box): Box { return zb(shutterX(this.o, t), 2.42, -this.s, 0, u.w / 2, u.h / 2, GLASS_T / 2, out) }
  x(): number { return this.cx }
}

// ---------------------------------------------------------------------------------------------------- V
/** V: a wedge riding two synced guide shoes up and down the walls; a lit lead strip on its leading edge */
export class Sweeper extends Machine {
  readonly unit: GlassUnit
  private rider = new THREE.Group()
  private shoes: Box[]
  private leadTop: THREE.Mesh
  private leadBottom: THREE.Mesh
  private y = EYE
  private o: PlacedObstacle
  constructor(o: PlacedObstacle, mats: Materials) {
    super(o.id, 'sweeper', o.code, o.s, o, mats)
    this.o = o
    const gx = TUNNEL_HALF_W - 0.16
    this.frame([-1, 1].flatMap(sd => [box(0.22, TUNNEL_H, 0.36, sd * gx, TUNNEL_H / 2, 0, GR), box(0.1, TUNNEL_H - 0.4, 0.12, sd * (gx - 0.13), TUNNEL_H / 2, 0, GR_D)]))
    for (const sd of [-1, 1]) this.solid(sd * gx, TUNNEL_H / 2, 0.11, TUNNEL_H / 2, 0.18)
    this.lights([-1, 1].map(sd => box(0.03, TUNNEL_H - 0.6, 0.03, sd * (gx - 0.19), TUNNEL_H / 2, 0.08, '#65E8FF', 0, 0.55)))
    // the shoes and the wedge
    this.frame([-1, 1].map(sd => box(0.42, 0.64, 0.46, sd * (gx - 0.3), 0, 0, GR_L)), this.rider)
    this.shoes = [-1, 1].map(sd => this.solid(sd * (gx - 0.3), EYE, 0.21, 0.32, 0.23))
    this.group.add(this.rider)
    const pts = shapePts('para', gx - 0.52, 0.42)
    this.unit = this.glass(o.unitIds[0], 'wedge', pts, this.rider)
    this.place(this.unit, 0, 0, 0, true)
    const leadMat = new THREE.MeshBasicMaterial({ color: '#65E8FF', fog: true })
    this.leadTop = new THREE.Mesh(new THREE.BoxGeometry((gx - 0.52) * 2 - 0.4, 0.035, GLASS_T + 0.03), leadMat)
    this.leadBottom = this.leadTop.clone()
    this.leadTop.position.y = 0.44; this.leadBottom.position.y = -0.44
    this.rider.add(this.leadTop, this.leadBottom)
    this.update(0)
    copyBox(this.unit.prev, this.unit.box)
  }
  update(t: number): void {
    const y = sweeperY(this.o, t)
    const up = sweeperY(this.o, t + 0.02) >= y
    this.y = y
    this.rider.position.y = y
    for (const b of this.shoes) b.cy = y
    this.leadTop.visible = up && this.unit.intact
    this.leadBottom.visible = !up && this.unit.intact
    copyBox(this.unit.prev, this.unit.box)
    zb(0, y, -this.s, 0, this.unit.w / 2, this.unit.h / 2, GLASS_T / 2, this.unit.box)
  }
  boxAt(u: GlassUnit, t: number, out: Box): Box { return zb(0, sweeperY(this.o, t), -this.s, 0, u.w / 2, u.h / 2, GLASS_T / 2, out) }
  reset(): void { super.reset() }
  x(): number { return 0 }
  get height(): number { return this.y }
}

// ---------------------------------------------------------------------------------------------------- P
/** P: a faceted triangular mass on a rod from a pivot under the roof, a real swing (non-linear, tabulated) */
export class Pendulum extends Machine {
  readonly unit: GlassUnit
  private arm = new THREE.Group()
  private rod: Box
  private th = 0
  private o: PlacedObstacle
  constructor(o: PlacedObstacle, mats: Materials) {
    super(o.id, 'pendulum', o.code, o.s, o, mats)
    this.o = o
    // the pivot: a bracket in the roof, a hanger down to the axle (the swing keeps its human height in the big tunnel)
    const hang = TUNNEL_H - 0.26 - PEND.pivotY
    this.frame([box(1.2, 0.26, 0.7, 0, TUNNEL_H - 0.13, 0, GR), box(0.36, 0.5, 0.36, 0, PEND.pivotY + 0.05, 0, GR_L), box(0.2, hang, 0.2, 0, PEND.pivotY + hang / 2, 0, GR_D)])
    if (hang > 0.3) this.solid(0, PEND.pivotY + 0.3 + (hang - 0.3) / 2, 0.1, (hang - 0.3) / 2, 0.1)
    this.lights([box(0.9, 0.03, 0.72, 0, TUNNEL_H - 0.27, 0, '#998BFF')])
    this.arm.position.y = PEND.pivotY
    this.group.add(this.arm)
    const hy = 0.95, rodLen = PEND.L - hy
    this.frame([box(0.07, rodLen, 0.07, 0, -rodLen / 2, 0, GR_D), box(0.5, 0.14, 0.24, 0, -rodLen, 0, GR_L)], this.arm)
    this.rod = this.solid(0, PEND.pivotY - rodLen / 2, 0.05, rodLen / 2, 0.05)
    const pts = shapePts('triDown', 1.0, hy)
    this.unit = this.glass(o.unitIds[0], 'mass', pts, this.arm, 2 + (o.look ?? 0))
    this.unit.sheet.position.set(0, -PEND.L, 0)
    this.update(0)
    copyBox(this.unit.prev, this.unit.box)
  }
  update(t: number): void {
    const th = pendulumTheta(this.o, t)
    this.th = th
    this.arm.rotation.z = th
    const sx = Math.sin(th), cy = Math.cos(th)
    const rodLen = PEND.L - 0.95
    zb(sx * rodLen / 2, PEND.pivotY - cy * rodLen / 2, -this.s, th, 0.05, rodLen / 2, 0.05, this.rod)
    copyBox(this.unit.prev, this.unit.box)
    zb(sx * PEND.L, PEND.pivotY - cy * PEND.L, -this.s, th, this.unit.w / 2, this.unit.h / 2, GLASS_T / 2, this.unit.box)
  }
  boxAt(u: GlassUnit, t: number, out: Box): Box {
    const th = pendulumTheta(this.o, t)
    return zb(Math.sin(th) * PEND.L, PEND.pivotY - Math.cos(th) * PEND.L, -this.s, th, u.w / 2, u.h / 2, GLASS_T / 2, out)
  }
  x(): number { return Math.sin(this.th) * PEND.L }
}

// ---------------------------------------------------------------------------------------------------- D
/** D: a latched carriage between two guides. It warns (the latch light blinks), falls 1.2 m in 0.495 s, brakes on
 *  the bright catch and holds in the lane; later the recovery motor lifts a missed weight back up */
export class Drop extends Machine {
  readonly unit: GlassUnit
  private car = new THREE.Group()
  private fins: Box[]
  private warn: THREE.MeshBasicMaterial
  private y = DROP_UP_Y
  private o: PlacedObstacle
  constructor(o: PlacedObstacle, mats: Materials) {
    super(o.id, 'drop', o.code, o.s, o, mats)
    this.o = o
    const gx = 1.3
    this.frame([-1, 1].flatMap(sd => [box(0.2, TUNNEL_H, 0.3, sd * gx, TUNNEL_H / 2, 0, GR), box(0.3, 0.16, 0.42, sd * gx, DROP.laneY - 0.78, 0, GR_L)]).concat([box(2 * gx + 0.2, 0.3, 0.4, 0, TUNNEL_H - 0.15, 0, GR), box(0.6, 0.22, 0.3, 0, DROP_UP_Y + 0.86, 0, GR_L)]))
    for (const sd of [-1, 1]) this.solid(sd * gx, TUNNEL_H / 2, 0.1, TUNNEL_H / 2, 0.15)
    // the bright catch on both guides: where the carriage will stop
    this.lights([-1, 1].map(sd => box(0.34, 0.05, 0.44, sd * gx, DROP.laneY - 0.7, 0, '#F1FAFF')).concat([-1, 1].map(sd => box(0.03, TUNNEL_H - 0.4, 0.03, sd * (gx - 0.11), TUNNEL_H / 2, 0.1, '#65E8FF', 0, 0.5))))
    this.warn = new THREE.MeshBasicMaterial({ color: '#65E8FF', fog: true })
    const latch = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.06, 0.32), this.warn)
    latch.position.set(0, DROP_UP_Y + 0.74, 0)
    this.group.add(latch)
    // the carriage: a glass core between two cosmetic fins that ride the guides
    this.frame([-1, 1].map(sd => box(0.42, 0.5, 0.2, sd * (gx - 0.33), 0, 0, GR_L)), this.car)
    this.fins = [-1, 1].map(sd => this.solid(sd * (gx - 0.33), DROP_UP_Y, 0.21, 0.25, 0.1))
    this.group.add(this.car)
    this.unit = this.glass(o.unitIds[0], 'core', shapePts('triE', 0.8, 0.7), this.car)
    this.place(this.unit, 0, 0, 0, true)
    this.update(-99)
    copyBox(this.unit.prev, this.unit.box)
  }
  update(t: number): void {
    const y = dropY(this.o, t)
    this.y = y
    this.car.position.y = y
    for (const b of this.fins) b.cy = y
    const w = dropWarn(this.o, t)
    this.warn.color.set(w > 0 ? (w > 0.5 ? '#F1FAFF' : '#2A5A80') : '#65E8FF')
    copyBox(this.unit.prev, this.unit.box)
    // the triangle's centre is 0.7 below its bounding centre's top half: its box sits on its own centre
    zb(0, y, -this.s, 0, this.unit.w / 2, this.unit.h / 2, GLASS_T / 2, this.unit.box)
  }
  boxAt(u: GlassUnit, t: number, out: Box): Box { return zb(0, dropY(this.o, t), -this.s, 0, u.w / 2, u.h / 2, GLASS_T / 2, out) }
  get height(): number { return this.y }
}

// ---------------------------------------------------------------------------------------------------- H
/** H: a hub on a bracket from one wall, two opposed vanes (one turn every 4.4 s), each breakable on its own; a
 *  clear stationary cover over the hub that never scores */
export class Hub extends Machine {
  readonly vanes: GlassUnit[]
  private rotor = new THREE.Group()
  private hx: number
  private ang = 0
  onSwish: ((k: number) => void) | null = null
  private lastA: number[] = [0, 0]
  private o: PlacedObstacle
  constructor(o: PlacedObstacle, mats: Materials) {
    super(o.id, 'hub', o.code, o.s, o, mats)
    this.o = o
    const side = o.side ?? -1
    this.hx = side * HUB.x
    const wall = side * TUNNEL_HALF_W
    // the bracket from the wall and the hub housing
    const bl = TUNNEL_HALF_W - HUB.x
    this.frame([box(bl, 0.5, 0.5, (wall + this.hx) / 2, HUB.y, 0.45, GR), box(0.7, 0.7, 0.36, this.hx, HUB.y, 0.42, GR_L), box(0.5, 2.0, 0.3, wall - side * 0.15, HUB.y, 0.45, GR_D)])
    this.solid((wall + this.hx) / 2, HUB.y, bl / 2, 0.25, 0.25, 0.45)
    this.solid(this.hx, HUB.y, 0.35, 0.35, 0.18, 0.42)
    this.lights([box(0.5, 0.04, 0.38, this.hx, HUB.y + 0.37, 0.42, '#998BFF')])
    // the stationary clear cover over the hub (it is opaque to balls, and never scores)
    const cover = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.12, 6).rotateX(Math.PI / 2), this.kit.cover)
    cover.position.set(this.hx, HUB.y, 0.2)
    this.group.add(cover)
    this.solid(this.hx, HUB.y, 0.42, 0.42, 0.06, 0.2)
    this.rotor.position.set(this.hx, HUB.y, 0)
    this.group.add(this.rotor)
    const hx = HUB.len / 2, hy = 0.38
    const blade = [-hx, -hy * 0.55, hx * 0.75, -hy, hx, 0, hx * 0.75, hy, -hx, hy * 0.55]
    this.vanes = o.unitIds.map(id => {
      const holder = new THREE.Group()
      this.rotor.add(holder)
      const u = this.glass(id, 'vane', blade, holder)
      u.sheet.position.set(HUB.r0 + hx, 0, 0)
      return u
    })
    this.update(0)
    for (const u of this.vanes) copyBox(u.prev, u.box)
  }
  update(t: number): void {
    const hx = HUB.len / 2
    this.vanes.forEach((u, k) => {
      const a = hubAngle(this.o, t, k)
      const holder = u.sheet.parent!
      holder.rotation.z = a
      const r = HUB.r0 + hx
      copyBox(u.prev, u.box)
      zb(this.hx + Math.cos(a) * r, HUB.y + Math.sin(a) * r, -this.s, a, hx, u.h / 2, GLASS_T / 2, u.box)
      // a whoosh as each intact vane passes straight down through the lane
      const down = -Math.PI / 2
      const wrap = (v: number) => Math.atan2(Math.sin(v - down), Math.cos(v - down))
      if (u.intact && this.onSwish && Math.sign(wrap(a)) !== Math.sign(wrap(this.lastA[k])) && Math.abs(wrap(a)) < 1) this.onSwish(k)
      this.lastA[k] = a
    })
    this.ang = hubAngle(this.o, t, 0)
  }
  boxAt(u: GlassUnit, t: number, out: Box): Box {
    const hx = HUB.len / 2, r = HUB.r0 + hx, a = hubAngle(this.o, t, Math.max(0, this.vanes.indexOf(u)))
    return zb(this.hx + Math.cos(a) * r, HUB.y + Math.sin(a) * r, -this.s, a, hx, u.h / 2, GLASS_T / 2, out)
  }
  x(): number { return this.hx + Math.cos(this.ang) * HUB.len * 0.6 }
}

// ---------------------------------------------------------------------------------------------------- targets
/** the practice pane (S03: one broad rim-lit pane in a dark support) and the warm-up targets (suspended from the
 *  roof on two cables) */
export class Target extends Machine {
  readonly unit: GlassUnit
  constructor(id: string, s: number, mats: Materials, kind: 'practice' | 'warm', x = 0, shape: ShapeKind = 'tri') {
    super(id, 'target', kind === 'practice' ? 'T' : 'W', s, null, mats)
    if (kind === 'practice') {
      const pts = shapePts(shape, 2.2, 1.5)
      this.unit = this.glass(id, 'target', pts, this.group)
      this.place(this.unit, x, 1.95, 0, true)
      this.frame([box(3.6, 0.3, 0.7, x, 0.15, 0, GR), box(3.0, 0.1, 0.5, x, 0.36, 0, GR_D), box(0.24, 0.9, 0.5, x - 1.7, 0.6, 0, GR), box(0.24, 0.9, 0.5, x + 1.7, 0.6, 0, GR)])
      this.solid(x, 0.2, 1.8, 0.22, 0.35)
      this.lights([box(3.2, 0.04, 0.72, x, 0.28, 0, '#65E8FF')])
      this.unit.material.uniforms.uAlpha.value = 0.78
    } else {
      const pts = shapePts(shape, 0.95, 0.82)
      this.unit = this.glass(id, 'target', pts, this.group, 0)
      const y = 2.05
      this.place(this.unit, x, y, 0, true)
      const top = y + 0.82
      this.frame([-0.55, 0.55].map(dx => box(0.025, TUNNEL_H - top, 0.025, x + dx, (TUNNEL_H + top) / 2, 0, GR_D)).concat([box(1.4, 0.1, 0.2, x, top + 0.05, 0, GR_L)]))
      this.lights([box(1.2, 0.03, 0.22, x, top + 0.11, 0, '#998BFF')])
    }
  }
  update(): void { /* fixed */ }
}

const PANE_CUTS: ShapeKind[] = ['tri', 'triE', 'triDown', 'hex', 'gem', 'diamond']
/** the obstacle a placed entry needs */
export function buildObstacle(o: PlacedObstacle, mats: Materials, pairIndex = 0): Obstacle {
  switch (o.kind) {
    // a centre pane comes in six cuts (each holds the lane's centre, where the aim rests), varied along the course
    case 'pane': return new Pane(o, mats, PANE_CUTS[((o.look ?? 0) + Math.round(o.s / 7)) % PANE_CUTS.length])
    case 'shutter': return new Shutter(o, mats, pairIndex)
    case 'sweeper': return new Sweeper(o, mats)
    case 'pendulum': return new Pendulum(o, mats)
    case 'drop': return new Drop(o, mats)
    case 'hub': return new Hub(o, mats)
  }
}
