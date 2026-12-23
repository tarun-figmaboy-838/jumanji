// Electric tracing on a gate's drawing. Where a hint or a right answer traces a line, a jagged bolt runs along it
// with a crackling spark at its tip, the stretch just behind the tip buzzing; once the line is drawn it flickers
// along its length and settles. A mark that pulses (an angle, a right-angle square, a tick) crackles along its own
// path while it glows. Wall-local metres, just in front of the face; additive, on the game clock. The caller skips it
// with reduced motion (the marks then simply appear).
import * as THREE from 'three'
import { BOLT_VERT, BOLT_FRAG } from './breach.ts'

export type V2 = [number, number]
/** one path to electrify: run: a tip travels it from t0 over dur; buzz: it crackles from t0 for dur */
export interface TracePath { pts: V2[]; t0: number; dur: number; mode: 'run' | 'buzz' }
interface Live extends TracePath { cum: number[]; len: number; seed: number }

const MAX_Q = 3000
/** how far behind the tip the bolt still crackles (m), the settle after a run (s), a buzz's fade in and out (s) */
const TRAIL = 0.9, SETTLE = 0.42, FADE_IN = 0.1, FADE_OUT = 0.25
/** the bolt re-forks this often (s) */
const FORK = 0.045
const COLORS = { hint: new THREE.Color('#FFB43C'), ok: new THREE.Color('#3CF5A6') }

export class TraceBolts {
  readonly group = new THREE.Group()
  private pos = new Float32Array(MAX_Q * 18)
  private side = new Float32Array(MAX_Q * 6)
  private inten = new Float32Array(MAX_Q * 6)
  private geo = new THREE.BufferGeometry()
  private mat = new THREE.ShaderMaterial({
    vertexShader: BOLT_VERT, fragmentShader: BOLT_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uOp: { value: 1 }, uGlow: { value: COLORS.hint.clone() } },
  })
  private paths: Live[] = []
  private t = 0
  private z = 0
  private q = 0

  constructor() {
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3))
    this.geo.setAttribute('aSide', new THREE.BufferAttribute(this.side, 1))
    this.geo.setAttribute('aI', new THREE.BufferAttribute(this.inten, 1))
    this.geo.setDrawRange(0, 0)
    const mesh = new THREE.Mesh(this.geo, this.mat)
    mesh.renderOrder = 9
    mesh.frustumCulled = false
    this.group.add(mesh)
  }

  get busy(): boolean { return this.paths.length > 0 }

  /** start a new set of paths (any still running are dropped), in the plane z of the wall's group */
  run(paths: TracePath[], kind: 'hint' | 'ok', z: number): void {
    this.t = 0; this.z = z
    this.mat.uniforms.uGlow.value.copy(COLORS[kind])
    this.paths = paths.filter(p => p.pts.length > 1).map((p, i) => {
      const cum = [0]
      for (let k = 1; k < p.pts.length; k++) cum.push(cum[k - 1] + Math.hypot(p.pts[k][0] - p.pts[k - 1][0], p.pts[k][1] - p.pts[k - 1][1]))
      return { ...p, dur: Math.max(0.05, p.dur), cum, len: cum[cum.length - 1] || 1e-3, seed: i * 7919 + 13 }
    })
  }

  clear(): void { this.paths = []; this.geo.setDrawRange(0, 0) }

  update(dt: number): void {
    if (!this.paths.length) return
    this.t += dt
    this.q = 0
    const t = this.t
    this.paths = this.paths.filter(p => t < p.t0 + p.dur + (p.mode === 'run' ? SETTLE : 0))
    for (const p of this.paths) {
      const s = t - p.t0
      if (s < 0) continue
      const frame = Math.floor(t / FORK)
      if (p.mode === 'run') {
        const u = Math.min(1, s / p.dur), head = u * p.len
        if (u < 1) {
          // the tip: a bolt over the stretch just drawn, brightest at the tip, and a spark of short forks there
          this.bolt(p, Math.max(0, head - TRAIL), head, 0.055, 0.2, 1, frame, true)
          this.bolt(p, Math.max(0, head - TRAIL * 0.6), head, 0.085, 0.1, 0.75, frame + 101, true)
          // a soft glow riding with the tip
          this.bolt(p, Math.max(0, head - 0.3), head, 0.004, 0.55, 0.32, frame, true)
          this.spark(this.at(p, head), p.seed + frame * 31, 1)
        } else {
          // drawn: the whole line flickers once along its length and settles
          const k = 1 - (s - p.dur) / SETTLE
          this.bolt(p, 0, p.len, 0.04 * k + 0.008, 0.17, k * k, frame, false)
          if (k > 0.6) this.spark(this.at(p, p.len), p.seed + frame * 31, (k - 0.6) / 0.4)
        }
      } else {
        const k = Math.min(1, s / FADE_IN) * Math.min(1, (p.dur - s) / FADE_OUT)
        if (k <= 0) continue
        const fl = 0.75 + 0.25 * hash(p.seed + frame * 17)
        this.bolt(p, 0, p.len, 0.045, 0.17, k * fl, frame, false)
        this.bolt(p, 0, p.len, 0.07, 0.09, k * fl * 0.6, frame + 57, false)
      }
    }
    for (const n of ['position', 'aSide', 'aI']) (this.geo.getAttribute(n) as THREE.BufferAttribute).needsUpdate = true
    this.geo.setDrawRange(0, this.q * 6)
  }

  /** the point a distance d along a path */
  private at(p: Live, d: number): V2 {
    const c = p.cum
    let k = 1
    while (k < c.length - 1 && c[k] < d) k++
    const a = p.pts[k - 1], b = p.pts[k], f = (d - c[k - 1]) / Math.max(1e-6, c[k] - c[k - 1])
    const g = Math.min(1, Math.max(0, f))
    return [a[0] + (b[0] - a[0]) * g, a[1] + (b[1] - a[1]) * g]
  }

  /** one jagged strand from d0 to d1 along a path: amp its zigzag (m), w its width (m); taper: thin at the tail */
  private bolt(p: Live, d0: number, d1: number, amp: number, w: number, inten: number, frame: number, taper: boolean): void {
    if (d1 - d0 < 1e-3 || inten <= 0.01) return
    const n = Math.max(3, Math.min(28, Math.ceil((d1 - d0) / 0.045) + 1))
    const pts: V2[] = [], ii: number[] = []
    for (let k = 0; k < n; k++) {
      const f = k / (n - 1), d = d0 + (d1 - d0) * f
      const a = this.at(p, d), b = this.at(p, Math.min(p.len, d + 0.01)), c = this.at(p, Math.max(0, d - 0.01))
      const tx = b[0] - c[0], ty = b[1] - c[1], tl = Math.hypot(tx, ty) || 1
      // ends pinned to the line, the middle jumping about on each fork
      const env = Math.sin(Math.PI * f), j = k === 0 || k === n - 1 ? 0 : (hash(p.seed + frame * 977 + k * 131) - 0.5) * 2 * amp * (0.35 + 0.65 * env)
      pts.push([a[0] - (ty / tl) * j, a[1] + (tx / tl) * j])
      ii.push(inten * (taper ? 0.25 + 0.75 * f : 1))
    }
    this.strip(pts, ii, w)
  }

  /** short forks out of a point, re-forked every FORK */
  private spark(c: V2, seed: number, inten: number): void {
    const forks = 5, a0 = hash(seed) * Math.PI * 2
    for (let i = 0; i < forks; i++) {
      const a = a0 + (i / forks) * Math.PI * 2 + (hash(seed + i * 3) - 0.5) * 0.9, len = 0.12 + hash(seed + i * 5) * 0.16
      const j1 = (hash(seed + i * 7) - 0.5) * 0.09, j2 = (hash(seed + i * 11) - 0.5) * 0.07
      const at = (f: number, j: number): V2 => [c[0] + Math.cos(a) * len * f + Math.cos(a + 1.57) * j, c[1] + Math.sin(a) * len * f + Math.sin(a + 1.57) * j]
      this.strip([c, at(0.35, j1), at(0.7, j2), at(1, 0)], [inten, inten * 0.85, inten * 0.55, inten * 0.15], 0.11)
    }
  }

  /** one soft strip through 2D points (its side coordinate -1..1 across for the shader's core and glow) */
  private strip(pts: V2[], ii: number[], width: number): void {
    const n = pts.length, hw = width / 2, z = this.z, P = this.pos, S = this.side, I = this.inten
    const L: V2[] = [], R: V2[] = []
    for (let i = 0; i < n; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)]
      const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1
      const nx = (-dy / l) * hw, ny = (dx / l) * hw, p = pts[i]
      L.push([p[0] + nx, p[1] + ny]); R.push([p[0] - nx, p[1] - ny])
    }
    for (let i = 1; i < n && this.q < MAX_Q; i++, this.q++) {
      const o = this.q * 18, os = this.q * 6, i0 = ii[i - 1], i1 = ii[i]
      P.set([L[i - 1][0], L[i - 1][1], z, R[i - 1][0], R[i - 1][1], z, R[i][0], R[i][1], z, L[i - 1][0], L[i - 1][1], z, R[i][0], R[i][1], z, L[i][0], L[i][1], z], o)
      S.set([1, -1, -1, 1, -1, 1], os)
      I.set([i0, i0, i1, i0, i1, i1], os)
    }
  }
}

function hash(n: number): number { const x = Math.sin(n * 12.9898 + 78.233) * 43758.5453; return x - Math.floor(x) }
