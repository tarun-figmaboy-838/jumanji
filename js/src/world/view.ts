// One renderer, one camera. Field of view: 55 degrees vertical in landscape (the brief). On narrow screens the view
// widens so the 7 m track stays readable, and at a stopped gate it is fitted so the whole 7.1 x 3.4 m gate (and
// open sky beside it) shows on every screen shape. Resolution adapts to frame time; DPR starts at min(dpr, 2).
import * as THREE from 'three'
import { EYE, GATE_STOP } from '../core/route.ts'
import { BENDS } from './bend.ts'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'

const DEG = Math.PI / 180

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
  onResize: (() => void) | null = null
  /** the neon glow: a bloom pass at half resolution. Off on small or slow devices, and switched off for good when the
   *  frame rate stays low even at the lowest resolution */
  private composer: EffectComposer | null = null
  private bloom: UnrealBloomPass | null = null
  private glowSlow = 0

  constructor(canvas: HTMLCanvasElement) {
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', alpha: false, stencil: false })
    if (!renderer.getContext()) throw new Error('no webgl')
    this.renderer = renderer
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.NeutralToneMapping
    renderer.toneMappingExposure = 1.0
    this.maxDpr = Math.min(window.devicePixelRatio || 1, 2)
    this.minDpr = Math.min(1, this.maxDpr)
    this.dpr = this.maxDpr
    this.camera = new THREE.PerspectiveCamera(55, 16 / 9, 0.08, 1400)
    this.camera.position.set(0, EYE, 0)
    this.camera.rotation.order = 'YXZ' // yaw, then pitch, then the bank
    this.resize()
    window.addEventListener('resize', () => this.resize())
    window.addEventListener('orientationchange', () => setTimeout(() => this.resize(), 120))
  }

  /** turn the neon glow on (WebGL2 only: its buffers are multisampled so edges stay smooth) */
  enableGlow(): void {
    if (this.composer || !this.renderer.capabilities.isWebGL2) return
    const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 })
    const c = new EffectComposer(this.renderer, rt)
    c.addPass(new RenderPass(this.scene, this.camera))
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.5, 0.35, 0.86)
    c.addPass(this.bloom)
    c.addPass(new OutputPass())
    this.composer = c
    this.sizeGlow()
  }
  private disableGlow(): void {
    if (!this.composer) return
    this.composer.dispose(); this.bloom?.dispose()
    this.composer = null; this.bloom = null
  }
  get glowing(): boolean { return this.composer !== null }
  /** with the glow on, the scene draws into a buffer (no tone mapping there): programs must be built for that */
  private aim(): void { this.renderer.setRenderTarget(this.composer ? this.composer.readBuffer : null) }
  /** build every shader program the scene uses now, for where it will really be drawn */
  compile(): void {
    this.aim()
    this.renderer.compile(this.scene, this.camera)
    this.renderer.setRenderTarget(null)
  }
  private sizeGlow(): void {
    if (!this.composer) return
    this.composer.setPixelRatio(this.dpr)
    this.composer.setSize(this.width, this.height)
    // the glow itself is soft: half resolution is plenty
    this.bloom?.resolution.set(Math.round(this.width * this.dpr / 2), Math.round(this.height * this.dpr / 2))
  }

  get aspect(): number { return this.width / this.height }

  runFov(): number {
    const a = this.aspect
    if (a >= 1.2) return 55
    return Math.min(80, (2 * Math.atan(Math.tan(27.5 * DEG) * (1.2 / a))) / DEG)
  }
  /** vertical FOV that fits the gate (3.4 m tall, eye at its middle) with 0.6 m of sky either side */
  gateFov(): number {
    const a = this.aspect
    const tanV = Math.max((1.7 + 0.25) / GATE_STOP, (3.55 + 0.6) / GATE_STOP / a)
    return Math.min(80, Math.max(43.8, (2 * Math.atan(tanV)) / DEG))
  }
  updateFov(): void {
    const f = this.runFov() + (this.gateFov() - this.runFov()) * this.gateBlend
    if (Math.abs(this.camera.fov - f) > 1e-4) { this.camera.fov = f; this.camera.updateProjectionMatrix() }
  }

  resize(): void {
    const w = Math.max(1, window.innerWidth), h = Math.max(1, window.innerHeight)
    this.width = w; this.height = h
    this.renderer.setPixelRatio(this.dpr)
    this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    this.updateFov()
    this.sizeGlow()
    this.onResize?.()
  }

  /** frame-time driven resolution: drop when slow, recover slowly when there is headroom */
  adapt(dtReal: number): void {
    this.fpsAcc += dtReal; this.fpsN++
    if (this.fpsAcc >= 0.5) { this.fps = this.fpsN / this.fpsAcc; this.fpsAcc = 0; this.fpsN = 0 }
    if (dtReal > 0.25) return // a hitch (tab switch, GC): ignore
    if (dtReal > 1 / 42) { this.slow += dtReal; this.fast = 0 } else if (dtReal < 1 / 57) { this.fast += dtReal; this.slow = Math.max(0, this.slow - dtReal * 0.5) }
    if (this.slow > 1.2 && this.composer && this.dpr <= this.minDpr * 1.05 && (this.glowSlow += 1) >= 2) { this.disableGlow(); this.slow = 0 }
    else if (this.slow > 1.2 && this.dpr > this.minDpr) { this.setDpr(this.dpr * 0.85); this.slow = 0 }
    else if (this.slow > 1.2) this.slow = 0
    else if (this.fast > 6 && this.dpr < this.maxDpr) { this.setDpr(Math.min(this.maxDpr, this.dpr * 1.1)); this.fast = 0 }
  }
  private setDpr(d: number): void {
    this.dpr = Math.max(this.minDpr, Math.min(this.maxDpr, d))
    this.renderer.setPixelRatio(this.dpr)
    this.renderer.setSize(this.width, this.height, false)
    this.sizeGlow()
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
      const t = this.composer?.readBuffer // a render target keeps its own scissor
      if (t) { t.scissor.set(0, 0, 1, 1); t.scissorTest = true }
      this.aim()
      r.setScissorTest(true); r.setScissor(0, 0, 1, 1)
      r.render(this.scene, this.camera)
      r.setScissorTest(false)
      if (t) t.scissorTest = false
      r.setRenderTarget(null)
      for (const [o, v, f] of saved) { o.visible = v; o.frustumCulled = f }
    }
    if (this.composer) this.composer.render()
    else this.renderer.render(this.scene, this.camera)
  }
}
const _v = new THREE.Vector3(), _q = new THREE.Vector3()
