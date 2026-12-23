// The breach: a right answer turns the drawing's triangle into crystal glass, an electric blast runs round it, and it
// bursts into shards, leaving a triangular opening in the wall lined with hologram light, which the drone flies
// through. The wall itself stays where it is, and nothing slides. With three drawings (G01, G02) the two wrong
// triangles shatter, the right one charges, and its lightning leaps to a doorway that crystallizes in the middle.
// Everything here is in the wall's own metres (x across, y up from the floor, z out of the face toward the drone).
import * as THREE from 'three'
import type { Materials } from './materials.ts'
import { edgeVectors, prismGeometry } from './shapes.ts'

export type V2 = [number, number]
export type Tri = [V2, V2, V2]

const PANE_T = 0.07
/** the bolts and the panes stand this far in front of the face */
const FRONT = 0.2
const HOLO = new THREE.Color('#9FF4FF')
const MAX_Q = 900

/** counter-clockwise (the glass and the hole test both expect it) */
export function ccw(t: Tri): Tri {
  const [a, b, c] = t
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) >= 0 ? t : [a, c, b]
}
/** the incircle's centre and radius: the safest point to fly through */
export function incircle(t: Tri): { x: number; y: number; r: number } {
  const [A, B, C] = t
  const a = Math.hypot(B[0] - C[0], B[1] - C[1]), b = Math.hypot(A[0] - C[0], A[1] - C[1]), c = Math.hypot(A[0] - B[0], A[1] - B[1])
  const p = a + b + c
  const x = (a * A[0] + b * B[0] + c * C[0]) / p, y = (a * A[1] + b * B[1] + c * C[1]) / p
  const area = Math.abs((B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0])) / 2
  return { x, y, r: (2 * area) / p }
}
/** the triangle moved and scaled about its incentre so the incircle has radius r at (x, y) */
export function fitTri(t: Tri, x: number, y: number, r: number): Tri {
  const ic = incircle(t), k = r / Math.max(1e-6, ic.r)
  return t.map(([px, py]) => [x + (px - ic.x) * k, y + (py - ic.y) * k] as V2) as Tri
}

interface Pane { mesh: THREE.Mesh; mat: THREE.ShaderMaterial; tri: Tri; pts: number[]; cx: number; cy: number; w: number; h: number }

/** one glass triangle as a prism centred on its own bounding box (the shatter reads its world matrix and outline) */
function makePane(mats: Materials, tri: Tri, tint: THREE.Color): Pane {
  const t = ccw(tri)
  const xs = t.map(p => p[0]), ys = t.map(p => p[1])
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2
  const pts = t.flatMap(([x, y]) => [x - cx, y - cy])
  const hx = (Math.max(...xs) - Math.min(...xs)) / 2, hy = (Math.max(...ys) - Math.min(...ys)) / 2
  const mat = mats.glass(hx, hy, true)
  mat.uniforms.uEdge.value = edgeVectors(pts)
  mat.uniforms.uTint.value.copy(tint)
  mat.uniforms.uRim.value.set('#F4FFFF')
  mat.uniforms.uAlpha.value = 0
  mat.uniforms.uGlow.value = 0.35
  mat.depthWrite = false
  const mesh = new THREE.Mesh(prismGeometry(pts, PANE_T, 0.02), mat)
  mesh.position.set(cx, cy, FRONT)
  mesh.renderOrder = 6
  return { mesh, mat, tri: t, pts, cx, cy, w: hx * 2, h: hy * 2 }
}

interface Arc { a: V2; b: V2; kind: 'cover' | 'branch' | 'edge'; amp: number; w: number; t0: number; grow: number; fr: number[]; sp: number[]; ph: number[] }
function makeArc(a: V2, b: V2, kind: Arc['kind'], amp: number, w: number, t0: number, grow: number, r: () => number): Arc {
  return { a, b, kind, amp, w, t0, grow, fr: [6 + r() * 4, 13 + r() * 6, 24 + r() * 8], sp: [3 + r() * 2, 5 + r() * 3, 9 + r() * 4], ph: [r() * 6.28, r() * 6.28, r() * 6.28] }
}
/** the point of the triangle's outline nearest p, slid a little along its side */
function nearestOn(t: Tri, p: V2, slide: number): V2 {
  let best: V2 = t[0], bd = Infinity
  for (let i = 0; i < 3; i++) {
    const a = t[i], b = t[(i + 1) % 3], dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy || 1
    const L = Math.sqrt(L2)
    let u = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2
    u = Math.min(0.95, Math.max(0.05, u + slide / L))
    const q: V2 = [a[0] + dx * u, a[1] + dy * u], d = Math.hypot(q[0] - p[0], q[1] - p[1])
    if (d < bd) { bd = d; best = q }
  }
  return best
}

const BOLT_VERT = /* glsl */ `
attribute float aSide;
attribute float aI;
varying float vSide;
varying float vI;
void main() { vSide = aSide; vI = aI; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`
const BOLT_FRAG = /* glsl */ `
uniform float uOp;
uniform vec3 uGlow;
varying float vSide;
varying float vI;
void main() {
  float d = abs(vSide);
  float core = 1.0 - smoothstep(0.12, 0.3, d);
  float glow = exp(-d * d * 7.0) * (1.0 - smoothstep(0.7, 1.0, d));
  vec3 col = mix(uGlow * glow * 0.8, vec3(1.0), core);
  gl_FragColor = vec4(col * uOp * vI, 1.0);
}`

/** the opening's lining: the three inner walls of the cut, in moving hologram light */
const LINE_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`
const LINE_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uTime;
uniform float uOn;
varying vec2 vUv;
void main() {
  // vUv.x runs along the edge (metres), vUv.y across the wall's depth (0 back, 1 front)
  float lines = pow(abs(sin((vUv.x * 9.0 - uTime * 2.2) * 3.14159)), 18.0);
  float depthBand = pow(abs(sin((vUv.y * 3.0 + uTime * 0.8) * 3.14159)), 6.0);
  float rim = exp(-pow((vUv.y - 1.0) / 0.12, 2.0)) + exp(-pow(vUv.y / 0.12, 2.0)) * 0.6;
  float a = (0.22 + 0.5 * lines + 0.25 * depthBand + 0.9 * rim) * uOn;
  gl_FragColor = vec4(mix(uColor, vec3(1.0), 0.35 * rim) * a, a);
}`

export class Breach {
  readonly group = new THREE.Group()
  private panes: Pane[] = []
  private spares: Pane[] = []
  private boltPos = new Float32Array(MAX_Q * 6 * 3)
  private boltSide = new Float32Array(MAX_Q * 6)
  private boltI = new Float32Array(MAX_Q * 6)
  private boltGeo = new THREE.BufferGeometry()
  /** one continuous strip per bolt, soft across its width: a white core inside a cyan glow (no hard edges) */
  private boltMat = new THREE.ShaderMaterial({
    vertexShader: BOLT_VERT, fragmentShader: BOLT_FRAG, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
    uniforms: { uOp: { value: 0 }, uGlow: { value: new THREE.Color('#7FE6FF') } },
  })
  private boltMesh: THREE.Mesh
  private lining: THREE.Mesh | null = null
  private liningMat = new THREE.ShaderMaterial({
    vertexShader: LINE_VERT, fragmentShader: LINE_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { uColor: { value: HOLO.clone() }, uTime: { value: 0 }, uOn: { value: 0 } },
  })
  /** the charge: arcs that crawl in over the whole wall, focus into the drawing and crackle round it */
  private arcs: Arc[] = []
  private chargeT = -1
  private cover = 0.8
  private focus = 0.6
  private chargePane = -1
  private release = -1
  private time = 0
  private seed = 1
  private rnd = () => { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647 }
  reduced = false

  constructor(private mats: Materials) {
    this.boltGeo.setAttribute('position', new THREE.BufferAttribute(this.boltPos, 3))
    this.boltGeo.setAttribute('aSide', new THREE.BufferAttribute(this.boltSide, 1))
    this.boltGeo.setAttribute('aI', new THREE.BufferAttribute(this.boltI, 1))
    this.boltGeo.setDrawRange(0, 0)
    this.boltMesh = new THREE.Mesh(this.boltGeo, this.boltMat)
    this.boltMesh.renderOrder = 9
    this.boltMesh.frustumCulled = false
    this.group.add(this.boltMesh)
  }

  /** the drawings become glass (they fade in over the engraving as it drains) */
  crystallize(tris: Tri[], tint: THREE.Color): void {
    this.clear()
    for (const t of tris) { const p = makePane(this.mats, t, tint); this.panes.push(p); this.group.add(p.mesh) }
  }
  pane(i: number): Pane | null { return this.panes[i] ?? null }
  get count(): number { return this.panes.length }
  /** one more glass triangle (the doorway), fading in where it stands; returns its index */
  addPane(tri: Tri, tint: THREE.Color): number {
    const p = makePane(this.mats, tri, tint)
    this.panes.push(p); this.group.add(p.mesh)
    return this.panes.length - 1
  }
  /**
   * The electric blast, one smooth movement: arcs start at the wall's jambs and header and crawl in across the whole
   * face (cover seconds), reach the triangle, then draw their tails in after them so all the energy gathers in the
   * drawing while its edges crackle brighter and its glass glows (focus seconds). It holds there until burst().
   * `from`: the arcs start at this point instead (the charge leaping from the right drawing to the doorway).
   */
  charge(t: Tri, pane: number, wall: { halfW: number; h: number }, cover: number, focus: number, seed: number, from: V2 | null = null): void {
    this.seed = (seed % 2147483646) + 1
    const tri = ccw(t), r = this.rnd
    this.arcs = []
    this.chargeT = 0; this.cover = this.reduced ? 0.01 : cover; this.focus = focus; this.chargePane = pane; this.release = -1
    const starts: V2[] = []
    if (from) for (let i = 0; i < 4; i++) starts.push(from)
    else if (!this.reduced) {
      const X = wall.halfW - 0.05, H = wall.h - 0.1
      for (const y of [0.7, 1.9, 3.1, 4.2]) starts.push([-X, y + (r() - 0.5) * 0.4], [X, y + (r() - 0.5) * 0.4])
      for (const x of [-2.2, -0.7, 0.8, 2.3]) starts.push([x + (r() - 0.5) * 0.5, H])
    }
    starts.forEach((a0, i) => {
      const b0 = nearestOn(tri, a0, (r() - 0.5) * 0.6)
      const L = Math.hypot(b0[0] - a0[0], b0[1] - a0[1])
      this.arcs.push(makeArc(a0, b0, 'cover', Math.min(0.5, 0.11 * L + 0.06), 1, (i % 4) * 0.07 + r() * 0.08, 0.42 + r() * 0.18, r))
      // a forked side branch off the middle of some arcs
      if (i % 2 === 0) {
        const m: V2 = [a0[0] + (b0[0] - a0[0]) * 0.5, a0[1] + (b0[1] - a0[1]) * 0.5], ang = Math.atan2(b0[1] - a0[1], b0[0] - a0[0]) + (r() < 0.5 ? 1 : -1) * (0.6 + r() * 0.5)
        const len = 0.35 + r() * 0.5
        this.arcs.push(makeArc(m, [m[0] + Math.cos(ang) * len, m[1] + Math.sin(ang) * len], 'branch', 0.06 + len * 0.08, 0.55, (i % 4) * 0.07 + 0.3 + r() * 0.1, 0.25, r))
      }
    })
    // the triangle's own sides: two strands each, crackling as the energy arrives
    for (let i = 0; i < 3; i++) {
      const a0 = tri[i], b0 = tri[(i + 1) % 3]
      this.arcs.push(makeArc(a0, b0, 'edge', 0.05, 1, 0, 0.01, r), makeArc(a0, b0, 'edge', 0.09, 0.6, 0, 0.01, r))
    }
  }
  /** the charge is spent (the glass bursts): the arcs flash and are gone in 120 ms */
  burst(): void { if (this.chargeT >= 0) this.release = 0 }
  /** the opening's lining, once the pane has burst */
  open(t: Tri, depth: number): void {
    this.lining?.geometry.dispose()
    if (this.lining) this.group.remove(this.lining)
    const tri = ccw(t), pos: number[] = [], uv: number[] = [], z0 = -depth / 2, z1 = depth / 2 + 0.01
    for (let i = 0; i < 3; i++) {
      const a = tri[i], b = tri[(i + 1) % 3], L = Math.hypot(b[0] - a[0], b[1] - a[1])
      pos.push(a[0], a[1], z0, b[0], b[1], z0, b[0], b[1], z1, a[0], a[1], z0, b[0], b[1], z1, a[0], a[1], z1)
      uv.push(0, 0, L, 0, L, 1, 0, 0, L, 1, 0, 1)
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    this.lining = new THREE.Mesh(g, this.liningMat)
    this.lining.renderOrder = 5
    this.group.add(this.lining)
    this.liningMat.uniforms.uOn.value = 0
  }
  hidePane(i: number): void { const p = this.panes[i]; if (p) p.mesh.visible = false }
  /** the pane cut into four triangles (its corners and side midpoints): each bursts on its own, so the glass breaks
   *  into many small triangular pieces. They stay hidden; the shatter only reads their place and outline */
  quarters(i: number): Pane[] {
    const p = this.panes[i]
    if (!p) return []
    const [a, b, c] = p.tri, m = (u: V2, v: V2): V2 => [(u[0] + v[0]) / 2, (u[1] + v[1]) / 2]
    const ab = m(a, b), bc = m(b, c), ca = m(c, a)
    const tint = p.mat.uniforms.uTint.value as THREE.Color
    return ([[a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]] as Tri[]).map(t => {
      const q = makePane(this.mats, t, tint)
      q.mesh.visible = false
      this.group.add(q.mesh)
      this.spares.push(q)
      return q
    })
  }

  update(dt: number): void {
    this.time += dt
    this.liningMat.uniforms.uTime.value = this.time
    const lu = this.liningMat.uniforms.uOn
    if (this.lining) lu.value = Math.min(1, lu.value + dt / 0.35)
    // the panes fade in (150 ms) and glow while charged
    for (const p of this.panes) if (p.mesh.visible) p.mat.uniforms.uAlpha.value = Math.min(0.55, p.mat.uniforms.uAlpha.value + dt / 0.27)
    // the charge: every arc moves on smooth noise every frame (no redraws, no jumps)
    if (this.chargeT >= 0) {
      this.chargeT += dt
      let op = 1
      if (this.release >= 0) { this.release += dt; op = Math.max(0, 1 - this.release / 0.12); if (op <= 0) { this.chargeT = -1; this.boltMat.uniforms.uOp.value = 0; this.boltGeo.setDrawRange(0, 0); return } }
      const fk = Math.min(1, Math.max(0, (this.chargeT - this.cover) / this.focus))
      const p = this.panes[this.chargePane]
      if (p) p.mat.uniforms.uGlow.value = 0.35 + 1.1 * fk * fk
      this.boltMat.uniforms.uOp.value = op * (this.release >= 0 ? 1.6 : 1)
      this.drawArcs(fk)
    }
  }

  private drawArcs(fk: number): void {
    const t = this.chargeT, tm = this.time, strokes: { pts: V2[]; w: number; i: number }[] = []
    const ease = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : 1 - Math.pow(1 - x, 3))
    for (const a of this.arcs) {
      let head = 1, tail = 0, inten = 1, amp = a.amp
      if (a.kind === 'edge') {
        // the sides wake as the first arcs arrive and blaze through the focus
        inten = Math.min(1, Math.max(0, (t - this.cover * 0.7) / 0.25)) * (0.55 + 0.75 * fk)
        amp *= 1 - 0.3 * fk
      } else {
        head = ease((t - a.t0) / a.grow)
        if (head <= 0) continue
        // the focus: the tail runs in after the head, drawing the arc into the drawing
        tail = ease(fk * 1.15 - (a.kind === 'branch' ? 0 : 0.1))
        if (a.kind === 'branch') { tail = Math.max(tail, ease(fk * 1.8)); head = Math.max(head, tail) }
        if (tail >= 0.999) continue
        inten = Math.min(1, (t - a.t0) / 0.08) * (1 + 0.25 * fk)
        amp *= 1 - 0.45 * fk
      }
      if (inten <= 0.01) continue
      // a slow living shimmer, never a hard flicker
      inten *= this.reduced ? 1 : 0.82 + 0.18 * Math.sin(tm * 23 + a.ph[0] * 7) * Math.sin(tm * 13.7 + a.ph[1] * 5)
      const n = 26, pts: V2[] = []
      const dx = a.b[0] - a.a[0], dy = a.b[1] - a.a[1], L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L
      for (let k = 0; k < n; k++) {
        const u = tail + (head - tail) * (k / (n - 1))
        const env = Math.pow(Math.sin(Math.PI * u), 0.75)
        // three slow waves that travel along the arc and a fine fast crackle on top
        const w = Math.sin(u * a.fr[0] + tm * a.sp[0] + a.ph[0]) * 0.55 + Math.sin(u * a.fr[1] - tm * a.sp[1] + a.ph[1]) * 0.3 +
          Math.sin(u * a.fr[2] + tm * a.sp[2] + a.ph[2]) * 0.15 + (this.reduced ? 0 : Math.sin(u * 61 + tm * 47 + a.ph[0]) * 0.09)
        const off = amp * env * w
        pts.push([a.a[0] + dx * u + nx * off, a.a[1] + dy * u + ny * off])
      }
      strokes.push({ pts, w: a.w, i: inten })
    }
    this.strips(strokes, 0.17)
  }

  /** one continuous strip per stroke in the face's plane, mitred at every joint (the drone looks square at the wall),
   *  its side coordinate running -1..1 across for the soft core and glow */
  private strips(strokes: { pts: V2[]; w: number; i: number }[], width: number): void {
    const P = this.boltPos, S = this.boltSide, I = this.boltI, z = FRONT + PANE_T
    let q = 0
    for (const st of strokes) {
      const n = st.pts.length, hw = (width * st.w) / 2
      const L: V2[] = [], R: V2[] = []
      for (let i = 0; i < n; i++) {
        const a = st.pts[Math.max(0, i - 1)], b = st.pts[Math.min(n - 1, i + 1)]
        const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1
        // the tips taper to a point
        const t = Math.min(1, Math.min(i, n - 1 - i) / 2 + 0.25)
        const nx = (-dy / l) * hw * t, ny = (dx / l) * hw * t
        const p = st.pts[i]
        L.push([p[0] + nx, p[1] + ny]); R.push([p[0] - nx, p[1] - ny])
      }
      for (let i = 1; i < n && q < MAX_Q; i++, q++) {
        const o = q * 18, os = q * 6
        P.set([L[i - 1][0], L[i - 1][1], z, R[i - 1][0], R[i - 1][1], z, R[i][0], R[i][1], z, L[i - 1][0], L[i - 1][1], z, R[i][0], R[i][1], z, L[i][0], L[i][1], z], o)
        S.set([1, -1, -1, 1, -1, 1], os)
        I.fill(st.i, os, os + 6)
      }
    }
    ;(this.boltGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true
    ;(this.boltGeo.getAttribute('aSide') as THREE.BufferAttribute).needsUpdate = true
    ;(this.boltGeo.getAttribute('aI') as THREE.BufferAttribute).needsUpdate = true
    this.boltGeo.setDrawRange(0, q * 6)
  }

  /** everything gone (a new gate, start over) */
  clear(): void {
    for (const p of [...this.panes, ...this.spares]) { this.group.remove(p.mesh); p.mesh.geometry.dispose(); p.mat.dispose() }
    this.panes = []; this.spares = []
    this.arcs = []; this.chargeT = -1; this.release = -1
    this.boltMat.uniforms.uOp.value = 0
    this.boltGeo.setDrawRange(0, 0)
    if (this.lining) { this.group.remove(this.lining); this.lining.geometry.dispose(); this.lining = null }
    this.liningMat.uniforms.uOn.value = 0
  }
}
