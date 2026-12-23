// Out of the tunnel (S20): what the drone bursts out into after Gate 8. The tunnel's mouth is framed by a solid crystal
// collar with a lit inner edge (it hides the modules' cut ends and reads as the way out); seen from inside, the opening
// glows with the daylight beyond (a veil of light that thins as the drone nears it, so the sky and the city open up)
// and that light pools on the floor of the last stretch. Beyond it lies the crystal city in the open air: floating
// districts spread out ahead of the mouth and far below it (built by the same hand as the title's city,
// js/src/world/city.ts), traffic circling them, and deep under it all the title's own crystal world (sky, sun, aurora,
// the faceted plain with its spires, js/src/world/crystalWorld.ts), lent by the facility while the drone is out here
// and handed back after, centred under the mouth. Drawn only for the ending.
import * as THREE from 'three'
import { mulberry32 } from '../game/fracture.ts'
import { CityBuilder, HUES, type Isle } from './city.ts'
import { PLAIN_CENTRE, SUN_ENDING, endingSun, type CrystalWorld } from './crystalWorld.ts'
import { solidCrystal, prismCrystal } from './crystal.ts'
import { prismGeometry } from './shapes.ts'
import { EYE } from '../core/route.ts'
import { OUT_M, RISE_M } from '../core/ending.ts'
import { merge, paint, profile, ring } from './tunnel.ts'

/** where the districts stand, as seen from the mouth: each slot an arc (rad, either side of straight ahead) and a
 *  reach (m). Two near ones flank the prize (in view on a phone too), two more stand out to the sides (a wide screen
 *  shows them), a ring of mid-distance ones, and the far city spread to the haze */
const SLOTS: [number, number, number, number, number][] = [
  // count, arc from, arc to, reach from, reach to
  [1, -0.42, -0.25, 95, 135], [1, 0.25, 0.42, 110, 150], [1, -0.85, -0.55, 120, 220], [1, 0.55, 0.85, 130, 230],
  [5, -0.65, 0.65, 190, 380], [9, -0.85, 0.85, 380, 700],
]
/** the reach the districts' heights are graded over (m), and the calm wedge straight ahead behind the prize (rad, m) */
const NEAR = 85, FAR = 700, CALM = { a: 0.22, d: 260 }
/** the plain: its centre this far ahead of the mouth (m), so its far rim lies past the haze's end in every direction
 *  seen, and this much deeper than over the facility (m), so the city floats high over it */
const PLAIN_AHEAD = 120, PLAIN_DROP = 150
/** the veil of daylight in the opening: full from this far back (m), gone this close to the mouth (m) */
const VEIL_FAR = 30, VEIL_NEAR = 2.5
/** the daylight's pool on the floor of the last stretch (m) */
const POOL_M = 22
/** the hero prism in the sky, where the title's sun was: this far from the drone at rest (m), at this size */
const PRISM_D = 120, PRISM_SCALE = 1.1, PRISM_PINK = '#FF3FC0'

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
  /** the neon pink prism hung in the sky (the title's hero), tumbling through full turns about a drifting axis */
  private prism = new THREE.Group()
  private prismSpin = new THREE.Group()
  private prismHalo: THREE.Sprite
  /** the drone's rest out over the city (the prism hangs PRISM_D from it toward the ending's light), and the screen
   *  shape the prism was last placed for */
  private rest = new THREE.Vector3()
  private aimedFor = 0
  private sun = new THREE.Vector3()
  private tumble = { phase: [Math.random() * 100, Math.random() * 100, Math.random() * 100], axis: new THREE.Vector3(), step: new THREE.Quaternion() }

  constructor(mouthS: number) {
    this.mouthS = mouthS
    this.group.visible = false
    const g = this.group
    // ---- the mouth's collar: solid crystal round the opening (just inside the tunnel's own section, so it laps the
    // walls' and bays' cut ends), a lit edge round the opening on both faces, and a threshold lip across the floor
    const collarMat = solidCrystal('#3E6FE0', 0.7)
    const collar = new THREE.Mesh(ring(-0.32, 1.35, 1.4, 0.08).translate(0, 0, -mouthS + 0.25), collarMat)
    const edgeMat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: true })
    const edges = new THREE.Mesh(merge([
      paint(ring(-0.35, -0.3, 0.04).translate(0, 0, -mouthS + 0.25 + 0.72), '#65E8FF', 0.85),
      paint(ring(-0.35, -0.3, 0.04).translate(0, 0, -mouthS + 0.25 - 0.72), '#9FEFFF'),
      paint(ring(1.3, 1.42, 0.05).translate(0, 0, -mouthS + 0.25 - 0.72), '#65E8FF', 0.8),
    ]), edgeMat)
    g.add(collar, edges)
    // ---- the hero prism in the sky where the sun was: the title's neon pink solid crystal, its pale cut edges and a
    // soft pink halo behind it (the sky's shafts fan out from it: crystalWorld SUN_ENDING)
    const outline: number[] = []
    for (let i = 0; i < 3; i++) { const a = Math.PI / 2 + (i * 2 * Math.PI) / 3; outline.push(Math.cos(a) * 7.5, Math.sin(a) * 7.5) }
    const pg = prismGeometry(outline, 9, 1.15)
    const pm = prismCrystal()
    const pe = new THREE.EdgesGeometry(pg, 12)
    const pem = new THREE.LineBasicMaterial({ color: '#FFD9F3', fog: false })
    this.prismSpin.add(new THREE.Mesh(pg, pm), new THREE.LineSegments(pe, pem))
    this.prismSpin.rotation.set(-0.3, 0.5, 0.4)
    const hc = document.createElement('canvas'); hc.width = hc.height = 128
    const hg = hc.getContext('2d')!, hr = hg.createRadialGradient(64, 64, 0, 64, 64, 64)
    hr.addColorStop(0, 'rgba(255,255,255,1)'); hr.addColorStop(0.35, 'rgba(255,255,255,0.7)'); hr.addColorStop(0.6, 'rgba(255,255,255,0.18)'); hr.addColorStop(1, 'rgba(255,255,255,0)')
    hg.fillStyle = hr; hg.fillRect(0, 0, 128, 128)
    const ht = new THREE.CanvasTexture(hc); ht.colorSpace = THREE.SRGBColorSpace
    const hm = new THREE.SpriteMaterial({ map: ht, color: PRISM_PINK, transparent: true, opacity: 0.8, depthWrite: false, fog: false })
    this.prismHalo = new THREE.Sprite(hm)
    this.prismHalo.scale.setScalar(46)
    this.prismHalo.position.z = -12
    this.prismHalo.renderOrder = -1
    this.prism.add(this.prismHalo, this.prismSpin)
    this.prism.scale.setScalar(PRISM_SCALE)
    const rest = this.rest.set(0, EYE + RISE_M, -(mouthS + OUT_M))
    this.prism.position.copy(rest).addScaledVector(SUN_ENDING, PRISM_D)
    this.prism.lookAt(rest) // the halo stays behind it, seen from the drone
    g.add(this.prism)
    this.disposables.push(pg, pm, pe, pem, ht, hm)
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
    const veil = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(profile(-0.3))), this.veil)
    veil.position.z = -mouthS + 0.25
    veil.renderOrder = 8
    const poolTex = poolTexture()
    this.pool = new THREE.MeshBasicMaterial({ map: poolTex, color: '#BFE8FF', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(halfW * 2, POOL_M).rotateX(-Math.PI / 2).translate(0, floorY + 0.02, -mouthS + 0.9 + POOL_M / 2), this.pool)
    pool.renderOrder = 1
    g.add(veil, pool)
    this.disposables.push(this.veil, veil.geometry, this.pool, poolTex, pool.geometry)

    // ---- the floating districts: spread over a wide arc ahead of the mouth, under the drone's eye (their crowns
    // stay below the horizon), the nearer ones lower; the wedge straight ahead is kept calm behind the prize
    const rnd = mulberry32(41)
    const city = new CityBuilder(rnd)
    const isles: Isle[] = []
    for (const [count, a0, a1, d0, d1] of SLOTS) {
      for (let placed = 0, tries = 0; placed < count && tries < 400; tries++) {
        const a = a0 + rnd() * (a1 - a0), d = d0 + rnd() * (d1 - d0)
        const x = Math.sin(a) * d, z = -mouthS - Math.cos(a) * d
        const R = 10 + rnd() * 7
        if (Math.abs(a) < CALM.a && d < CALM.d) continue
        if (isles.some(o => Math.hypot(o.x - x, o.z - z) < o.R + R + 26)) continue
        // the nearer, the lower (their skylines stay under the drone's eye, the far ones' crowns near the horizon)
        const near = 1 - Math.min(1, (d - NEAR) / (FAR - NEAR))
        const top = -40 - 22 * rnd() - 16 * near, spin = rnd() * Math.PI, H0 = 34 + rnd() * 26
        isles.push({ x, z, R, top, H0 })
        city.district(isles[isles.length - 1], spin, HUES[isles.length % 3], isles.length)
        placed++
      }
    }
    const lightMat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: true })
    const built = city.build(lightMat)
    g.add(...built.meshes)
    this.disposables.push(lightMat, ...built.disposables)

    // ---- the city's traffic: lights circling each district at two heights, the two streams going opposite ways,
    // each on a faint lit lane (one draw call for all the lights, one for all the lanes)
    const lanes: number[] = []
    isles.forEach((o, i) => {
      for (const [y, rad, dir, n, v] of [[o.top + o.H0 * 0.38, o.R + 4.5, 1, 8, 9 + (i % 3)], [o.top + o.H0 * 0.62, o.R + 2.5, -1, 6, 7 + (i % 2)]]) {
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

  /** the prism and the sky's light for this screen shape (a tall phone keeps them nearer the middle) */
  aim(aspect: number): void {
    if (!this.world || Math.abs(aspect - this.aimedFor) < 1e-3) return
    this.aimedFor = aspect
    endingSun(aspect, this.sun)
    this.prism.position.copy(this.rest).addScaledVector(this.sun, PRISM_D)
    this.prism.lookAt(this.rest)
    this.world.aimSun(this.sun)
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
    // the prism tumbles through full turns about an axis that wanders smoothly; its halo breathes
    const T = this.tumble, t = this.time, f = T.phase
    T.axis.set(Math.sin(t * 0.23 + f[0]) + 0.5 * Math.sin(t * 0.51 + f[1]), Math.sin(t * 0.19 + f[1]) + 0.5 * Math.sin(t * 0.43 + f[2]), Math.sin(t * 0.29 + f[2]) + 0.5 * Math.sin(t * 0.37 + f[0]))
    if (T.axis.lengthSq() < 1e-6) T.axis.set(0, 1, 0)
    T.step.setFromAxisAngle(T.axis.normalize(), Math.min(dt, 0.1) * (Math.PI * 2) / 7)
    this.prismSpin.quaternion.premultiply(T.step).normalize()
    const breath = 0.5 - 0.5 * Math.cos((t * Math.PI * 2) / 2.8)
    this.prismHalo.material.opacity = 0.68 + 0.24 * breath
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
