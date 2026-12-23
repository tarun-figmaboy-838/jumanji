// Each run's rotation chamber, built from the tunnel's own crystal: bright portal frames at both ends; segmented
// crystal rings around the drone's axis (their brightest segment always marks where "down" is); lit rails on the
// surface that becomes the floor in a gravity chamber (the corner at 45 degrees, the right wall at 90, the roof at
// 180); a large ring at the middle of the barrel roll; free-turning rings in Run 06; and a few crystal flakes that go
// weightless as gravity starts to turn, drift to the new floor and fall back when it returns. In comfort mode the
// camera stays level and the rings turn instead. Visual only: none of it collides.
import * as THREE from 'three'
import { EYE, TUNNEL_HALF_W, TUNNEL_H, TUNNEL_K, type RouteLayout, type Chamber } from '../core/route.ts'
import { poseAt, smoother, motionSec, type FlightPose } from '../core/maneuvers.ts'
import { ring, merge, box } from './tunnel.ts'
import type { Materials } from './materials.ts'
import { ZONES } from './palette.ts'

/** the axis the drone turns about: the tunnel's centre line (where the chambers lift it) */
export const AXIS_Y = TUNNEL_H / 2
/** the chamber's rings stand round the whole section (they grow with the tunnel) */
const RING_R = 2.38 * TUNNEL_K
const SEGS = 12
const FLAKES = 22

interface Built {
  k: number
  c: Chamber
  group: THREE.Group
  rings: THREE.Group[]
  /** the floor-marking segment of each ring (it brightens in a gravity chamber) */
  rails: THREE.Mesh | null
  railMat: THREE.MeshBasicMaterial | null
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
      const frame = mats.std({ color: light.clone().lerp(new THREE.Color('#FFFFFF'), 0.4), metalness: 0.3, roughness: 0.1, emissive: rib.clone().lerp(light, 0.5), emissiveIntensity: 0.5, transparent: true, opacity: 0.6, depthWrite: false })
      const seg = mats.std({ color: light.clone().lerp(new THREE.Color('#FFFFFF'), 0.5), metalness: 0.35, roughness: 0.06, emissive: light, emissiveIntensity: 0.42, vertexColors: true, flatShading: true })
      const flakeMat = mats.std({ color: '#E6F7FF', metalness: 0.4, roughness: 0.08, emissive: light, emissiveIntensity: 0.5, flatShading: true })
      const g = new THREE.Group()
      const len = c.s1 - c.s0
      // the portals: a lit crystal frame just inside the tunnel at each end
      for (const s of [c.s0, c.s1]) {
        const f = new THREE.Mesh(ring(-0.32, -0.08, 0.22, 0.03), frame)
        f.position.z = -s
        g.add(f)
      }
      // the segmented rings: one every 4.5 m (the barrel roll's middle one large)
      const rings: THREE.Group[] = []
      const n = Math.max(2, Math.floor(len / 4.5))
      for (let i = 1; i < n; i++) {
        const s = c.s0 + (len * i) / n
        const big = k === 'roll' && i === Math.floor(n / 2)
        const rg = new THREE.Group()
        rg.add(new THREE.Mesh(ringSegments(big ? RING_R : RING_R - 0.15, big ? 0.2 : 0.15), seg))
        rg.position.set(0, AXIS_Y, -s)
        g.add(rg)
        rings.push(rg)
      }
      // the new floor's rails (gravity chambers): two long lit strips on the surface gravity will point at
      let rails: THREE.Mesh | null = null, railMat: THREE.MeshBasicMaterial | null = null
      if (c.m.gravity) {
        railMat = new THREE.MeshBasicMaterial({ color: '#9FF0FF', transparent: true, opacity: 0.25, depthWrite: false })
        const L = len + 4, zc = -(c.s0 + len / 2)
        const parts = k === 'side'
          ? [box(0.05, 0.08, L, TUNNEL_HALF_W - 0.04, AXIS_Y - 1.3 * TUNNEL_K, zc, '#FFFFFF'), box(0.05, 0.08, L, TUNNEL_HALF_W - 0.04, AXIS_Y + 1.3 * TUNNEL_K, zc, '#FFFFFF')]
          : k === 'invert'
            ? [box(0.08, 0.05, L, -1.4 * TUNNEL_K, TUNNEL_H - 0.04, zc, '#FFFFFF'), box(0.08, 0.05, L, 1.4 * TUNNEL_K, TUNNEL_H - 0.04, zc, '#FFFFFF')]
            : [box(0.08, 0.05, L, TUNNEL_HALF_W - 0.9 * TUNNEL_K, 0.04, zc, '#FFFFFF'), box(0.05, 0.08, L, TUNNEL_HALF_W - 0.04, 0.9 * TUNNEL_K, zc, '#FFFFFF')]
        rails = new THREE.Mesh(merge(parts), railMat)
        g.add(rails)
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
          base[i * 4] = (rnd() < 0.5 ? -1 : 1) * (0.9 + rnd() * 2.4)
          base[i * 4 + 1] = c.s0 + 3 + rnd() * (len * 0.8)
          base[i * 4 + 2] = rnd() * Math.PI * 2
          base[i * 4 + 3] = 0.6 + rnd() * 0.8
        }
        g.add(flakes)
      }
      this.group.add(g)
      this.built.push({ k: r.index, c, group: g, rings, rails, railMat, flakes, base })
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
      if (b.railMat) b.railMat.opacity = 0.22 + 0.7 * Math.min(1, Math.abs(p.grav) / Math.max(0.01, Math.abs(c.m.angle)))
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
      const tx = dx > 1e-3 ? (TUNNEL_HALF_W - 0.08 - x0) / dx : dx < -1e-3 ? (-TUNNEL_HALF_W + 0.08 - x0) / dx : Infinity
      const ty = dy > 1e-3 ? (TUNNEL_H - 0.08 - EYE) / dy : dy < -1e-3 ? (0.06 - EYE) / dy : Infinity
      const reach = Math.min(tx, ty)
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

/** a ring of SEGS faceted crystal segments around the axis, with gaps; segment 0 (pointing down) is the bright floor
 *  marker */
function ringSegments(r: number, t: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = []
  for (let i = 0; i < SEGS; i++) {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / SEGS
    const arc = ((2 * Math.PI) / SEGS) * r * 1.02
    const marker = i === 0
    // a long crystal with a diamond section (its facets catch the tunnel's light as the ring turns), pointed ends
    const g = new THREE.CylinderGeometry(t * (marker ? 1.5 : 1), t * (marker ? 1.5 : 1), arc, 4, 1).toNonIndexed()
    const pos = g.getAttribute('position')
    for (let j = 0; j < pos.count; j++) { const y = pos.getY(j); if (Math.abs(y) > arc / 2 - 1e-6) { pos.setX(j, pos.getX(j) * 0.45); pos.setZ(j, pos.getZ(j) * 0.45) } }
    g.rotateZ(Math.PI / 2)
    g.rotateZ(a + Math.PI / 2)
    g.translate(Math.cos(a) * r, Math.sin(a) * r, 0)
    const col = marker ? [1.6, 1.7, 1.8] : i % 2 ? [0.62, 0.8, 1] : [0.8, 0.92, 1]
    const n = g.getAttribute('position').count
    const c = new Float32Array(n * 3)
    for (let j = 0; j < n; j++) c.set(col, j * 3)
    g.setAttribute('color', new THREE.BufferAttribute(c, 3))
    parts.push(g)
  }
  return merge(parts)
}
