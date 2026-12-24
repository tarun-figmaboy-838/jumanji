// The crystal world round the facility, seen only from outside (the title and the opening flight): a sky and a
// ground, so the floating city reads as hanging high over a world rather than in a void.
//   sky     a dome drawn at infinity (always behind everything, never clipped): deep sapphire-indigo at the zenith, a
//           bright cyan-violet band on the horizon, a low sun with soft crystal shafts round it and a faint aurora
//           ribbon high up (it drifts very slowly; held still with reduced motion). Calm: the title's white wordmark
//           and the HUD stay readable over it.
//   ground  a faceted crystal plain far below the islands (flat-cut facets in sapphire, indigo, violet and teal, glossy:
//           each facet reflects the sky and catches the sun), with scattered clusters of solid crystal spires rising
//           from it. It fades into the sky's own horizon colour with distance, so there is no edge.
//   clouds  a deck of soft clouds drifting slowly between the floating city and the plain (two layers, a little apart,
//           so they part over the plain as the lens moves): lit on the side toward the sun, shaded under it, fading
//           into the same haze, so the drop under the islands reads as real air with real scale.
// One draw call each (the spires are merged into the plain); all procedural (the clouds' density is a small tiling
// noise texture made at start-up); the plain and spires solid, never see-through.
import * as THREE from 'three'
import { mulberry32 } from '../game/fracture.ts'

/** the plain's height (metres): far under the islands' points (about -40) and the facility's deck (0 to 13) */
export const GROUND_Y = -190
/** the facility's centre over the plain (x, z) and the plain's reach about it */
const CX = -60, CZ = -100, REACH = 1500
/** the plain's centre (x, z) in the world's own frame: the ending moves the world so it lies under the tunnel's mouth */
export const PLAIN_CENTRE = { x: CX, z: CZ } as const

/** the plain's haze (m from the lens: it starts, it is complete), the aurora's height (sine of its elevation) and its
 *  form (0 a soft ribbon, 1 a curtain from a lit hem): over the facility (the title, where the aurora is only glimpsed)
 *  and out over the city at the end (where it is seen whole). The haze is complete inside the lens's far plane */
const TITLE = { near: 420, far: 1320, aurora: 0.42, curtain: 0, disc: 1, shafts: 1 }, ENDING = { near: 520, far: 1380, aurora: 0.27, curtain: 1, disc: 0, shafts: 0 }
/** the light's direction: the title's low sun, and in the ending a soft glow low in the sky (no disc, no shafts) */
const SUN_TITLE = new THREE.Vector3(-0.47, 0.09, -0.88).normalize()
const SUN_ENDING = new THREE.Vector3(-0.27, 0.12, -0.955).normalize()
/** the ending's light for a screen shape: low on the left on a wide screen, nearer the middle
 *  on a tall one so it stays inside a phone's narrow view */
export function endingSun(aspect: number, out = new THREE.Vector3()): THREE.Vector3 {
  const k = Math.min(1, Math.max(0, (aspect - 0.6) / 0.6))
  return out.set(-0.1 - 0.17 * k, 0.13 - 0.01 * k, -0.97).normalize()
}
/** the sky's colour toward a direction, shared by the dome and the plain's haze (so the plain melts into it) */
const SKY_GLSL = /* glsl */ `
uniform vec3 uZen, uMid, uHor, uBand, uHaze, uSunCol, uAurA, uAurB;
uniform vec3 uSun;
uniform float uSunDisc, uShafts;
uniform float uTime, uAurH, uAurC;
vec3 skyCol(vec3 d, float detail) {
  float h = d.y, up = max(h, 0.0);
  vec3 c = mix(uHor, uMid, smoothstep(0.0, 0.2, up));
  c = mix(c, uZen, smoothstep(0.16, 0.8, up));
  // under the horizon: the haze over the far plain
  c = mix(c, uHaze, smoothstep(0.0, -0.22, h));
  // the bright band along the horizon
  c += uBand * exp(-abs(h - 0.012) * 30.0) * 0.42;
  // the sun: a small bright disc, a warm-white glow and a wide soft halo
  float s = max(dot(d, uSun), 0.0);
  c += uSunCol * (smoothstep(0.9993, 0.9997, s) * 1.4 + pow(s, 160.0) * 0.5) * uSunDisc + mix(uBand, uSunCol, 0.3) * (pow(s, 24.0) * 0.16 + pow(s, 5.0) * 0.05);
  if (detail > 0.5) {
    // crystal shafts: crisp-edged wedges of light fanning from the sun (faceted, not soft rays), only in the sky
    vec3 sx = normalize(cross(uSun, vec3(0.0, 1.0, 0.0))), sy = cross(sx, uSun);
    float a = atan(dot(d, sy), dot(d, sx));
    float k = a * 9.0 / 6.2831853;
    float id = floor(k), f = fract(k);
    float on = step(0.55, fract(sin(id * 91.7) * 43758.5)) * smoothstep(0.0, 0.08, f) * smoothstep(0.42, 0.3, f);
    c += mix(uBand, uSunCol, 0.5) * on * pow(s, 4.0) * 0.16 * smoothstep(-0.01, 0.06, h) * uShafts;
    // a faint aurora ribbon high in the sky: teal below, violet above, fine vertical streaks
    float az = atan(d.x, d.z);
    float e0 = uAurH + 0.07 * sin(az * 2.0 + uTime * 0.05) + 0.035 * sin(az * 5.0 - uTime * 0.08);
    if (uAurC < 0.5) {
      float rib = exp(-pow((h - e0) / 0.07, 2.0)) * (0.55 + 0.45 * sin(az * 3.0 + uTime * 0.04));
      float streak = 0.65 + 0.35 * sin(az * 70.0 + 2.5 * sin(az * 6.0 + uTime * 0.06));
      c += mix(uAurA, uAurB, smoothstep(e0 - 0.06, e0 + 0.08, h)) * rib * streak * 0.2 * smoothstep(uAurH - 0.32, uAurH - 0.12, h);
    } else {
      // seen whole (the ending): a curtain hanging from a crisp lit hem, fine rays fading up into violet, brighter in
      // slow patches along it
      float u = h - e0, hem = smoothstep(-0.01, 0.003, u);
      float body = hem * (exp(-max(u, 0.0) / 0.09) + 0.7 * exp(-abs(u) / 0.006));
      float rays = 0.55 + 0.45 * sin(az * 150.0 + 3.0 * sin(az * 9.0 + uTime * 0.07)) * (0.6 + 0.4 * sin(az * 37.0 - uTime * 0.05));
      float patches = 0.3 + 0.7 * smoothstep(-0.5, 0.9, sin(az * 2.6 + 1.3 + uTime * 0.03));
      c += mix(uAurA, uAurB, smoothstep(0.0, 0.15, u)) * body * rays * patches * 0.24 * smoothstep(0.02, 0.12, h);
    }
  }
  return c;
}
`

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  // drawn at infinity round the lens: the far plane never clips it and it never moves with the drone
  vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0);
  gl_Position = p.xyww;
}
`
const SKY_FRAG = /* glsl */ `
varying vec3 vDir;
${SKY_GLSL}
void main() {
  gl_FragColor = vec4(skyCol(normalize(vDir), 1.0), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

const GROUND_VERT = /* glsl */ `
attribute vec3 color;
varying vec3 vW, vCol;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz; vCol = color;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`
const GROUND_FRAG = /* glsl */ `
varying vec3 vW, vCol;
uniform float uNear, uFar;
${SKY_GLSL}
void main() {
  // flat facets: the face's own normal, turned to the lens
  vec3 n = normalize(cross(dFdx(vW), dFdy(vW)));
  vec3 V = normalize(cameraPosition - vW);
  if (dot(n, V) < 0.0) n = -n;
  float dif = max(dot(n, uSun), 0.0);
  // solid crystal: its own colour lit from the sky above and the sun, then a glossy reflection of the sky, stronger
  // at grazing angles, and a sharp sun glint on the facets turned just right
  vec3 col = vCol * (0.5 + 0.38 * dif + 0.22 * max(n.y, 0.0));
  vec3 R = reflect(-V, n);
  float fres = pow(1.0 - max(dot(n, V), 0.0), 3.0);
  col += skyCol(R, 0.0) * (0.05 + 0.22 * fres);
  col += uSunCol * pow(max(dot(R, uSun), 0.0), 220.0) * 0.55;
  // distance: into the sky's own colour toward this point
  vec3 toP = vW - cameraPosition;
  float k = smoothstep(uNear, uFar, length(toP));
  col = mix(col, skyCol(normalize(toP), 0.0), k * k * (3.0 - 2.0 * k));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

/** the cloud deck: its two layers' heights over the plain (m), the size of one cloud cell (m) */
const CLOUD_UP = [70, 92], CLOUD_CELL = 340
const CLOUD_VERT = /* glsl */ `
varying vec3 vW;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`
const CLOUD_FRAG = /* glsl */ `
varying vec3 vW;
uniform sampler2D uNoise;
uniform float uNear, uFar, uLayer, uCell;
${SKY_GLSL}
float dens(vec2 p) {
  // two samples at unrelated scales and turns, so the tiling never shows
  float a = texture2D(uNoise, p).r, b = texture2D(uNoise, mat2(0.8, -0.6, 0.6, 0.8) * p * 2.3 + 0.37).r;
  return a * 0.68 + b * 0.32;
}
void main() {
  vec2 drift = vec2(uTime * 0.0016, uTime * 0.0007) * (1.0 + uLayer * 0.4);
  vec2 p = vW.xz / uCell + drift + uLayer * vec2(0.31, 0.53);
  float d = dens(p);
  float cover = smoothstep(0.52 - uLayer * 0.04, 0.66, d);
  if (cover < 0.004) discard;
  // the light: thinner toward the sun means lit on this side, thicker means shaded under the cloud's own body
  vec2 toSun = normalize(uSun.xz + vec2(1e-4)) * 0.035;
  float lit = clamp(0.6 + (d - dens(p + toSun)) * 5.0 + (d - 0.6) * 0.6, 0.18, 1.0);
  vec3 col = mix(vec3(0.22, 0.27, 0.64), vec3(0.70, 0.77, 0.97), lit);
  col += uSunCol * 0.08 * lit * lit;
  // into the sky's own haze with distance, and gone at the deck's far rim
  vec3 toP = vW - cameraPosition;
  float k = smoothstep(uNear * 0.7, uFar, length(toP));
  col = mix(col, skyCol(normalize(toP), 0.0), k * k * (3.0 - 2.0 * k));
  gl_FragColor = vec4(col, cover * (0.82 - uLayer * 0.16) * (1.0 - k * 0.6));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`
/** the clouds' density: tiling value noise in a few octaves (256 px, made once at start-up) */
function cloudNoise(): THREE.DataTexture {
  const S = 256, data = new Uint8Array(S * S * 4), rnd = mulberry32(7)
  const lattice = (P: number) => { const g = new Float32Array(P * P); for (let i = 0; i < g.length; i++) g[i] = rnd(); return g }
  const octs = [4, 8, 16, 32, 64].map(P => ({ P, g: lattice(P) }))
  const sm = (t: number) => t * t * (3 - 2 * t)
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let v = 0, amp = 0.5, tot = 0
    for (const { P, g } of octs) {
      const fx = (x / S) * P, fy = (y / S) * P, ix = Math.floor(fx), iy = Math.floor(fy), tx = sm(fx - ix), ty = sm(fy - iy)
      const at = (i: number, j: number) => g[((j % P) * P) + (i % P)]
      const top = at(ix, iy) + (at(ix + 1, iy) - at(ix, iy)) * tx, bot = at(ix, iy + 1) + (at(ix + 1, iy + 1) - at(ix, iy + 1)) * tx
      v += (top + (bot - top) * ty) * amp; tot += amp; amp *= 0.5
    }
    const i = (y * S + x) * 4
    data[i] = data[i + 1] = data[i + 2] = Math.round((v / tot) * 255); data[i + 3] = 255
  }
  const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true
  t.needsUpdate = true
  return t
}

export class CrystalWorld {
  readonly group = new THREE.Group()
  private uniforms: Record<string, THREE.IUniform>
  private disposables: { dispose(): void }[] = []

  constructor() {
    const C = (h: string) => ({ value: new THREE.Color(h) })
    this.uniforms = {
      uZen: C('#070E40'), uMid: C('#1A2A8C'), uHor: C('#3552CC'), uBand: C('#4FD2FF'), uHaze: C('#1D2878'),
      uSunCol: C('#E9F7FF'), uAurA: C('#3FF0D8'), uAurB: C('#9A7BFF'),
      uSun: { value: SUN_TITLE.clone() }, uSunDisc: { value: 1 }, uShafts: { value: 1 },
      uTime: { value: 0 }, uNear: { value: TITLE.near }, uFar: { value: TITLE.far }, uAurH: { value: TITLE.aurora }, uAurC: { value: TITLE.curtain },
    }
    // ---- the sky
    const skyGeo = new THREE.SphereGeometry(10, 48, 24)
    const skyMat = new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false, fog: false })
    const sky = new THREE.Mesh(skyGeo, skyMat)
    sky.frustumCulled = false
    sky.renderOrder = -10
    this.group.add(sky)

    // ---- the plain: a jittered grid of flat facets, finer near the facility, in four crystal tones
    const rnd = mulberry32(23)
    const N = 72, step = (REACH * 2) / N
    const hAt = (x: number, z: number) => 7 * Math.sin(x * 0.011 + 1.3) * Math.cos(z * 0.009) + 4 * Math.sin((x + z) * 0.023)
    const P: THREE.Vector3[][] = []
    for (let j = 0; j <= N; j++) {
      const row: THREE.Vector3[] = []
      for (let i = 0; i <= N; i++) {
        const edge = i === 0 || j === 0 || i === N || j === N
        const x = CX - REACH + i * step + (edge ? 0 : (rnd() - 0.5) * step * 0.7)
        const z = CZ - REACH + j * step + (edge ? 0 : (rnd() - 0.5) * step * 0.7)
        row.push(new THREE.Vector3(x, GROUND_Y + hAt(x, z) + (rnd() - 0.5) * 9, z))
      }
      P.push(row)
    }
    const TONES = ['#101C52', '#142A70', '#1C1C68', '#0E2B58', '#17247C'].map(h => new THREE.Color(h))
    const pos: number[] = [], col: number[] = []
    const tri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => {
      const t = TONES[Math.floor(rnd() * TONES.length)], k = 0.9 + rnd() * 0.2
      for (const v of [a, b, c]) { pos.push(v.x, v.y, v.z); col.push(t.r * k, t.g * k, t.b * k) }
    }
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const a = P[j][i], b = P[j][i + 1], c = P[j + 1][i], d = P[j + 1][i + 1]
      // keep only the plain inside a circle (its corners are lost in the haze anyway)
      const mx = (a.x + d.x) / 2 - CX, mz = (a.z + d.z) / 2 - CZ
      if (mx * mx + mz * mz > REACH * REACH) continue
      if ((i + j) % 2) { tri(a, c, b); tri(b, c, d) } else { tri(a, c, d); tri(a, d, b) }
    }
    // ---- crystal clusters: a tall hexagonal spire with a cut point, and a few shorter ones leaning out round it.
    // Sparse near the facility (the course stays the hero), more of them farther out; none taller than ~70 m
    const SPIRE = [['#3D6BFF', '#BFD8FF'], ['#7A5CFF', '#D9CCFF'], ['#18B8D8', '#B8F6FF'], ['#4A8DFF', '#E2F1FF']].map(([a, b]) => [new THREE.Color(a), new THREE.Color(b)])
    const spire = (x: number, y: number, z: number, h: number, r: number, tilt: number, dir: number, look: THREE.Color[]) => {
      const g = new THREE.CylinderGeometry(r * 0.92, r, h * 0.74, 6, 1, true).translate(0, h * 0.37, 0)
      const tip = new THREE.ConeGeometry(r * 0.92, h * 0.26, 6, 1, true).translate(0, h * 0.87, 0)
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt * Math.cos(dir), rnd() * Math.PI, tilt * Math.sin(dir)))
      for (const part of [g.toNonIndexed(), tip.toNonIndexed()]) {
        part.applyQuaternion(q).translate(x, y, z)
        const pa = part.getAttribute('position')
        for (let i = 0; i < pa.count; i++) {
          pos.push(pa.getX(i), pa.getY(i), pa.getZ(i))
          // dark sapphire at the foot to bright ice at the point: lit from within
          const u = Math.min(1, Math.max(0, (pa.getY(i) - y) / h))
          const c = look[0].clone().lerp(look[1], u * u * 0.8)
          col.push(c.r, c.g, c.b)
        }
        part.dispose()
      }
      g.dispose(); tip.dispose()
    }
    const placed: { x: number; z: number; r: number }[] = []
    for (let tries = 0; tries < 900 && placed.length < 56; tries++) {
      const a = rnd() * Math.PI * 2, d = 160 + Math.pow(rnd(), 0.7) * 1050
      const x = CX + Math.cos(a) * d, z = CZ + Math.sin(a) * d, R = 14 + rnd() * 16
      // fewer close in: a cluster near the facility only one time in three
      if (d < 330 && rnd() < 0.66) continue
      if (placed.some(o => Math.hypot(o.x - x, o.z - z) < o.r + R + 40)) continue
      placed.push({ x, z, r: R })
      const y = GROUND_Y + hAt(x, z) - 3, look = SPIRE[placed.length % SPIRE.length], H = 34 + rnd() * 36
      spire(x, y, z, H, R * 0.32, (rnd() - 0.5) * 0.12, rnd() * 6.28, look)
      const n = 3 + Math.floor(rnd() * 4)
      for (let i = 0; i < n; i++) {
        const t = (i / n) * Math.PI * 2 + rnd() * 0.5, rr = R * (0.35 + 0.35 * rnd())
        spire(x + Math.cos(t) * rr, y, z + Math.sin(t) * rr, H * (0.3 + 0.35 * rnd()), R * (0.12 + 0.1 * rnd()), 0.25 + rnd() * 0.3, t, look)
      }
    }
    const groundGeo = new THREE.BufferGeometry()
    groundGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    groundGeo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
    groundGeo.computeBoundingSphere()
    const groundMat = new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: GROUND_VERT, fragmentShader: GROUND_FRAG, fog: false })
    const ground = new THREE.Mesh(groundGeo, groundMat)
    ground.renderOrder = -9
    this.group.add(ground)
    this.disposables.push(skyGeo, skyMat, groundGeo, groundMat)

    // ---- the cloud deck: two layers of soft cloud between the islands and the plain
    const noise = cloudNoise(), cloudGeo = new THREE.CircleGeometry(REACH, 48).rotateX(-Math.PI / 2)
    this.disposables.push(noise, cloudGeo)
    CLOUD_UP.forEach((up, i) => {
      const mat = new THREE.ShaderMaterial({
        uniforms: { ...this.uniforms, uNoise: { value: noise }, uLayer: { value: i }, uCell: { value: CLOUD_CELL * (1 + i * 0.35) } },
        vertexShader: CLOUD_VERT, fragmentShader: CLOUD_FRAG, transparent: true, depthWrite: false, fog: false,
      })
      const deck = new THREE.Mesh(cloudGeo, mat)
      deck.position.set(CX, GROUND_Y + up, CZ)
      deck.renderOrder = -8 + i
      this.group.add(deck)
      this.disposables.push(mat)
    })
  }

  /** the title's look, or the ending's (the drone level with the horizon, high over the city): there the aurora rides
   *  lower in the sky so its whole ribbon shows, and the plain's haze starts farther out (the plain lies deeper) */
  setEnding(on: boolean): void {
    const v = on ? ENDING : TITLE
    this.uniforms.uNear.value = v.near; this.uniforms.uFar.value = v.far
    this.uniforms.uAurH.value = v.aurora; this.uniforms.uAurC.value = v.curtain
    this.uniforms.uSunDisc.value = v.disc; this.uniforms.uShafts.value = v.shafts
    this.uniforms.uSun.value.copy(on ? SUN_ENDING : SUN_TITLE)
  }
  /** the ending's light moves with the screen's shape (endingSun) */
  aimSun(dir: THREE.Vector3): void { this.uniforms.uSun.value.copy(dir) }
  /** the aurora's slow drift (held still with reduced motion) */
  update(dt: number, reduced = false): void {
    if (!reduced) this.uniforms.uTime.value += dt
  }
  dispose(): void { for (const d of this.disposables) d.dispose() }
}
