// Out of the tunnel (S20): what the drone bursts out into after Gate 8. The tunnel's mouth is framed by a solid crystal
// collar with a lit inner edge (it hides the modules' cut ends and reads as the way out); seen from inside, the opening
// glows with the daylight beyond (a veil of light that thins as the drone nears it, so the sky and the city open up)
// and that light pools on the floor of the last stretch. Beyond it the drone comes out inside the crystal city, in the
// open air: floating districts stand either side of it with their towers rising high over its eye, a skyline ring
// beyond them, the far city spread to the haze and lower districts under it (built by the same hand as the title's
// city, js/src/world/city.ts), traffic circling them (the nearest streams at the drone's own height), and deep under it all the title's own crystal world (sky, sun, aurora,
// the faceted plain with its spires, js/src/world/crystalWorld.ts), lent by the facility while the drone is out here
// and handed back after, centred under the mouth. Drawn only for the ending.
import * as THREE from 'three'
import { mulberry32 } from '../game/fracture.ts'
import { CityBuilder, HUES, type Isle } from './city.ts'
import { PLAIN_CENTRE, endingSun, type CrystalWorld } from './crystalWorld.ts'
import { solidCrystal } from './crystal.ts'
import { EYE, FLOOR_Y } from '../core/route.ts'
import { OUT_M, RISE_M } from '../core/ending.ts'
import { merge, paint, profile, ring } from './tunnel.ts'

/** where the districts stand, as seen from the mouth: each slot an arc (rad, either side of straight ahead), a reach
 *  (m), the top of its rock (m: the drone rests at about 3 m) and its central tower's height and its rock's radius (m).
 *  The drone comes out inside the city: the nearest pair stands at a wide screen's edges with its towers rising off the
 *  top of the frame, a pair nearer the middle keeps a phone's narrow view framed too, more stand out to the sides, a
 *  ring beyond carries the skyline over the horizon, the far city spreads to the haze, and lower districts under the
 *  drone's eye keep the depth below it */
const SLOTS: [number, number, number, number, number, number, number, number, number, number, number][] = [
  // count, arc from, arc to, reach from, reach to, rock top from, to, tower from, to, radius from, to
  [1, -0.95, -0.62, 48, 70, -34, -26, 78, 96, 15, 19], [1, 0.62, 0.95, 52, 74, -34, -26, 78, 96, 15, 19],
  [1, -0.46, -0.3, 92, 130, -38, -30, 70, 88, 13, 17], [1, 0.3, 0.46, 96, 135, -38, -30, 70, 88, 13, 17],
  [2, -1.3, -0.95, 70, 140, -40, -30, 64, 84, 13, 17], [2, 0.95, 1.3, 70, 140, -40, -30, 64, 84, 13, 17],
  [6, -0.9, 0.9, 170, 330, -50, -36, 56, 76, 11, 16],
  [9, -1.1, 1.1, 340, 700, -62, -42, 52, 74, 10, 16],
  [4, -0.75, 0.75, 80, 220, -86, -70, 30, 42, 9, 13], [2, -0.2, 0.2, 95, 170, -70, -60, 34, 44, 10, 13],
]
/** the calm wedge straight ahead, behind the prize and the result (rad, m): kept clear of any district whose towers
 *  rise past the drone's eye (the low ones under it may stand there) */
const CALM = { a: 0.22, d: 260 }
/** the band round the drone's eye the traffic keeps out of (m), and how near its rest a stream may pass (m): a stream
 *  at eye height or close by shows as loose bars of light */
const EYE_BAND = 7, TRAFFIC_CLEAR = 48
/** the plain: its centre this far ahead of the mouth (m), so its far rim lies past the haze's end in every direction
 *  seen, and this much deeper than over the facility (m), so the city floats high over it */
const PLAIN_AHEAD = 120, PLAIN_DROP = 150
/** the veil of daylight in the opening: full from this far back (m), gone this close to the mouth (m) */
const VEIL_FAR = 30, VEIL_NEAR = 2.5
/** the daylight's pool on the floor of the last stretch (m) */
const POOL_M = 22

export class ExitCity {
  readonly group = new THREE.Group()
  private world: CrystalWorld | null = null
  private worldHome: THREE.Object3D | null = null
  private disposables: { dispose(): void }[] = []
  private traffic: THREE.InstancedMesh
  private cars: { x: number; z: number; y: number; rad: number; dir: number; w: number; a0: number }[] = []
  private time = 0
  private readonly mouthS: number
  private veil: THREE.ShaderMaterial
  private pool: THREE.MeshBasicMaterial
  /** the screen shape the sky's light was last aimed for */
  private aimedFor = 0
  private sun = new THREE.Vector3()

  constructor(mouthS: number) {
    this.mouthS = mouthS
    this.group.visible = false
    const g = this.group
    // the mouth's pieces are drawn in the tunnel's own frame (its floor at FLOOR_Y, as Tunnel's group stands), so the
    // collar sits on the tunnel's floor and no band of open air shows under it
    const mouth = new THREE.Group()
    mouth.position.y = FLOOR_Y
    g.add(mouth)
    // ---- the mouth's collar, built into the tunnel like its last rib: a slim crystal lip round the opening (as deep
    // as the ribs stand in, its floor run under the floor plate so no sill crosses the floor), dark backing in the
    // walls' own tone closing the bays' cut ends (read as the bays' end walls, not a plate stuck on), and one fine lit
    // edge round the opening on each face, like every rib's
    const collarMat = solidCrystal('#3E6FE0', 0.7), backMat = solidCrystal('#14284C', 0.45)
    const zc = -mouthS + 0.45
    const collar = new THREE.Mesh(ring(-0.2, 0.04, 1.0, 0.04, true).translate(0, 0, zc), collarMat)
    const back = new THREE.Mesh(ring(0.02, 0.72, 0.9, 0, true).translate(0, 0, zc - 0.05), backMat)
    const edgeMat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: true })
    const edges = new THREE.Mesh(merge([
      paint(ring(-0.215, -0.17, 0.02, 0, true).translate(0, 0, zc + 0.51), '#65E8FF', 0.9),
      paint(ring(-0.215, -0.17, 0.02, 0, true).translate(0, 0, zc - 0.51), '#9FEFFF'),
    ]), edgeMat)
    mouth.add(collar, back, edges)
    this.disposables.push(backMat, back.geometry)
    this.disposables.push(collarMat, collar.geometry, edgeMat, edges.geometry)
    // ---- the daylight in the opening, seen from inside: white-hot at its heart, cyan toward the frame, added over the
    // sky beyond (so the world shows through it), and its pool on the floor, brightest at the mouth
    const sec = profile(0, 0), floorY = sec[0].y, roofY = Math.max(...sec.map(v => v.y)), halfW = sec[1].x
    this.veil = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
      uniforms: { uAmt: { value: 0 }, uC: { value: new THREE.Vector2(0, floorY + (roofY - floorY) * 0.45) }, uR: { value: new THREE.Vector2(halfW, (roofY - floorY) * 0.6) },
        uHot: { value: new THREE.Color('#F2FBFF') }, uMid: { value: new THREE.Color('#7CC8FF') } },
      vertexShader: 'varying vec2 vP; void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform float uAmt; uniform vec2 uC, uR; uniform vec3 uHot, uMid; varying vec2 vP;
        void main() {
          float d = length((vP - uC) / uR);
          vec3 col = mix(uHot, uMid, smoothstep(0.05, 0.75, d)) * (1.0 - 0.55 * smoothstep(0.5, 1.35, d));
          gl_FragColor = vec4(col * uAmt, 1.0);
        }`,
    })
    const veil = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(profile(-0.2, 0.2))), this.veil)
    veil.position.z = -mouthS + 0.45
    veil.renderOrder = 8
    const poolTex = poolTexture()
    this.pool = new THREE.MeshBasicMaterial({ map: poolTex, color: '#BFE8FF', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(halfW * 2, POOL_M).rotateX(-Math.PI / 2).translate(0, floorY + 0.02, -mouthS + 0.9 + POOL_M / 2), this.pool)
    pool.renderOrder = 1
    mouth.add(veil, pool)
    this.disposables.push(this.veil, veil.geometry, this.pool, poolTex, pool.geometry)

    // ---- the floating districts round the drone (SLOTS): the wedge straight ahead is kept calm behind the prize
    const rnd = mulberry32(41)
    const city = new CityBuilder(rnd)
    const isles: Isle[] = []
    for (const [count, a0, a1, d0, d1, t0, t1, h0, h1, r0, r1] of SLOTS) {
      for (let placed = 0, tries = 0; placed < count && tries < 400; tries++) {
        const a = a0 + rnd() * (a1 - a0), d = d0 + rnd() * (d1 - d0)
        const x = Math.sin(a) * d, z = -mouthS - Math.cos(a) * d
        const R = r0 + rnd() * (r1 - r0)
        if (Math.abs(a) < CALM.a && d < CALM.d && t1 + h1 > 0) continue
        if (isles.some(o => Math.hypot(o.x - x, o.z - z) < o.R + R + 26)) continue
        const top = t0 + rnd() * (t1 - t0), spin = rnd() * Math.PI, H0 = h0 + rnd() * (h1 - h0)
        isles.push({ x, z, R, top, H0 })
        city.district(isles[isles.length - 1], spin, HUES[isles.length % 3], isles.length, d > 300)
        placed++
      }
    }
    const lightMat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: true })
    const built = city.build(lightMat)
    g.add(...built.meshes)
    this.disposables.push(lightMat, ...built.disposables)

    // ---- the city's traffic: lights circling each district at two heights, the two streams going opposite ways,
    // each on a faint lit lane (one draw call for all the lights, one for all the lanes)
    const lanes: number[] = [], eye = EYE + RISE_M
    isles.forEach((o, i) => {
      for (const [y0, rad, dir, n, v] of [[o.top + o.H0 * 0.38, o.R + 4.5, 1, 8, 9 + (i % 3)], [o.top + o.H0 * 0.62, o.R + 2.5, -1, 6, 7 + (i % 2)]]) {
        const y = Math.abs(y0 - eye) < EYE_BAND ? eye + (y0 < eye ? -EYE_BAND : EYE_BAND) : y0
        if (Math.hypot(Math.hypot(o.x, o.z + mouthS + OUT_M) - rad, y - eye) < TRAFFIC_CLEAR) continue
        for (let k = 0; k < n; k++) this.cars.push({ x: o.x, z: o.z, y, rad, dir, w: v / rad, a0: (k / n) * Math.PI * 2 })
        const N = 48
        for (let k = 0; k < N; k++) {
          const a0 = (k / N) * Math.PI * 2, a1 = ((k + 1) / N) * Math.PI * 2
          lanes.push(o.x + Math.cos(a0) * rad, y, o.z + Math.sin(a0) * rad, o.x + Math.cos(a1) * rad, y, o.z + Math.sin(a1) * rad)
        }
      }
    })
    const carGeo = new THREE.BoxGeometry(0.5, 0.35, 2.6), carMat = new THREE.MeshBasicMaterial({ color: '#E8FBFF', fog: true })
    this.traffic = new THREE.InstancedMesh(carGeo, carMat, this.cars.length)
    this.traffic.frustumCulled = false
    const laneGeo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(lanes, 3))
    const laneMat = new THREE.LineBasicMaterial({ color: '#9FEFFF', transparent: true, opacity: 0.4, fog: true })
    g.add(this.traffic, new THREE.LineSegments(laneGeo, laneMat))
    this.disposables.push(carGeo, carMat, laneGeo, laneMat)
    this.placeCars()
  }

  /** the city is on: borrow the crystal world (sky, plain, spires) and centre its plain under the mouth */
  open(world: CrystalWorld): void {
    this.group.visible = true
    if (this.world === world) return
    this.world = world
    this.worldHome = world.group.parent
    this.group.add(world.group)
    world.setEnding(true)
    this.aimedFor = 0
    world.group.position.set(-PLAIN_CENTRE.x, -PLAIN_DROP, -this.mouthS - PLAIN_AHEAD - PLAIN_CENTRE.z)
  }
  /** the city is off: the crystal world goes back where it came from, as it was */
  close(): void {
    this.group.visible = false
    const w = this.world
    if (!w) return
    w.group.position.set(0, 0, 0)
    w.setEnding(false)
    this.worldHome?.add(w.group)
    this.world = null; this.worldHome = null
  }
  get isOpen(): boolean { return this.group.visible }

  /** the sky's light for this screen shape (a tall phone keeps it nearer the middle) */
  aim(aspect: number): void {
    if (!this.world || Math.abs(aspect - this.aimedFor) < 1e-3) return
    this.aimedFor = aspect
    this.world.aimSun(endingSun(aspect, this.sun))
  }
  /** `camS`: the drone's distance along the course; `air`: 0..1, how far the mouth has opened (the light comes on) */
  update(dt: number, reduced: boolean, camS: number, air: number): void {
    if (!this.group.visible) return
    this.world?.update(dt, reduced)
    const toMouth = this.mouthS - camS
    const k = Math.max(0, Math.min(1, (toMouth - VEIL_NEAR) / (VEIL_FAR - VEIL_NEAR)))
    this.veil.uniforms.uAmt.value = air * k * k * (3 - 2 * k)
    this.pool.opacity = air * 0.6
    if (reduced) return
    this.time += dt
    this.placeCars()
  }
  private placeCars(): void {
    const M = _m, t = this.time
    this.cars.forEach((c, i) => {
      const a = c.a0 + c.dir * c.w * t
      _p.set(c.x + Math.cos(a) * c.rad, c.y, c.z + Math.sin(a) * c.rad)
      _q.setFromAxisAngle(_up, Math.atan2(-Math.sin(a) * c.dir, Math.cos(a) * c.dir))
      this.traffic.setMatrixAt(i, M.compose(_p, _q, _one))
    })
    this.traffic.instanceMatrix.needsUpdate = true
  }
  dispose(): void { this.close(); for (const d of this.disposables) d.dispose() }
}
/** the daylight's pool on the floor: brightest at the mouth's end (v = 1), fading back into the tunnel, soft at the
 *  walls */
function poolTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 64; c.height = 128
  const g = c.getContext('2d')!
  const img = g.createImageData(64, 128)
  for (let y = 0; y < 128; y++) for (let x = 0; x < 64; x++) {
    const u = (x + 0.5) / 64, v = 1 - (y + 0.5) / 128
    const along = Math.pow(v, 2.2), across = Math.pow(Math.sin(Math.PI * u), 0.7)
    const i = (y * 64 + x) * 4
    img.data[i] = img.data[i + 1] = img.data[i + 2] = 255
    img.data[i + 3] = Math.round(255 * along * across)
  }
  g.putImageData(img, 0, 0)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}
const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _up = new THREE.Vector3(0, 1, 0), _one = new THREE.Vector3(1, 1, 1)
