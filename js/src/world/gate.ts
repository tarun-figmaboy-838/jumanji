// A question gate (7.1 x 3.4 m): a fixed bevelled frame around a pattern door: a geometric tiling in two tones with
// dark gaps (a different tiling on every gate) and a raised picture plate in the middle, each gate with its own
// unlocking sequence (STYLES); none of them slides.
// The door stays shut until the right answer; then its pieces unlock in sequence and the camera may move only after
// verifyOpen() confirms every piece has left the travel corridor. The dark piece faces carry the question overlay.
// The three answer switches are real 3D sockets standing just in front of the door.
import * as THREE from 'three'
import type { Materials } from './materials.ts'
import type { View } from './view.ts'
import { axisBox, type Box } from '../game/collide.ts'
import { prismGeometry } from './shapes.ts'
import { gsap, Motion } from '../ui/motion.ts'

/** basis: the button's axes, flat to the screen (camera right and up) with its stack along the line to the camera */
export interface Disk { group: THREE.Group; face: THREE.Group; dome: THREE.Mesh; r: number; world: THREE.Vector3; press: number; basis: THREE.Matrix4 }

/** how each gate unlocks, in course order */
export const STYLES = ['iris', 'jigsaw', 'louvre', 'vault', 'cascade', 'fan', 'jaws', 'burst'] as const
export type GateStyle = typeof STYLES[number]
/** unlocking time (s) for each style, staggers included */
const OPEN_SEC: Record<GateStyle, number> = { iris: 0.9, jigsaw: 0.95, louvre: 1.05, vault: 1.1, cascade: 1.0, fan: 0.9, jaws: 0.85, burst: 0.9 }
/** the travel corridor every piece must leave (gate-local metres); flat plates low on the floor are allowed */
const CLEAR = new THREE.Box3(new THREE.Vector3(-1.1, 0.45, -0.6), new THREE.Vector3(1.1, 2.7, 0.6))
const DISK_Z = 0.34
/** the gap round each door piece (m) */
const GAP = 0.055
/** colour roles (the same everywhere): azure = something to press, amber = try again, green = right. The panel is a
 *  calm near-white, the frame and the words navy, so the one saturated colour on the gate is the thing to act on. */
export const DOME = '#1E8FE0', DOME_GLOW = '#0F5FA8', TRY_AGAIN = '#F59A23', RIGHT = '#22B26B'
/** a button's side is its cap's colour at this brightness */
const SKIRT_SHADE = 0.55
const W = 3.55, H = 3.4, CY = 1.7, DEPTH = 0.32

interface Piece { node: THREE.Group; c: THREE.Vector2; i: number; n: number; tag: number }

const clamp01 = (x: number) => Math.max(0, Math.min(1, x))
/** the grooves between the door's tiles: a soft mid blue, so the pattern stays quieter than the diagram's navy lines */
const GROOVE = new THREE.MeshStandardMaterial({ color: '#7F9DBA', roughness: 0.7, metalness: 0, emissive: new THREE.Color('#5F7F9E'), emissiveIntensity: 0.35 })
/** the question's triangle as a block: light glass blue, glossy */
const BLOCK = new THREE.MeshStandardMaterial({ color: '#8ED4F2', roughness: 0.2, metalness: 0.1, emissive: new THREE.Color('#5DB9E6'), emissiveIntensity: 0.38 })
/** the block's front face (gate-local z) and depth */
const BLOCK_FRONT = 0.3, BLOCK_DEPTH = 0.44
/** a polygon (flat x, y list) clipped to a rectangle (Sutherland-Hodgman) */
function clipRect(pts: number[], x0: number, y0: number, x1: number, y1: number): number[] {
  let out = pts
  const edges: [(x: number, y: number) => number][] = [[(x) => x - x0], [(x) => x1 - x], [(_x, y) => y - y0], [(_x, y) => y1 - y]]
  for (const [f] of edges) {
    const src = out; out = []
    const m = src.length / 2
    for (let k = 0; k < m; k++) {
      const ax = src[2 * k], ay = src[2 * k + 1], bx = src[(2 * k + 2) % src.length], by = src[(2 * k + 3) % src.length]
      const fa = f(ax, ay), fb = f(bx, by)
      if (fa >= 0) out.push(ax, ay)
      if ((fa >= 0) !== (fb >= 0)) { const t = fa / (fa - fb); out.push(ax + (bx - ax) * t, ay + (by - ay) * t) }
    }
    if (!out.length) return out
  }
  return out
}
/** the area of a polygon (flat x, y list) */
function area(p: number[]): number { let a = 0; for (let k = 0; k < p.length; k += 2) a += p[k] * p[(k + 3) % p.length] - p[(k + 2) % p.length] * p[k + 1]; return Math.abs(a) / 2 }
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
  private domeMats: THREE.MeshStandardMaterial[] = []
  /** each button's side, a darker shade of its cap */
  private skirtMats: THREE.MeshStandardMaterial[] = []
  /** the buttons' dark machine sockets */
  private socketMat = new THREE.MeshStandardMaterial({ color: '#163E69', metalness: 0.4, roughness: 0.3 })
  private seamMat: THREE.LineBasicMaterial
  /** a dark plate behind the closed door: it shows only in the gaps, so the pieces read as a puzzle wall */
  private backing: THREE.Mesh
  private mats: Materials
  private t = 0
  private dur: number
  private resolveOpen: (() => void) | null = null

  /** the question's triangles, raised out of the door as blocks (rebuilt whenever the overlay lays out) */
  private blocks: Piece[] = []
  private motif: [number, number][] | null

  /** motif: the triangle the door's pattern is tiled from (the question's own figure, design units, y down) */
  constructor(mats: Materials, s: number, style: GateStyle = 'iris', motif: [number, number][] | null = null) {
    this.motif = motif
    this.s = s
    this.style = style
    this.mats = mats
    this.dur = OPEN_SEC[style]
    this.group.position.set(0, 0, -s)
    this.seamMat = new THREE.LineBasicMaterial({ color: '#7FF3FF', transparent: true, opacity: 0.3 })
    this.buildFrame(mats)
    this.buildPieces(mats)
    this.backing = new THREE.Mesh(new THREE.PlaneGeometry(2 * W, H), GROOVE)
    this.backing.position.set(0, CY, -DEPTH / 2 + 0.02)
    this.group.add(this.backing)
    const sh = new THREE.Mesh(new THREE.PlaneGeometry(7.6, 1.1).rotateX(-Math.PI / 2), mats.shadow)
    sh.position.set(0, 0.004, 0)
    this.group.add(sh)
    this.solids = [axisBox(0, CY, -s, W, CY, DEPTH / 2)]
    for (let i = 0; i < 3; i++) this.disks.push(this.makeDisk())
  }

  /** a fixed bevelled navy frame (two posts and a lintel); it never blocks the opening */
  private buildFrame(mats: Materials): void {
    const navy = mats.rail
    const bar = (x0: number, y0: number, x1: number, y1: number, m: THREE.Material, d: number, z = 0) => {
      const mesh = new THREE.Mesh(prismGeometry([x0, y0, x1, y0, x1, y1, x0, y1], d, 0.05), m)
      mesh.position.z = z
      this.group.add(mesh)
    }
    bar(-W - 0.32, 0, -W, H + 0.32, navy, 0.5)
    bar(W, 0, W + 0.32, H + 0.32, navy, 0.5)
    bar(-W - 0.32, H, W + 0.32, H + 0.32, navy, 0.5)
  }

  /** one piece: a bevelled prism from an outline in gate coordinates, its node placed at the outline's centroid */
  private addPiece(pts: number[], face: THREE.Material, tag = 0, z = 0, depth = DEPTH, shrink = true): Piece {
    let cx = 0, cy = 0
    const n = pts.length / 2
    for (let k = 0; k < n; k++) { cx += pts[2 * k]; cy += pts[2 * k + 1] }
    cx /= n; cy /= n
    // every piece pulled in a little from its outline: dark gaps between the pieces draw the pattern
    const local = pts.map((v, k) => v - (k % 2 ? cy : cx))
    for (let k = 0; k < n; k++) {
      const x = local[2 * k], y = local[2 * k + 1], l = Math.hypot(x, y) || 1
      const f = shrink ? Math.max(0.5, (l - GAP) / l) : 1
      local[2 * k] = x * f; local[2 * k + 1] = y * f
    }
    const geo = prismGeometry(local, depth, 0.04)
    geo.translate(0, 0, z)
    const node = new THREE.Group()
    node.position.set(cx, cy, 0)
    node.add(new THREE.Mesh(geo, face))
    const seam = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 30), this.seamMat)
    node.add(seam)
    this.group.add(node)
    const piece = { node, c: new THREE.Vector2(cx, cy), i: this.pieces.length, n: 0, tag }
    this.pieces.push(piece)
    return piece
  }

  private buildPieces(mats: Materials): void {
    // every door is a simple PATTERN tiled from the question's own triangle (the triangle and its half-turn copy
    // fill the plane), in two tones with soft grooves; the question's figure stands out of it as a raised block
    // (setBlocks). A door without a figure gets equilateral tiles.
    const m = this.motif ?? [[0, 0.866], [0.5, 0], [1, 0.866]]
    // y up, scaled so one tile covers about 0.8 square metres, centred on the door
    let pts = m.map(([x, y]) => [x, -y])
    const ar = Math.abs((pts[1][0] - pts[0][0]) * (pts[2][1] - pts[0][1]) - (pts[2][0] - pts[0][0]) * (pts[1][1] - pts[0][1])) / 2
    const k = Math.sqrt(0.8 / Math.max(1e-6, ar))
    pts = pts.map(([x, y]) => [x * k, y * k])
    const [A, B, C] = pts, ux = B[0] - A[0], uy = B[1] - A[1], vx = C[0] - A[0], vy = C[1] - A[1]
    const ox = -A[0] - (ux + vx) / 3, oy = CY - A[1] - (uy + vy) / 3
    for (let i = -14; i <= 14; i++) for (let j = -14; j <= 14; j++) {
      const bx = ox + A[0] + i * ux + j * vx, by = oy + A[1] + i * uy + j * vy
      if (bx < -W - 6 || bx > W + 6 || by < -6 || by > H + 6) continue
      for (const [tri, tone] of [[[0, 0, ux, uy, vx, vy], (i + j) & 1], [[ux, uy, ux + vx, uy + vy, vx, vy], ((i + j) & 1) ^ 1]] as [number[], number][]) {
        const c = clipRect(tri.map((v, q) => v + (q % 2 ? by : bx)), -W, 0, W, H)
        if (c.length < 6 || area(c) < 0.02) continue
        this.addPiece(c, tone ? mats.gateFaceAlt : mats.gateFaceMid, 0)
      }
    }
    this.retag()
  }

  /** each opening style reads its own tag: rows and halves, columns, upper or lower jaw, order round the hinge; the
   *  question's block is the vault's lock */
  private retag(): void {
    const n = this.pieces.length
    const byAngle = [...this.pieces].sort((p, q) => Math.atan2(q.c.y, q.c.x) - Math.atan2(p.c.y, p.c.x))
    this.pieces.forEach((pc, i) => {
      pc.i = i; pc.n = n
      const block = this.blocks.includes(pc)
      switch (this.style) {
        case 'jigsaw': pc.tag = Math.max(0, Math.min(3, Math.floor((pc.c.y / H) * 4))) * 2 + (pc.c.x < 0 ? 0 : 1); break
        case 'louvre': pc.tag = Math.max(0, Math.min(5, Math.floor(((pc.c.x + W) / (2 * W)) * 6))); break
        case 'jaws': pc.tag = pc.c.y > CY ? 1 : 0; break
        case 'fan': pc.tag = byAngle.indexOf(pc); break
        case 'vault': pc.tag = block ? 99 : 0; break
        default: pc.tag = 0
      }
    })
  }

  /** raise the question's figures out of the door: each outline (page px, as the overlay laid it out) is unprojected
   *  onto the block's front plane, so the block sits exactly under the drawn lines; it rises out of the wall */
  setBlocks(view: View, outlines: [number, number][][]): void {
    for (const b of this.blocks) {
      this.group.remove(b.node)
      b.node.traverse(o => { if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments) o.geometry.dispose() })
      this.pieces.splice(this.pieces.indexOf(b), 1)
    }
    this.blocks = []
    if (this.state !== 'closed') return
    const z = -this.s + BLOCK_FRONT
    for (const o of outlines) {
      const pts: number[] = []
      for (const [x, y] of o) { view.unprojectToZ(x, y, z, _p); pts.push(_p.x, _p.y) }
      const b = this.addPiece(pts, BLOCK, 98, BLOCK_FRONT - BLOCK_DEPTH / 2, BLOCK_DEPTH, false)
      this.blocks.push(b)
      const mesh = b.node.children[0]
      mesh.position.z = -BLOCK_DEPTH
      gsap.to(mesh.position, { z: 0, duration: Motion.reduced ? 0 : 0.42, ease: 'back.out(1.6)', delay: 0.15 })
      const seam = b.node.children[1]
      seam.visible = false
    }
    this.retag()
    if (BLOCK.envMap !== this.mats.env) { BLOCK.envMap = this.mats.env; BLOCK.needsUpdate = true }
  }

  /** a chunky arcade button set into the door (all in units of the disk radius): a dark bevelled machine socket
   *  that frames it against the pale door, a darker skirt (the button's side) and a tall glossy clear-coated cap on
   *  top. The whole button dips when the guided ball lands. No rings or outlines: the button's own colour carries
   *  the state (blue waiting, amber try again, green right, grey ruled out). */
  private makeDisk(): Disk {
    const group = new THREE.Group()
    const face = new THREE.Group()
    const socket = new THREE.Mesh(new THREE.CylinderGeometry(1.06, 1.2, 0.24, 56).rotateX(Math.PI / 2), this.socketMat)
    socket.position.z = -0.04
    const skirtMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(DOME).multiplyScalar(SKIRT_SHADE), metalness: 0.2, roughness: 0.34 })
    this.skirtMats.push(skirtMat)
    const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.95, 0.22, 48).rotateX(Math.PI / 2), skirtMat)
    skirt.position.z = 0.1
    const domeMat = new THREE.MeshPhysicalMaterial({ color: DOME, metalness: 0.1, roughness: 0.14, clearcoat: 1, clearcoatRoughness: 0.08, emissive: new THREE.Color(DOME_GLOW), emissiveIntensity: 0.25 })
    this.domeMats.push(domeMat)
    // a sphere cap 0.9 wide and 0.42 high on the skirt, facing the camera
    const w = 0.9, hgt = 0.42, R = (w * w + hgt * hgt) / (2 * hgt), th = 2 * Math.atan(hgt / w)
    const dome = new THREE.Mesh(new THREE.SphereGeometry(R, 44, 16, 0, Math.PI * 2, 0, th).rotateX(Math.PI / 2).translate(0, 0, -R * Math.cos(th) + 0.2), domeMat)
    face.add(skirt, dome)
    group.add(socket, face)
    group.visible = false
    this.group.add(group)
    group.matrixAutoUpdate = false
    return { group, face, dome, r: 0.25, world: new THREE.Vector3(), press: 0, basis: new THREE.Matrix4() }
  }

  /** the seams between the pieces show only while the door waits; under the question they are gone (no lines behind
   *  the diagram or the buttons), and they come back as the pieces unlock */
  setMarks(visible: boolean): void { this.seamMat.opacity = visible ? 0.22 : 0; this.seamMat.visible = visible }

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
      // flat to the screen, so every ring draws as a true circle, with its layers stacked along the line to the
      // camera, so the cap sits centred in its socket from where the player looks (turning the whole button to face
      // the camera drew the side buttons as ovals)
      const q = view.camera.getWorldQuaternion(_q)
      _ax.set(1, 0, 0).applyQuaternion(q); _ay.set(0, 1, 0).applyQuaternion(q); _az.set(0, 0, 1).applyQuaternion(q)
      _d.copy(view.camera.getWorldPosition(_cam)).sub(d.world)
      _d.multiplyScalar(1 / Math.max(0.2, _d.dot(_az)))
      d.basis.makeBasis(_ax, _ay, _d)
      this.placeDisk(d, DISK_Z, r)
    })
  }
  private placeDisk(d: Disk, z: number, scale: number): void {
    d.group.matrix.copy(d.basis).scale(_s.setScalar(scale)).setPosition(d.world.x, d.world.y, z)
    d.group.matrixWorldNeedsUpdate = true
  }
  showDisks(on: boolean): void {
    for (const d of this.disks) { d.group.visible = on; d.face.position.z = 0; d.press = 0 }
    // the switches reflect the current sky (it changes per run)
    if (on) for (const m of [...this.domeMats, ...this.skirtMats, this.socketMat]) if (m.envMap !== this.mats.env) { m.envMap = this.mats.env; m.needsUpdate = true }
    this.tintDisks(null)
  }
  /** the switches pop out of the door one by one (0.24 s apart), from `delay` s */
  popDisks(delay: number): void {
    this.disks.forEach((dk, i) => {
      gsap.killTweensOf(dk.face.scale)
      if (Motion.reduced) { dk.face.scale.setScalar(1); return }
      gsap.fromTo(dk.face.scale, { x: 0.2, y: 0.2, z: 0.2 }, { x: 1, y: 1, z: 1, duration: 0.36, ease: 'back.out(2.2)', delay: delay + i * 0.24 })
    })
  }
  /** a wrong answer: the chosen switch shakes its head and settles (0.7 s) */
  wobble(i: number): void {
    const f = this.disks[i]?.face
    if (!f || Motion.reduced) return
    const st = { p: 0 }
    gsap.killTweensOf(st)
    gsap.to(st, { p: 1, duration: 0.7, ease: 'none', onUpdate: () => { const a = Math.sin(st.p * 0.7 * 34) * (1 - st.p); f.rotation.y = a * 0.35; f.position.x = a * 0.1 }, onComplete: () => { f.rotation.y = 0; f.position.x = 0 } })
  }
  /** colour the domes: null = neutral cyan */
  tintDisks(color: string | null, only = -1): void {
    this.domeMats.forEach((dm, i) => {
      if (only >= 0 && i !== only) return
      const c = color ?? DOME
      dm.color.set(c)
      this.skirtMats[i]?.color.set(c).multiplyScalar(SKIRT_SHADE)
      dm.emissive.set(color ? c : DOME_GLOW)
      dm.emissiveIntensity = color ? 0.42 : 0.25
    })
  }
  /** a ruled-out answer: its dome goes grey and dull */
  greyDisk(i: number): void {
    const dm = this.domeMats[i]
    if (!dm) return
    dm.color.set('#8E9BA6'); dm.emissive.set('#56636E'); dm.emissiveIntensity = 0.12
    this.skirtMats[i]?.color.set('#8E9BA6').multiplyScalar(SKIRT_SHADE)
  }
  /** an idle nudge: every answer still open swells and settles together (never only the right one) */
  pulseDisks(skip: Set<number>): void {
    if (Motion.reduced) return
    this.disks.forEach((dk, i) => {
      if (skip.has(i)) return
      gsap.killTweensOf(dk.face.scale)
      gsap.fromTo(dk.face.scale, { x: 1, y: 1, z: 1 }, { x: 1.12, y: 1.12, z: 1.12, duration: 0.35, ease: 'power2.out', yoyo: true, repeat: 3 })
    })
  }
  /** retract the disks into the door (0..1) */
  retractDisks(k: number): void { for (const d of this.disks) this.placeDisk(d, DISK_Z * (1 - k), d.r * (1 - 0.5 * k)) }

  open(): Promise<void> {
    if (this.state !== 'closed') return Promise.resolve()
    this.state = 'opening'
    this.t = 0
    // the navy backing goes with the first piece: the way through shows the road behind
    this.backing.visible = false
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
  /** jump straight to the open pose (dev jump, run retry) */
  setOpen(): void {
    this.t = this.dur
    this.pose(1)
    this.backing.visible = false
    this.state = 'open'
    this.resolveOpen?.(); this.resolveOpen = null
  }
  setClosed(): void {
    this.t = 0
    this.pose(0)
    this.backing.visible = true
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
const _p = new THREE.Vector3(), _cam = new THREE.Vector3(), _d = new THREE.Vector3(), _ax = new THREE.Vector3(), _ay = new THREE.Vector3(), _az = new THREE.Vector3(), _s = new THREE.Vector3(), _q = new THREE.Quaternion()
const _b2 = new THREE.Box3(), _inv = new THREE.Matrix4(), _m4 = new THREE.Matrix4()
