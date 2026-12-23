// Each run's rotation chamber is a natural crystal tube round the drone's axis: its wall cut in calm, uneven crystal
// facets, entered and left through a crystal portal (a dark plate closing the square tunnel down to the round mouth,
// the largest glowing crystal ring round the mouth). Glowing crystal portal rings stand through the tube, each with a
// soft halo of light that breathes in a slow wave toward the way out: one large ring at the middle of the barrel roll,
// free-turning rings in Run 06, and a few crystal flakes that go weightless as gravity starts to turn, drift to the
// new floor and fall back when it returns. No light lines: every part is crystal. In comfort mode the camera stays
// level and the rings turn instead. Visual only: none of it collides.
import * as THREE from 'three'
import { EYE, TUNNEL_H, TUNNEL_K, FLOOR_Y, type RouteLayout, type Chamber } from '../core/route.ts'
import { poseAt, smoother, motionSec, type FlightPose } from '../core/maneuvers.ts'
import { paint, profile } from './tunnel.ts'
import { solidCrystal, crystal } from './crystal.ts'
import type { Materials } from './materials.ts'
import { Motion } from '../ui/motion.ts'
import { ZONES } from './palette.ts'

/** the axis the drone turns about: the tunnel's centre line (the drone already floats on it) */
export const AXIS_Y = FLOOR_Y + TUNNEL_H / 2
/** the vacuum tube's inner radius: a round crystal tube lining the chamber, clear of the tunnel's floor and roof (it
 *  grows with the tunnel); its ribs sit flush in it */
const TUBE_R = 2.3 * TUNNEL_K
const FLAKES = 22

interface Built {
  k: number
  c: Chamber
  group: THREE.Group
  rings: THREE.Group[]
  /** each portal ring's halo (the mouth's first): its light pulses in a wave toward the way out */
  halos: THREE.ShaderMaterial[]
  flakes: THREE.InstancedMesh | null
  base: Float32Array
}

export class Chambers {
  readonly group = new THREE.Group()
  private built: Built[] = []
  private m = new THREE.Matrix4()
  private q = new THREE.Quaternion()
  private e = new THREE.Euler()
  private v = new THREE.Vector3()
  private sc = new THREE.Vector3()

  constructor(route: RouteLayout, mats: Materials) {
    for (const r of route.runs) {
      const c = r.chamber
      if (!c) continue
      const k = c.m.kind
      // Runs 01 and 02 fly through open tunnel: no chamber dressing
      if (k === 'float' || k === 'sway') continue
      // the chamber's crystal takes its run's light (zone r + 1: the runs follow the opening stretch)
      const z = ZONES[r.index + 1], light = new THREE.Color(z.light), rib = new THREE.Color(z.rib)
      const flakeMat = mats.std({ color: '#E6F7FF', metalness: 0.4, roughness: 0.08, emissive: light, emissiveIntensity: 0.5, flatShading: true })
      // crystal in the run's light: the tube's wall a deep shade of it with faint veins of light, the portal's plate
      // solid crystal
      const wallMat = mats.std({ color: light.clone().lerp(new THREE.Color('#061430'), 0.88), roughness: 0.3, metalness: 0.35, flatShading: true, side: THREE.BackSide, emissive: light.clone().multiplyScalar(0.45), emissiveMap: crystalVeins(), envMapIntensity: 0.45 })
      const plateMat = solidCrystal('#' + rib.clone().lerp(new THREE.Color('#071630'), 0.7).getHexString(), 0.6)
      const g = new THREE.Group()
      const len = c.s1 - c.s0
      let seed = r.index * 977 + 13
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
      // the portals: the plate closing the square section down to the round mouth, and a crown of crystal points
      // growing out of the plate round the mouth (uneven, like a geode's lip), the opening left clear
      const plateShape = new THREE.Shape(profile(-0.04, 0.02).map(v => v.setY(v.y + FLOOR_Y)))
      plateShape.holes.push(new THREE.Path().absarc(0, AXIS_Y, TUBE_R, 0, Math.PI * 2, true))
      const plateGeo = new THREE.ExtrudeGeometry(plateShape, { depth: 0.5, bevelEnabled: false, curveSegments: 64 }).translate(0, 0, -0.25)
      // the portal rings: cut crystal lit from within in the run's light, each with a soft halo of light round it; the
      // way in carries the largest. The way out is seen from inside the tube as its round mouth
      const ringMat = mats.std({ color: light.clone().lerp(new THREE.Color('#FFFFFF'), 0.35), roughness: 0.12, metalness: 0.2, flatShading: true, emissive: light, emissiveIntensity: 1.35, envMapIntensity: 1.1 })
      const halos: THREE.ShaderMaterial[] = []
      const portalRing = (r: number, t: number, glow: number): THREE.Group => {
        const grp = new THREE.Group()
        grp.add(new THREE.Mesh(new THREE.TorusGeometry(r, t, 6, 48), ringMat))
        const hm = haloMaterial(light, r, glow)
        halos.push(hm)
        const halo = new THREE.Mesh(new THREE.RingGeometry(Math.max(0.2, r - glow * 1.6), r + glow * 1.6, 96, 1), hm)
        halo.renderOrder = 2
        grp.add(halo)
        return grp
      }
      for (const s of [c.s0, c.s1]) {
        const plate = new THREE.Mesh(plateGeo, plateMat)
        plate.position.z = -s
        g.add(plate)
      }
      const mouth = portalRing(TUBE_R + 0.05, 0.34, 0.9)
      mouth.position.set(0, AXIS_Y, -c.s0 + 0.3)
      g.add(mouth)
      // the tube: crystal seen from inside, its wall broken into uneven facets (the ends stay true to meet the mouths)
      g.add(new THREE.Mesh(facetTube(len, rnd).translate(0, AXIS_Y, -(c.s0 + len / 2)), wallMat))
      // the rings: glowing crystal portal rings through the tube, one every ~7 m (the barrel roll's middle one large)
      const rings: THREE.Group[] = []
      const n = Math.max(2, Math.round(len / 7))
      for (let i = 1; i < n; i++) {
        const s = c.s0 + (len * i) / n
        const big = k === 'roll' && i === Math.floor(n / 2)
        const rg = new THREE.Group()
        rg.add(portalRing(TUBE_R - (big ? 0.3 : 0.2), big ? 0.3 : 0.2, big ? 0.8 : 0.55))
        rg.position.set(0, AXIS_Y, -s)
        g.add(rg)
        rings.push(rg)
      }
      // weightless flakes (gravity chambers)
      let flakes: THREE.InstancedMesh | null = null
      const base = new Float32Array(FLAKES * 4)
      if (c.m.gravity) {
        flakes = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.06, 0), flakeMat, FLAKES)
        flakes.frustumCulled = false
        flakes.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
        let seed = r.index * 977 + 13
        const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
        for (let i = 0; i < FLAKES; i++) {
          // on the floor, either side of the lane, through the chamber's first half (seen ahead as the turn starts)
          base[i * 4] = (rnd() < 0.5 ? -1 : 1) * (0.5 + rnd() * 1.7)
          base[i * 4 + 1] = c.s0 + 3 + rnd() * (len * 0.8)
          base[i * 4 + 2] = rnd() * Math.PI * 2
          base[i * 4 + 3] = 0.6 + rnd() * 0.8
        }
        g.add(flakes)
      }
      this.group.add(g)
      this.built.push({ k: r.index, c, group: g, rings, halos, flakes, base })
    }
  }

  /** run k's chamber at run time t (render time); comfort: the rings turn in place of the camera */
  update(k: number, t: number, time: number, comfort: boolean): void {
    for (const b of this.built) {
      const c = b.c
      const u = b.k === k ? t - c.t0 : -1
      const p: FlightPose = poseAt(c.m, u)
      // the rings: in a gravity chamber the marker segment points along gravity; Run 06's rings turn freely
      // (alternate ways); the roll's rings hold still for the camera to turn through (in comfort mode they turn)
      b.rings.forEach((rg, i) => {
        let a = 0
        if (c.m.kind === 'rings') a = (i % 2 ? -1 : 1) * time * (0.35 + 0.12 * i)
        else if (c.m.gravity) a = p.grav
        else if (comfort) a = p.roll
        rg.rotation.z = a
      })
      // the halos breathe in a slow wave running toward the way out (still with reduced motion)
      b.halos.forEach((h, i) => { h.uniforms.uPulse.value = Motion.reduced ? 0.6 : 0.5 + 0.5 * Math.sin(time * 2.4 - i * 0.8) })
      if (b.flakes) this.flakes(b, u - c.m.pad, p)
    }
  }

  /** flakes: lying on the floor; weightless as the turn begins (they lift off and tumble); carried round to the
   *  surface gravity points at; settling back (accelerating) after it returns */
  private flakes(b: Built, w: number, p: FlightPose): void {
    const im = b.flakes!, m = this.m, mt = b.c.m, T = motionSec(mt)
    const lift = w <= 0 ? 0 : w < mt.tin * 0.5 ? smoother(w / (mt.tin * 0.5)) : w < T ? 1 : Math.max(0, 1 - ((w - T) / 0.6) ** 2)
    const dx = Math.sin(p.grav), dy = -Math.cos(p.grav)
    for (let i = 0; i < FLAKES; i++) {
      const x0 = b.base[i * 4], s = b.base[i * 4 + 1], ph = b.base[i * 4 + 2], sp = b.base[i * 4 + 3]
      // where gravity rests it: out along gravity from its place across the lane to the tunnel's surface
      // (the tube's wall: from (x0, EYE) along gravity to the circle about the axis)
      const ox = x0, oy = EYE - AXIS_Y, R = TUBE_R - 0.08, od = ox * dx + oy * dy
      const reach = -od + Math.sqrt(Math.max(0, od * od - (ox * ox + oy * oy - R * R)))
      // weightless: lifted off that surface, against gravity
      const fl = lift * (0.3 + 0.5 * sp)
      this.v.set(x0 + dx * (reach - fl), EYE + dy * (reach - fl), -s)
      this.e.set(ph + Math.max(0, w) * sp, ph * 0.7 + Math.max(0, w) * sp * 1.3, 0)
      this.q.setFromEuler(this.e)
      this.sc.setScalar(0.7 + sp * 0.5)
      m.compose(this.v, this.q, this.sc)
      im.setMatrixAt(i, m)
    }
    im.instanceMatrix.needsUpdate = true
  }
}

/** the gates' crystal map (Figma AI, js/src/world/crystal.ts) repeating round and along the tube: faint veins of light
 *  in the crystal; one copy shared by every tube */
let _veins: THREE.Texture | null = null
function crystalVeins(): THREE.Texture | null {
  if (!crystal.on.value) return null
  if (!_veins) { _veins = crystal.tex.clone(); _veins.wrapS = _veins.wrapT = THREE.RepeatWrapping; _veins.needsUpdate = true }
  return _veins
}
/** the tube's wall, len long on z, about the axis: 12 facets round, a row every ~3 m, each corner pushed in or out
 *  a little (the same corner always moves the same way, so the facets stay closed); the two end rows stay round */
function facetTube(len: number, rnd: () => number): THREE.BufferGeometry {
  const R = 12, rows = Math.max(2, Math.round(len / 3))
  const jit = Array.from({ length: (rows + 1) * R }, () => 0.965 + rnd() * 0.06)
  const g = new THREE.CylinderGeometry(TUBE_R, TUBE_R, len, R, rows, true)
  const pos = g.getAttribute('position')
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i)
    const row = Math.round((y / len + 0.5) * rows)
    if (row === 0 || row === rows) continue
    const col = ((Math.round((Math.atan2(x, z) / (Math.PI * 2)) * R) % R) + R) % R
    const k = jit[row * R + col]
    pos.setXYZ(i, x * k, y + (jit[(row * R + col + 7) % jit.length] - 0.985) * 4, z * k)
  }
  const uv = g.getAttribute('uv')
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 4, uv.getY(i) * (len / 8))
  g.rotateX(Math.PI / 2)
  const out = paint(g.toNonIndexed(), '#FFFFFF')
  out.computeVertexNormals()
  return out
}
/** a soft halo of light round a ring of radius r (a flat annulus facing along the tube): brightest on the ring,
 *  falling off over `w` either side; uPulse 0..1 breathes it. Added light, so it glows on the dark crystal */
function haloMaterial(color: THREE.Color, r: number, w: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: color.clone().lerp(new THREE.Color('#FFFFFF'), 0.25) }, uR: { value: r }, uW: { value: w }, uPulse: { value: 0.5 } },
    vertexShader: 'varying vec2 vP; void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 uColor; uniform float uR, uW, uPulse; varying vec2 vP;
      void main() { float d = (length(vP) - uR) / uW; float a = exp(-d * d * 1.6) * (0.28 + 0.4 * uPulse);
        gl_FragColor = vec4(uColor * a, 1.0); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  })
}
