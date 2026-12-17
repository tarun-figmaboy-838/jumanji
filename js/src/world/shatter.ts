// Glass destruction, driven by the real contact point. Timeline per hit (ms after contact):
//    0 -  45  uneven radial fissures grow out from the hit (sheet-local crack lines)
//   45        the sheet is swapped for its fracture cells, still in place (thin extruded rims)
//   ~60 - 100 the innermost cells leave: a small hole is open by 100 ms
//  100 - 250  every other cell detaches, nearest first: the whole sheet or arm is clear by 250 ms
//        750  every fragment has faded and is retired
// 12-24 cells per hit, launched forward and sideways (away from the route) with a little spin and gravity.
// Slots are pooled: each is one draw call whose vertices are rewritten on the CPU each frame.
import * as THREE from 'three'
import { fracture, mulberry32, type Cell } from '../game/fracture.ts'
import type { Materials } from './materials.ts'

const MAX_CELLS = 24
const MAX_POLY = 12
const VERTS_PER_CELL = (MAX_POLY - 2) * 3 * 2 + MAX_POLY * 6
const SLOT_VERTS = MAX_CELLS * VERTS_PER_CELL

interface Frag {
  n: number            // vertex count used
  local: Float32Array  // vertex positions relative to the cell centre (sheet axes)
  nrm: Float32Array    // normals (sheet axes)
  pos: THREE.Vector3
  q: THREE.Quaternion
  vel: THREE.Vector3
  spin: THREE.Vector3
  release: number      // seconds after contact
  moving: boolean
}

interface Slot {
  mesh: THREE.Mesh
  geo: THREE.BufferGeometry
  mat: THREE.MeshStandardMaterial
  lines: THREE.LineSegments
  lineMat: THREE.LineBasicMaterial
  lineCount: number
  frags: Frag[]
  t: number
  active: boolean
  swapAt: number
  onSwap: (() => void) | null
}

export interface ShatterSource {
  sheet: THREE.Object3D      // world matrix of the sheet (centre, axes)
  w: number; h: number; t: number
  /** prism outline (sheet-local, convex): shards are cut to it */
  shape?: number[]
}

export class Shatter {
  private slots: Slot[] = []
  private next = 0
  reduced = false
  private rnd = mulberry32(99)

  constructor(scene: THREE.Scene, mats: Materials, count = 8) {
    for (let i = 0; i < count; i++) {
      const geo = new THREE.BufferGeometry()
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SLOT_VERTS * 3), 3).setUsage(THREE.DynamicDrawUsage))
      geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(SLOT_VERTS * 3), 3).setUsage(THREE.DynamicDrawUsage))
      geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(SLOT_VERTS * 3), 3).setUsage(THREE.DynamicDrawUsage))
      geo.setDrawRange(0, 0)
      const mat = mats.shard.clone()
      mat.envMap = mats.env
      const mesh = new THREE.Mesh(geo, mat)
      mesh.frustumCulled = false
      mesh.visible = false
      mesh.renderOrder = 3
      const lg = new THREE.BufferGeometry()
      lg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(160 * 2 * 3), 3).setUsage(THREE.DynamicDrawUsage))
      const lineMat = new THREE.LineBasicMaterial({ color: '#F4FFFF', transparent: true, opacity: 0.95, depthWrite: false })
      const lines = new THREE.LineSegments(lg, lineMat)
      lines.frustumCulled = false
      lines.visible = false
      lines.renderOrder = 4
      scene.add(mesh, lines)
      this.slots.push({ mesh, geo, mat, lines, lineMat, lineCount: 0, frags: [], t: 0, active: false, swapAt: 0.045, onSwap: null })
    }
  }

  setEnv(env: THREE.Texture | null): void { for (const s of this.slots) { s.mat.envMap = env; s.mat.needsUpdate = true } }

  /**
   * Break a sheet at a world point. `push` is the travel direction of whatever hit it (ball or player);
   * `away` pushes fragments off the route. onSwap fires when the intact sheet must disappear (45 ms).
   */
  spawn(src: ShatterSource, hitWorld: THREE.Vector3, push: THREE.Vector3, seed: number, onSwap: () => void, crash = false): void {
    const slot = this.slots[this.next]
    this.next = (this.next + 1) % this.slots.length
    if (slot.active) slot.onSwap?.()
    src.sheet.updateWorldMatrix(true, false)
    const M = src.sheet.matrixWorld
    const inv = _m.copy(M).invert()
    const local = _v.copy(hitWorld).applyMatrix4(inv)
    const fr = fracture(src.w, src.h, local.x, local.y, seed, 12, 24, src.shape)
    const sheetQ = new THREE.Quaternion()
    const sheetP = new THREE.Vector3()
    M.decompose(sheetP, sheetQ, _s)
    const half = src.t / 2
    const maxD = fr.cells.reduce((a, c) => Math.max(a, c.dist), 0.001)
    slot.frags = fr.cells.slice(0, MAX_CELLS).map(c => this.makeFrag(c, half, M, sheetQ, fr.hx, fr.hy, maxD, push, crash))
    // crack lines in world space (drawn progressively)
    const lp = slot.lines.geometry.getAttribute('position') as THREE.BufferAttribute
    let k = 0
    for (const cr of fr.cracks) {
      if (k >= 160) break
      _a.set(cr[0], cr[1], half + 0.004).applyMatrix4(M)
      _b.set(cr[2], cr[3], half + 0.004).applyMatrix4(M)
      lp.setXYZ(k * 2, _a.x, _a.y, _a.z)
      lp.setXYZ(k * 2 + 1, _b.x, _b.y, _b.z)
      k++
    }
    lp.needsUpdate = true
    slot.lineCount = k
    slot.lines.geometry.setDrawRange(0, 0)
    slot.lines.visible = true
    slot.lineMat.opacity = 0.95
    slot.t = 0
    slot.active = true
    slot.swapAt = this.reduced ? 0.02 : 0.045
    slot.onSwap = onSwap
    slot.mesh.visible = false
    slot.mat.opacity = 1
    // solid shards in the deep shade of the obstacle they broke from
    const tint = ((src.sheet as THREE.Mesh).material as THREE.ShaderMaterial).uniforms?.uTint?.value as THREE.Color | undefined
    if (tint) slot.mat.color.setRGB(Math.pow(tint.r, 1.8), Math.pow(tint.g, 1.8), Math.pow(tint.b, 1.8), THREE.LinearSRGBColorSpace)
    this.writeSlot(slot)
  }

  private makeFrag(c: Cell, half: number, M: THREE.Matrix4, sheetQ: THREE.Quaternion, hx: number, hy: number, maxD: number, push: THREE.Vector3, crash: boolean): Frag {
    const n = Math.min(MAX_POLY, c.pts.length / 2)
    const pts: number[] = []
    for (let i = 0; i < n; i++) pts.push(c.pts[i * 2] - c.cx, c.pts[i * 2 + 1] - c.cy)
    const verts: number[] = [], nrms: number[] = []
    const th = half * 0.9
    // front and back faces (fan) and the thin rim (sides)
    for (const side of [1, -1]) {
      for (let i = 1; i < n - 1; i++) {
        const idx = side > 0 ? [0, i, i + 1] : [0, i + 1, i]
        for (const j of idx) { verts.push(pts[j * 2], pts[j * 2 + 1], side * th); nrms.push(0, 0, side) }
      }
    }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n
      const x0 = pts[i * 2], y0 = pts[i * 2 + 1], x1 = pts[j * 2], y1 = pts[j * 2 + 1]
      const ex = x1 - x0, ey = y1 - y0, l = Math.hypot(ex, ey) || 1
      const nx = ey / l, ny = -ex / l
      const quad = [[x0, y0, th], [x1, y1, th], [x1, y1, -th], [x0, y0, th], [x1, y1, -th], [x0, y0, -th]]
      for (const q of quad) { verts.push(q[0], q[1], q[2]); nrms.push(nx, ny, 0) }
    }
    const pos = new THREE.Vector3(c.cx, c.cy, 0).applyMatrix4(M)
    const r = this.rnd
    // outward in the sheet plane, forward along the hit, and off the route sideways
    const out = new THREE.Vector3(c.cx - hx, c.cy - hy, 0)
    if (out.lengthSq() < 1e-6) out.set(r() - 0.5, r() - 0.5, 0)
    out.normalize().applyQuaternion(sheetQ)
    const near = 1 - c.dist / maxD
    const vel = out.multiplyScalar(1.2 + near * 2.2 + r() * 0.8)
    vel.addScaledVector(push, (crash ? 2.6 : 1.4) + r() * 1.6)
    vel.x += Math.sign(pos.x || r() - 0.5) * (0.6 + r() * 1.0)
    vel.y += 0.5 + r() * 0.8
    const spin = new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize().multiplyScalar(4 + r() * 8)
    const release = c.ring === 0 ? 0.06 + r() * 0.035 : 0.1 + 0.15 * Math.min(1, c.dist / maxD)
    return { n: verts.length / 3, local: new Float32Array(verts), nrm: new Float32Array(nrms), pos, q: sheetQ.clone(), vel, spin, release: this.reduced ? release * 0.6 : release, moving: false }
  }

  private writeSlot(s: Slot): void {
    const P = s.geo.getAttribute('position') as THREE.BufferAttribute
    const N = s.geo.getAttribute('normal') as THREE.BufferAttribute
    const C = s.geo.getAttribute('color') as THREE.BufferAttribute
    const pa = P.array as Float32Array, na = N.array as Float32Array, ca = C.array as Float32Array
    let o = 0
    for (const f of s.frags) {
      const faces = f.n - (f.n - 0) // all
      for (let i = 0; i < faces; i++) {
        _v.set(f.local[i * 3], f.local[i * 3 + 1], f.local[i * 3 + 2]).applyQuaternion(f.q).add(f.pos)
        _n.set(f.nrm[i * 3], f.nrm[i * 3 + 1], f.nrm[i * 3 + 2]).applyQuaternion(f.q)
        pa[o * 3] = _v.x; pa[o * 3 + 1] = _v.y; pa[o * 3 + 2] = _v.z
        na[o * 3] = _n.x; na[o * 3 + 1] = _n.y; na[o * 3 + 2] = _n.z
        const rim = Math.abs(f.nrm[i * 3 + 2]) < 0.5
        ca[o * 3] = rim ? 1.25 : 0.62; ca[o * 3 + 1] = rim ? 1.3 : 0.95; ca[o * 3 + 2] = rim ? 1.3 : 1.0
        o++
      }
    }
    s.geo.setDrawRange(0, o)
    P.needsUpdate = true; N.needsUpdate = true; C.needsUpdate = true
    P.clearUpdateRanges(); P.addUpdateRange(0, o * 3)
    N.clearUpdateRanges(); N.addUpdateRange(0, o * 3)
    C.clearUpdateRanges(); C.addUpdateRange(0, o * 3)
  }

  update(dt: number): void {
    for (const s of this.slots) {
      if (!s.active) continue
      s.t += dt
      // fissures grow outward in the first 45 ms
      const grow = Math.min(1, s.t / Math.max(0.001, s.swapAt))
      s.lines.geometry.setDrawRange(0, Math.ceil(grow * s.lineCount) * 2)
      if (s.t >= s.swapAt && s.onSwap) { s.onSwap(); s.onSwap = null; s.mesh.visible = true }
      s.lineMat.opacity = s.t < 0.1 ? 0.95 : Math.max(0, 0.95 - (s.t - 0.1) / 0.15)
      if (s.lineMat.opacity <= 0) s.lines.visible = false
      if (s.t >= s.swapAt) {
        for (const f of s.frags) {
          if (s.t < f.release) continue
          f.moving = true
          f.vel.y -= 9.8 * dt
          f.pos.addScaledVector(f.vel, dt)
          const a = f.spin.length() * dt
          if (a > 0) { _q.setFromAxisAngle(_n.copy(f.spin).normalize(), a); f.q.premultiply(_q) }
        }
        this.writeSlot(s)
      }
      if (s.t > 0.55) s.mat.opacity = Math.max(0, 1 - (s.t - 0.55) / 0.2)
      if (s.t >= 0.75) { s.active = false; s.mesh.visible = false; s.lines.visible = false }
    }
  }
  activeCount(): number { return this.slots.filter(s => s.active).length }
  clear(): void { for (const s of this.slots) { if (s.active) s.onSwap?.(); s.active = false; s.mesh.visible = false; s.lines.visible = false; s.onSwap = null } }
}
const _m = new THREE.Matrix4(), _v = new THREE.Vector3(), _n = new THREE.Vector3(), _s = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _q = new THREE.Quaternion()
