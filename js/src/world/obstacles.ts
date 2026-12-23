// The six obstacle families of the brief, built in code (no imported models), each one an assembly a player can read:
// dark unbreakable mounts, lit guides, and one breakable glass part (two on a hub) that crosses the lane. Every family
// is big (its glass 2.1 times its first design, OBST_K, colliders with it) and has its own silhouette, its own glass
// (plain slabs or a gem cut) and, each play, its own jewel from the palette, lit through its guides, so the families
// read apart at a glance. Each machine's outline, cut and mount details come from its seeded look (core/runs.ts), so
// every load of the game looks different while the runs play the same.
//   C  pane levitating on a magnetic cradle in a field between floor and roof emitters (Run 06: a full-width
//      sacrificial sheet filling the opening)
//   L R  a cantilever pane clamped to the left or right wall, its tip across the lane
//   S  shutter: a magnetic carriage on an overhead rail slides a gem-cut plate across the lane
//   V  sweeper: a wide glass bar rides two synced guide shoes up and down full-height wall posts; a lead strip shows
//      its way
//   P  pendulum: a gem-cut mass on a rod from a visible pivot (the rod and pivot stay through impact)
//   D  drop: a latched carriage between two guides; it warns, falls 1.2 m, brakes on a bright catch and holds in
//      the lane; a recovery motor lifts a missed weight back
//   H  hub: a windmill on one wall, two opposed vanes, each breakable on its own; the clear hub cover never scores
// The drone floats on the tunnel's centre line (route.ts): the glass keeps its height about the eye, the mounts reach
// the shell's floor (FLOOR_Y), its roof (ROOF_Y) or the wall's frame (up to WALL_TOP_Y, where the chamfer starts), and
// stay inside the shell's outline. Every joint is closed: glass sits a few centimetres deep in what holds it, every
// rod and strand runs from one surface to the next. A machine standing where a rib would cut through it replaces that
// rib with a flush seam band (route.ts ribNear), and two machines never share a stretch of tunnel (tests).
// Every glass part is a GlassUnit with an oriented collision box at the end of the step (box) and at its start (prev),
// so a moving part is met where it really is when the ball arrives (swept in the part's own frame).
import * as THREE from 'three'
import { type Box } from '../game/collide.ts'
import { EYE, shutterX, sweeperY, pendulumTheta, PEND, dropY, dropWarn, DROP, DROP_UP_Y, hubAngle, HUB, TUNNEL_HALF_W, FLOOR_Y, ROOF_Y, WALL_TOP_Y, SHELL_DIAG, ribNear, type PlacedObstacle } from '../core/route.ts'
import type { ObstacleKind } from '../core/data.ts'
import type { Materials } from './materials.ts'
import { edgeSpan, edgeVectors, prismGeometry, shapePts, type ShapeKind } from './shapes.ts'
import { box, merge, paint, ring } from './tunnel.ts'

/** every machine's glass, and the mounts that carry it, at 1.4 times its first design */
export const OBST_K = 2.1
const K = OBST_K
/** the shell's mid height: full-height posts and guides stand about it */
const MID_Y = (FLOOR_Y + ROOF_Y) / 2
const SHELL_H = ROOF_Y - FLOOR_Y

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
  /** the jewel its glass wears (its family's this play, varied a touch per machine) */
  tint: THREE.Color
  update(t: number): void
  /** where a glass part's box will be at course time t (no side effects: the aim leads moving parts with it) */
  boxAt(u: GlassUnit, t: number, out: Box): Box
  reset(): void
  /** x of the moving part (sound panning) */
  x(): number
}

/** the obstacles' jewels, each in two cuts: sapphire, azure, cyan, teal, violet and ice white. Never red, pink, amber
 *  or mint (pink marks the unknown in the drawings, amber and mint are the feedback). Each play deals each family its
 *  own jewel and cut (core/runs.ts), so the families read apart */
/** six saturated jewels spread from cyan to purple (each a vivid shade and a deeper one), vivid against every run's tunnel: never
 *  pale or near-white (they washed out to frosted white), never pink, red, amber or mint (the gates' wrong and right) */
export const JEWEL_HUES = ['#00E5FF', '#00BFEA', '#1AA8FF', '#0C8CF0', '#2F6BFF', '#2457F0', '#4B4DFF', '#3D3CE8', '#7A45FF', '#6A32F0', '#A040FF', '#8C2CEB']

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
/** a cosmetic choice among n for this machine: from its seeded look, salted per trait so the traits vary apart */
function pick(o: PlacedObstacle | null, salt: number, n: number): number {
  if (!o) return 0
  let h = Math.imul((o.look ?? 0) + 1, 0x9e3779b1) ^ Math.imul(salt + 1, 0x85ebca77) ^ Math.imul(o.run + 1, 0xc2b2ae3d) ^ Math.imul(Math.round(o.crossingSec * 100) + 1, 0x27d4eb2f)
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15
  return (h >>> 0) % n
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
const WHITE = new THREE.Color('#FFFFFF')

/** the common parts of every machine */
abstract class Machine implements Obstacle {
  readonly group = new THREE.Group()
  readonly units: GlassUnit[] = []
  readonly solids: Box[] = []
  readonly tint: THREE.Color
  /** the family's light, for its guides and strips (a paler cut of its jewel) */
  protected lit: string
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
    const base = new THREE.Color(JEWEL_HUES[(data?.hue ?? 0) % JEWEL_HUES.length])
    // each machine a touch lighter or deeper than its family's jewel, so a row of one family is never flat
    this.tint = base.clone().lerp(pick(data, 11, 2) ? WHITE : new THREE.Color('#0A1840'), 0.04 + 0.06 * pick(data, 12, 3))
    this.lit = '#' + base.clone().lerp(WHITE, 0.4).getHexString()
    this.seam(data?.ribS)
  }
  /** close the shell's seam where this machine stands in place of a rib (route.ts ribNear): a graphite band as deep as
   *  the rib, flush with the shell's inside, so nothing of the machine meets a rib */
  protected seam(rs: number | undefined): void {
    if (rs === undefined) return
    this.frame([paint(ring(0, 0.8, 0.62), '#142D47').translate(0, FLOOR_Y, this.s - rs)]).userData.seam = true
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
  /** a glass part with its own material (tint, focus and sweep are per part); pattern 0 is a plain slab, else the
   *  gem cut it wears (the shader's cut follows pattern mod 3) */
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
  /** a gem cut of the given family of cuts (0 triangle, 1 brilliant, 2 kite; the shader reads pattern mod 3), its
   *  size and angle varied by the look */
  protected cut(family: number): number { return 3 + family + 3 * pick(this.data, 21, 6) }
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

/** a vertical field line (a fine lit strand) from y0 to y1 */
const strand = (x: number, y0: number, y1: number, c: string, k = 0.5): THREE.BufferGeometry => box(0.025, Math.abs(y1 - y0), 0.025, x, (y0 + y1) / 2, 0, c, 0, k)

// ---------------------------------------------------------------------------------------------------- C L R
/** the centre pane's outlines: each holds the lane's centre (where the aim rests) */
const PANE_CUTS: ShapeKind[] = ['tri', 'triE', 'triDown', 'hex', 'gem', 'diamond', 'oct', 'triS', 'triSL', 'house']
/** the cantilever's outline (the left one; the right one is its mirror): its vertical edge in the wall clamp from hy
 *  below to hy above its centre, its tip (hx out) at eye height (tv above the centre). Every one is convex:
 *  0 a plain blade, 1 a keel under it, 2 a broad tip, 3 a crest over it */
function cantileverPts(variant: number, hx: number, hy: number, tv: number, side: number): number[] {
  let p: number[]
  switch (variant) {
    case 1: p = [-hx, -hy, 0.1 * hx, -hy + 0.55 * (tv + hy) - 0.9, hx, tv, -hx, hy]; break
    case 2: p = [-hx, -hy, hx, tv - 0.5, hx, tv + 0.5, -hx, hy]; break
    case 3: p = [-hx, -hy, hx, tv, 0.1 * hx, hy - 0.55 * (hy - tv) + 0.9, -hx, hy]; break
    default: p = [-hx, -hy, hx, tv, -hx, hy]
  }
  if (side < 0) return p
  // the mirror, its points reversed to stay counter-clockwise
  const out: number[] = []
  for (let i = p.length - 2; i >= 0; i -= 2) out.push(-p[i], p[i + 1])
  return out
}

/** C: a pane levitating in a magnetic cradle in a field between a floor and a roof emitter; L/R: a wall-clamped
 *  cantilever whose tip reaches across the lane; Run 06's C: one sheet filling the whole opening (corner clamps only) */
export class Pane extends Machine {
  readonly unit: GlassUnit
  constructor(o: PlacedObstacle, mats: Materials, shape?: ShapeKind) {
    super(o.id, 'pane', o.code, o.s, o, mats)
    const side = o.side ?? 0
    if (o.full) {
      // the opening, 1 cm inside the shell's outline: its top corners cut parallel to the shell's chamfers
      const W = TUNNEL_HALF_W - 0.01, bot = FLOOR_Y + 0.01, top = ROOF_Y - 0.01, c = W + top - SHELL_DIAG + 0.014
      const cy = (bot + top) / 2, hh = (top - bot) / 2
      const pts = [-W, -hh, W, -hh, W, hh - c, W - c, hh, -W + c, hh, -W, hh - c]
      this.unit = this.glass(o.unitIds[0], 'pane', pts, this.group, this.cut(pick(o, 3, 3)))
      this.place(this.unit, 0, cy, 0, true)
      // four clamps, each holding a corner of the sheet: two on the floor against the walls, two flat on the chamfers
      const parts: THREE.BufferGeometry[] = [], lit: THREE.BufferGeometry[] = []
      const gap = (SHELL_DIAG - (W + top - c)) / Math.SQRT2, th = gap + 0.2, off = (gap - 0.2) / 2
      for (const sd of [-1, 1]) {
        const fx = sd * (TUNNEL_HALF_W - 0.3), fy = FLOOR_Y + 0.3
        parts.push(box(0.6, 0.6, 0.42, fx, fy, 0, GR))
        this.solid(fx, fy, 0.3, 0.3, 0.21)
        lit.push(box(0.4, 0.05, 0.02, fx, fy + 0.17, 0.22, this.lit))
        // from 0.2 m over the sheet's cut edge out to the chamfer, flat against it
        const nx = sd * Math.SQRT1_2, ny = Math.SQRT1_2, a = (-sd * Math.PI) / 4
        const mx = sd * (W - c / 2) + nx * off, my = top - c / 2 + ny * off
        parts.push(box(0.8, th, 0.42, mx, my, 0, GR, a))
        this.solids.push(zb(mx, my, -this.s, a, 0.4, th / 2, 0.21))
        lit.push(box(0.5, 0.04, 0.02, mx - nx * (th / 2 - 0.06), my - ny * (th / 2 - 0.06), 0.22, this.lit, a))
      }
      this.frame(parts)
      this.lights(lit)
      return
    }
    if (side === 0) {
      const kind = shape ?? 'tri'
      const hx = 1.9 * K, hy = 1.45 * K, cy = 1.9
      const pts = shapePts(kind, hx, hy)
      this.unit = this.glass(o.unitIds[0], 'pane', pts, this.group)
      this.place(this.unit, 0, cy, 0, true)
      // the cradle under the glass (one block, or twin pods under a long bottom edge): its bottom edge or point sits
      // 6 cm deep in the cradle's slot plate; the emitters in the floor and the roof, and the field's strands running
      // from the floor emitter to the cradle and from the glass's top to the roof emitter
      const ys = pts.filter((_, i) => i % 2 === 1)
      const lo = Math.min(...ys) + cy, hi = Math.max(...ys) + cy
      const [ba, bb] = edgeSpan(pts, false), [ta, tb] = edgeSpan(pts, true)
      const bx = (ba + bb) / 2, span = bb - ba, tx = (ta + tb) / 2
      const pods = span > 2.2 && pick(o, 4, 2) === 1
      const at = pods ? [bx - span * 0.3, bx + span * 0.3] : [bx]
      const bw = pods ? Math.min(1.1 * K, span * 0.36) : Math.max(1.0, Math.min(2.4 * K, span * 0.8))
      const yb = lo - 0.2
      const ew = (pods ? at[1] - at[0] : 0) + 1.0
      this.frame(at.flatMap(x => [box(bw, 0.36, 0.56, x, yb, 0, GR), box(bw - 0.2, 0.08, 0.4, x, lo + 0.02, 0, GR_D)])
        .concat([box(ew, 0.2, 0.6, bx, FLOOR_Y + 0.1, 0, GR), box(1.4, 0.24, 0.5, tx, ROOF_Y - 0.12, 0, GR)]))
      for (const x of at) this.solid(x, lo - 0.16, bw / 2, 0.22, 0.28)
      this.lights(at.flatMap(x => [box(bw - 0.3, 0.04, 0.02, x, yb, 0.29, this.lit), strand(x, FLOOR_Y + 0.2, yb - 0.18, this.lit)])
        .concat([strand(tx, hi, ROOF_Y - 0.24, this.lit)]))
      return
    }
    // a cantilever: its vertical edge held 15 cm deep in a clamp column on the wall's frame (floor to the top band),
    // its tip 1.96 m past the lane centre at eye height
    const W = TUNNEL_HALF_W, edge = W - 0.15, tip = -1.4 * K
    const cb = FLOOR_Y, ct = WALL_TOP_Y, ch = ct - cb, cm = (ct + cb) / 2
    const y0 = cb + 0.45, y1 = ct - 0.45
    const hx = (edge - tip) / 2, hy = (y1 - y0) / 2, cy = (y0 + y1) / 2
    const pts = cantileverPts(pick(o, 5, 4), hx, hy, EYE - cy, side)
    this.unit = this.glass(o.unitIds[0], 'pane', pts, this.group)
    this.place(this.unit, side * (edge - hx), cy, 0, true)
    // the column with its caps on the floor and under the band, and two or three clamp bars across the glass
    const bolts = 2 + pick(o, 6, 2)
    const boltParts = Array.from({ length: bolts }, (_, i) => box(0.42, 0.22, 0.36, side * (W - 0.21), y0 + ((y1 - y0) * (i + 1)) / (bolts + 1), 0, GR_L))
    this.frame([box(0.3, ch, 0.5, side * (W - 0.15), cm, 0, GR), box(0.5, 0.3, 0.7, side * (W - 0.25), cb + 0.15, 0, GR_D), box(0.5, 0.3, 0.7, side * (W - 0.25), ct - 0.15, 0, GR_D), ...boltParts])
    this.solid(side * (W - 0.15), cm, 0.15, ch / 2, 0.25)
    // lit lines down the column's inner face, either side of the glass and clear of the clamp bars
    this.lights([-1, 1].map(dz => box(0.03, y1 - y0, 0.06, side * (W - 0.315), cy, dz * 0.215, this.lit)))
  }
  update(): void { /* fixed */ }
}

// ---------------------------------------------------------------------------------------------------- S
const SHUTTER_CUTS: ShapeKind[] = ['oct', 'hex', 'diamond', 'gem', 'house', 'trap']
/** the plate's centre height (its glass reaches well under the eye) */
const PLATE_Y = 2.42
/** S: a rail hung under the roof; a magnetic carriage slides a gem-cut plate across the lane (1.12 m either side,
 *  3.8 s) */
export class Shutter extends Machine {
  readonly unit: GlassUnit
  private carriage = new THREE.Group()
  private moving: Box
  private cx = 0
  private o: PlacedObstacle
  constructor(o: PlacedObstacle, mats: Materials, depthOffset = 0) {
    super(o.id, 'shutter', o.code, o.s, o, mats)
    this.o = o
    // the rail with its end stops, hung from the roof's flat on two brackets (clear of the chamfers)
    const railY = ROOF_Y - 0.42 - depthOffset * 0.3, RL = 3.3, capTop = railY + 0.21
    this.frame([box(RL * 2, 0.22, 0.34, 0, railY, 0, GR), box(RL * 2, 0.1, 0.5, 0, railY + 0.16, 0, GR_D),
      ...[-1, 1].flatMap(sd => [box(0.24, 0.5, 0.5, sd * (RL + 0.12), railY + 0.04, 0, GR_D), box(0.36, ROOF_Y - capTop, 0.4, sd * (RL - 0.45), (ROOF_Y + capTop) / 2, 0, GR)])])
    this.solid(0, railY, RL + 0.24, 0.11, 0.17)
    for (const sd of [-1, 1]) this.solid(sd * (RL - 0.45), (ROOF_Y + capTop) / 2, 0.18, (ROOF_Y - capTop) / 2, 0.2)
    this.lights([box(RL * 2 - 0.3, 0.05, 0.02, 0, railY, 0.18, this.lit, 0, 0.7)])
    // the plate, and the carriage with its hangers down into the plate's top edge (one at a point, two on a flat top)
    const pts = shapePts(SHUTTER_CUTS[pick(o, 7, SHUTTER_CUTS.length)], 1.25 * K, 1.3 * K)
    const [ta, tb] = edgeSpan(pts, true)
    const top = PLATE_Y + Math.max(...pts.filter((_, i) => i % 2 === 1))
    const hang = railY - 0.41 - top + 0.05
    const hx = tb - ta > 0.5 ? [(ta + tb) / 2 - (tb - ta) * 0.32, (ta + tb) / 2 + (tb - ta) * 0.32] : [(ta + tb) / 2]
    this.frame([box(1.0 * K, 0.3, 0.62, 0, railY - 0.26, 0, GR_L), ...hx.map(x => box(0.08, hang, 0.08, x, top - 0.05 + hang / 2, 0, GR_D))], this.carriage)
    this.lights([box(0.7 * K, 0.04, 0.64, 0, railY - 0.18, 0, this.lit)], this.carriage)
    this.group.add(this.carriage)
    this.moving = this.solid(0, railY - 0.26, 0.5 * K, 0.15, 0.31)
    this.unit = this.glass(o.unitIds[0], 'plate', pts, this.carriage, this.cut(1))
    this.place(this.unit, 0, PLATE_Y, 0, true)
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
    zb(x, PLATE_Y, -this.s, 0, this.unit.w / 2, this.unit.h / 2, GLASS_T / 2, this.unit.box)
  }
  boxAt(u: GlassUnit, t: number, out: Box): Box { return zb(shutterX(this.o, t), PLATE_Y, -this.s, 0, u.w / 2, u.h / 2, GLASS_T / 2, out) }
  x(): number { return this.cx }
}

// ---------------------------------------------------------------------------------------------------- V
/** the bar's outlines, each with upright ends that sit whole inside the shoes: a plain bar, cut corners, a ridge over
 *  it, a keel under it, a lens pointed both ways (all convex) */
function sweepPts(variant: number, hx: number, hy: number): number[] {
  switch (variant) {
    case 1: return shapePts('oct', hx, hy)
    case 2: return shapePts('house', hx, hy)
    case 3: return shapePts('gem', hx, hy)
    case 4: { const e = 0.4 * hy; return [-hx, -e, 0, -hy, hx, -e, hx, e, 0, hy, -hx, e] }
    default: return shapePts('rect', hx, hy)
  }
}
/** thin strips just outside an outline's top (up) or bottom edges, between x = -xc and xc */
function edgeStrips(pts: number[], xc: number, up: boolean, c: string): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = []
  const n = pts.length / 2
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    const ax = pts[i * 2], ay = pts[i * 2 + 1], dx = pts[j * 2] - ax, dy = pts[j * 2 + 1] - ay
    const l = Math.hypot(dx, dy), nx = dy / l, ny = -dx / l // outward (counter-clockwise outline)
    if (up ? ny < 0.5 : ny > -0.5) continue
    const tA = (-xc - ax) / dx, tB = (xc - ax) / dx
    const t0 = Math.max(0, Math.min(tA, tB)), t1 = Math.min(1, Math.max(tA, tB))
    if (t1 - t0 < 1e-3) continue
    const tm = (t0 + t1) / 2
    out.push(box(l * (t1 - t0), 0.035, GLASS_T + 0.03, ax + dx * tm + nx * 0.0175, ay + dy * tm + ny * 0.0175, 0, c, Math.atan2(dy, dx)))
  }
  return out
}
/** V: a wide glass bar riding two synced guide shoes up and down posts on the walls' frames; a lit lead strip on its
 *  leading edge */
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
    // the posts, flush with the walls' frames from the floor to the top band, each with its inner rail
    const gx = TUNNEL_HALF_W - 0.11, pb = FLOOR_Y, pt = WALL_TOP_Y, ph = pt - pb, pm = (pt + pb) / 2
    this.frame([-1, 1].flatMap(sd => [box(0.22, ph, 0.36, sd * gx, pm, 0, GR), box(0.1, ph - 0.4, 0.12, sd * (gx - 0.13), pm, 0, GR_D)]))
    for (const sd of [-1, 1]) this.solid(sd * gx, pm, 0.11, ph / 2, 0.18)
    this.lights([-1, 1].map(sd => box(0.03, ph - 0.6, 0.02, sd * gx, pm, 0.19, this.lit, 0, 0.55)))
    // the shoes (taller than the bar's ends) and the bar, its ends 25 cm deep in them
    const bh = 0.42 * K, sh = bh + 0.06, sx = gx - 0.3, inner = sx - 0.21
    this.frame([-1, 1].map(sd => box(0.42, sh * 2, 0.46, sd * sx, 0, 0, GR_L)), this.rider)
    this.shoes = [-1, 1].map(sd => this.solid(sd * sx, EYE, 0.21, sh, 0.23))
    this.group.add(this.rider)
    const pts = sweepPts(pick(o, 8, 5), inner + 0.25, bh)
    this.unit = this.glass(o.unitIds[0], 'wedge', pts, this.rider)
    this.place(this.unit, 0, 0, 0, true)
    const leadMat = new THREE.MeshBasicMaterial({ color: this.lit, fog: true })
    this.leadTop = new THREE.Mesh(merge(edgeStrips(pts, inner, true, this.lit)), leadMat)
    this.leadBottom = new THREE.Mesh(merge(edgeStrips(pts, inner, false, this.lit)), leadMat)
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
const MASS_CUTS: ShapeKind[] = ['triDown', 'diamond', 'gem', 'hex', 'triDownS']
/** P: a gem-cut mass on a rod from a pivot under the roof, a real swing (non-linear, tabulated) */
export class Pendulum extends Machine {
  readonly unit: GlassUnit
  private arm = new THREE.Group()
  private rod: Box
  private rodLen: number
  private th = 0
  private o: PlacedObstacle
  constructor(o: PlacedObstacle, mats: Materials) {
    super(o.id, 'pendulum', o.code, o.s, o, mats)
    this.o = o
    // the pivot: a bracket on the roof, a hanger down to the axle block (the swing keeps its human height in the big
    // tunnel)
    const hang = ROOF_Y - 0.26 - PEND.pivotY
    this.frame([box(1.2 * K, 0.26, 0.7, 0, ROOF_Y - 0.13, 0, GR), box(0.36 * K, 0.5, 0.36 * K, 0, PEND.pivotY + 0.05, 0, GR_L), box(0.2, hang, 0.2, 0, PEND.pivotY + hang / 2, 0, GR_D)])
    if (hang > 0.3) this.solid(0, PEND.pivotY + 0.3 + (hang - 0.3) / 2, 0.1, (hang - 0.3) / 2, 0.1)
    this.lights([box(0.9 * K, 0.05, 0.02, 0, ROOF_Y - 0.13, 0.36, this.lit)])
    this.arm.position.y = PEND.pivotY
    this.group.add(this.arm)
    // the mass hangs by its top (the rod's end cap grips it there), so a bigger mass has a shorter rod: the swing
    // keeps its length
    const hy = 0.95 * K, rodLen = PEND.L - hy
    this.rodLen = rodLen
    this.frame([box(0.07 * K, rodLen, 0.07 * K, 0, -rodLen / 2, 0, GR_D), box(0.5 * K, 0.14, 0.24, 0, -rodLen, 0, GR_L)], this.arm)
    this.rod = this.solid(0, PEND.pivotY - rodLen / 2, 0.05 * K, rodLen / 2, 0.05 * K)
    const pts = shapePts(MASS_CUTS[pick(o, 9, MASS_CUTS.length)], 1.0 * K, hy)
    this.unit = this.glass(o.unitIds[0], 'mass', pts, this.arm, 3 + pick(o, 10, 18))
    this.unit.sheet.position.set(0, -PEND.L, 0)
    this.update(0)
    copyBox(this.unit.prev, this.unit.box)
  }
  update(t: number): void {
    const th = pendulumTheta(this.o, t)
    this.th = th
    this.arm.rotation.z = th
    const sx = Math.sin(th), cy = Math.cos(th)
    const rodLen = this.rodLen
    zb(sx * rodLen / 2, PEND.pivotY - cy * rodLen / 2, -this.s, th, 0.05 * K, rodLen / 2, 0.05 * K, this.rod)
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
const CORE_CUTS: ShapeKind[] = ['triE', 'triDown', 'diamond', 'hex', 'oct']
/** D: a latched carriage between two guides. It warns (the latch light blinks), falls 1.2 m in 0.495 s, brakes on
 *  the bright catches and holds in the lane; later the recovery motor lifts a missed weight back up */
export class Drop extends Machine {
  readonly unit: GlassUnit
  private car = new THREE.Group()
  /** the carriage's solids (fins and crossbar) and their heights over its centre */
  private riders: { b: Box; dy: number }[]
  private warn: THREE.MeshBasicMaterial
  private y = DROP_UP_Y
  private o: PlacedObstacle
  constructor(o: PlacedObstacle, mats: Materials) {
    super(o.id, 'drop', o.code, o.s, o, mats)
    this.o = o
    // the carriage: a gem-cut core held at its widest points 6 cm deep in two fins, under a crossbar between the fins;
    // the fins ride 2 cm into the guides
    const pts = shapePts(CORE_CUTS[pick(o, 13, CORE_CUTS.length)], 0.8 * K, 0.7 * K)
    const xs = pts.filter((_, i) => i % 2 === 0), ys = pts.filter((_, i) => i % 2 === 1)
    const wx = Math.max(...xs), top = Math.max(...ys), bot = Math.min(...ys)
    const fin = wx - 0.06 + 0.21, gx = fin + 0.29
    const fh = top - bot + 0.14, fy = (top + 0.09 + bot - 0.05) / 2
    // the guides from floor to roof, the beam over them, the catches the fins land on in the lane, and the motor bar
    // whose latch holds the crossbar at the top
    const catchY = DROP.laneY + bot - 0.05 - 0.08, ci = fin - 0.15, co = gx + 0.12, cw = co - ci, ccx = (ci + co) / 2
    const latchY = DROP_UP_Y + top + 0.12, motorY = latchY + 0.14
    this.frame([-1, 1].flatMap(sd => [box(0.2, SHELL_H, 0.3, sd * gx, MID_Y, 0, GR), box(cw, 0.16, 0.42, sd * ccx, catchY, 0, GR_L)])
      .concat([box(2 * gx + 0.2, 0.3, 0.4, 0, ROOF_Y - 0.15, 0, GR), box(2 * gx + 0.2, 0.22, 0.3, 0, motorY, 0, GR_L)]))
    for (const sd of [-1, 1]) { this.solid(sd * gx, MID_Y, 0.1, SHELL_H / 2, 0.15); this.solid(sd * ccx, catchY, cw / 2, 0.08, 0.21) }
    this.solid(0, motorY, gx + 0.1, 0.11, 0.15)
    const pathLo = catchY + 0.08, pathHi = motorY - 0.11
    this.lights([-1, 1].map(sd => box(cw - 0.06, 0.05, 0.02, sd * ccx, catchY, 0.22, '#F1FAFF'))
      .concat([-1, 1].map(sd => box(0.03, pathHi - pathLo, 0.02, sd * gx, (pathLo + pathHi) / 2, 0.16, this.lit, 0, 0.5))))
    this.warn = new THREE.MeshBasicMaterial({ color: this.lit, fog: true })
    const latch = new THREE.Mesh(new THREE.BoxGeometry(0.5 * K, 0.06, 0.32), this.warn)
    latch.position.set(0, latchY, 0)
    this.group.add(latch)
    this.frame([...[-1, 1].map(sd => box(0.42, fh, 0.24, sd * fin, fy, 0, GR_L)), box(2 * fin, 0.12, 0.24, 0, top + 0.03, 0, GR_L)], this.car)
    this.riders = [-1, 1].map(sd => ({ b: this.solid(sd * fin, DROP_UP_Y + fy, 0.21, fh / 2, 0.12), dy: fy }))
    this.riders.push({ b: this.solid(0, DROP_UP_Y + top + 0.03, fin, 0.06, 0.12), dy: top + 0.03 })
    this.group.add(this.car)
    this.unit = this.glass(o.unitIds[0], 'core', pts, this.car, this.cut(0))
    this.place(this.unit, 0, 0, 0, true)
    this.update(-99)
    copyBox(this.unit.prev, this.unit.box)
  }
  update(t: number): void {
    const y = dropY(this.o, t)
    this.y = y
    this.car.position.y = y
    for (const r of this.riders) r.b.cy = y + r.dy
    const w = dropWarn(this.o, t)
    this.warn.color.set(w > 0 ? (w > 0.5 ? '#F1FAFF' : '#2A5A80') : this.lit)
    copyBox(this.unit.prev, this.unit.box)
    // the core's box sits on its own centre
    zb(0, y, -this.s, 0, this.unit.w / 2, this.unit.h / 2, GLASS_T / 2, this.unit.box)
  }
  boxAt(u: GlassUnit, t: number, out: Box): Box { return zb(0, dropY(this.o, t), -this.s, 0, u.w / 2, u.h / 2, GLASS_T / 2, out) }
  get height(): number { return this.y }
}

// ---------------------------------------------------------------------------------------------------- H
/** the vane's outlines (along +x from the hub, its centre r0 + hx out): 0 a tapered blade, 1 a wedge wide at the
 *  hub, 2 a kite, 3 a paddle. All convex */
function vanePts(variant: number, hx: number, hy: number): number[] {
  switch (variant) {
    case 1: return [-hx, -hy, hx, 0, -hx, hy]
    case 2: return [-hx, 0, 0.2 * hx, -hy, hx, 0, 0.2 * hx, hy]
    case 3: return [-hx, -hy * 0.4, 0.35 * hx, -hy, hx, -hy * 0.45, hx, hy * 0.45, 0.35 * hx, hy, -hx, hy * 0.4]
    default: return [-hx, -hy * 0.55, hx * 0.75, -hy, hx, 0, hx * 0.75, hy, -hx, hy * 0.55]
  }
}
/** a hexagonal block facing the lane (radius r to its corners, d deep) */
const hexBlock = (r: number, d: number, x: number, y: number, z: number, c: string): THREE.BufferGeometry =>
  paint(new THREE.CylinderGeometry(r, r, d, 6).rotateX(Math.PI / 2).toNonIndexed(), c).translate(x, y, z)
/** H: a windmill on one wall: a column on the wall's frame, an arm out to the axle at eye height, a rotor carrying two
 *  opposed vanes (their roots set in the rotor; one turn every 4.4 s, reaching near the floor and the roof), each
 *  breakable on its own; a cap over the rotor never scores */
export class Hub extends Machine {
  readonly vanes: GlassUnit[]
  private rotor = new THREE.Group()
  private hx: number
  private ang = 0
  onSwish: ((k: number) => void) | null = null
  private lastA: number[] = [0, 0]
  private lane: number
  private o: PlacedObstacle
  constructor(o: PlacedObstacle, mats: Materials) {
    super(o.id, 'hub', o.code, o.s, o, mats)
    this.o = o
    const side = o.side ?? -1
    this.hx = side * HUB.x
    this.lane = Math.atan2(EYE - HUB.y, -this.hx)
    // behind the rotor (the vanes sweep in front of them): the column, flush with the wall's frame from the floor to
    // the top band, and the arm from it to the axle; the axle runs through the rotor into the cap in front
    const W = TUNNEL_HALF_W, bz = -0.42, colW = 0.4, pb = FLOOR_Y, pt = WALL_TOP_Y
    const armL = W - colW + 0.05 - HUB.x, armX = side * (HUB.x + armL / 2), colIn = side * (W - colW - 0.015)
    this.frame([box(colW, pt - pb, 0.3, side * (W - colW / 2), (pt + pb) / 2, bz, GR_D), box(armL, 0.36, 0.36, armX, HUB.y, bz, GR),
      box(0.24, 0.24, 0.8, this.hx, HUB.y, -0.1, GR_D), hexBlock(0.5, 0.24, this.hx, HUB.y, 0.3, GR_L)])
    this.solid(side * (W - colW / 2), (pt + pb) / 2, colW / 2, (pt - pb) / 2, 0.15, bz)
    this.solid(armX, HUB.y, armL / 2, 0.18, 0.18, bz)
    this.solid(this.hx, HUB.y, 0.5, 0.5, 0.12, 0.3)
    this.lights([box(0.6, 0.04, 0.02, this.hx, HUB.y, 0.43, this.lit),
      box(0.03, pt - 0.3 - (HUB.y + 0.25), 0.2, colIn, (pt - 0.3 + HUB.y + 0.25) / 2, bz, this.lit, 0, 0.6),
      box(0.03, HUB.y - 0.25 - (pb + 0.3), 0.2, colIn, (HUB.y - 0.25 + pb + 0.3) / 2, bz, this.lit, 0, 0.6)])
    // the rotor: a hexagonal hub the vanes' roots sit in, turning with them
    this.rotor.position.set(this.hx, HUB.y, 0)
    this.group.add(this.rotor)
    this.frame([hexBlock(0.56, 0.3, 0, 0, 0, GR_L)], this.rotor)
    this.solid(this.hx, HUB.y, 0.56, 0.56, 0.15)
    const hx = HUB.len / 2, hy = 0.38 * K
    const blade = vanePts(pick(o, 14, 4), hx, hy)
    const cut = this.cut(2)
    this.vanes = o.unitIds.map(id => {
      const holder = new THREE.Group()
      this.rotor.add(holder)
      const u = this.glass(id, 'vane', blade, holder, cut)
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
      // a whoosh as each intact vane sweeps through the lane
      const wrap = (v: number) => Math.atan2(Math.sin(v - this.lane), Math.cos(v - this.lane))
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
/** the practice pane (S03: one broad rim-lit pane on a dark support standing on the floor) and the warm-up targets
 *  (suspended from the roof on two cables) */
export class Target extends Machine {
  readonly unit: GlassUnit
  constructor(id: string, s: number, mats: Materials, kind: 'practice' | 'warm', x = 0, shape: ShapeKind = 'tri') {
    super(id, 'target', kind === 'practice' ? 'T' : 'W', s, null, mats)
    this.seam(ribNear(s))
    if (kind === 'practice') {
      const pts = shapePts(shape, 2.2, 1.5)
      this.unit = this.glass(id, 'target', pts, this.group)
      this.place(this.unit, x, 1.95, 0, true)
      // the support: a cradle under the pane (its bottom edge 3 cm deep in the cradle's plate) on a column down to its
      // foot on the floor
      this.frame([box(3.6, 0.3, 0.7, x, 0.15, 0, GR), box(3.0, 0.18, 0.5, x, 0.39, 0, GR_D), box(0.24, 0.9, 0.5, x - 1.7, 0.6, 0, GR), box(0.24, 0.9, 0.5, x + 1.7, 0.6, 0, GR),
        box(0.5, -FLOOR_Y, 0.5, x, FLOOR_Y / 2, 0, GR_D), box(1.6, 0.2, 1.0, x, FLOOR_Y + 0.1, 0, GR)])
      this.solid(x, 0.2, 1.8, 0.22, 0.35)
      this.solid(x, FLOOR_Y / 2, 0.25, -FLOOR_Y / 2, 0.25)
      this.lights([box(3.2, 0.04, 0.72, x, 0.28, 0, '#65E8FF')])
      this.unit.material.uniforms.uAlpha.value = 0.78
    } else {
      // as big as the runs' obstacles (OBST_K): the warm-up is the course in small, not a row of tokens
      const hx = 0.95 * K, hy = 0.82 * K
      const pts = shapePts(shape, hx, hy)
      this.unit = this.glass(id, 'target', pts, this.group, 0)
      const y = 2.05
      this.place(this.unit, x, y, 0, true)
      // a bar on the glass's top, hung on two cables from a plate on the roof
      const top = y + hy
      this.frame([-0.55 * K, 0.55 * K].map(dx => box(0.04, ROOF_Y - top, 0.04, x + dx, (ROOF_Y + top) / 2, 0, GR_D)).concat([box(1.4 * K, 0.14, 0.26, x, top + 0.07, 0, GR_L), box(1.6 * K, 0.1, 0.36, x, ROOF_Y - 0.05, 0, GR)]))
      this.lights([box(1.2 * K, 0.04, 0.28, x, top + 0.155, 0, '#998BFF')])
    }
  }
  update(): void { /* fixed */ }
}

/** the obstacle a placed entry needs */
export function buildObstacle(o: PlacedObstacle, mats: Materials, pairIndex = 0): Obstacle {
  switch (o.kind) {
    // a centre pane comes in ten cuts (each holds the lane's centre, where the aim rests), dealt by its look
    case 'pane': return new Pane(o, mats, PANE_CUTS[pick(o, 2, PANE_CUTS.length)])
    case 'shutter': return new Shutter(o, mats, pairIndex)
    case 'sweeper': return new Sweeper(o, mats)
    case 'pendulum': return new Pendulum(o, mats)
    case 'drop': return new Drop(o, mats)
    case 'hub': return new Hub(o, mats)
  }
}
