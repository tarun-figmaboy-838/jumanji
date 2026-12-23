// A wrong drawing shot at G01-G02: the ball that hit it is held at the wall in an electric shock (crackling arcs
// round it and down into the crystal, white cores in the wrong answer's amber, while it shudders and glows), then it
// evaporates: it shrinks white-hot to nothing in a puff of vapour (the game adds a spray of sparks). World metres, on
// the game clock. Reduced motion: no shudder or drift, a shorter shock and a plain fade.
import * as THREE from 'three'
import type { Materials } from './materials.ts'
import { BALL_R } from '../game/sim.ts'
import { BOLT_VERT, BOLT_FRAG } from './breach.ts'

type V2 = [number, number]
/** the shock, then the evaporation (s); the vapour lasts this long after it starts */
const SHOCK = 0.55, FADE = 0.42, VAPOUR = 0.95
const SHOCK_R = 0.35, FADE_R = 0.28
const MAX_Q = 320
const AMBER = new THREE.Color('#FFB547')
const HOT = new THREE.Color('#FFF1D6')
/** the ball's own chrome glow (as js/src/world/materials.ts gives every ball) */
const CHROME = new THREE.Color('#4A6C94')
/** a crackle: a ray from the ball out over the wall, or a strand that wraps part of the way round the ball; each one
 *  lives a short while and comes back somewhere else, so the shock never sits still */
interface Arc { ring: boolean; ang: number; len: number; sweep: number; born: number; life: number; w: number; fr: number[]; sp: number[]; ph: number[] }
interface Puff { s: THREE.Sprite; dx: number; dy: number; size: number }

export class BallZap {
  readonly group = new THREE.Group()
  private ball: THREE.Mesh
  private mat: THREE.MeshStandardMaterial
  private glow: THREE.Sprite
  private boltPos = new Float32Array(MAX_Q * 18)
  private boltSide = new Float32Array(MAX_Q * 6)
  private boltI = new Float32Array(MAX_Q * 6)
  private boltGeo = new THREE.BufferGeometry()
  private boltMat = new THREE.ShaderMaterial({
    vertexShader: BOLT_VERT, fragmentShader: BOLT_FRAG, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
    uniforms: { uOp: { value: 0 }, uGlow: { value: AMBER.clone() } },
  })
  private puffs: Puff[] = []
  private arcs: Arc[] = []
  private t = -1
  private at = new THREE.Vector3()
  private faded = false
  private seed = 1
  private rnd = () => { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647 }
  reduced = false
  /** the moment the ball starts to evaporate (where it is): the game adds its sparks and sound */
  onEvaporate: ((at: THREE.Vector3) => void) | null = null

  constructor(mats: Materials) {
    this.mat = mats.std({ color: '#F1FAFF', metalness: 1, roughness: 0.06, emissive: CHROME.clone(), emissiveIntensity: 0.42, envMapIntensity: 1.9, transparent: true })
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(BALL_R, 24, 16), this.mat)
    this.ball.renderOrder = 7
    const tex = softDisc()
    this.glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: AMBER.clone(), transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }))
    this.glow.renderOrder = 6
    for (let i = 0; i < 10; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: '#E6F1FF', transparent: true, depthWrite: false, fog: false, opacity: 0 }))
      s.renderOrder = 8
      this.group.add(s)
      this.puffs.push({ s, dx: 0, dy: 0, size: 0 })
    }
    this.boltGeo.setAttribute('position', new THREE.BufferAttribute(this.boltPos, 3))
    this.boltGeo.setAttribute('aSide', new THREE.BufferAttribute(this.boltSide, 1))
    this.boltGeo.setAttribute('aI', new THREE.BufferAttribute(this.boltI, 1))
    this.boltGeo.setDrawRange(0, 0)
    const bolts = new THREE.Mesh(this.boltGeo, this.boltMat)
    bolts.renderOrder = 9
    bolts.frustumCulled = false
    this.group.add(this.ball, this.glow, bolts)
    this.group.visible = false
  }

  get busy(): boolean { return this.t >= 0 }

  /** a ball met the wall at `at` (its centre at contact): hold it there and shock it */
  start(at: THREE.Vector3, seed: number): void {
    this.at.copy(at)
    this.seed = (Math.abs(Math.floor(seed)) % 2147483646) + 1
    this.t = 0
    this.faded = false
    this.arcs = []
    const r = this.rnd
    for (let i = 0; i < 8; i++) this.arcs.push(this.makeArc(false, i * 0.025, r))
    for (let i = 0; i < 3; i++) this.arcs.push(this.makeArc(true, i * 0.05, r))
    for (const p of this.puffs) p.s.visible = false
    this.group.visible = true
    this.pose()
  }
  private makeArc(ring: boolean, born: number, r: () => number): Arc {
    return {
      ring, born, ang: r() * Math.PI * 2, len: ring ? 0 : 0.22 + r() * 0.3, sweep: ring ? 1.6 + r() * 1.8 : 0,
      life: ring ? 0.12 + r() * 0.1 : 0.08 + r() * 0.1, w: ring ? 0.6 : 0.75 + r() * 0.5,
      fr: [7 + r() * 5, 15 + r() * 8, 31 + r() * 10], sp: [9 + r() * 6, 17 + r() * 8, 33 + r() * 12], ph: [r() * 6.28, r() * 6.28, r() * 6.28],
    }
  }

  /** advance on the game clock */
  update(dt: number): void {
    if (this.t < 0) return
    this.t += dt
    const shock = this.reduced ? SHOCK_R : SHOCK, fade = this.reduced ? FADE_R : FADE
    if (!this.faded && this.t >= shock) {
      this.faded = true
      this.onEvaporate?.(this.ball.position)
      const r = this.rnd
      this.puffs.forEach((p, i) => {
        const a = (i / this.puffs.length) * Math.PI * 2 + r() * 0.5, v = this.reduced ? 0 : 0.12 + r() * 0.3
        p.dx = Math.cos(a) * v; p.dy = Math.sin(a) * v * 0.6 + (this.reduced ? 0 : 0.22)
        p.size = 0.22 + r() * 0.22
        p.s.visible = true
      })
    }
    if (this.t >= shock + Math.max(fade, VAPOUR)) { this.clear(); return }
    // the crackles: each one that has lived its time comes back at a new angle
    if (this.t < shock + fade * 0.6) {
      const r = this.rnd
      this.arcs = this.arcs.map(a => (this.t - a.born > a.life ? this.makeArc(a.ring, this.t, r) : a))
    }
    this.pose()
  }

  private pose(): void {
    const t = this.t, shock = this.reduced ? SHOCK_R : SHOCK, fade = this.reduced ? FADE_R : FADE
    const e = Math.min(1, Math.max(0, (t - shock) / fade)) // 0 .. 1 through the evaporation
    const on = Math.min(1, t / 0.05) * (1 - smooth(Math.min(1, e / 0.6)))
    // the ball shudders in the current and glows, then shrinks white-hot to nothing
    const j = this.reduced ? 0 : 0.009 * on
    this.ball.position.set(this.at.x + Math.sin(t * 91) * Math.sin(t * 37) * j, this.at.y + Math.sin(t * 77 + 1) * Math.sin(t * 29) * j, this.at.z)
    this.ball.scale.setScalar(Math.max(0.001, 1 - e * e))
    // still chrome, lit in flickers by the current; then white-hot as it goes
    const flick = this.reduced ? 0.35 : Math.max(0, Math.sin(t * 47) * Math.sin(t * 23 + 1)) * on
    this.mat.emissive.copy(CHROME).lerp(HOT, Math.min(1, flick + e))
    this.mat.emissiveIntensity = 0.42 + 0.9 * flick + 1.6 * e
    this.mat.opacity = 1 - smooth(Math.max(0, (e - 0.45) / 0.55))
    this.glow.position.copy(this.ball.position)
    const gl = this.reduced ? 0.75 : 0.7 + 0.3 * Math.sin(t * 43) * Math.sin(t * 17)
    this.glow.scale.setScalar((0.5 + 0.15 * e) * Math.max(0.2, 1 - e * 0.8))
    ;(this.glow.material as THREE.SpriteMaterial).opacity = gl * Math.min(1, t / 0.05) * (1 - e)
    // the vapour: soft puffs that swell, drift up and away and thin out
    if (this.faded) {
      const v = Math.min(1, (t - shock) / VAPOUR)
      for (const p of this.puffs) {
        const k = 1 - Math.pow(1 - v, 2)
        p.s.position.set(this.at.x + p.dx * VAPOUR * k, this.at.y + p.dy * VAPOUR * k, this.at.z + 0.04)
        p.s.scale.setScalar(0.05 + p.size * k)
        ;(p.s.material as THREE.SpriteMaterial).opacity = 0.5 * Math.min(1, v / 0.12) * (1 - smooth(v))
      }
    }
    this.boltMat.uniforms.uOp.value = on * (1 + 0.6 * Math.max(0, 1 - t / 0.12))
    this.drawArcs(on)
  }

  private drawArcs(on: number): void {
    if (on <= 0.001) { this.boltGeo.setDrawRange(0, 0); return }
    const t = this.t, c: V2 = [this.ball.position.x, this.ball.position.y], strokes: { pts: V2[]; w: number; i: number }[] = []
    const still = this.reduced
    for (const a of this.arcs) {
      const age = (t - a.born) / a.life
      if (age < 0 || age > 1) continue
      // each crackle snaps on and fades over its short life
      const inten = Math.min(1, age / 0.15) * (1 - Math.max(0, (age - 0.6) / 0.4))
      const n = a.ring ? 14 : 12, pts: V2[] = []
      for (let k = 0; k < n; k++) {
        const u = k / (n - 1)
        const w = Math.sin(u * a.fr[0] + (still ? 0 : t * a.sp[0]) + a.ph[0]) * 0.55 + Math.sin(u * a.fr[1] - (still ? 0 : t * a.sp[1]) + a.ph[1]) * 0.3 + Math.sin(u * a.fr[2] + (still ? 0 : t * a.sp[2]) + a.ph[2]) * 0.15
        if (a.ring) {
          const th = a.ang + a.sweep * u, rr = BALL_R * 1.2 + 0.03 * w * Math.sin(Math.PI * u)
          pts.push([c[0] + Math.cos(th) * rr, c[1] + Math.sin(th) * rr])
        } else {
          // out from the ball's edge over the wall, the head growing out in its first moments
          const head = Math.min(1, age / 0.3), d = BALL_R * 0.9 + a.len * head * u
          const nx = -Math.sin(a.ang), ny = Math.cos(a.ang), off = 0.045 * w * Math.pow(Math.sin(Math.PI * u), 0.7) * (0.4 + a.len * 2)
          pts.push([c[0] + Math.cos(a.ang) * d + nx * off, c[1] + Math.sin(a.ang) * d + ny * off])
        }
      }
      strokes.push({ pts, w: a.w, i: inten })
    }
    this.strips(strokes, 0.075)
  }

  /** one soft strip per stroke, facing the drone (it looks square at the wall), as the breach draws its bolts */
  private strips(strokes: { pts: V2[]; w: number; i: number }[], width: number): void {
    const P = this.boltPos, S = this.boltSide, I = this.boltI, z = this.at.z + BALL_R
    let q = 0
    for (const st of strokes) {
      const n = st.pts.length, hw = (width * st.w) / 2
      const L: V2[] = [], R: V2[] = []
      for (let i = 0; i < n; i++) {
        const a = st.pts[Math.max(0, i - 1)], b = st.pts[Math.min(n - 1, i + 1)]
        const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1
        const tp = Math.min(1, Math.min(i, n - 1 - i) / 2 + 0.25)
        const nx = (-dy / l) * hw * tp, ny = (dx / l) * hw * tp, p = st.pts[i]
        L.push([p[0] + nx, p[1] + ny]); R.push([p[0] - nx, p[1] - ny])
      }
      for (let i = 1; i < n && q < MAX_Q; i++, q++) {
        P.set([L[i - 1][0], L[i - 1][1], z, R[i - 1][0], R[i - 1][1], z, R[i][0], R[i][1], z, L[i - 1][0], L[i - 1][1], z, R[i][0], R[i][1], z, L[i][0], L[i][1], z], q * 18)
        S.set([1, -1, -1, 1, -1, 1], q * 6)
        I.fill(st.i, q * 6, q * 6 + 6)
      }
    }
    ;(this.boltGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true
    ;(this.boltGeo.getAttribute('aSide') as THREE.BufferAttribute).needsUpdate = true
    ;(this.boltGeo.getAttribute('aI') as THREE.BufferAttribute).needsUpdate = true
    this.boltGeo.setDrawRange(0, q * 6)
  }

  /** gone (its time is up, a new gate, start over) */
  clear(): void {
    this.t = -1
    this.group.visible = false
    this.boltGeo.setDrawRange(0, 0)
    this.boltMat.uniforms.uOp.value = 0
  }
}

const smooth = (x: number): number => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x))
/** a soft round light (the glow and the vapour) */
function softDisc(): THREE.Texture {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const g = c.getContext('2d')!
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64)
  gr.addColorStop(0, 'rgba(255,255,255,1)')
  gr.addColorStop(0.35, 'rgba(255,255,255,0.55)')
  gr.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = gr
  g.fillRect(0, 0, 128, 128)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}
