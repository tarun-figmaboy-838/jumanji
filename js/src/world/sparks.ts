// Where a ball strikes (glass or a solid): a short electric crack. Jagged white-cored bolts in the ball's neon jump
// out from the point and flicker for a third of a second round a bright flash, in the plane facing the drone. World
// metres, on the game clock; a small pool, the oldest reused. Reduced motion: the same bolts held still, shorter.
import * as THREE from 'three'
import { BOLT_VERT, BOLT_FRAG } from './breach.ts'

const MAX = 14, BOLTS = 7, PTS = 8
const LIFE = 0.32, LIFE_R = 0.18
const MAX_Q = MAX * BOLTS * (PTS - 1)
/** the balls' neon (js/src/world/materials.ts) */
export const NEON = new THREE.Color('#38E8FF')

interface Spark { at: THREE.Vector3; t: number; seed: number; size: number; ang: number[]; len: number[] }

export class HitSparks {
  readonly group = new THREE.Group()
  private pos = new Float32Array(MAX_Q * 18)
  private side = new Float32Array(MAX_Q * 6)
  private inten = new Float32Array(MAX_Q * 6)
  private geo = new THREE.BufferGeometry()
  private mat = new THREE.ShaderMaterial({
    vertexShader: BOLT_VERT, fragmentShader: BOLT_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uOp: { value: 1 }, uGlow: { value: NEON.clone() } },
  })
  private flashes: THREE.Sprite[] = []
  private sparks: Spark[] = []
  private next = 0
  private right = new THREE.Vector3()
  private up = new THREE.Vector3()
  private toCam = new THREE.Vector3()
  reduced = false

  constructor() {
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3))
    this.geo.setAttribute('aSide', new THREE.BufferAttribute(this.side, 1))
    this.geo.setAttribute('aI', new THREE.BufferAttribute(this.inten, 1))
    this.geo.setDrawRange(0, 0)
    const bolts = new THREE.Mesh(this.geo, this.mat)
    bolts.frustumCulled = false
    bolts.renderOrder = 9
    this.group.add(bolts)
    const tex = flashTexture()
    for (let i = 0; i < MAX; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: '#BFF8FF', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }))
      s.visible = false
      s.renderOrder = 9
      this.flashes.push(s)
      this.group.add(s)
      this.sparks.push({ at: new THREE.Vector3(), t: -1, seed: 1, size: 1, ang: [], len: [] })
    }
  }

  /** a ball struck at `at`; `size` scales the crack (1 for glass, smaller for a glancing solid) */
  hit(at: THREE.Vector3, size = 1): void {
    const i = this.next
    this.next = (this.next + 1) % MAX
    const s = this.sparks[i]
    s.at.copy(at); s.t = 0; s.size = size
    s.seed = ((Math.floor(at.x * 9301 + at.y * 4973 + at.z * 233) % 2147483646) + 2147483646) % 2147483646 + 1
    const r = rng(s.seed), a0 = r() * Math.PI * 2
    s.ang = Array.from({ length: BOLTS }, (_, k) => a0 + (k / BOLTS) * Math.PI * 2 + (r() - 0.5) * 0.9)
    s.len = Array.from({ length: BOLTS }, () => 0.55 + r() * 0.5)
    this.flashes[i].visible = true
  }

  /** advance on the game clock; the bolts face `camera` */
  update(dt: number, camera: THREE.Camera): void {
    const life = this.reduced ? LIFE_R : LIFE
    camera.updateMatrixWorld()
    const e = camera.matrixWorld.elements
    this.right.set(e[0], e[1], e[2]); this.up.set(e[4], e[5], e[6])
    const cam = _c.setFromMatrixPosition(camera.matrixWorld)
    let q = 0
    for (let i = 0; i < MAX; i++) {
      const s = this.sparks[i], f = this.flashes[i]
      if (s.t < 0) continue
      s.t += dt
      const u = s.t / life
      if (u >= 1) { s.t = -1; f.visible = false; continue }
      // nudged toward the drone so the crack sits in front of the surface it struck
      this.toCam.subVectors(cam, s.at).normalize()
      const c = _o.copy(s.at).addScaledVector(this.toCam, 0.06)
      // the flash: bright at once, gone by half the crack's life
      const fl = Math.max(0, 1 - u * 2)
      f.position.copy(c)
      f.scale.setScalar((0.8 + 0.7 * (1 - fl)) * s.size)
      f.material.opacity = fl
      // each bolt snaps out in 40 ms and re-forks every 45 ms (still with reduced motion), fading over its life
      const grow = Math.min(1, s.t / 0.05), fade = 1 - u * u * u
      const frame = this.reduced ? 0 : Math.floor(s.t / 0.045)
      const r = rng(s.seed + frame * 7919)
      for (let b = 0; b < BOLTS && q < MAX_Q; b++) {
        const ang = s.ang[b], len = s.len[b] * grow * s.size
        const dx = Math.cos(ang), dy = Math.sin(ang), nx = -dy, ny = dx
        const pts: [number, number][] = []
        for (let k = 0; k < PTS; k++) {
          const t = k / (PTS - 1), jit = k === 0 ? 0 : (r() - 0.5) * 0.22 * s.size * Math.sin(Math.PI * Math.min(1, t * 1.2))
          pts.push([dx * (0.06 + len * t) + nx * jit, dy * (0.06 + len * t) + ny * jit])
        }
        q = this.strip(pts, c, 0.1 * s.size, fade * (b % 2 ? 0.8 : 1), q)
      }
    }
    for (const n of ['position', 'aSide', 'aI']) (this.geo.getAttribute(n) as THREE.BufferAttribute).needsUpdate = true
    this.geo.setDrawRange(0, q * 6)
  }

  /** one soft strip through 2D points in the plane facing the drone, tapering to its tip */
  private strip(pts: [number, number][], c: THREE.Vector3, width: number, inten: number, q: number): number {
    const n = pts.length, R = this.right, U = this.up
    const L: THREE.Vector3[] = [], Rt: THREE.Vector3[] = []
    for (let i = 0; i < n; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)]
      const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1
      const hw = (width / 2) * (1 - (i / (n - 1)) * 0.75)
      const ox = (-dy / l) * hw, oy = (dx / l) * hw, p = pts[i]
      L.push(new THREE.Vector3().copy(c).addScaledVector(R, p[0] + ox).addScaledVector(U, p[1] + oy))
      Rt.push(new THREE.Vector3().copy(c).addScaledVector(R, p[0] - ox).addScaledVector(U, p[1] - oy))
    }
    for (let i = 1; i < n && q < MAX_Q; i++, q++) {
      const a = L[i - 1], b = Rt[i - 1], cc = Rt[i], d = L[i]
      this.pos.set([a.x, a.y, a.z, b.x, b.y, b.z, cc.x, cc.y, cc.z, a.x, a.y, a.z, cc.x, cc.y, cc.z, d.x, d.y, d.z], q * 18)
      this.side.set([1, -1, -1, 1, -1, 1], q * 6)
      this.inten.fill(inten, q * 6, q * 6 + 6)
    }
    return q
  }

  /** all gone (a new gate, start over) */
  clear(): void {
    for (let i = 0; i < MAX; i++) { this.sparks[i].t = -1; this.flashes[i].visible = false }
    this.geo.setDrawRange(0, 0)
  }
}

const _c = new THREE.Vector3(), _o = new THREE.Vector3()
function rng(seed: number): () => number {
  let s = (Math.abs(Math.floor(seed)) % 2147483646) + 1
  return () => { s = (s * 16807) % 2147483647; return s / 2147483647 }
}
/** a hot white core in a cyan bloom (no document: a plain texture, for the Node checks) */
function flashTexture(): THREE.Texture {
  if (typeof document === 'undefined') return new THREE.Texture()
  const cv = document.createElement('canvas')
  cv.width = cv.height = 128
  const g = cv.getContext('2d')!
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64)
  gr.addColorStop(0, 'rgba(255,255,255,1)')
  gr.addColorStop(0.18, 'rgba(200,250,255,0.9)')
  gr.addColorStop(0.5, 'rgba(56,232,255,0.3)')
  gr.addColorStop(1, 'rgba(56,232,255,0)')
  g.fillStyle = gr
  g.fillRect(0, 0, 128, 128)
  const t = new THREE.CanvasTexture(cv)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}
