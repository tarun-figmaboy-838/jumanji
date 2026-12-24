// Light and air for the whole flight: one hemisphere light and one soft key light (no shadows), fog in the zone's
// colour, and one small environment map baked once from a box of light strips, so the chrome balls and glossy
// surfaces reflect the tunnel's fixtures. In the facility hall (the opening story) the fog thins far out; at the end,
// as the tunnel's mouth opens over the crystal city, the air opens into the sky's haze and the sky's light pours in.
import * as THREE from 'three'
import type { Materials } from './materials.ts'
import { ZONES } from './palette.ts'

const _a = new THREE.Color(), _b = new THREE.Color()
/** the open air's colour at the end: the haze over the crystal city, between the sky's horizon and the far plain */
const OPEN_FOG = '#23338A'

export class Env {
  readonly fog: THREE.Fog
  readonly hemi: THREE.HemisphereLight
  readonly key: THREE.DirectionalLight
  readonly fill: THREE.DirectionalLight
  texture: THREE.Texture
  /** 0 inside the tunnel, 1 in the open hall (aerial): fog distance and colour */
  hall = 0
  /** 0 inside the tunnel, 1 in the open air over the city at the end: the fog thins far out into the sky's haze */
  open = 0
  /** 0..1: the sky's light pouring in through the mouth and over everything outside */
  sky = 0
  private zone = { a: 0, b: 0, k: 0 }

  constructor(scene: THREE.Scene, renderer: THREE.WebGLRenderer, private mats: Materials) {
    this.fog = new THREE.Fog(ZONES[0].fog, 14, 120)
    scene.fog = this.fog
    scene.background = this.fog.color // the same colour object: the clear colour always matches the air
    this.hemi = new THREE.HemisphereLight(ZONES[0].amb, ZONES[0].ground, 1.45)
    this.key = new THREE.DirectionalLight('#DFF4FF', 1.05)
    this.key.position.set(-0.35, 1, 0.45)
    // the fill comes from high behind: no violet glint on the floor ahead
    this.fill = new THREE.DirectionalLight('#9C8CFF', 0.22)
    this.fill.position.set(0.3, 1, 0.7)
    scene.add(this.hemi, this.key, this.fill)
    this.texture = bakeEnv(renderer)
    mats.setEnv(this.texture)
    this.apply()
  }

  setZone(a: number, b: number, k: number): void {
    if (a === this.zone.a && b === this.zone.b && Math.abs(k - this.zone.k) < 1e-4) return
    this.zone = { a, b, k }
    this.apply()
  }
  /** recompute the air and light (after the opening story has borrowed the lights) */
  refresh(): void { this.apply() }
  setHall(h: number): void { if (Math.abs(h - this.hall) > 1e-4) { this.hall = h; this.apply() } }
  setOpen(open: number, sky: number): void {
    if (Math.abs(open - this.open) < 1e-4 && Math.abs(sky - this.sky) < 1e-4) return
    this.open = open; this.sky = sky
    this.apply()
  }

  private mix(key: 'fog' | 'amb' | 'ground' | 'reflTop' | 'reflHor' | 'light', out: THREE.Color): THREE.Color {
    const { a, b, k } = this.zone
    return out.set(ZONES[a][key]).lerp(_b.set(ZONES[b][key]), k)
  }
  private apply(): void {
    const h = this.hall
    this.mix('fog', this.fog.color)
    // the hall: a darker, deeper navy with far fog
    this.fog.color.lerp(_a.set('#050E22'), h)
    this.fog.near = 14 + h * 120
    this.fog.far = 120 + h * 900
    // the open air: the city's haze, far out (the plain and the sky carry their own)
    const o = this.open, k = this.sky
    this.fog.color.lerp(_a.set(OPEN_FOG), o)
    this.fog.near += (90 - this.fog.near) * o
    this.fog.far += (950 - this.fog.far) * o
    this.mix('amb', this.hemi.color).lerp(_a.set('#CFEAFF'), k * 0.7)
    this.mix('ground', this.hemi.groundColor).lerp(_a.set('#2A3C8C'), k * 0.6)
    this.mix('light', this.key.color).lerp(_a.set('#FFFFFF'), 0.55 + 0.45 * k)
    this.mix('reflTop', this.mats.shared.uSkyTop.value)
    this.mix('reflHor', this.mats.shared.uSkyHor.value)
  }
}

/** a box room of navy panels with bright strips along its upper edges and a violet band low down, baked to a
 *  small prefiltered environment once (no per-frame cost) */
function bakeEnv(renderer: THREE.WebGLRenderer): THREE.Texture {
  const s = new THREE.Scene()
  s.background = new THREE.Color('#061329')
  const room = new THREE.Mesh(new THREE.BoxGeometry(20, 10, 40), new THREE.MeshBasicMaterial({ color: '#0E2342', side: THREE.BackSide }))
  room.position.y = 4
  s.add(room)
  const strip = (w: number, h: number, d: number, x: number, y: number, z: number, c: string) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ color: c }))
    m.position.set(x, y, z)
    s.add(m)
  }
  // long fixtures along both upper corners (what the chrome ball shows), a dark centre above
  for (const x of [-7.5, 7.5]) { strip(0.5, 0.5, 38, x, 8.4, 0, '#BFF6FF'); strip(0.25, 0.25, 38, x * 1.2, 1.2, 0, '#7FB8FF') }
  // cross ribs of light, like the tunnel's rib edges
  for (let z = -18; z <= 18; z += 6) strip(16, 0.2, 0.25, 0, 8.9, z, '#65E8FF')
  strip(20, 1.2, 0.3, 0, 3, -19.6, '#998BFF')
  strip(6, 4, 0.3, 0, 4, 19.6, '#F1FAFF')
  const pm = new THREE.PMREMGenerator(renderer)
  const rt = pm.fromScene(s, 0, 0.1, 100)
  pm.dispose()
  s.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose() } })
  return rt.texture
}
