// A question gate (7.1 x 3.4 m): a fixed dark metal frame lined with neon, a tall housing over it, and ONE solid door:
// a dark glass-metal panel with a glowing line pattern tiled from the question's own triangle (so every gate has its
// own pattern). The door never breaks into pieces: on the right answer its pattern flares and the whole door lifts
// into the housing. The camera may move only after verifyOpen() confirms the door has left the travel corridor.
// The door's face carries the question overlay (the pattern dims under it); the question's figures stand out of the
// door as raised glass blocks. The three answer switches are real 3D sockets standing just in front of the door.
import * as THREE from 'three'
import type { Materials } from './materials.ts'
import type { View } from './view.ts'
import { axisBox, type Box } from '../game/collide.ts'
import { prismGeometry, stripGeometry } from './shapes.ts'
import { gsap, Motion } from '../ui/motion.ts'

/** basis: the button's axes, flat to the screen (camera right and up) with its stack along the line to the camera */
export interface Disk { group: THREE.Group; face: THREE.Group; dome: THREE.Mesh; r: number; world: THREE.Vector3; press: number; basis: THREE.Matrix4 }

/** the travel corridor the door must leave (gate-local metres) */
const CLEAR_TOP = 2.7
const DISK_Z = 0.34
/** colour roles (the same everywhere): azure = something to press, amber = try again, green = right */
export const DOME = '#1E8FE0', DOME_GLOW = '#0F5FA8', TRY_AGAIN = '#F59A23', RIGHT = '#22B26B'
/** a button's side is its cap's colour at this brightness */
const SKIRT_SHADE = 0.55
const W = 3.55, H = 3.4, CY = 1.7, DEPTH = 0.32
/** how far the door lifts (into the housing over the frame), and the opening: a short flare, then the lift */
const LIFT = H + 0.5, FLARE = 0.22, LIFT_SEC = 1.05
/** the door's neon: the pattern's lines, their width (m) and the frame's inner strips */
const NEON = '#5FE8FF', LINE_W = 0.034

const clamp01 = (x: number) => Math.max(0, Math.min(1, x))
/** the door panel: dark blue glass-metal, a little glossy */
const PANEL = new THREE.MeshStandardMaterial({ color: '#16295C', metalness: 0.45, roughness: 0.3, emissive: new THREE.Color('#0B1840'), emissiveIntensity: 0.7 })
/** the question's triangle as a block: glowing blue glass (white lines and words read on it) */
const BLOCK = new THREE.MeshStandardMaterial({ color: '#1F78C8', roughness: 0.18, metalness: 0.15, emissive: new THREE.Color('#1866C0'), emissiveIntensity: 0.55 })
/** the block's front face (gate-local z) and depth */
const BLOCK_FRONT = 0.3, BLOCK_DEPTH = 0.44
const easeIO = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2)

/** the part of segment p-q inside the rectangle (Liang-Barsky), or null */
function clipSeg(px: number, py: number, qx: number, qy: number, x0: number, y0: number, x1: number, y1: number): number[] | null {
  let t0 = 0, t1 = 1
  const dx = qx - px, dy = qy - py
  for (const [p, q] of [[-dx, px - x0], [dx, x1 - px], [-dy, py - y0], [dy, y1 - py]]) {
    if (p === 0) { if (q < 0) return null; continue }
    const r = q / p
    if (p < 0) { if (r > t1) return null; if (r > t0) t0 = r } else { if (r < t0) return null; if (r < t1) t1 = r }
  }
  return [px + dx * t0, py + dy * t0, px + dx * t1, py + dy * t1]
}
export class GateModel {
  readonly group = new THREE.Group()
  readonly s: number
  readonly disks: Disk[] = []
  readonly solids: Box[]
  state: 'closed' | 'opening' | 'open' = 'closed'
  /** the one solid door (panel, pattern and the question's blocks), lifted as a whole */
  private door = new THREE.Group()
  private lines: THREE.MeshBasicMaterial
  private domeMats: THREE.MeshStandardMaterial[] = []
  /** each button's side, a darker shade of its cap */
  private skirtMats: THREE.MeshStandardMaterial[] = []
  /** the buttons' dark machine sockets */
  private socketMat = new THREE.MeshStandardMaterial({ color: '#163E69', metalness: 0.4, roughness: 0.3 })
  private mats: Materials
  private t = 0
  private dur = FLARE + LIFT_SEC
  private reduced = false
  private resolveOpen: (() => void) | null = null
  /** the question's triangles, raised out of the door as blocks (rebuilt whenever the overlay lays out) */
  private blocks: THREE.Mesh[] = []
  private marks = 1

  /** motif: the triangle the door's pattern is tiled from (the question's own figure, design units, y down) */
  constructor(mats: Materials, s: number, motif: [number, number][] | null = null) {
    this.s = s
    this.mats = mats
    this.group.position.set(0, 0, -s)
    this.lines = new THREE.MeshBasicMaterial({ color: NEON, transparent: true, depthWrite: false })
    this.buildFrame(mats)
    this.buildDoor(motif)
    this.group.add(this.door)
    const sh = new THREE.Mesh(new THREE.PlaneGeometry(7.6, 1.1).rotateX(-Math.PI / 2), mats.shadow)
    sh.position.set(0, 0.004, 0)
    this.group.add(sh)
    this.solids = [axisBox(0, CY, -s, W, CY, DEPTH / 2)]
    for (let i = 0; i < 3; i++) this.disks.push(this.makeDisk())
  }

  /** a fixed dark frame (two posts and a tall housing the door lifts into), its inner edges lined with neon; it
   *  never blocks the opening */
  private buildFrame(mats: Materials): void {
    const navy = mats.rail
    const bar = (x0: number, y0: number, x1: number, y1: number, m: THREE.Material, d: number, z = 0) => {
      const mesh = new THREE.Mesh(prismGeometry([x0, y0, x1, y0, x1, y1, x0, y1], d, 0.05), m)
      mesh.position.z = z
      this.group.add(mesh)
    }
    bar(-W - 0.32, 0, -W, H + 0.32, navy, 0.5)
    bar(W, 0, W + 0.32, H + 0.32, navy, 0.5)
    // the housing: deep enough to hide the lifted door and the blocks standing out of it
    bar(-W - 0.32, H, W + 0.32, H + LIFT + 0.3, navy, 0.78, 0.1)
    const neon = new THREE.MeshBasicMaterial({ color: NEON })
    const edge = stripGeometry([[-W - 0.02, 0, -W - 0.02, H + 0.02], [W + 0.02, 0, W + 0.02, H + 0.02], [-W - 0.02, H + 0.02, W + 0.02, H + 0.02]], 0.07, 0.495)
    this.group.add(new THREE.Mesh(edge, neon))
  }

  /** the door: one panel, and on its face the motif's tiling drawn in light (the triangle and its half-turn copy
   *  fill the plane, so the lines run in three directions), framed by a lit border. A door without a figure gets
   *  equilateral tiles. */
  private buildDoor(motif: [number, number][] | null): void {
    const panel = new THREE.Mesh(prismGeometry([-W, 0, W, 0, W, H, -W, H], DEPTH, 0.04), PANEL)
    this.door.add(panel)
    const m = motif ?? [[0, 0.866], [0.5, 0], [1, 0.866]]
    let pts = m.map(([x, y]) => [x, -y])
    const ar = Math.abs((pts[1][0] - pts[0][0]) * (pts[2][1] - pts[0][1]) - (pts[2][0] - pts[0][0]) * (pts[1][1] - pts[0][1])) / 2
    const k = Math.sqrt(0.8 / Math.max(1e-6, ar))
    pts = pts.map(([x, y]) => [x * k, y * k])
    const [A, B, C] = pts, u = [B[0] - A[0], B[1] - A[1]], v = [C[0] - A[0], C[1] - A[1]], d = [v[0] - u[0], v[1] - u[1]]
    const ox = -(u[0] + v[0]) / 3, oy = CY - (u[1] + v[1]) / 3
    const inset = 0.12, segs: number[][] = []
    const family = (step: number[], dir: number[]) => {
      for (let i = -16; i <= 16; i++) {
        const bx = ox + step[0] * i, by = oy + step[1] * i
        const c = clipSeg(bx - dir[0] * 30, by - dir[1] * 30, bx + dir[0] * 30, by + dir[1] * 30, -W + inset, inset, W - inset, H - inset)
        if (c && Math.hypot(c[2] - c[0], c[3] - c[1]) > 0.05) segs.push(c)
      }
    }
    family(v, u); family(u, v); family(u, d)
    const b = inset - 0.05
    segs.push([-W + b, b, W - b, b], [W - b, b, W - b, H - b], [W - b, H - b, -W + b, H - b], [-W + b, H - b, -W + b, b])
    this.door.add(new THREE.Mesh(stripGeometry(segs, LINE_W, DEPTH / 2 + 0.006), this.lines))
  }

  /** raise the question's figures out of the door: each outline (page px, as the overlay laid it out) is unprojected
   *  onto the block's front plane, so the block sits exactly under the drawn lines; it rises out of the wall */
  setBlocks(view: View, outlines: [number, number][][]): void {
    for (const b of this.blocks) { this.door.remove(b); b.geometry.dispose() }
    this.blocks = []
    if (this.state !== 'closed') return
    const z = -this.s + BLOCK_FRONT
    for (const o of outlines) {
      const pts: number[] = []
      for (const [x, y] of o) { view.unprojectToZ(x, y, z, _p); pts.push(_p.x, _p.y) }
      const geo = prismGeometry(pts, BLOCK_DEPTH, 0.04)
      geo.translate(0, 0, BLOCK_FRONT - BLOCK_DEPTH / 2)
      const mesh = new THREE.Mesh(geo, BLOCK)
      this.door.add(mesh)
      this.blocks.push(mesh)
      mesh.position.z = -BLOCK_DEPTH
      gsap.to(mesh.position, { z: 0, duration: Motion.reduced ? 0 : 0.42, ease: 'back.out(1.6)', delay: 0.15 })
    }
    if (BLOCK.envMap !== this.mats.env) { BLOCK.envMap = this.mats.env; BLOCK.needsUpdate = true }
    if (PANEL.envMap !== this.mats.env) { PANEL.envMap = this.mats.env; PANEL.needsUpdate = true }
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

  /** the pattern glows while the door waits; under the question it dims almost away (nothing behind the diagram or
   *  the buttons), and it flares back as the door opens */
  setMarks(visible: boolean): void { this.marks = visible ? 1 : 0.14; this.lines.opacity = this.marks; this.lines.color.set(NEON) }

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
    return new Promise(resolve => { this.resolveOpen = resolve })
  }

  /** the door at opening time t: the pattern flares white-hot, then the whole door lifts into the housing */
  private pose(t: number): void {
    if (this.reduced) { this.door.position.y = LIFT * easeIO(clamp01(t / this.dur)); return }
    const f = clamp01(t / FLARE)
    this.lines.opacity = this.marks + (1 - this.marks) * f
    this.lines.color.set(NEON).lerp(_white, Math.sin(Math.PI * clamp01(t / (FLARE * 2))) * 0.75)
    this.door.position.y = LIFT * easeIO(clamp01((t - FLARE) / LIFT_SEC))
  }
  /** jump straight to the open pose (dev jump, run retry) */
  setOpen(): void {
    this.t = this.dur
    this.door.position.y = LIFT
    this.lines.opacity = 1; this.lines.color.set(NEON)
    this.state = 'open'
    this.resolveOpen?.(); this.resolveOpen = null
  }
  setClosed(): void {
    this.t = 0
    this.door.position.y = 0
    this.lines.opacity = this.marks; this.lines.color.set(NEON)
    this.resolveOpen = null
    this.state = 'closed'
  }
  /** the door has left the travel corridor: the opening is clear */
  verifyOpen(): boolean { return this.state === 'open' && this.door.position.y >= CLEAR_TOP }
  /** how far the opening has gone (0..1) */
  openAmount(): number { return this.state === 'open' ? 1 : this.state === 'closed' ? 0 : Math.min(1, this.t / this.dur) }
  update(dt: number, reduced = false): void {
    if (this.state !== 'opening') return
    if (this.t === 0) { this.reduced = reduced; this.dur = reduced ? 0.35 : FLARE + LIFT_SEC }
    this.t += dt
    this.pose(Math.min(this.t, this.dur))
    if (this.t >= this.dur) { this.state = 'open'; this.lines.opacity = 1; this.lines.color.set(NEON); this.resolveOpen?.(); this.resolveOpen = null }
  }
}
const _p = new THREE.Vector3(), _cam = new THREE.Vector3(), _d = new THREE.Vector3(), _ax = new THREE.Vector3(), _ay = new THREE.Vector3(), _az = new THREE.Vector3(), _s = new THREE.Vector3(), _q = new THREE.Quaternion()
const _white = new THREE.Color('#FFFFFF')
