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

/** the course's curvature and the camera's view of it */
export class Bend {
  private turns: Turn[] = []
  /** 0 (straight, reduced motion keeps a gentle 0.6) .. 1 */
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
    // straight over every gate stop, gate and the first 8 m past it; turns and gentle rises inside each run
    route.runs.forEach((r, i) => {
      const a = r.gateS + 8, b = r.nextGateS - 16
      const L = b - a
      if (L < 12) return
      const side = i % 2 === 0 ? -1 : 1
      const hill = [0.0035, -0.004, 0.003, -0.0035, 0.004, -0.003, 0.0035][i % 7]
      if (L < 34) {
        this.turns.push({ a, b, kx: side * 0.011, ky: hill })
      } else {
        const m = a + L * 0.5
        this.turns.push({ a, b: m - 1, kx: side * 0.012, ky: hill }, { a: m + 1, b, kx: -side * 0.01, ky: -hill * 0.8 })
      }
    })
  }

  /** curvature (1/m) at distance s */
  kappa(s: number): [number, number] {
    this.kappaInto(s, this.turns)
    return [this.kx, this.ky]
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

  /** rebuild the offset table for a camera at distance s (nothing to do if it has not moved) */
  update(s: number, reduced: boolean): void {
    const scale = reduced ? 0.6 : 1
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
    // the camera banks into every bend, as a game camera does (none with reduced motion)
    this.roll = reduced ? 0 : Math.max(-0.12, Math.min(0.12, -this.kx * 9))
    const look = 10
    this.yaw = -Math.atan2(this.at(look, 0), look) * 0.45
    this.pitch = Math.atan2(this.at(look, 1), look) * 0.35
  }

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
