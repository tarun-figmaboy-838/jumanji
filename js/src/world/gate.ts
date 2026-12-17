// A split gate from gate.glb (7.1 x 3.4 m), with its own AnimationMixer. DoorLeft and DoorRight play together once
// (LoopOnce, clampWhenFinished) and hold their last frame; each leaf travels 3.64 m outward in 0.6 s. The camera
// may move only after both clips have finished and both leaves are verified at +-3.64 m.
// The three answer switches are real solid disks standing just in front of the panels.
import * as THREE from 'three'
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { dress, type Materials } from './materials.ts'
import type { View } from './view.ts'
import { axisBox, type Box } from '../game/collide.ts'

export interface Disk { group: THREE.Group; face: THREE.Group; ring: THREE.Mesh; r: number; world: THREE.Vector3; press: number }

const DISK_Z = 0.34

export class GateModel {
  readonly group: THREE.Group
  readonly s: number
  readonly mixer: THREE.AnimationMixer
  private actions: THREE.AnimationAction[]
  private doors: THREE.Object3D[]
  private marks: THREE.Object3D[]
  readonly disks: Disk[] = []
  private ringMats: THREE.MeshStandardMaterial[] = []
  state: 'closed' | 'opening' | 'open' = 'closed'
  /** opaque leaves while closed (balls stop on them) */
  readonly solids: Box[]

  constructor(gltf: GLTF, mats: Materials, s: number) {
    this.s = s
    this.group = gltf.scene.clone(true)
    dress(this.group, mats)
    // the big inner face of each leaf becomes dark glass: the maths is drawn straight onto the gate
    const pearl = mats.byName('Pearl')
    for (const body of ['LeftBody', 'RightBody']) {
      this.group.getObjectByName(body)?.traverse(o => {
        const m = o as THREE.Mesh
        if (m.isMesh && m.material === pearl) m.material = mats.gateFace
      })
    }
    this.group.position.set(0, 0, -s)
    this.doors = [this.group.getObjectByName('DoorLeft')!, this.group.getObjectByName('DoorRight')!]
    this.marks = [this.group.getObjectByName('MarkLeft')!, this.group.getObjectByName('MarkRight')!]
    if (this.doors.some(d => !d) || this.marks.some(m => !m)) throw new Error('gate.glb is missing DoorLeft/DoorRight/MarkLeft/MarkRight')
    this.mixer = new THREE.AnimationMixer(this.group)
    const clip = (n: string) => { const c = gltf.animations.find(a => a.name === n); if (!c) throw new Error('gate.glb has no clip ' + n); return c }
    this.actions = [clip('DoorLeft'), clip('DoorRight')].map(c => {
      const a = this.mixer.clipAction(c)
      a.setLoop(THREE.LoopOnce, 1)
      a.clampWhenFinished = true
      return a
    })
    const sh = new THREE.Mesh(new THREE.PlaneGeometry(7.6, 1.1).rotateX(-Math.PI / 2), mats.shadow)
    sh.position.set(0, 0.004, 0)
    this.group.add(sh)
    this.solids = [axisBox(-1.76, 1.7, -s, 1.76, 1.7, 0.16), axisBox(1.76, 1.7, -s, 1.76, 1.7, 0.16)]
    for (let i = 0; i < 3; i++) this.disks.push(this.makeDisk(mats))
  }

  private makeDisk(mats: Materials): Disk {
    const group = new THREE.Group()
    const face = new THREE.Group()
    const base = new THREE.Mesh(new THREE.CylinderGeometry(1, 1.04, 0.16, 40).rotateX(Math.PI / 2), mats.disk)
    const ringMat = mats.diskRing.clone()
    this.ringMats.push(ringMat)
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.74, 0.085, 10, 48), ringMat)
    ring.position.z = 0.085
    const dot = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.06, 24).rotateX(Math.PI / 2), ringMat)
    dot.position.z = 0.09
    const collar = new THREE.Mesh(new THREE.TorusGeometry(1.02, 0.05, 8, 48), mats.byName('Pearl'))
    collar.position.z = 0.0
    face.add(base, ring, dot)
    group.add(face, collar)
    group.visible = false
    this.group.add(group)
    return { group, face, ring, r: 0.25, world: new THREE.Vector3(), press: 0 }
  }

  setMarks(visible: boolean): void { for (const m of this.marks) m.visible = visible }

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
  showDisks(on: boolean): void { for (const d of this.disks) { d.group.visible = on; d.face.position.z = 0; d.press = 0 } this.tintDisks(null) }
  /** colour all rings: null = neutral cyan */
  tintDisks(color: string | null, only = -1): void {
    this.ringMats.forEach((m, i) => {
      if (only >= 0 && i !== only) return
      const c = color ?? '#5FE3F0'
      m.color.set(c)
      m.emissive.set(color ? c : '#2FB8CC')
      m.emissiveIntensity = color ? 0.75 : 0.55
    })
  }
  /** retract the disks into the panels (0..1) */
  retractDisks(k: number): void { for (const d of this.disks) { d.group.position.z = DISK_Z * (1 - k); d.group.scale.setScalar(d.r * (1 - 0.5 * k)) } }

  open(): Promise<void> {
    if (this.state !== 'closed') return Promise.resolve()
    this.state = 'opening'
    return new Promise(resolve => {
      let left = 2
      const onDone = (e: { action: THREE.AnimationAction }) => {
        if (!this.actions.includes(e.action)) return
        if (--left > 0) return
        this.mixer.removeEventListener('finished', onDone as never)
        this.state = 'open'
        resolve()
      }
      this.mixer.addEventListener('finished', onDone as never)
      for (const a of this.actions) a.reset().play()
    })
  }
  /** jump straight to the open pose (checkpoint continue, run retry) */
  setOpen(): void {
    for (const a of this.actions) { a.reset().play(); a.time = a.getClip().duration }
    this.mixer.update(0)
    this.state = 'open'
  }
  setClosed(): void {
    for (const a of this.actions) a.stop()
    this.mixer.update(0)
    for (const d of this.doors) d.position.set(0, 0, 0)
    this.state = 'closed'
  }
  /** both leaves at least 3.64 m out: the opening is clear */
  verifyOpen(): boolean {
    return Math.abs(this.doors[0].position.x + 3.64) < 0.01 && Math.abs(this.doors[1].position.x - 3.64) < 0.01
  }
  /** how far the leaves have travelled (0..1) */
  openAmount(): number { return Math.min(1, Math.abs(this.doors[1].position.x) / 3.64) }
  update(dt: number): void { if (this.state === 'opening') this.mixer.update(dt) }
}
const _p = new THREE.Vector3()
