// One renderer, one camera, no post-processing (no full-screen bloom: light comes from the fixtures themselves).
// Field of view: 55 degrees vertical in landscape (the brief); on narrow screens the view widens so the 7.6 m tunnel
// stays readable. At a stopped gate it is fitted to the wall: in landscape the wall fills about 89 % of the width; in
// portrait (and near-square screens) the wall from just under its foot to its top fills the screen's height instead.
// The camera stays level there: the frustum is shifted up (an off-axis lens), not pitched, so nothing tilts and the
// rows get the screen's whole height. The opening flight sets its own lens (48-60 degrees, widened the same way on
// narrow screens).
// Resolution adapts to frame time; DPR starts at min(dpr, 2).
import * as THREE from 'three'
import { EYE, GATE_STOP, WALL_HALF_W, WALL_H } from '../core/route.ts'
import { BENDS } from './bend.ts'

const DEG = Math.PI / 180
/** the band the portrait gate lens frames: from this far under the floor (room for the feedback line) to above the
 *  wall's top (metres) */
const FIT_LO = -0.22, FIT_TOP = 0.08

export class View {
  readonly renderer: THREE.WebGLRenderer
  readonly scene = new THREE.Scene()
  readonly camera: THREE.PerspectiveCamera
  width = 1
  height = 1
  dpr = 1
  private maxDpr = 2
  /** never under one pixel per CSS pixel: lower looked pixelated */
  private minDpr = 1
  private slow = 0
  private fast = 0
  fps = 60
  private fpsAcc = 0
  private fpsN = 0
  /** 0 = run view, 1 = gate-fitted view */
  gateBlend = 0
  /** the opening flight's own lens (vertical degrees, landscape), or null */
  flightFov: number | null = null
  onResize: (() => void) | null = null

  constructor(canvas: HTMLCanvasElement) {
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', alpha: false, stencil: false })
    if (!renderer.getContext()) throw new Error('no webgl')
    this.renderer = renderer
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.NeutralToneMapping
    renderer.toneMappingExposure = 1.0
    this.maxDpr = Math.min(window.devicePixelRatio || 1, 2)
    // a dense screen never falls below 1.5x (1x there reads as blurred, pixelated edges)
    this.minDpr = Math.min(this.maxDpr, Math.max(1, this.maxDpr * 0.75))
    this.dpr = this.maxDpr
    this.camera = new THREE.PerspectiveCamera(55, 16 / 9, 0.08, 1400)
    this.camera.position.set(0, EYE, 0)
    this.camera.rotation.order = 'YXZ' // yaw, then pitch, then the bank
    this.resize()
    window.addEventListener('resize', () => this.resize())
    window.addEventListener('orientationchange', () => setTimeout(() => this.resize(), 120))
  }

  /** build every shader program the scene uses now */
  compile(): void { this.renderer.compile(this.scene, this.camera) }

  get aspect(): number { return this.width / this.height }

  /** a landscape lens widened on narrow screens (the same horizontal reach below 1.2:1) */
  private widen(fov: number): number {
    const a = this.aspect
    if (a >= 1.2) return fov
    return Math.min(80, (2 * Math.atan(Math.tan((fov / 2) * DEG) * (1.2 / a))) / DEG)
  }
  runFov(): number { return this.flightFov ?? this.widen(55) }
  /** the gate fit, the camera level and square to the wall: on a landscape screen the whole face shows, its width
   *  (at 89 % of the screen at most) and its height band both; on a portrait screen the band fills the height and the
   *  wall runs off both sides. The lens is shifted up by `shift` (a fraction of the half-height) to centre the band,
   *  so the camera never pitches and the face stays square on screen */
  gateLens(): { fov: number; shift: number } {
    const tanW = WALL_HALF_W / 0.89 / GATE_STOP / this.aspect
    const lo = FIT_LO, hi = WALL_H + FIT_TOP
    const tanH = (hi - lo) / 2 / GATE_STOP
    const tan = this.aspect >= 1 ? Math.max(tanW, tanH) : tanH
    return { fov: (2 * Math.atan(tan)) / DEG, shift: ((hi + lo) / 2 - EYE) / GATE_STOP / tan }
  }
  private shift = 0
  updateFov(): void {
    const g = this.gateLens()
    const f = this.runFov() + (g.fov - this.runFov()) * this.gateBlend
    const sh = g.shift * this.gateBlend
    if (Math.abs(this.camera.fov - f) < 1e-4 && Math.abs(this.shift - sh) < 1e-5) return
    this.camera.fov = f
    this.shift = sh
    // the frustum moves up by sh half-heights: a view offset of -sh/2 of the full height (no pitch)
    if (sh > 1e-5) this.camera.setViewOffset(this.width, this.height, 0, (-sh / 2) * this.height, this.width, this.height)
    else if (this.camera.view?.enabled) this.camera.clearViewOffset()
    this.camera.updateProjectionMatrix()
  }
  /** the flight's lens for this screen (vertical degrees) */
  flightLens(fov: number): number { return this.widen(fov) }

  resize(): void {
    const w = Math.max(1, window.innerWidth), h = Math.max(1, window.innerHeight)
    this.width = w; this.height = h
    this.renderer.setPixelRatio(this.dpr)
    this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h
    this.shift = -1 // the view offset is in pixels: always rebuilt after a resize
    this.camera.updateProjectionMatrix()
    this.updateFov()
    this.onResize?.()
  }

  /** frame-time driven resolution: drop when slow, recover slowly when there is headroom */
  adapt(dtReal: number): void {
    this.fpsAcc += dtReal; this.fpsN++
    if (this.fpsAcc >= 0.5) { this.fps = this.fpsN / this.fpsAcc; this.fpsAcc = 0; this.fpsN = 0 }
    if (dtReal > 0.25) return // a hitch (tab switch, GC): ignore
    if (dtReal > 1 / 42) { this.slow += dtReal; this.fast = 0 } else if (dtReal < 1 / 57) { this.fast += dtReal; this.slow = Math.max(0, this.slow - dtReal * 0.5) }
    if (this.slow > 2 && this.dpr > this.minDpr) { this.setDpr(this.dpr * 0.9); this.slow = 0 }
    else if (this.slow > 2) this.slow = 0
    else if (this.fast > 3 && this.dpr < this.maxDpr) { this.setDpr(Math.min(this.maxDpr, this.dpr * 1.1)); this.fast = 0 }
  }
  private setDpr(d: number): void {
    this.dpr = Math.max(this.minDpr, Math.min(this.maxDpr, d))
    this.renderer.setPixelRatio(this.dpr)
    this.renderer.setSize(this.width, this.height, false)
  }

  /** world point -> CSS pixels (x, y) and whether it is in front of the camera */
  project(p: THREE.Vector3, out = { x: 0, y: 0, z: 0, front: false }): { x: number; y: number; z: number; front: boolean } {
    const q = _q.copy(p)
    BENDS.current?.apply(q, this.camera.position.z) // where the curving course draws it
    const v = _v.copy(q).applyMatrix4(this.camera.matrixWorldInverse)
    out.front = v.z < -this.camera.near
    _v.copy(q).project(this.camera)
    out.x = (_v.x + 1) / 2 * this.width
    out.y = (1 - _v.y) / 2 * this.height
    out.z = -v.z
    return out
  }
  /** CSS pixel -> point on the plane z = planeZ (world) */
  unprojectToZ(x: number, y: number, planeZ: number, out = new THREE.Vector3()): THREE.Vector3 {
    _v.set((x / this.width) * 2 - 1, -(y / this.height) * 2 + 1, 0.5).unproject(this.camera)
    const o = this.camera.position
    const dz = _v.z - o.z
    const t = Math.abs(dz) < 1e-9 ? 0 : (planeZ - o.z) / dz
    return out.set(o.x + (_v.x - o.x) * t, o.y + (_v.y - o.y) * t, planeZ)
  }
  /** pixels per metre at a distance d in front of the camera */
  pxPerMetre(d: number): number {
    return this.height / (2 * d * Math.tan((this.camera.fov * DEG) / 2))
  }

  /** roots waiting to be warmed: uploaded to the GPU ahead of time, one per frame */
  private warm: THREE.Object3D[] = []
  /** upload these (and everything under them) before they are needed: a whole room is ~130 buffers, and the frame it
   *  first appears in would stall while they upload (most on slow phones). Each is drawn once, all of it, into a single
   *  pixel just before a real frame covers it (same programs as the screen: nothing new compiles). */
  prewarm(roots: (THREE.Object3D | null | undefined)[]): void { for (const r of roots) if (r && !this.warm.includes(r)) this.warm.push(r) }
  render(): void {
    const root = this.warm.shift()
    if (root) {
      const saved: [THREE.Object3D, boolean, boolean][] = []
      root.traverse(o => { saved.push([o, o.visible, o.frustumCulled]); o.visible = true; o.frustumCulled = false })
      const r = this.renderer
      r.setScissorTest(true); r.setScissor(0, 0, 1, 1)
      r.render(this.scene, this.camera)
      r.setScissorTest(false)
      for (const [o, v, f] of saved) { o.visible = v; o.frustumCulled = f }
    }
    this.renderer.render(this.scene, this.camera)
  }
}
const _v = new THREE.Vector3(), _q = new THREE.Vector3()
