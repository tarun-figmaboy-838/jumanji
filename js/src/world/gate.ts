// A question gate (7.1 x 3.4 m): a fixed bevelled frame around a puzzle door built from interlocking prism pieces.
// Each of the eight gates has its own piece layout and its own unlocking sequence (STYLES); none of them slides.
// The door stays shut until the right answer; then its pieces unlock in sequence and the camera may move only after
// verifyOpen() confirms every piece has left the travel corridor. The dark piece faces carry the question overlay.
// The three answer switches are real 3D sockets standing just in front of the door.
import * as THREE from 'three'
import type { Materials } from './materials.ts'
import type { View } from './view.ts'
import { axisBox, type Box } from '../game/collide.ts'
import { prismGeometry } from './shapes.ts'

export interface Disk { group: THREE.Group; face: THREE.Group; ring: THREE.Mesh; r: number; world: THREE.Vector3; press: number }

/** how each gate unlocks, in course order */
export const STYLES = ['iris', 'jigsaw', 'louvre', 'vault', 'cascade', 'fan', 'jaws', 'burst'] as const
export type GateStyle = typeof STYLES[number]
/** unlocking time (s) for each style, staggers included */
const OPEN_SEC: Record<GateStyle, number> = { iris: 0.9, jigsaw: 0.95, louvre: 1.05, vault: 1.1, cascade: 1.0, fan: 0.9, jaws: 0.85, burst: 0.9 }
/** the travel corridor every piece must leave (gate-local metres); flat plates low on the floor are allowed */
const CLEAR = new THREE.Box3(new THREE.Vector3(-1.1, 0.45, -0.6), new THREE.Vector3(1.1, 2.7, 0.6))
const DISK_Z = 0.34
const W = 3.55, H = 3.4, CY = 1.7, DEPTH = 0.32

interface Piece { node: THREE.Group; c: THREE.Vector2; i: number; n: number; tag: number }

const clamp01 = (x: number) => Math.max(0, Math.min(1, x))
const easeIO = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2)
const easeIn = (x: number) => x * x * x
const easeOut = (x: number) => 1 - Math.pow(1 - x, 3)

export class GateModel {
  readonly group = new THREE.Group()
  readonly s: number
  readonly style: GateStyle
  readonly disks: Disk[] = []
  readonly solids: Box[]
  state: 'closed' | 'opening' | 'open' = 'closed'
  private pieces: Piece[] = []
  private ringMats: THREE.MeshStandardMaterial[] = []
  private domeMats: THREE.MeshStandardMaterial[] = []
  private seamMat: THREE.LineBasicMaterial
  private mats: Materials
  private t = 0
  private dur: number
  private resolveOpen: (() => void) | null = null

  constructor(mats: Materials, s: number, style: GateStyle = 'iris') {
    this.s = s
    this.style = style
    this.mats = mats
    this.dur = OPEN_SEC[style]
    this.group.position.set(0, 0, -s)
    this.seamMat = new THREE.LineBasicMaterial({ color: '#7FF3FF', transparent: true, opacity: 0.3 })
    this.buildFrame(mats)
    this.buildPieces(mats)
    const sh = new THREE.Mesh(new THREE.PlaneGeometry(7.6, 1.1).rotateX(-Math.PI / 2), mats.shadow)
    sh.position.set(0, 0.004, 0)
    this.group.add(sh)
    this.solids = [axisBox(0, CY, -s, W, CY, DEPTH / 2)]
    for (let i = 0; i < 3; i++) this.disks.push(this.makeDisk(mats))
  }

  /** a fixed bevelled frame (two posts and a lintel) with a lit inner edge; it never blocks the opening */
  private buildFrame(mats: Materials): void {
    const pearl = mats.byName('Pearl'), edge = mats.byName('Edge')
    const bar = (x0: number, y0: number, x1: number, y1: number, m: THREE.Material, d: number, z = 0) => {
      const mesh = new THREE.Mesh(prismGeometry([x0, y0, x1, y0, x1, y1, x0, y1], d, 0.05), m)
      mesh.position.z = z
      this.group.add(mesh)
    }
    bar(-W - 0.32, 0, -W, H + 0.32, pearl, 0.5)
    bar(W, 0, W + 0.32, H + 0.32, pearl, 0.5)
    bar(-W - 0.32, H, W + 0.32, H + 0.32, pearl, 0.5)
    bar(-W - 0.05, 0.05, -W + 0.02, H - 0.02, edge, 0.06, 0.27)
    bar(W - 0.02, 0.05, W + 0.05, H - 0.02, edge, 0.06, 0.27)
  }

  /** one piece: a bevelled prism from an outline in gate coordinates, its node placed at the outline's centroid */
  private addPiece(pts: number[], face: THREE.Material, tag = 0): void {
    let cx = 0, cy = 0
    const n = pts.length / 2
    for (let k = 0; k < n; k++) { cx += pts[2 * k]; cy += pts[2 * k + 1] }
    cx /= n; cy /= n
    const local = pts.map((v, k) => v - (k % 2 ? cy : cx))
    const geo = prismGeometry(local, DEPTH, 0.03)
    const node = new THREE.Group()
    node.position.set(cx, cy, 0)
    node.add(new THREE.Mesh(geo, face))
    const seam = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 30), this.seamMat)
    node.add(seam)
    this.group.add(node)
    this.pieces.push({ node, c: new THREE.Vector2(cx, cy), i: this.pieces.length, n: 0, tag })
  }

  private buildPieces(mats: Materials): void {
    const face = mats.gateFace
    const add = (pts: number[], tag = 0) => this.addPiece(pts, face, tag)
    const rect = (x0: number, y0: number, x1: number, y1: number, tag = 0) => add([x0, y0, x1, y0, x1, y1, x0, y1], tag)
    // the rectangle's rim, eight points, counter-clockwise from the bottom-left corner
    const rim = [[-W, 0], [0, 0], [W, 0], [W, CY], [W, H], [0, H], [-W, H], [-W, CY]]
    const triGrid = (rows: number, cols: number) => {
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const x0 = -W + (c * 2 * W) / cols, x1 = -W + ((c + 1) * 2 * W) / cols, y0 = (r * H) / rows, y1 = ((r + 1) * H) / rows
        if ((r + c) % 2) { add([x0, y0, x1, y0, x0, y1]); add([x1, y0, x1, y1, x0, y1]) } else { add([x0, y0, x1, y0, x1, y1]); add([x0, y0, x1, y1, x0, y1]) }
      }
    }
    switch (this.style) {
      case 'iris': // eight blades meeting at the centre
        rim.forEach((p, k) => { const q = rim[(k + 1) % rim.length]; add([0, CY, p[0], p[1], q[0], q[1]]) }); break
      case 'jigsaw': { // four rows, each split by a stepped seam that alternates: the halves interlock
        const seams = [0.4, -0.4, 0.4, -0.4]
        seams.forEach((o, r) => { const y0 = (r * H) / 4, y1 = ((r + 1) * H) / 4; rect(-W, y0, o, y1, r * 2); rect(o, y0, W, y1, r * 2 + 1) }); break
      }
      case 'louvre': { // six slanted slats
        const n = 6, lean = 0.5
        for (let k = 0; k < n; k++) {
          const x0 = -W + (k * 2 * W) / n, x1 = -W + ((k + 1) * 2 * W) / n
          const a = k === 0 ? x0 : x0 - lean / 2, b = k === n - 1 ? x1 : x1 - lean / 2, c = k === n - 1 ? x1 : x1 + lean / 2, dd = k === 0 ? x0 : x0 + lean / 2
          add([a, 0, b, 0, c, H, dd, H], k)
        }
        break
      }
      case 'vault': { // a centre diamond lock and four quarters around it
        const dx = 1.35, dy = 1.15
        add([0, CY - dy, dx, CY, 0, CY + dy, -dx, CY], 99)
        add([-W, 0, 0, 0, 0, CY - dy, -dx, CY, -W, CY], 0)
        add([0, 0, W, 0, W, CY, dx, CY, 0, CY - dy], 1)
        add([dx, CY, W, CY, W, H, 0, H, 0, CY + dy], 2)
        add([-W, CY, -dx, CY, 0, CY + dy, 0, H, -W, H], 3)
        break
      }
      case 'cascade': triGrid(3, 4); break
      case 'fan': { // six petals hinged at the foot of the centre line
        const pts = [[W, 0], [W, H * 0.55], [W, H], [W * 0.33, H], [-W * 0.33, H], [-W, H], [-W, H * 0.55], [-W, 0]]
        for (let k = 0; k < pts.length - 1; k++) add([0, 0, pts[k][0], pts[k][1], pts[k + 1][0], pts[k + 1][1]], k)
        break
      }
      case 'jaws': { // an upper and a lower jaw, each cut into three teeth
        const m = CY + 0.2
        add([-W, m, -W / 3, m - 0.35, -W / 3, H, -W, H], 1); add([-W / 3, m - 0.35, W / 3, m + 0.35, W / 3, H, -W / 3, H], 1); add([W / 3, m + 0.35, W, m, W, H, W / 3, H], 1)
        add([-W, 0, -W / 3, 0, -W / 3, m - 0.35, -W, m], 0); add([-W / 3, 0, W / 3, 0, W / 3, m + 0.35, -W / 3, m - 0.35], 0); add([W / 3, 0, W, 0, W, m, W / 3, m + 0.35], 0)
        break
      }
      case 'burst': triGrid(4, 6); break
    }
    const n = this.pieces.length
    for (const p of this.pieces) p.n = n
  }

  /** a physical switch set into the door: a bevelled collar standing proud, a dark recessed well and a glossy
   *  domed button that dips when the guided ball lands (all in units of the disk radius) */
  private makeDisk(mats: Materials): Disk {
    const group = new THREE.Group()
    const face = new THREE.Group()
    const collar = new THREE.Mesh(new THREE.TorusGeometry(1.0, 0.17, 18, 56), mats.byName('Pearl'))
    collar.position.z = 0.04
    const well = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.0, 0.12, 48).rotateX(Math.PI / 2), mats.disk)
    well.position.z = -0.05
    const ringMat = mats.diskRing.clone()
    this.ringMats.push(ringMat)
    const domeMat = new THREE.MeshStandardMaterial({ color: '#5FE3F0', metalness: 0.35, roughness: 0.16, emissive: new THREE.Color('#2FB8CC'), emissiveIntensity: 0.22 })
    this.domeMats.push(domeMat)
    // a sphere cap 0.78 wide and 0.3 high, facing the camera
    const R = 1.2, th = 2 * Math.atan(0.3 / 0.78)
    const dome = new THREE.Mesh(new THREE.SphereGeometry(R, 40, 14, 0, Math.PI * 2, 0, th).rotateX(Math.PI / 2).translate(0, 0, -R * Math.cos(th)), domeMat)
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.8, 0.05, 10, 56), ringMat)
    ring.position.z = 0.02
    face.add(dome, ring)
    group.add(well, collar, face)
    group.visible = false
    this.group.add(group)
    return { group, face, ring, r: 0.25, world: new THREE.Vector3(), press: 0 }
  }

  /** the seams glow softly while the door waits, and dim under the question */
  setMarks(visible: boolean): void { this.seamMat.opacity = visible ? 0.3 : 0.12 }

  /** place the three disks under 25 %, 50 % and 75 % of the screen width, near the foot of the gate */
  layoutDisks(view: View): void {
    const zWorld = -this.s + DISK_Z
    const camZ = view.camera.position.z
    const dist = camZ - zWorld
    const ppm = view.pxPerMetre(dist)
    const spacingPx = view.width * 0.25
    const rPx = Math.min(Math.max(30, 0.24 * ppm), spacingPx * 0.32)
    const r = rPx / ppm
    const footY = Math.max(r + 0.12, 0.62)
    const yPx = view.project(_p.set(0, footY, zWorld)).y
    const fr = [0.25, 0.5, 0.75]
    this.disks.forEach((d, i) => {
      view.unprojectToZ(fr[i] * view.width, yPx, zWorld, d.world)
      d.r = r
      d.group.position.set(d.world.x, d.world.y, DISK_Z)
      d.group.scale.setScalar(r)
    })
  }
  showDisks(on: boolean): void {
    for (const d of this.disks) { d.group.visible = on; d.face.position.z = 0; d.press = 0 }
    // the switches reflect the current sky (it changes per run)
    if (on) for (const m of [...this.domeMats, ...this.ringMats]) if (m.envMap !== this.mats.env) { m.envMap = this.mats.env; m.needsUpdate = true }
    this.tintDisks(null)
  }
  /** colour all rings: null = neutral cyan */
  tintDisks(color: string | null, only = -1): void {
    this.ringMats.forEach((m, i) => {
      if (only >= 0 && i !== only) return
      const c = color ?? '#5FE3F0'
      m.color.set(c)
      m.emissive.set(color ? c : '#2FB8CC')
      m.emissiveIntensity = color ? 0.75 : 0.55
      const dm = this.domeMats[i]
      dm.color.set(c)
      dm.emissive.set(color ? c : '#2FB8CC')
      dm.emissiveIntensity = color ? 0.38 : 0.22
    })
  }
  /** retract the disks into the door (0..1) */
  retractDisks(k: number): void { for (const d of this.disks) { d.group.position.z = DISK_Z * (1 - k); d.group.scale.setScalar(d.r * (1 - 0.5 * k)) } }

  open(): Promise<void> {
    if (this.state !== 'closed') return Promise.resolve()
    this.state = 'opening'
    this.t = 0
    return new Promise(resolve => { this.resolveOpen = resolve })
  }

  /** every piece at unlocking progress k (0 shut .. 1 open) */
  private pose(k: number, reduced = false): void {
    const ps = this.pieces
    for (const p of ps) {
      const { node, c, i, n, tag } = p
      node.position.set(c.x, c.y, 0); node.rotation.set(0, 0, 0); node.scale.setScalar(1)
      const side = c.x < 0 ? -1 : 1
      // each piece's own progress inside the shared clock (stagger by its order in the sequence)
      const stag = (order: number, count: number, span: number) => clamp01((k - (reduced ? 0 : (order / Math.max(1, count - 1)) * span)) / (reduced ? 1 : 1 - span))
      switch (this.style) {
        case 'iris': { // blades turn together, then fly out along their own direction
          const e = easeIO(stag(i, n, 0.25))
          const dir = Math.atan2(c.y - CY, c.x)
          node.rotation.z = e * 0.9
          node.position.x += Math.cos(dir) * e * 4.2; node.position.y += Math.sin(dir) * e * 3.2; node.position.z -= e * 0.6
          break
        }
        case 'jigsaw': { // rows unlock bottom to top, halves alternating, each sliding out on its own row
          const row = tag >> 1, e = easeIO(stag(row, 4, 0.3))
          node.position.x += side * e * 4.4; node.position.z -= e * 0.25 * (row % 2 ? 1 : -1)
          break
        }
        case 'louvre': { // a domino ripple of slats turning edge-on, then the whole set lifts
          const turn = easeIO(Math.min(1, stag(tag, 6, 0.4) * 1.6))
          node.rotation.y = turn * Math.PI / 2
          node.position.y += easeIn(clamp01((k - 0.55) / 0.45)) * 4.4
          break
        }
        case 'vault': { // the centre lock spins and backs out; then the quarters part to the corners
          if (tag === 99) {
            const e = easeIO(clamp01(k / 0.45))
            node.rotation.z = e * Math.PI; node.position.z -= e * 2.5; node.scale.setScalar(1 - e * 0.85)
          } else {
            const e = easeIO(clamp01((k - 0.35) / 0.65))
            node.position.x += side * e * 3.6; node.position.y += (c.y > CY ? 1 : -1) * e * 2.2
          }
          break
        }
        case 'cascade': { // tiles flip and fall, from the centre outward
          const ring = Math.hypot(c.x / W, (c.y - CY) / CY)
          const e = clamp01((k - (reduced ? 0 : ring * 0.45)) / (reduced ? 1 : 0.55))
          node.rotation.x = easeIO(e) * Math.PI
          node.position.y -= easeIn(e) * 4.2; node.position.z -= easeOut(e) * 1.2
          break
        }
        case 'fan': { // petals fold down to each side about the foot of the centre line, outer petals first
          const e = easeIO(stag(side < 0 ? n - 1 - tag : tag, n, 0.3))
          const a = Math.atan2(c.y, c.x) // the petal's direction from the hinge
          const target = side < 0 ? Math.PI + 0.35 : -0.35 // folded down and out, just under the floor line
          const da = (target - a) * e
          const cos = Math.cos(da), sin = Math.sin(da)
          node.position.x = c.x * cos - c.y * sin; node.position.y = c.x * sin + c.y * cos
          node.rotation.z = da
          node.position.x += side * e * 1.4
          break
        }
        case 'jaws': { // the upper jaw folds up and back, the lower jaw folds flat away from the camera
          const e = easeIO(stag(i % 3 === 1 ? 0 : 1, 2, 0.15))
          if (tag === 1) { // pivot on the lintel
            const a = e * 1.7, ry = c.y - H
            node.position.y = H + ry * Math.cos(a); node.position.z = ry * Math.sin(a); node.rotation.x = a
          } else { // pivot on the floor
            const a = -e * Math.PI / 2
            node.position.y = c.y * Math.cos(a); node.position.z = c.y * Math.sin(a); node.rotation.x = a
          }
          break
        }
        case 'burst': { // the crystal breaks outward from its centre, every piece spinning on its way
          const dx = c.x, dy = c.y - CY, len = Math.hypot(dx, dy) || 1
          const e = clamp01((k - (reduced ? 0 : (1 - len / 3.9) * 0.3)) / (reduced ? 1 : 0.7))
          const f = easeOut(e)
          node.position.x += (dx / len) * f * 5.2; node.position.y += (dy / len) * f * 3.6; node.position.z -= f * 1.4
          node.rotation.set(f * (1 + (i % 3)), f * (i % 2 ? 2 : -2), f * 0.8)
          node.scale.setScalar(1 - f * 0.55)
          break
        }
      }
    }
  }
  private reduced = false
  /** jump straight to the open pose (checkpoint continue, run retry) */
  setOpen(): void {
    this.t = this.dur
    this.pose(1)
    this.state = 'open'
    this.resolveOpen?.(); this.resolveOpen = null
  }
  setClosed(): void {
    this.t = 0
    this.pose(0)
    this.resolveOpen = null
    this.state = 'closed'
  }
  /** every piece is out of the travel corridor: the opening is clear */
  verifyOpen(): boolean {
    if (this.state !== 'open') return false
    this.group.updateMatrixWorld(true)
    _inv.copy(this.group.matrixWorld).invert()
    for (const p of this.pieces) {
      // a tight box from the piece's real vertices in gate space (a rotated bounding box would be too loose)
      const mesh = p.node.children[0] as THREE.Mesh
      const pos = mesh.geometry.getAttribute('position')
      _m4.multiplyMatrices(_inv, mesh.matrixWorld)
      _b2.makeEmpty()
      for (let v = 0; v < pos.count; v++) _b2.expandByPoint(_p.fromBufferAttribute(pos, v).applyMatrix4(_m4))
      if (_b2.intersectsBox(CLEAR)) return false
    }
    return true
  }
  /** how far the unlocking has gone (0..1) */
  openAmount(): number { return this.state === 'open' ? 1 : this.state === 'closed' ? 0 : Math.min(1, this.t / this.dur) }
  update(dt: number, reduced = false): void {
    if (this.state !== 'opening') return
    if (this.t === 0) { this.reduced = reduced; this.dur = reduced ? 0.35 : OPEN_SEC[this.style] }
    this.t += dt
    const k = Math.min(1, this.t / this.dur)
    this.pose(k, this.reduced)
    if (k >= 1) { this.state = 'open'; this.resolveOpen?.(); this.resolveOpen = null }
  }
}
const _p = new THREE.Vector3()
const _b2 = new THREE.Box3(), _inv = new THREE.Matrix4(), _m4 = new THREE.Matrix4()
