// Crystals (kite +3, twin-ring +5, star +10) from the kit's GLBs, and the three boosts built here: a solid faceted violet
// hexagonal prism (the HUD boost colour) with a glowing white symbol on its face (a clock for Focus, a radial mark for Burst,
// a loop for Flow). Amber stays reserved for mistakes. Pickups are small, opaque and faceted so they never read as breakable
// sheets. Each spins slowly about its own parent.
import * as THREE from 'three'
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { BoostKind, CrystalKind } from '../core/data.ts'
import type { PlacedBoost, PlacedCrystal } from '../core/route.ts'
import { dress, type Materials } from './materials.ts'
import { solidCrystal } from './crystal.ts'

const HIT_R: Record<CrystalKind, number> = { kite: 0.56, twin: 0.58, star: 0.68 }
const SCALE: Record<CrystalKind, number> = { kite: 1.12, twin: 1.1, star: 1.0 }

let haloTex: THREE.Texture | null = null
function halo(): THREE.Texture {
  if (haloTex) return haloTex
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const g = c.getContext('2d')!
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64)
  grd.addColorStop(0, 'rgba(255,255,255,0.75)')
  grd.addColorStop(0.4, 'rgba(255,255,255,0.22)')
  grd.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = grd
  g.fillRect(0, 0, 128, 128)
  haloTex = new THREE.CanvasTexture(c)
  haloTex.colorSpace = THREE.SRGBColorSpace
  return haloTex
}

const crystalMats = new Map<string, THREE.Material>()
function crystalMat(kind: string): THREE.Material {
  let m = crystalMats.get(kind)
  if (!m) { m = solidCrystal(kind === 'star' ? '#9A84FF' : kind === 'twin' ? '#5FB4FF' : '#2FCFE6', 0.6); crystalMats.set(kind, m) }
  return m
}

export class Crystal {
  readonly group = new THREE.Group()
  readonly spinner = new THREE.Group()
  readonly id: string
  readonly kind: CrystalKind
  readonly s: number
  readonly radius: number
  alive = true
  settled = false
  private vanish = -1
  private spin: number
  readonly glow: THREE.Sprite

  constructor(readonly data: PlacedCrystal, gltf: GLTF, mats: Materials) {
    this.id = data.id
    this.kind = data.kind
    this.s = data.s
    this.radius = HIT_R[data.kind]
    const model = gltf.scene.clone(true)
    dress(model, mats)
    // solid crystal, like every crystal in the game (one shared material per kind)
    const gm = crystalMat(data.kind)
    model.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) m.material = gm })
    this.spinner.add(model)
    this.spinner.scale.setScalar(SCALE[data.kind])
    this.group.add(this.spinner)
    const col = data.kind === 'star' ? '#B9AEFF' : data.kind === 'twin' ? '#8FE6FF' : '#7BF2E2'
    this.glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: halo(), color: col, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.8 }))
    this.glow.scale.setScalar(data.kind === 'star' ? 2.0 : 1.6)
    this.group.add(this.glow)
    this.group.position.set(data.xM, data.yM, -data.s)
    this.spin = 0.9 + ((data.id.charCodeAt(data.id.length - 1) * 37) % 10) / 20
  }
  update(dt: number, time: number): void {
    if (this.kind === 'star') this.spinner.rotation.y = Math.sin(time * 1.3 + this.s) * 0.45
    else this.spinner.rotation.y += dt * this.spin
    this.spinner.position.y = Math.sin(time * 1.7 + this.s) * 0.05
    if (this.vanish >= 0) {
      this.vanish += dt
      const k = Math.min(1, this.vanish / 0.18)
      this.spinner.scale.setScalar(SCALE[this.kind] * (1 + k * 0.6))
      ;(this.glow.material as THREE.SpriteMaterial).opacity = 0.8 * (1 - k)
      this.spinner.visible = k < 0.6
      if (k >= 1) { this.group.visible = false; this.vanish = -1 }
    }
  }
  collect(): void { this.alive = false; this.vanish = 0 }
  reset(): void {
    this.alive = true; this.settled = false; this.vanish = -1
    this.group.visible = true; this.spinner.visible = true
    this.spinner.scale.setScalar(SCALE[this.kind])
    ;(this.glow.material as THREE.SpriteMaterial).opacity = 0.8
  }
}

function symbol(kind: BoostKind): THREE.BufferGeometry[] {
  const tube = (pts: THREE.Vector3[], closed = false, r = 0.028) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, closed), closed ? 48 : 16, r, 6, closed)
  const out: THREE.BufferGeometry[] = []
  if (kind === 'focus') {
    // a clock: twelve hour marks round a centre, the hands at ten past (no outline round it)
    for (let i = 0; i < 12; i++) out.push(new THREE.SphereGeometry(i % 3 ? 0.022 : 0.036, 8, 6).translate(0, 0.22, 0).rotateZ((i / 12) * Math.PI * 2))
    out.push(new THREE.CylinderGeometry(0.03, 0.03, 0.16, 8).translate(0, 0.08, 0))
    out.push(new THREE.CylinderGeometry(0.03, 0.03, 0.12, 8).translate(0, 0.06, 0).rotateZ(-Math.PI / 2.2))
    out.push(new THREE.SphereGeometry(0.05, 10, 8))
  } else if (kind === 'burst') {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2
      out.push(new THREE.CylinderGeometry(0.028, 0.018, i % 2 ? 0.12 : 0.18, 8).translate(0, 0.14 + (i % 2 ? 0.06 : 0.09), 0).rotateZ(a))
    }
    out.push(new THREE.SphereGeometry(0.07, 14, 10))
  } else {
    const pts: THREE.Vector3[] = []
    for (let i = 0; i < 40; i++) { const t = (i / 40) * Math.PI * 2; const d = 1 + Math.sin(t) ** 2; pts.push(new THREE.Vector3((0.26 * Math.cos(t)) / d, (0.26 * Math.sin(t) * Math.cos(t)) / d * 1.3, 0)) }
    out.push(tube(pts, true, 0.03))
  }
  return out
}

export class BoostRing {
  readonly group = new THREE.Group()
  readonly id: string
  readonly kind: BoostKind
  readonly s: number
  readonly radius = 0.62
  alive = true
  enabled = true
  private mats: THREE.MeshStandardMaterial[] = []
  private vanish = -1

  constructor(readonly data: PlacedBoost, mats: Materials) {
    this.id = data.id
    this.kind = data.kind
    this.s = data.s
    const bodyMat = new THREE.MeshStandardMaterial({ color: '#8E80F5', metalness: 0.35, roughness: 0.16, flatShading: true, emissive: new THREE.Color('#3A2E9A'), emissiveIntensity: 0.6, envMap: mats.env, transparent: true })
    const symMat = new THREE.MeshStandardMaterial({ color: '#F1FAFF', metalness: 0.2, roughness: 0.25, emissive: new THREE.Color('#BFF6FF'), emissiveIntensity: 0.8, envMap: mats.env, transparent: true })
    this.mats.push(bodyMat, symMat)
    // a six-sided prism, its front face narrower than its back so the rim reads as bevelled facets
    const body = new THREE.CylinderGeometry(0.44, 0.56, 0.2, 6)
    body.rotateX(Math.PI / 2)
    body.rotateZ(Math.PI / 6)
    this.group.add(new THREE.Mesh(body, bodyMat))
    for (const g of symbol(data.kind)) { const sym = new THREE.Mesh(g, symMat); sym.position.z = 0.13; this.group.add(sym) }
    this.group.position.set(data.xM, data.yM, -data.s)
  }
  setEnabled(on: boolean): void {
    this.enabled = on
    for (const m of this.mats) { m.opacity = on ? 1 : 0.3; m.needsUpdate = true }
  }
  update(dt: number, time: number): void {
    this.group.rotation.y = Math.sin(time * 1.1 + this.s) * 0.35
    this.group.position.y = this.data.yM + Math.sin(time * 1.6) * 0.04
    if (this.vanish >= 0) {
      this.vanish += dt
      const k = Math.min(1, this.vanish / 0.22)
      this.group.scale.setScalar(1 + k * 0.5)
      for (const m of this.mats) m.opacity = 1 - k
      if (k >= 1) { this.group.visible = false; this.vanish = -1 }
    }
  }
  collect(): void { this.alive = false; this.vanish = 0 }
  reset(enabled: boolean): void {
    this.alive = true; this.vanish = -1
    this.group.visible = true; this.group.scale.setScalar(1)
    this.setEnabled(enabled)
  }
}
