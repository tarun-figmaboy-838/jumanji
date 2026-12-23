// Glass destruction, driven by the real contact point (the hit is consumed once; the part's collider is gone at once).
// Timeline per hit (ms after contact):
//    0 -  45  uneven radial cracks grow out from the hit; a small white flash at the contact
//   45        the sheet is swapped for its fracture cells, still in place (thin see-through glass, bright edges),
//             clipped to the part's convex outline: a few large shards
//   50 - 120  the pieces nearest the hit separate
//  120 - 300  the rest detach, nearest first: the centre of the lane is clear by 350 ms
//  after      the shards tumble with the impact's direction and gravity (9.8); those over the floor bounce once,
//             skid and lie flat; everything fades between 1.6 and 2.4 s (sooner once the camera is past it)
// 7-12 cells per hit, cut into at most 18 shards. Slots are pooled (a bounded pool): each is one draw call whose
// vertices are rewritten on the CPU only while a piece in it moves. The mounts and frames are never touched.
import * as THREE from 'three'
import { fracture, mulberry32 } from '../game/fracture.ts'
import type { Materials } from './materials.ts'
import { BEND_GLSL, bendUniforms } from './bend.ts'
import { FLOOR_Y, ROOF_Y, TUNNEL_HALF_W } from '../core/route.ts'

const MAX_CELLS = 18
const MAX_POLY = 12
const CELL_VERTS = (MAX_POLY - 2) * 3 * 2 + MAX_POLY * 6
const SLOT_VERTS = MAX_CELLS * CELL_VERTS
/** half the floor's width between the tunnel walls */
const DECK_HALF = TUNNEL_HALF_W - 0.05
/** debris starts to fade this long after contact (s), and is gone FADE later */
const LINGER = 1.6
const FADE = 0.8
/** how see-through a shard is (the intact sheet is denser) */
const SHARD_ALPHA = 0.5
/** shards are thin, whatever the sheet's thickness (m, half) */
const SHARD_HALF = 0.018
const GRAV = 9.8
/** the tunnel's roof (m): a floor when gravity is inverted */
const ROOF = ROOF_Y

const enum St { Wait, Fly, Skid, Rest, Gone }

interface Frag {
  off: number          // first vertex in the slot
  n: number            // vertex count
  local: Float32Array  // vertex positions relative to the piece's centre (sheet axes)
  nrm: Float32Array    // normals (sheet axes)
  shade: number        // face brightness: every facet catches the light a little differently
  scale: number        // size (1)
  rest: number         // height of its centre when it lies flat on the deck
  pos: THREE.Vector3
  q: THREE.Quaternion
  flat: THREE.Quaternion
  vel: THREE.Vector3
  spin: THREE.Vector3
  release: number      // seconds after contact
  st: St
  bounced: boolean     // a piece bounces on the floor once
}

interface Slot {
  mesh: THREE.Mesh
  geo: THREE.BufferGeometry
  mat: THREE.MeshStandardMaterial
  lines: THREE.LineSegments
  lineMat: THREE.LineBasicMaterial
  lineCount: number
  frags: Frag[]
  used: number
  t: number
  active: boolean
  swapAt: number
  fadeAt: number
  hitZ: number
  linger: number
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
  reduced = false
  /** is there deck under (x, z)? (the simulation's test) */
  deck: (x: number, z: number) => boolean = () => true
  /** gravity (the simulation's vector: it turns in a gravity chamber) */
  gravity = new THREE.Vector3(0, -GRAV, 0)
  private rnd = mulberry32(99)
  private sparks: Sparks
  private flashes: { s: THREE.Sprite; t: number; size: number }[] = []

  constructor(scene: THREE.Scene, mats: Materials, count = 14) {
    for (let i = 0; i < count; i++) {
      const geo = new THREE.BufferGeometry()
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SLOT_VERTS * 3), 3).setUsage(THREE.DynamicDrawUsage))
      geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(SLOT_VERTS * 3), 3).setUsage(THREE.DynamicDrawUsage))
      geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(SLOT_VERTS * 3), 3).setUsage(THREE.DynamicDrawUsage))
      geo.setDrawRange(0, 0)
      const mat = mats.shard.clone()
      mat.envMap = mats.env
      // thick glass: its faces stay see-through, its edges and grazing faces catch the light
      mat.onBeforeCompile = sh => {
        sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          float sFr = pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 2.2);
          totalEmissiveRadiance += vec3(0.55, 0.9, 1.0) * sFr * 0.9;`)
      }
      mat.customProgramCacheKey = () => 'shardRim'
      mat.depthWrite = true
      const mesh = new THREE.Mesh(geo, mat)
      mesh.frustumCulled = false
      mesh.visible = false
      mesh.renderOrder = 3
      const lg = new THREE.BufferGeometry()
      lg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(160 * 2 * 3), 3).setUsage(THREE.DynamicDrawUsage))
      const lineMat = new THREE.LineBasicMaterial({ color: '#FFFFFF', transparent: true, opacity: 0.95, depthWrite: false })
      const lines = new THREE.LineSegments(lg, lineMat)
      lines.frustumCulled = false
      lines.visible = false
      lines.renderOrder = 4
      scene.add(mesh, lines)
      this.slots.push({ mesh, geo, mat, lines, lineMat, lineCount: 0, frags: [], used: 0, t: 0, active: false, swapAt: 0.045, fadeAt: -1, hitZ: 0, linger: LINGER, onSwap: null })
    }
    this.sparks = new Sparks(scene)
    const tex = flashTexture()
    for (let i = 0; i < 4; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: '#FFFFFF', transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }))
      s.visible = false
      s.renderOrder = 6
      scene.add(s)
      this.flashes.push({ s, t: 1, size: 1 })
    }
  }

  setEnv(env: THREE.Texture | null): void { for (const s of this.slots) { s.mat.envMap = env; s.mat.needsUpdate = true } }

  /** a few motes and a flash at a point (a crystal pickup uses it without breaking any glass) */
  sparkle(at: THREE.Vector3, push: THREE.Vector3, count: number, color?: THREE.Color): void {
    this.sparks.emit(at, push, Math.min(10, this.reduced ? Math.ceil(count * 0.15) : Math.ceil(count * 0.3)), this.rnd, color)
    this.flash(at, 0.8)
  }

  /** a big burst of motes and one large flash (the finale's prism breaking) */
  burst(at: THREE.Vector3, count: number, color?: THREE.Color): void {
    this.sparks.emit(at, _zero, this.reduced ? Math.ceil(count * 0.2) : count, this.rnd, color)
    this.flash(at, 2.6)
  }

  private flash(at: THREE.Vector3, size: number): void {
    const f = this.flashes.reduce((a, b) => (b.t > a.t ? b : a))
    f.s.position.copy(at)
    f.t = 0
    f.size = this.reduced ? size * 0.6 : size
    f.s.visible = true
  }

  /**
   * Break a sheet at a world point. `push` is the travel direction of whatever hit it (ball or player);
   * pieces also drift off the route sideways. onSwap fires when the intact sheet must disappear (45 ms).
   */
  spawn(src: ShatterSource, hitWorld: THREE.Vector3, push: THREE.Vector3, seed: number, onSwap: () => void, crash = false): void {
    // a free slot, else the oldest (its sheet is hidden at once)
    const slot = this.slots.find(s => !s.active) ?? this.slots.reduce((a, b) => (b.t > a.t ? b : a))
    if (slot.active) slot.onSwap?.()
    src.sheet.updateWorldMatrix(true, false)
    const M = src.sheet.matrixWorld
    const inv = _m.copy(M).invert()
    const local = _v.copy(hitWorld).applyMatrix4(inv)
    const fr = fracture(src.w, src.h, local.x, local.y, seed, 7, 12, src.shape)
    const cells = shards(fr.cells, fr.hx, fr.hy, src.w * src.h, this.rnd)
    const sheetQ = new THREE.Quaternion()
    const sheetP = new THREE.Vector3()
    M.decompose(sheetP, sheetQ, _s)
    const half = src.t / 2
    const maxD = cells.reduce((a, c) => Math.max(a, c.dist), 0.001)
    const r = this.rnd
    slot.frags = []
    let off = 0
    for (const c of cells.slice(0, MAX_CELLS)) {
      const n = Math.min(MAX_POLY, c.pts.length / 2)
      const pts: number[] = []
      for (let i = 0; i < n; i++) pts.push(c.pts[i * 2] - c.cx, c.pts[i * 2 + 1] - c.cy)
      const near = 1 - c.dist / maxD
      // the nearest pieces separate by 120 ms; the rest follow, nearest first, all gone from the sheet by 300 ms
      const release = c.ring === 0 ? 0.05 + r() * 0.06 : 0.12 + 0.18 * Math.min(1, c.dist / maxD)
      const f = this.piece(pts, half, c.cx, c.cy, M, sheetQ, off, release)
      // outward in the sheet plane a little, mostly along the impact, then gravity
      const out = _a.set(c.cx - fr.hx, c.cy - fr.hy, 0)
      if (out.lengthSq() < 1e-6) out.set(r() - 0.5, r() - 0.5, 0)
      out.normalize().applyQuaternion(sheetQ)
      f.vel.copy(out).multiplyScalar(0.5 + near * 1.3 + r() * 0.5)
      f.vel.addScaledVector(push, (crash ? 2.2 : 1.3) + r() * 1.1)
      f.vel.y += 0.3 + r() * 0.6
      // large shards tumble slowly
      f.spin.set(r() - 0.5, r() - 0.5, r() - 0.5).normalize().multiplyScalar(1.6 + r() * 4)
      slot.frags.push(f)
      off += f.n
    }
    slot.used = off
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
    slot.fadeAt = -1
    slot.linger = LINGER + r() * 0.4
    slot.hitZ = hitWorld.z
    slot.active = true
    slot.swapAt = this.reduced ? 0.02 : 0.045
    slot.onSwap = onSwap
    slot.mesh.visible = false
    slot.mat.opacity = SHARD_ALPHA
    // the pieces keep the glass's own tint, a little deeper so they read against a bright sky
    const tint = ((src.sheet as THREE.Mesh).material as THREE.ShaderMaterial).uniforms?.uTint?.value as THREE.Color | undefined
    if (tint) slot.mat.color.setRGB(tint.r, tint.g, tint.b, THREE.LinearSRGBColorSpace).lerp(_white, 0.05)
    // a little of its own light, so a piece turned away from the sun never goes dark
    slot.mat.emissive.copy(slot.mat.color).multiplyScalar(0.3)
    this.write(slot, true)
    // a small white flash at the contact (no glitter)
    this.flash(hitWorld, crash ? 0.9 : 0.7)
  }

  /** one extruded piece: front and back faces (fan) and its rim */
  private piece(pts: number[], half: number, cx: number, cy: number, M: THREE.Matrix4, sheetQ: THREE.Quaternion, off: number, release: number): Frag {
    const n = pts.length / 2
    const verts: number[] = [], nrms: number[] = []
    const th = Math.min(half * 0.9, SHARD_HALF)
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
    const r = this.rnd
    return {
      off, n: verts.length / 3, local: new Float32Array(verts), nrm: new Float32Array(nrms), shade: 0.82 + r() * 0.34, scale: 1, rest: FLOOR_Y + th + 0.004,
      pos: new THREE.Vector3(cx, cy, 0).applyMatrix4(M), q: sheetQ.clone(), flat: new THREE.Quaternion(), vel: new THREE.Vector3(), spin: new THREE.Vector3(),
      release: this.reduced ? release * 0.6 : release, st: St.Wait, bounced: false,
    }
  }

  /** rewrite the vertices of the pieces that moved (all of them when `all`) */
  private write(s: Slot, all: boolean): void {
    const P = s.geo.getAttribute('position') as THREE.BufferAttribute
    const N = s.geo.getAttribute('normal') as THREE.BufferAttribute
    const C = s.geo.getAttribute('color') as THREE.BufferAttribute
    const pa = P.array as Float32Array, na = N.array as Float32Array, ca = C.array as Float32Array
    for (const f of s.frags) {
      if (!all && (f.st === St.Wait || f.st === St.Rest)) continue
      _mf.compose(f.pos, f.q, _sc.setScalar(f.scale))
      _mr.makeRotationFromQuaternion(f.q)
      const gone = f.st === St.Gone
      for (let i = 0; i < f.n; i++) {
        const o = (f.off + i) * 3
        if (gone) { pa[o] = pa[o + 1] = pa[o + 2] = 0; continue }
        _v.set(f.local[i * 3], f.local[i * 3 + 1], f.local[i * 3 + 2]).applyMatrix4(_mf)
        _n.set(f.nrm[i * 3], f.nrm[i * 3 + 1], f.nrm[i * 3 + 2]).applyMatrix4(_mr)
        pa[o] = _v.x; pa[o + 1] = _v.y; pa[o + 2] = _v.z
        na[o] = _n.x; na[o + 1] = _n.y; na[o + 2] = _n.z
        if (all) {
          // bright, slightly cool edges; faces in the piece's own shade
          const rim = Math.abs(f.nrm[i * 3 + 2]) < 0.5
          ca[o] = rim ? 1.4 : f.shade * 0.94; ca[o + 1] = rim ? 1.48 : f.shade; ca[o + 2] = rim ? 1.52 : f.shade
        }
      }
    }
    s.geo.setDrawRange(0, s.used)
    P.needsUpdate = true; N.needsUpdate = true
    P.clearUpdateRanges(); P.addUpdateRange(0, s.used * 3)
    N.clearUpdateRanges(); N.addUpdateRange(0, s.used * 3)
    if (all) { C.needsUpdate = true; C.clearUpdateRanges(); C.addUpdateRange(0, s.used * 3) }
  }

  /** advance every effect; camZ is the camera's z (debris behind it is retired), pxPerM the point scale */
  update(dt: number, camZ: number, pxPerM: number): void {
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
        let moved = false, settled = true
        // gravity turned away from where a piece lies: it is pulled off toward the new floor
        const down = this.gravity.y < -GRAV * 0.7
        for (const f of s.frags) {
          if (f.st === St.Rest || f.st === St.Skid) {
            const onDeck = f.pos.y < FLOOR_Y + 0.5
            if ((onDeck && !down) || (!onDeck && down)) f.st = St.Fly
          }
          if (f.st === St.Gone || f.st === St.Rest) continue
          settled = false
          if (f.st === St.Wait) { if (s.t < f.release) continue; f.st = St.Fly }
          moved = true
          if (f.st === St.Fly) this.fly(f, dt)
          else this.skid(f, dt)
        }
        if (moved) this.write(s, false)
        // everything has landed and the camera is past it: fade now (no pop)
        if (settled && s.fadeAt < 0 && s.t > 0.75 && s.hitZ > camZ + 2) s.fadeAt = s.t
      }
      if (s.fadeAt < 0 && (s.t > s.linger || s.hitZ > camZ + 6)) s.fadeAt = s.t
      if (s.fadeAt >= 0) {
        const k = (s.t - s.fadeAt) / FADE
        s.mat.opacity = SHARD_ALPHA * Math.max(0, 1 - k)
        if (k >= 1) this.retire(s)
      }
    }
    this.sparks.update(dt, pxPerM)
    for (const f of this.flashes) {
      if (!f.s.visible) continue
      f.t += dt / 0.14
      if (f.t >= 1) { f.s.visible = false; continue }
      const e = 1 - (1 - f.t) * (1 - f.t)
      f.s.scale.setScalar(f.size * (0.3 + 0.7 * e))
      f.s.material.opacity = 0.95 * (1 - f.t) * (1 - f.t)
    }
  }

  private fly(f: Frag, dt: number): void {
    const g = this.gravity
    f.vel.addScaledVector(g, dt)
    f.pos.addScaledVector(f.vel, dt)
    const a = f.spin.length() * dt
    if (a > 0) { _q.setFromAxisAngle(_n.copy(f.spin).normalize(), a); f.q.premultiply(_q) }
    // the tunnel's walls turn a piece back; in a gravity chamber the wall or the roof gravity points at is a floor
    if (Math.abs(f.pos.x) > DECK_HALF - 0.05 && Math.sign(f.vel.x) === Math.sign(f.pos.x)) {
      if (g.x * f.pos.x > GRAV * 0.5) { f.pos.x = Math.sign(f.pos.x) * (DECK_HALF - 0.05); f.vel.set(0, 0, 0); f.spin.multiplyScalar(0.2); f.st = St.Rest; return }
      f.vel.x *= -0.3
    }
    if (g.y > GRAV * 0.5 && f.pos.y > ROOF - 0.05) { f.pos.y = ROOF - 0.05; f.vel.set(0, 0, 0); f.st = St.Rest; return }
    if (f.pos.y >= f.rest) return
    if (f.pos.y > FLOOR_Y - 0.3 && Math.abs(f.pos.x) <= DECK_HALF && this.deck(f.pos.x, f.pos.z)) {
      f.pos.y = f.rest
      if (f.vel.y < -1.4 && !f.bounced) {
        // one bounce, losing most of its energy and spin
        f.bounced = true
        f.vel.y *= -0.24; f.vel.x *= 0.55; f.vel.z *= 0.55
        f.spin.multiplyScalar(0.4)
      } else {
        f.vel.y = 0
        f.st = St.Skid
        // lie flat on whichever face is nearer the deck
        _n.set(0, 0, 1).applyQuaternion(f.q)
        _q.setFromUnitVectors(_n, _a.set(0, _n.y >= 0 ? 1 : -1, 0))
        f.flat.copy(_q).multiply(f.q)
      }
    } else if (f.pos.y < FLOOR_Y - 8) f.st = St.Gone
  }

  private skid(f: Frag, dt: number): void {
    const k = Math.exp(-7 * dt)
    f.vel.x *= k; f.vel.z *= k
    f.pos.x += f.vel.x * dt; f.pos.z += f.vel.z * dt
    if (Math.abs(f.pos.x) > DECK_HALF || !this.deck(f.pos.x, f.pos.z)) { f.st = St.Fly; return } // over the edge
    f.q.slerp(f.flat, 1 - Math.exp(-16 * dt))
    if (f.vel.x * f.vel.x + f.vel.z * f.vel.z < 0.0025 && f.q.angleTo(f.flat) < 0.02) { f.q.copy(f.flat); f.st = St.Rest }
  }

  private retire(s: Slot): void {
    s.active = false; s.mesh.visible = false; s.lines.visible = false
    if (s.onSwap) { s.onSwap(); s.onSwap = null }
  }

  activeCount(): number { return this.slots.filter(s => s.active).length }
  clear(): void {
    for (const s of this.slots) { if (s.active) s.onSwap?.(); s.active = false; s.mesh.visible = false; s.lines.visible = false; s.onSwap = null }
    this.sparks.clear()
    for (const f of this.flashes) { f.s.visible = false; f.t = 1 }
  }
}

// ---------------------------------------------------------------------------------------------------------- glitter
const SPARK_MAX = 512

/** tiny four-point glints that leave a contact, twinkle and fall: one shared point cloud, one draw call */
class Sparks {
  private pts: THREE.Points
  private pos: Float32Array
  private size: Float32Array
  private alpha: Float32Array
  private vel = new Float32Array(SPARK_MAX * 3)
  private age = new Float32Array(SPARK_MAX)
  private life = new Float32Array(SPARK_MAX)
  private seed = new Float32Array(SPARK_MAX)
  private head = 0
  private mat: THREE.ShaderMaterial

  constructor(scene: THREE.Scene) {
    const g = new THREE.BufferGeometry()
    this.pos = new Float32Array(SPARK_MAX * 3)
    this.size = new Float32Array(SPARK_MAX)
    this.alpha = new Float32Array(SPARK_MAX)
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage))
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage))
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage))
    this.mat = new THREE.ShaderMaterial({
      uniforms: { ...bendUniforms(), uScale: { value: 600 }, uColor: { value: new THREE.Color('#FFFFFF') } },
      vertexShader: /* glsl */ `
        attribute float aSize; attribute float aAlpha;
        uniform float uScale;
        varying float vAlpha;
        ${BEND_GLSL}
        void main() {
          vAlpha = aAlpha;
          vec4 mv = viewMatrix * bendWorld(modelMatrix * vec4(position, 1.0));
          gl_Position = projectionMatrix * mv;
          gl_PointSize = aAlpha > 0.003 ? clamp(aSize * uScale / max(0.2, -mv.z), 2.0, 64.0) : 0.0;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        varying float vAlpha;
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          float r = length(c) * 2.0;
          float core = 1.0 - smoothstep(0.0, 0.55, r);
          float star = max(1.0 - smoothstep(0.0, 0.09, abs(c.x)), 1.0 - smoothstep(0.0, 0.09, abs(c.y))) * (1.0 - smoothstep(0.2, 1.0, r));
          float a = clamp(core + star * 0.8, 0.0, 1.0) * vAlpha;
          gl_FragColor = vec4(uColor * a, a);
        }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    })
    this.pts = new THREE.Points(g, this.mat)
    this.pts.frustumCulled = false
    this.pts.renderOrder = 7
    this.pts.visible = false
    scene.add(this.pts)
  }

  emit(at: THREE.Vector3, push: THREE.Vector3, count: number, r: () => number, color?: THREE.Color): void {
    if (color) this.mat.uniforms.uColor.value.copy(color).lerp(_white, 0.55)
    else this.mat.uniforms.uColor.value.set('#FFFFFF')
    for (let i = 0; i < count; i++) {
      const k = this.head
      this.head = (this.head + 1) % SPARK_MAX
      this.pos[k * 3] = at.x; this.pos[k * 3 + 1] = at.y; this.pos[k * 3 + 2] = at.z
      _d.set(r() - 0.5, r() - 0.35, r() - 0.5).normalize().multiplyScalar(1.5 + r() * 4.5).addScaledVector(push, 0.8 + r() * 2.2)
      this.vel[k * 3] = _d.x; this.vel[k * 3 + 1] = _d.y; this.vel[k * 3 + 2] = _d.z
      this.age[k] = 0
      this.life[k] = 0.35 + r() * 0.55
      this.seed[k] = r() * 6.28
      this.size[k] = 0.03 + r() * 0.05
      this.alpha[k] = 1
    }
    this.pts.visible = true
  }

  update(dt: number, pxPerM: number): void {
    if (!this.pts.visible) return
    this.mat.uniforms.uScale.value = pxPerM
    const drag = Math.exp(-2.2 * dt)
    let any = false
    for (let k = 0; k < SPARK_MAX; k++) {
      if (this.alpha[k] <= 0) continue
      this.age[k] += dt
      const u = this.age[k] / this.life[k]
      if (u >= 1) { this.alpha[k] = 0; continue }
      any = true
      const i = k * 3
      this.vel[i] *= drag; this.vel[i + 1] = this.vel[i + 1] * drag - 6 * dt; this.vel[i + 2] *= drag
      this.pos[i] += this.vel[i] * dt; this.pos[i + 1] += this.vel[i + 1] * dt; this.pos[i + 2] += this.vel[i + 2] * dt
      const tw = 0.55 + 0.45 * Math.sin(this.age[k] * 46 + this.seed[k])
      this.alpha[k] = Math.max(0.004, (1 - u) * (1 - u) * tw)
    }
    const g = this.pts.geometry
    g.getAttribute('position').needsUpdate = true
    g.getAttribute('aAlpha').needsUpdate = true
    g.getAttribute('aSize').needsUpdate = true
    if (!any) this.pts.visible = false
  }

  clear(): void { this.alpha.fill(0); this.pts.visible = false }
}

/** a soft white disc with a hot centre (drawn once on a canvas: no image file) */
function flashTexture(): THREE.Texture {
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const g = c.getContext('2d')!
  const gr = g.createRadialGradient(128, 128, 0, 128, 128, 128)
  gr.addColorStop(0, 'rgba(255,255,255,1)')
  gr.addColorStop(0.18, 'rgba(255,255,255,0.85)')
  gr.addColorStop(0.45, 'rgba(220,245,255,0.25)')
  gr.addColorStop(1, 'rgba(200,240,255,0)')
  g.fillStyle = gr
  g.fillRect(0, 0, 256, 256)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

const _m = new THREE.Matrix4(), _mf = new THREE.Matrix4(), _mr = new THREE.Matrix4()
const _v = new THREE.Vector3(), _n = new THREE.Vector3(), _s = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d = new THREE.Vector3()
const _q = new THREE.Quaternion(), _white = new THREE.Color('#FFFFFF'), _sc = new THREE.Vector3()

interface CellLike { pts: number[]; cx: number; cy: number; ring: number; dist: number; area: number }
/** the part of a convex polygon on one side of the line n.p = d (side 1: n.p >= d) */
function halfPlane(pts: number[], nx: number, ny: number, d: number, side: number): number[] {
  const out: number[] = [], n = pts.length / 2
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    const ax = pts[i * 2], ay = pts[i * 2 + 1], bx = pts[j * 2], by = pts[j * 2 + 1]
    const da = side * (nx * ax + ny * ay - d), db = side * (nx * bx + ny * by - d)
    if (da >= 0) out.push(ax, ay)
    if ((da >= 0) !== (db >= 0)) { const t = da / (da - db); out.push(ax + (bx - ax) * t, ay + (by - ay) * t) }
  }
  return out
}
function cellOf(pts: number[], parent: CellLike, hx: number, hy: number): CellLike {
  let area = 0, cx = 0, cy = 0
  const n = pts.length / 2
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    area += pts[i * 2] * pts[j * 2 + 1] - pts[j * 2] * pts[i * 2 + 1]
    cx += pts[i * 2]; cy += pts[i * 2 + 1]
  }
  cx /= n; cy /= n
  return { pts, cx, cy, ring: parent.ring, dist: Math.hypot(cx - hx, cy - hy), area: Math.abs(area) / 2 }
}
/** real glass does not break into a few big wedges: cut the biggest cell across its longer axis (near its middle, a
 *  little askew) again and again until every shard is small or there are MAX_CELLS of them */
function shards(cells: CellLike[], hx: number, hy: number, sheetArea: number, r: () => number): CellLike[] {
  const amax = Math.max(0.09, sheetArea / 12)
  const out = cells.slice(), stuck = new Set<CellLike>()
  for (let guard = 0; guard < 120 && out.length < MAX_CELLS; guard++) {
    let bi = -1, ba = amax
    for (let i = 0; i < out.length; i++) if (out[i].area > ba && !stuck.has(out[i])) { ba = out[i].area; bi = i }
    if (bi < 0) break
    const c = out[bi]
    // the radial direction from the hit and the one square to it; the cut is square to whichever the cell is longer in
    const ra = Math.atan2(c.cy - hy, c.cx - hx)
    const ext = (a: number) => {
      const ux = Math.cos(a), uy = Math.sin(a)
      let lo = Infinity, hi = -Infinity
      for (let i = 0; i < c.pts.length; i += 2) { const p = ux * c.pts[i] + uy * c.pts[i + 1]; lo = Math.min(lo, p); hi = Math.max(hi, p) }
      return hi - lo
    }
    const a = (ext(ra) >= ext(ra + Math.PI / 2) ? ra : ra + Math.PI / 2) + (r() - 0.5) * 0.7
    const nx = Math.cos(a), ny = Math.sin(a)
    const d = nx * c.cx + ny * c.cy + (r() - 0.5) * 0.35 * Math.sqrt(c.area)
    const A = halfPlane(c.pts, nx, ny, d, 1), B = halfPlane(c.pts, nx, ny, d, -1)
    if (A.length < 6 || B.length < 6) { stuck.add(c); continue }
    out.splice(bi, 1, cellOf(A, c, hx, hy), cellOf(B, c, hx, hy))
  }
  return out
}
const _zero = new THREE.Vector3()
