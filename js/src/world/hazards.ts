// The run hazards added to the kit's three obstacle kinds (all original designs, built here from primitives):
//  - door: a brick puzzle in a slim frame. Its leaves are walls of bricks; each glass lock opens its own leaves
//    (0.45 s), and the way through is clear only when every lock is broken. Reach it with a lock still whole and you
//    crash through: that lock shatters, the whole door bursts open and the crash costs balls like any other glass.
//    Six puzzles, one per door: 1 lock (halves slide apart), 2 locks (top rises, bottom sinks), 4 locks (each corner
//    parts on its own), 2 locks (hinged leaves swing away), 2 locks (low slats drop, high slats lift), 2 locks (each
//    half falls away flat like a drawbridge).
//  Sweepers and pendulums wear one of three machine builds (mech.ts: racks, pistons, gears turned by the motion,
//  warning bands); the dressing is visual only, never solid.
//  - sweeper: a long glass bar riding up and down two side posts, y = 1.62 + 1.05 sin(2 pi (t - tc) / P): it passes
//    eye height exactly as the camera crosses its plane.
//  - pendulum: a glass blade hung on two rods from a beam high over the deck, swinging across the lane,
//    angle = 0.55 sin(2 pi (t - tc) / P): it hangs straight down the middle at the crossing.
// Each breakable part is one GlassUnit; frames, posts and closed leaves are solids that balls bounce off.
import { gear, bolts, band, rack, piston, pistonTo, mechMats, lookOf } from './mech.ts'
import * as THREE from 'three'
import { axisBox, zBox, type Box } from '../game/collide.ts'
import type { PlacedExtra } from '../core/route.ts'
import { smooth } from '../core/route.ts'
import type { Materials } from './materials.ts'
import { edgeSpan, edgeVectors, prismGeometry, shapePts, type ShapeKind } from './shapes.ts'
import type { GlassUnit, Obstacle } from './obstacles.ts'

function strip(mats: Materials, w: number, h: number, d: number, x: number, y: number, z: number): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mats.byName('Accent'))
  m.position.set(x, y, z)
  return m
}

/** six brick door puzzles, one per door on the course (in course order: R1 0, R3 1, R4 3, R5 4, R6 5, R7 2). Each
 *  has its own wall, its own rule and its own way of coming apart, and nothing on screen explains it: the rule shows.
 *   0 running-bond brick, halves slide apart. 'ride': the one gem rides up and down a lit slot in the seam.
 *   1 rough stone, top rises, bottom sinks. 'order': one gem is lit; the other waits behind a closed shutter that
 *     opens when the first breaks.
 *   2 hexagonal prism tiles, four corners part. 'chase': the light hops round the four gems; only the lit one is open.
 *   3 two-size brick, hinged leaves swing. 'tough': each gem takes two hits; the first cracks it.
 *   4 square tiles, slats drop and lift. 'covers': a metal cover slides to and fro across each gem.
 *   5 timber planks, drawbridge halves. 'pair': break both gems within 1.5 s; a lone broken gem grows back.
 *  A closed shutter or cover is solid: a ball knocks off it. Each lock opens its own leaves; the wall comes apart
 *  piece by piece (bricks zip out, stones lift and sink in a wave, tiles flip away, bricks turn like blinds, tiles
 *  shuffle out in steps, planks topple like dominoes) before the leaves themselves clear the doorway. */
type DoorStyle = 0 | 1 | 2 | 3 | 4 | 5
type DoorRule = 'ride' | 'order' | 'chase' | 'tough' | 'covers' | 'pair'
export type DoorEvent = 'solved' | 'crack' | 'regrow'
interface LeafDef { w: number; h: number; x: number; y: number; pivotX?: number; pivotY?: number; open: (g: THREE.Group, k: number) => void }
interface LockDef { x: number; y: number; w: number; h: number; rot: number; leaves: number[] }
const D = 1.72 // half the door height: the seam at eye level
const STYLES: { leaves: LeafDef[]; locks: LockDef[]; tint: string; rule: DoorRule }[] = [
  { // 0: one lock on the seam; the halves slide apart
    rule: 'ride',
    tint: '#A8F7FF',
    leaves: [-1, 1].map(sx => ({ w: 3.5, h: 3.44, x: sx * 1.75, y: D, open: (g: THREE.Group, k: number) => { g.position.x = sx * k * 3.75 } })),
    locks: [{ x: 0, y: D, w: 0.66, h: 0.66, rot: Math.PI / 4, leaves: [0, 1] }],
  },
  { // 1: two locks; the top half rises over the lintel, the bottom half sinks below the deck
    rule: 'order',
    tint: '#C9B8FF',
    leaves: [1, -1].map(sy => ({ w: 7.0, h: D, x: 0, y: D + sy * D / 2, open: (g: THREE.Group, k: number) => { g.position.y = sy * k * (sy > 0 ? 3.4 : 2.2) } })),
    locks: [{ x: -1.9, y: 2.6, w: 1.0, h: 0.34, rot: 0, leaves: [0] }, { x: 1.9, y: 0.86, w: 1.0, h: 0.34, rot: 0, leaves: [1] }],
  },
  { // 2: four locks, one per corner; each corner parts diagonally on its own
    rule: 'chase',
    tint: '#9DFFD6',
    leaves: [[-1, 1], [1, 1], [-1, -1], [1, -1]].map(([sx, sy]) => ({ w: 3.5, h: D, x: sx * 1.75, y: D + sy * D / 2, open: (g: THREE.Group, k: number) => { g.position.set(sx * k * 3.2, sy * k * 2.4, 0) } })),
    locks: [[-1, 1], [1, 1], [-1, -1], [1, -1]].map(([sx, sy], i) => ({ x: sx * 1.75, y: D + sy * D / 2, w: 0.5, h: 0.5, rot: 0, leaves: [i] })),
  },
  { // 3: two locks, one per leaf; each leaf swings away on its hinge at the post
    rule: 'tough',
    tint: '#FFD9A0',
    leaves: [-1, 1].map(sx => ({ w: 3.5, h: 3.44, x: -sx * 1.75, y: D, pivotX: sx * 3.5, open: (g: THREE.Group, k: number) => { g.rotation.y = -sx * k * 1.75 } })),
    locks: [-1, 1].map((sx, i) => ({ x: sx * 1.75, y: 2.3, w: 0.34, h: 0.9, rot: 0, leaves: [i] })),
  },
  { // 4: two locks; the low slats drop away, the high slats lift away
    rule: 'covers',
    tint: '#FFB4C8',
    leaves: [0, 1, 2, 3].map(i => ({ w: 7.0, h: 0.86, x: 0, y: 0.43 + i * 0.86, open: (g: THREE.Group, k: number) => { const kk = Math.max(0, Math.min(1, k * 1.5 - (i % 2) * 0.3)); g.position.y = (i < 2 ? -1 : 1) * smooth(kk) * (i < 2 ? 2.4 : 3.6) } })),
    locks: [{ x: -2.3, y: 1.29, w: 0.62, h: 0.62, rot: Math.PI / 4, leaves: [0, 1] }, { x: 2.3, y: 2.15, w: 0.62, h: 0.62, rot: Math.PI / 4, leaves: [2, 3] }],
  },
  { // 5: two locks; each half is a drawbridge hinged at the deck that falls away flat
    rule: 'pair',
    tint: '#B8E6FF',
    leaves: [-1, 1].map(sx => ({ w: 3.5, h: 3.44, x: sx * 1.75, y: D, pivotY: 0, open: (g: THREE.Group, k: number) => { g.rotation.x = -k * 1.52 } })),
    locks: [-1, 1].map((sx, i) => ({ x: sx * 1.75, y: 2.75, w: 0.56, h: 0.56, rot: 0, leaves: [i] })),
  },
]

/** one piece of a door wall, in the wall's own metres (centre, size, tone); fixed pieces (the backing plate, beams)
 *  only move with their leaf */
interface Piece { x: number; y: number; z: number; sx: number; sy: number; sz: number; tone: number; hex: boolean; fixed: boolean; row: number }

/** the wall of each door, its own layout per door, in the course's pale block architecture: 0 large offset blocks,
 *  1 blocks of random size, 2 a honeycomb of hexagonal prism tiles, 3 long and short blocks, 4 square tiles in a grid,
 *  5 upright slats with cross-beams. Pieces have gaps, a little relief and a gentle tone each, over a backing plate. */
function wallPieces(w: number, h: number, seed: number, bond: DoorStyle): Piece[] {
  let r = seed * 9301 + 49297
  const rnd = () => { r = (r * 9301 + 49297) % 233280; return r / 233280 }
  const gap = 0.03, out: Piece[] = []
  let row = 0
  /** a block from x0..x1, y0..y1 (wall coordinates, centred), standing proud of the backing by depth */
  const block = (x0: number, x1: number, y0: number, y1: number, depth: number, tone: number, z = 0, fixed = false) => {
    x0 = Math.max(x0, -w / 2); x1 = Math.min(x1, w / 2)
    if (x1 - x0 < 0.08) return
    // clean architecture: only a gentle tone change from block to block
    out.push({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: depth / 2 - 0.07 + z, sx: x1 - x0 - gap, sy: y1 - y0 - gap, sz: depth, tone: 0.86 + (tone - 0.75) * 0.35, hex: false, fixed, row })
  }
  out.push({ x: 0, y: 0, z: -0.045, sx: w, sy: h, sz: 0.05, tone: 0.5, hex: false, fixed: true, row: -1 })
  if (bond === 0) {
    const rows = Math.max(1, Math.round(h / 0.62)), bh = h / rows
    const cols = Math.max(1, Math.round(w / 1.1)), bw = w / cols
    for (let j = 0; j < rows; j++) { row = j; for (let i = -1; i < cols; i++) {
      const x0 = -w / 2 + i * bw + (j % 2 ? bw / 2 : 0)
      block(x0, x0 + bw, -h / 2 + j * bh, -h / 2 + (j + 1) * bh, 0.14 + rnd() * 0.04, 0.78 + rnd() * 0.3)
    } }
  } else if (bond === 1) {
    // rough stone: courses of random height, blocks of random length, more relief
    const hs: number[] = []
    let sum = 0
    while (sum < h - 0.3) { const v = 0.5 + rnd() * 0.3; hs.push(v); sum += v }
    let y = -h / 2
    hs.forEach((v, j) => {
      row = j
      const bh = v * h / sum
      let x = -w / 2 - rnd() * 0.5
      while (x < w / 2) { const bw = 0.8 + rnd() * 0.7; block(x, x + bw, y, y + bh, 0.12 + rnd() * 0.1, 0.7 + rnd() * 0.42); x += bw }
      y += bh
    })
  } else if (bond === 2) {
    // honeycomb: pointy-top hexagonal prisms, only whole ones, centred on the leaf
    const R = 0.42, dx = Math.sqrt(3) * R, dy = 1.5 * R
    const cols = Math.max(1, Math.floor(w / dx)), rows = Math.max(1, Math.floor((h - 2 * R) / dy) + 1)
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const cx = -cols * dx / 2 + dx / 2 + i * dx + (j % 2 ? dx / 2 : 0), cy = -(rows - 1) * dy / 2 + j * dy
      if (Math.abs(cx) + dx / 2 > w / 2 + 0.001 || Math.abs(cy) + R > h / 2 + 0.001) continue
      const depth = 0.13 + rnd() * 0.06
      out.push({ x: cx, y: cy, z: depth / 2 - 0.07, sx: R - 0.025, sy: R - 0.025, sz: depth, tone: 0.86 + rnd() * 0.12, hex: true, fixed: false, row: j })
    }
  } else if (bond === 3) {
    // two-size brick: long and short bricks alternate along each row, the short ones darker; rows offset
    const rows = Math.max(1, Math.round(h / 0.52)), bh = h / rows
    for (let j = 0; j < rows; j++) {
      row = j
      let x = -w / 2 - (j % 2 ? 0.75 : 0), k = 0
      while (x < w / 2) {
        const len = k % 2 ? 0.5 : 1.0
        block(x, x + len, -h / 2 + j * bh, -h / 2 + (j + 1) * bh, 0.14 + rnd() * 0.03, k % 2 ? 0.6 + rnd() * 0.12 : 0.86 + rnd() * 0.2)
        x += len; k++
      }
    }
  } else if (bond === 4) {
    // square tiles in a straight grid
    const rows = Math.max(1, Math.round(h / 0.62)), bh = h / rows
    const cols = Math.max(1, Math.round(w / 0.62)), bw = w / cols
    for (let j = 0; j < rows; j++) { row = j; for (let i = 0; i < cols; i++) {
      block(-w / 2 + i * bw, -w / 2 + (i + 1) * bw, -h / 2 + j * bh, -h / 2 + (j + 1) * bh, 0.12 + rnd() * 0.04, (i + j) % 2 ? 0.72 + rnd() * 0.1 : 0.92 + rnd() * 0.12)
    } }
  } else {
    // timber: upright planks, two cross-beams low on the leaf (clear of the locks)
    const cols = Math.max(1, Math.round(w / 0.55)), bw = w / cols
    for (let i = 0; i < cols; i++) block(-w / 2 + i * bw, -w / 2 + (i + 1) * bw, -h / 2 + 0.02, h / 2 - 0.02 - rnd() * 0.05, 0.1, 0.72 + rnd() * 0.32)
    for (const fy of [-0.3, 0.07]) block(-w / 2 + 0.12, w / 2 - 0.12, fy * h - 0.1, fy * h + 0.1, 0.07, 0.55, 0.1, true)
  }
  return out
}

let UNIT_GEO: THREE.BufferGeometry[] | null = null
/** a unit box and a unit hexagonal prism (radius 1, depth 1, facing the player), shared by every door */
function unitGeos(): THREE.BufferGeometry[] {
  UNIT_GEO ??= [new THREE.BoxGeometry(1, 1, 1), new THREE.CylinderGeometry(1, 1, 1, 6).rotateX(Math.PI / 2)]
  return UNIT_GEO
}
const stepEase = (t: number) => { const n = 3, v = t * n, f = Math.floor(v); return Math.min(1, (f + smooth(v - f)) / n) }
const clamp01 = (v: number) => Math.max(0, Math.min(1, v))
const _pos = new THREE.Vector3(), _scl = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _mx = new THREE.Matrix4(), _col = new THREE.Color()

interface WallPart { mesh: THREE.InstancedMesh; pieces: Piece[]; delay: number[]; spin: number[] }
interface LeafState { node: THREE.Group; def: LeafDef; open: number; opening: boolean; rate: number; box: Box; cy: number; walls: WallPart[]; drawnK: number; wx: number; lock: { x: number; y: number } }
interface LockState {
  def: LockDef; unit: GlassUnit; mesh: THREE.Mesh; mat: THREE.ShaderMaterial; sock: THREE.Mesh
  /** a shutter or sliding cover in front of the gem (solid while closed), and how closed it is (1 = shut) */
  cover: THREE.Mesh | null; coverBox: Box | null; coverK: number; coverY: number
  hits: number; brokenAt: number; grow: number
}
/** an upright triangle of circumradius g round the origin (counter-clockwise) */
const triPts = (g: number) => [-0.866 * g, -0.5 * g, 0.866 * g, -0.5 * g, 0, g]
const OPEN_SEC = 0.9, CRASH_SEC = 0.32, PAIR_SEC = 1.5, CHASE_SEC = 1.1

export class DoorObstacle implements Obstacle {
  readonly id: string
  readonly kind = 'door' as const
  readonly s: number
  readonly group = new THREE.Group()
  readonly units: GlassUnit[] = []
  readonly solids: Box[] = []
  private leaves: LeafState[] = []
  private locks: LockState[] = []
  private slot: THREE.Object3D[] = []
  private lastT = NaN
  private solved = false
  readonly style: DoorStyle
  readonly rule: DoorRule
  readonly material: THREE.ShaderMaterial
  private mats: Materials
  /** the game listens: the door was solved (every gem broken, not crashed), a tough gem cracked, a lone gem grew back */
  onEvent: ((e: DoorEvent) => void) | null = null

  constructor(readonly data: PlacedExtra, mats: Materials) {
    this.id = data.id
    this.s = data.s
    this.mats = mats
    this.style = ((data.style ?? 0) % 6) as DoorStyle
    this.group.position.z = -this.s
    const st = STYLES[this.style]
    this.rule = st.rule
    const frame = mats.byName('Pearl'), brick = mats.byName('Door' + this.style)
    // the frame: two posts and a lintel, a glowing line along their inner edges
    for (const sx of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.3, 3.9, 0.44), frame)
      post.position.set(sx * 3.8, 1.95, 0)
      this.group.add(post, strip(mats, 0.03, 3.6, 0.03, sx * 3.64, 1.8, 0.22))
      this.solids.push(axisBox(sx * 3.8, 1.95, -this.s, 0.15, 1.95, 0.22))
    }
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(7.9, 0.36, 0.44), frame)
    lintel.position.set(0, 3.74, 0)
    this.group.add(lintel, strip(mats, 7.3, 0.03, 0.03, 0, 3.55, 0.22))
    this.solids.push(axisBox(0, 3.74, -this.s, 3.95, 0.18, 0.22))
    // the leaves: walls of pieces, one instanced mesh per piece shape
    const [boxGeo, hexGeo] = unitGeos()
    st.leaves.forEach((def, i) => {
      const node = new THREE.Group()
      if (def.pivotX !== undefined) node.position.x = def.pivotX
      if (def.pivotY !== undefined) node.position.y = def.pivotY
      const wx = (def.pivotX ?? 0) + def.x
      const L = st.locks.find(l => l.leaves.includes(i)) ?? st.locks[0]
      const lock = { x: L.x - wx, y: L.y - def.y }
      const all = wallPieces(def.w, def.h, this.style * 17 + i * 5 + 3, this.style)
      const walls: WallPart[] = []
      for (const hex of [false, true]) {
        const pieces = all.filter(p => p.hex === hex)
        if (!pieces.length) continue
        const mesh = new THREE.InstancedMesh(hex ? hexGeo : boxGeo, brick, pieces.length)
        mesh.position.set(def.x, def.y - (def.pivotY ?? 0), 0)
        mesh.frustumCulled = false
        pieces.forEach((p, k) => mesh.setColorAt(k, _col.setRGB(p.tone, p.tone, p.tone)))
        const maxD = Math.max(0.01, ...pieces.map(p => Math.hypot(p.x - lock.x, p.y - lock.y)))
        const maxX = Math.max(0.01, ...pieces.map(p => Math.abs(p.x - lock.x)))
        const delay = pieces.map(p => {
          const dist = Math.hypot(p.x - lock.x, p.y - lock.y) / maxD
          switch (this.style) {
            case 0: return Math.min(0.45, 0.3 * Math.abs(p.y - lock.y) / (def.h / 2 + 0.01) + (p.row % 2) * 0.12)
            case 3: return 0.45 * Math.abs(p.x - lock.x) / maxX
            case 4: case 5: return 0.42 * Math.min(1, Math.abs(wx + p.x) / 3.5)
            default: return 0.45 * dist
          }
        })
        const spin = pieces.map((_, k) => Math.sin(k * 12.9898 + i * 78.233) * 0.5)
        node.add(mesh)
        walls.push({ mesh, pieces, delay, spin })
      }
      this.group.add(node)
      const box = axisBox(wx, def.y, -this.s, def.w / 2, def.h / 2, 0.08)
      this.solids.push(box)
      this.leaves.push({ node, def, open: 0, opening: false, rate: 1 / OPEN_SEC, box, cy: def.y, walls, drawnK: -1, wx, lock })
    })
    // the locks: prism gems set in a dark socket on their leaf; the socket lights when its gem breaks
    st.locks.forEach((L, i) => {
      const m = mats.glass(L.w / 2, L.h / 2, true)
      m.uniforms.uTint.value.set(st.tint)
      m.uniforms.uRim.value.set('#FFFFFF')
      m.uniforms.uPattern.value = 3 * (i + 2) // a triangle cut
      // a triangle gem (circumradius g), point up, in a triangle socket
      const g = Math.max(L.w, L.h) * 0.62
      const gemPts = triPts(g)
      m.uniforms.uEdge.value = edgeVectors(gemPts)
      const mesh = new THREE.Mesh(prismGeometry(gemPts, 0.1, 0.025), m)
      mesh.position.set(L.x, L.y, 0.16)
      mesh.renderOrder = 2
      this.group.add(mesh)
      const leaf = this.leaves[L.leaves[0]]
      const r = g + 0.14
      const sock = new THREE.Mesh(new THREE.RingGeometry(r, r + 0.1, 3, 1, Math.PI / 2), frame)
      sock.position.set(L.x - (leaf.def.pivotX ?? 0), L.y - (leaf.def.pivotY ?? 0), 0.12)
      leaf.node.add(sock)
      // the player's volume: the leaves this lock holds shut
      const ls = L.leaves.map(k => this.leaves[k])
      const x0 = Math.min(...ls.map(l => l.box.cx - l.box.hu)), x1 = Math.max(...ls.map(l => l.box.cx + l.box.hu))
      const y0 = Math.min(...ls.map(l => l.cy - l.box.hv)), y1 = Math.max(...ls.map(l => l.cy + l.box.hv))
      const half = L.rot ? (L.w / 2) * 1.05 + 0.04 : 0
      const unit: GlassUnit = {
        id: st.locks.length > 1 ? this.id + 'L' + (i + 1) : this.id, kind: 'lock', intact: true, visual: mesh, sheet: mesh, w: L.w, h: L.h, t: 0.1,
        box: zBox(L.x, L.y, -this.s + 0.16, L.rot, half || L.w / 2 + 0.04, half || L.h / 2 + 0.04, 0.06),
        body: axisBox((x0 + x1) / 2, (y0 + y1) / 2, -this.s, (x1 - x0) / 2, (y1 - y0) / 2, 0.09), owner: this, material: m,
      }
      this.units.push(unit)
      // a shutter (order, chase) or a sliding cover (covers): a dark octagon plate in front of the gem
      let cover: THREE.Mesh | null = null, coverBox: Box | null = null
      if (this.rule === 'order' || this.rule === 'chase' || this.rule === 'covers') {
        const cr = r + 0.06
        cover = new THREE.Mesh(prismGeometry(triPts(cr), 0.07, 0.02), mats.byName('Cobalt'))
        const rim = new THREE.Mesh(new THREE.RingGeometry(cr * 0.5, cr * 0.58, 3, 1, Math.PI / 2), mats.byName('Accent'))
        rim.position.z = 0.04
        cover.add(rim)
        cover.position.set(L.x, L.y, 0.27)
        this.group.add(cover)
        coverBox = axisBox(L.x, L.y - cr * 0.25, -this.s + 0.27, cr * 0.87, cr * 0.75, 0.045)
        this.solids.push(coverBox)
      }
      this.locks.push({ def: L, unit, mesh, mat: m, sock, cover, coverBox, coverK: 0, coverY: coverBox ? coverBox.cy : 0, hits: 0, brokenAt: -1, grow: 1 })
    })
    // ride: a lit slot down the seam that the gem rides in
    if (this.rule === 'ride') {
      const groove = new THREE.Mesh(new THREE.BoxGeometry(0.2, 2.1, 0.03), mats.rail)
      groove.position.set(0, D, 0.115)
      const line = strip(mats, 0.025, 2.0, 0.01, 0, D, 0.135)
      this.group.add(groove, line)
      this.slot.push(groove, line)
    }
    this.material = this.units[0].material
    this.update(0)
  }
  x(): number { return 0 }

  /** a ball met this gem: it holds while a shutter or cover is over it, and a tough gem holds once (it cracks) */
  absorb(u: GlassUnit): boolean {
    const L = this.locks.find(l => l.unit === u)
    if (!L) return false
    if (L.cover && L.coverK > 0.4 && this.rule !== 'covers') return true
    if (this.rule === 'tough' && L.hits === 0) {
      L.hits = 1
      L.mat.uniforms.uCrack.value = 1
      this.onEvent?.('crack')
      return true
    }
    return false
  }

  /** a gem broke: its leaves open (fast when the player crashed through, and then the whole door bursts open) */
  onBreak(u: GlassUnit, crash: boolean): void {
    const i = this.locks.findIndex(l => l.unit === u)
    if (i < 0) return
    const L = this.locks[i]
    L.sock.material = this.mats.byName('Accent')
    L.brokenAt = Number.isNaN(this.lastT) ? 0 : this.lastT
    const open = (k: number) => { const l = this.leaves[k]; l.opening = true; l.rate = crash ? 1 / CRASH_SEC : Math.max(l.rate, 1 / OPEN_SEC) }
    if (crash) {
      this.leaves.forEach((_, k) => open(k))
      for (const o of this.locks) {
        if (o.unit.intact) { o.unit.intact = false; o.unit.visual.visible = false }
        o.sock.material = this.mats.byName('Accent')
      }
      this.solved = true
      return
    }
    const allBroken = this.locks.every(o => !o.unit.intact)
    if (this.rule === 'pair') {
      // both halves fall only together
      if (allBroken) this.leaves.forEach((_, k) => open(k))
    } else L.def.leaves.forEach(open)
    if (allBroken && !this.solved) { this.solved = true; this.onEvent?.('solved') }
  }

  update(t: number): void {
    const dt = Number.isNaN(this.lastT) ? 0 : Math.max(0, Math.min(0.1, t - this.lastT))
    this.lastT = t
    // the rule
    const active = this.activeLocks(t)
    for (let i = 0; i < this.locks.length; i++) {
      const L = this.locks[i], u = L.unit
      // pair: a lone broken gem grows back
      if (this.rule === 'pair' && !u.intact && !this.solved && L.brokenAt >= 0 && t - L.brokenAt > PAIR_SEC) {
        u.intact = true
        u.visual.visible = true
        L.grow = 0
        L.brokenAt = -1
        L.sock.material = this.mats.rail
        this.onEvent?.('regrow')
      }
      if (L.grow < 1) { L.grow = Math.min(1, L.grow + dt / 0.3); L.mesh.scale.setScalar(Math.max(0.01, smooth(L.grow))) }
      if (this.rule === 'pair' && !u.intact && !this.solved) L.sock.material = Math.floor(t * 7) % 2 ? this.mats.byName('Spark') : this.mats.rail
      // ride: the gem rides its slot
      if (this.rule === 'ride' && u.intact) {
        const y = D + 0.78 * Math.sin((2 * Math.PI * t) / 2.6)
        L.mesh.position.y = y
        u.box.cy = y
        L.sock.position.y = y - (this.leaves[L.def.leaves[0]].def.pivotY ?? 0)
      }
      // shutters: closed over every gem but the active one; sliding covers: to and fro across the gem
      if (L.cover && L.coverBox) {
        if (this.rule === 'covers') {
          const x = L.def.x + 0.85 * Math.sin((2 * Math.PI * t) / 2.4 + i * Math.PI * 0.8)
          L.cover.position.x = x
          L.coverBox.cx = x
          L.coverK = Math.abs(x - L.def.x) < 0.7 ? 1 : 0
          const gone = !u.intact || this.solved
          L.cover.visible = !gone
          L.coverBox.cy = gone ? -100 : L.coverY
        } else {
          const want = u.intact && !this.solved && !active.includes(i) ? 1 : 0
          L.coverK += Math.sign(want - L.coverK) * Math.min(Math.abs(want - L.coverK), dt / 0.18)
          if (dt === 0) L.coverK = want
          const k = Math.max(0.001, smooth(L.coverK))
          L.cover.scale.set(k, k, 1)
          L.cover.visible = L.coverK > 0.01
          L.coverBox.cy = L.coverK > 0.4 ? L.coverY : -100
        }
      }
      // only a gem you can break glows, and a light sweeps it now and then (the eye finds it)
      const live = u.intact && (!L.cover || this.rule === 'covers' || L.coverK < 0.4)
      L.mat.uniforms.uGlow.value = live ? 0.55 + 0.45 * Math.sin(t * 5.5) : 0
      const ph = (t + i * 0.45) % 1.8
      L.mat.uniforms.uSweep.value = live && ph < 0.6 ? -1 + (ph / 0.6) * 2 : -99
    }
    for (const m of this.slot) m.visible = this.locks[0].unit.intact && !this.solved
    // the leaves, and the pieces of their walls
    for (const l of this.leaves) {
      if (l.opening && l.open < 1) l.open = Math.min(1, l.open + dt * l.rate)
      if (l.open !== l.drawnK) this.drawLeaf(l)
      // a leaf stops balls until it is half open
      l.box.cy = l.open < 0.5 ? l.cy : -100
    }
  }

  /** the gems that can break right now */
  private activeLocks(t: number): number[] {
    const live = this.locks.map((l, i) => (l.unit.intact ? i : -1)).filter(i => i >= 0)
    if (this.rule === 'order') return live.slice(0, 1)
    if (this.rule === 'chase') {
      const ring = [0, 1, 3, 2].filter(i => live.includes(i)) // clockwise round the corners
      return ring.length ? [ring[Math.floor(Math.max(0, t) / CHASE_SEC) % ring.length]] : []
    }
    return live
  }

  private drawLeaf(l: LeafState): void {
    const k = l.open
    l.drawnK = k
    l.def.open(l.node, smooth(clamp01((k - 0.35) / 0.65)))
    const fade = 1 - smooth(clamp01((k - 0.85) / 0.15))
    const sideX = Math.sign(l.wx) || 1, sideY = Math.sign(l.def.y - D) || 1
    for (const w of l.walls) {
      w.pieces.forEach((p, i) => {
        _pos.set(p.x, p.y, p.z); _e.set(0, 0, 0); _scl.set(p.sx, p.sy, p.sz)
        if (!p.fixed && k > 0) {
          const pk = smooth(clamp01((k - w.delay[i]) / 0.55))
          switch (this.style) {
            case 0: _pos.z -= 0.7 * smooth(clamp01(pk / 0.35)); _pos.x += sideX * smooth(clamp01((pk - 0.25) / 0.75)) * 4.2; break // rows drop back, then zip out sideways behind the posts
            case 1: _pos.y += sideY * pk * 3.8; _e.z = w.spin[i] * 1.6 * pk; break // a wave lifts and sinks the stones
            case 2: _e.y = pk * 1.57 * (p.row % 2 ? 1 : -1); _scl.x *= 1 - pk; _scl.y *= 1 - pk; break // tiles flip away
            case 3: _e.y = pk * 1.4 * (Math.sign(p.x - l.lock.x) || 1); _pos.z -= 0.2 * pk; break // bricks turn like blinds
            case 4: _pos.z -= 0.6 * smooth(clamp01(pk / 0.3)); _pos.x += (Math.sign(l.wx + p.x) || 1) * stepEase(clamp01((pk - 0.2) / 0.8)) * 4.0; break // tiles drop back, then shuffle out in steps
            case 5: { // planks topple away like dominoes, about their foot
              const a = -pk * 1.5
              _e.x = a
              _pos.y = p.y - p.sy / 2 + Math.cos(a) * p.sy / 2
              _pos.z = p.z + Math.sin(a) * p.sy / 2
              break
            }
          }
          _scl.multiplyScalar(Math.max(0.001, fade))
        }
        _mx.compose(_pos, _q.setFromEuler(_e), _scl)
        w.mesh.setMatrixAt(i, _mx)
      })
      w.mesh.instanceMatrix.needsUpdate = true
    }
  }

  reset(): void {
    this.lastT = NaN
    this.solved = false
    for (const l of this.leaves) { l.open = 0; l.opening = false; l.rate = 1 / OPEN_SEC; l.drawnK = -1 }
    for (const L of this.locks) {
      const u = L.unit
      u.intact = true; u.visual.visible = true; u.material.uniforms.uFade.value = 1
      L.mat.uniforms.uCrack.value = 0
      L.hits = 0; L.brokenAt = -1; L.grow = 1; L.coverK = 0
      L.mesh.scale.setScalar(1)
      L.mesh.position.y = L.def.y
      u.box.cy = L.def.y
      L.sock.material = this.mats.rail
      if (L.cover) L.cover.visible = true
    }
    this.update(0)
  }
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
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.46, 16).rotateX(Math.PI / 2), mechMats(mats).amber)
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
