// The curving course. The simulation stays on one straight line (distance s along -Z, exact and testable), and the
// picture bends: every vertex is shifted sideways and up by how far the road has turned between the camera and that
// point. The road's curvature kappa(s) (1/m, per axis) is fixed along the course, so a turn is seen coming, swept
// through, and left behind, like a real bend. The camera always faces along the road, banks into turns and looks a
// little into them. Offsets are tabulated each frame (every 4 m, 0-128 m ahead; linear beyond) and uploaded once as a
// shared uniform; every material uses it (built-ins through patched chunks, custom shaders through BEND_GLSL).
// Small-angle maths: offset(d) = integral 0..d of (d - u) kappa(s + u) du.
import * as THREE from 'three'
import type { RouteLayout } from '../core/route.ts'

const N = 33
const STEP = 4
/** x, y offsets (m) at 0, 4, 8 ... 128 m ahead of the camera: one vec2 per sample */
const table = new Float32Array(N * 2)
const BEND = { value: table }

/** GLSL for custom shaders: declare the table and bendWorld(worldPosition) */
export const BEND_GLSL = /* glsl */ `
uniform vec2 uBend[${N}];
vec4 bendWorld(vec4 w) {
  float d = cameraPosition.z - w.z;
  if (d <= 0.0) return w;
  float f = d / ${STEP.toFixed(1)};
  float i = min(floor(f), ${(N - 2).toFixed(1)});
  vec2 o = mix(uBend[int(i)], uBend[int(i) + 1], f - i);
  w.xy += o;
  return w;
}`
/** uniforms to spread into a custom ShaderMaterial that includes BEND_GLSL */
export const bendUniforms = (): { uBend: typeof BEND } => ({ uBend: BEND })

let installed = false
/** patch the built-in materials once, before anything compiles */
export function installBend(): void {
  if (installed) return
  installed = true
  // declarations: a vertex-only chunk every mesh vertex shader includes before main()
  THREE.ShaderChunk.batching_pars_vertex = '#define BEND_WORLD\n' + BEND_GLSL + '\n' + THREE.ShaderChunk.batching_pars_vertex
  THREE.ShaderChunk.project_vertex = /* glsl */ `
vec4 mvPosition = vec4( transformed, 1.0 );
#ifdef USE_BATCHING
  mvPosition = batchingMatrix * mvPosition;
#endif
#ifdef USE_INSTANCING
  mvPosition = instanceMatrix * mvPosition;
#endif
#ifdef BEND_WORLD
  mvPosition = viewMatrix * bendWorld( modelMatrix * mvPosition );
#else
  mvPosition = modelViewMatrix * mvPosition;
#endif
gl_Position = projectionMatrix * mvPosition;
`
  // sprites (crystal halos, deck glows) carry their own shader: bend their centre
  const sp = THREE.ShaderLib.sprite
  sp.vertexShader = sp.vertexShader
    .replace('void main() {', BEND_GLSL + '\nvoid main() {')
    .replace('vec4 mvPosition = modelViewMatrix[ 3 ];', 'vec4 mvPosition = viewMatrix * bendWorld( modelMatrix[ 3 ] );')
  // the shared table is not a Vector type, so cloned uniforms keep pointing at it
  for (const k of ['basic', 'lambert', 'phong', 'standard', 'physical', 'toon', 'matcap', 'normal', 'depth', 'distance', 'shadow', 'sprite'] as const) {
    const lib = (THREE.ShaderLib as Record<string, { uniforms: Record<string, THREE.IUniform> }>)[k]
    if (lib) lib.uniforms.uBend = BEND as unknown as THREE.IUniform
  }
}

interface Turn { a: number; b: number; kx: number; ky: number }

/** the camera's limits on a bend (the brief): bank at most 3 degrees, pitch at most 2 */
export const MAX_BANK = 0.052
export const MAX_PITCH = 0.0349
/** the highest a crest lifts the road (m) */
export const MAX_CREST = 0.35

/** each run's authored course, as fractions of its free stretch (8 m past its gate to 16 m before the next):
 *  lateral turns [from, to, curvature 1/m] and crests [from, to, height m]. Run 01: straight with one shallow rise;
 *  Run 02: an S-bend; Run 07: level and straight (a level horizon to the last gate) */
const COURSE: { turns: [number, number, number][]; crests: [number, number, number][] }[] = [
  { turns: [], crests: [[0.22, 0.78, 0.3]] },
  { turns: [[0.12, 0.44, -0.0085], [0.5, 0.82, 0.0085]], crests: [] },
  { turns: [[0.18, 0.66, 0.0065]], crests: [[0.6, 0.95, 0.22]] },
  { turns: [[0.1, 0.42, -0.0075], [0.55, 0.88, 0.006]], crests: [] },
  { turns: [[0.14, 0.5, 0.0085]], crests: [[0.52, 0.94, 0.3]] },
  { turns: [[0.1, 0.4, -0.008], [0.46, 0.84, 0.0085]], crests: [] },
  { turns: [], crests: [] },
]

/** the peak height (m) of a crest made of windows +k, -2k, +k over [a, b] with unit k (numerically) */
function crestPeak(L: number): number {
  const h = 0.05, q = L / 4
  let t = 0, y = 0, peak = 0
  for (let s = 0; s < L; s += h) {
    const w = (u: number, a: number, b: number) => (u > a && u < b ? Math.sin((Math.PI * (u - a)) / (b - a)) ** 2 : 0)
    const k = w(s, 0, q) - w(s, q, 3 * q) * 1 + w(s, 3 * q, L)
    t += k * h; y += t * h
    peak = Math.max(peak, y)
  }
  return peak
}

/** the course's curvature and the camera's view of it */
export class Bend {
  private turns: Turn[] = []
  /** 0 (straight) .. 1: how much of the course's curve is drawn (0 for the opening flight, blending in after) */
  scale = 1
  /** the camera's bank (rad), yaw and pitch into the bend, this frame */
  roll = 0
  yaw = 0
  pitch = 0
  private ox = new Float32Array(260)
  private oy = new Float32Array(260)
  // update() scratch: the last kappaInto() result, the turns inside the window, the last camera seen
  private kx = 0
  private ky = 0
  private near: Turn[] = []
  private lastS = NaN
  private lastScale = NaN

  constructor(route: RouteLayout) {
    // straight over every gate stop, gate and the first 8 m past it; each run's own turns and crests in between
    route.runs.forEach((r, i) => {
      const a = r.gateS + 8, b = r.nextGateS - 16, L = b - a
      if (L < 12) return
      const c = COURSE[i % COURSE.length]
      for (const [f0, f1, k] of c.turns) this.turns.push({ a: a + L * f0, b: a + L * f1, kx: k, ky: 0 })
      for (const [f0, f1, hgt] of c.crests) {
        const ca = a + L * f0, cl = L * (f1 - f0), q = cl / 4
        const k = Math.min(hgt, MAX_CREST) / crestPeak(cl)
        this.turns.push({ a: ca, b: ca + q, kx: 0, ky: k }, { a: ca + q, b: ca + 3 * q, kx: 0, ky: -k }, { a: ca + 3 * q, b: ca + cl, kx: 0, ky: k })
      }
    })
  }

  /** kappa over the given turns, into this.kx / this.ky (no allocation) */
  private kappaInto(s: number, list: Turn[]): void {
    let kx = 0, ky = 0
    for (let j = 0; j < list.length; j++) {
      const t = list[j]
      if (s <= t.a || s >= t.b) continue
      const w = Math.sin((Math.PI * (s - t.a)) / (t.b - t.a))
      kx += t.kx * w * w; ky += t.ky * w * w
    }
    this.kx = kx * this.scale; this.ky = ky * this.scale
  }

  /** rebuild the offset table for a camera at distance s (nothing to do if it has not moved). `amount` fades the
   *  whole curve (0 = a straight course: the opening flight sees the tunnel from outside) */
  update(s: number, reduced: boolean, amount = 1): void {
    const scale = (reduced ? 0.6 : 1) * amount
    if (s === this.lastS && scale === this.lastScale) return
    this.lastS = s; this.lastScale = scale
    this.scale = scale
    const h = 0.5, n = this.ox.length, end = s + n * h
    const near = this.near
    near.length = 0
    for (const t of this.turns) if (t.b > s && t.a < end) near.push(t)
    let tx = 0, ty = 0, x = 0, y = 0
    this.ox[0] = 0; this.oy[0] = 0
    for (let i = 1; i < n; i++) {
      this.kappaInto(s + (i - 0.5) * h, near)
      tx += this.kx * h; ty += this.ky * h
      x += tx * h; y += ty * h
      this.ox[i] = x; this.oy[i] = y
    }
    for (let j = 0; j < N; j++) { const i = Math.min(n - 1, (j * STEP) / h); table[j * 2] = this.ox[i]; table[j * 2 + 1] = this.oy[i] }
    this.kappaInto(s, near)
    // the drone banks gently into a bend (at most 3 degrees; none with reduced motion: a level horizon)
    this.roll = reduced ? 0 : Math.max(-MAX_BANK, Math.min(MAX_BANK, -this.kx * 5.5))
    const look = 10
    this.yaw = -Math.atan2(this.at(look, 0), look) * 0.45
    this.pitch = reduced ? 0 : Math.max(-MAX_PITCH, Math.min(MAX_PITCH, Math.atan2(this.at(look, 1), look) * 0.35))
  }
  /** the turns (tests) */
  get list(): readonly Turn[] { return this.turns }

  /** offset (m) on axis 0 = x, 1 = y at d metres ahead (the same interpolation as the shader) */
  at(d: number, axis: 0 | 1): number {
    if (d <= 0) return 0
    const f = d / STEP
    const i = Math.min(Math.floor(f), N - 2)
    const k = f - i
    return table[i * 2 + axis] + (table[(i + 1) * 2 + axis] - table[i * 2 + axis]) * k
  }
  /** a straight-course point -> where it is drawn (in place) */
  apply(p: THREE.Vector3, camZ: number): THREE.Vector3 {
    const d = camZ - p.z
    p.x += this.at(d, 0); p.y += this.at(d, 1)
    return p
  }
  /** a drawn point -> its straight-course position (in place) */
  unapply(p: THREE.Vector3, camZ: number): THREE.Vector3 {
    const d = camZ - p.z
    p.x -= this.at(d, 0); p.y -= this.at(d, 1)
    return p
  }
}

/** the one bend the view projects through (set by the game) */
export const BENDS: { current: Bend | null } = { current: null }
