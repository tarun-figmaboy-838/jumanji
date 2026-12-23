// Every live projectile is drawn as a chrome sphere (instanced) exactly the size of its 0.075 m collision sphere, so
// what the player sees touch the glass is what hits it. It is drawn between its last two simulation steps (the frame's
// interpolation), with a short tapered trail through its true recent positions to keep it readable in flight. Balls
// that come down on the deck keep rolling, slow to a stop and lie there until the camera has passed them (visual only).
import * as THREE from 'three'
import type { Materials } from './materials.ts'
import { BALL_R, TRAIL_N, type Ball } from '../game/sim.ts'
import { FLOOR_Y, TUNNEL_HALF_W } from '../core/route.ts'

export const MAX_BALLS = 72
/** drawn radius (m): the simulation's sphere */
export const BALL_VIS_R = BALL_R
/** the trail's segments per ball (through its history), each narrower and fainter than the last */
const SEGS = TRAIL_N - 1
const TAPER = 0.7
const MAX_REST = 40
const DECK_HALF = TUNNEL_HALF_W - 0.2

interface Rest { p: THREE.Vector3; v: THREE.Vector3; alive: boolean }

export class BallView {
  private spheres: THREE.InstancedMesh
  private pulses: THREE.InstancedMesh
  private trails: THREE.InstancedMesh
  private m = new THREE.Matrix4()
  private q = new THREE.Quaternion()
  private sc = new THREE.Vector3()
  private n = 0
  private np = 0
  private nt = 0
  private rest: Rest[] = []
  private restNext = 0
  /** is there deck under (x, z)? */
  deck: (x: number, z: number) => boolean = () => true

  constructor(scene: THREE.Scene, mats: Materials) {
    const g = new THREE.SphereGeometry(BALL_VIS_R, 24, 16)
    this.spheres = new THREE.InstancedMesh(g, mats.forInstancing(mats.ball), MAX_BALLS + MAX_REST)
    this.pulses = new THREE.InstancedMesh(g, mats.ballPulse, MAX_BALLS)
    // a unit segment from its head (radius 1) to its tail (TAPER) along +z, scaled per instance
    const tg = new THREE.CylinderGeometry(1, TAPER, 1, 10, 1, true).translate(0, -0.5, 0).rotateX(-Math.PI / 2)
    const tm = new THREE.MeshBasicMaterial({ color: '#FFFFFF', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })
    this.trails = new THREE.InstancedMesh(tg, tm, MAX_BALLS * SEGS)
    this.trails.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_BALLS * SEGS * 3), 3)
    this.trails.instanceColor.setUsage(THREE.DynamicDrawUsage)
    for (const im of [this.spheres, this.pulses, this.trails]) { im.count = 0; im.frustumCulled = false; im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(im) }
    this.trails.renderOrder = 5
    for (let i = 0; i < MAX_REST; i++) this.rest.push({ p: new THREE.Vector3(), v: new THREE.Vector3(), alive: false })
  }

  /** a ball left the simulation on the deck: let it roll on as scenery */
  settle(p: THREE.Vector3, v: THREE.Vector3): void {
    if (Math.abs(p.x) > DECK_HALF - BALL_VIS_R || p.y > FLOOR_Y + 0.6 || p.y < FLOOR_Y - 0.3 || !this.deck(p.x, p.z)) return
    const r = this.rest[this.restNext]
    this.restNext = (this.restNext + 1) % MAX_REST
    r.p.set(p.x, FLOOR_Y + BALL_VIS_R, p.z)
    r.v.set(v.x, 0, v.z)
    r.alive = true
  }
  clearRest(): void { for (const r of this.rest) r.alive = false }

  begin(): void { this.n = 0; this.np = 0; this.nt = 0 }
  /** a live ball, drawn `alpha` of the way from its last step to this one */
  add(b: Ball, alpha: number): void {
    const pulse = b.pulse
    const im = pulse ? this.pulses : this.spheres
    const i = pulse ? this.np++ : this.n++
    if (i >= MAX_BALLS) return
    const t = b.trail
    const has = b.nTrail > 0
    _p.set(has ? t[0] + (b.p.x - t[0]) * alpha : b.p.x, has ? t[1] + (b.p.y - t[1]) * alpha : b.p.y, has ? t[2] + (b.p.z - t[2]) * alpha : b.p.z)
    // never drawn sunk into the deck
    if (_p.y < FLOOR_Y + BALL_VIS_R && _p.y > FLOOR_Y - 0.2) _p.y = FLOOR_Y + BALL_VIS_R
    this.m.makeTranslation(_p.x, _p.y, _p.z)
    if (pulse) this.m.scale(this.sc.setScalar(1.3))
    im.setMatrixAt(i, this.m)
    // the trail: from the drawn ball back through the true positions, tapering and fading (only once it is moving)
    if (b.v.lengthSq() < 16) return
    let r = BALL_VIS_R * 0.85, c = 0.55
    _a.copy(_p)
    for (let k = 0; k < Math.min(SEGS, b.nTrail); k++) {
      if (this.nt >= MAX_BALLS * SEGS) return
      _b.set(t[k * 3], t[k * 3 + 1], t[k * 3 + 2])
      const len = _d.subVectors(_a, _b).length()
      if (len < 1e-4 || len > 2) break // a bounce off the deck or a jump: no streak across it
      this.q.setFromUnitVectors(_z, _d.multiplyScalar(-1 / len))
      this.sc.set(r, r, len)
      this.m.compose(_a, this.q, this.sc)
      this.trails.setMatrixAt(this.nt, this.m)
      this.trails.setColorAt(this.nt, _col.setRGB(c * 0.86, c * 0.94, c))
      this.nt++
      _a.copy(_b)
      r *= TAPER; c *= 0.62
    }
  }
  /** rolling balls: friction, the deck's edge, and the camera passing them (camZ) */
  end(dt: number, camZ: number): void {
    const k = Math.exp(-1.3 * dt)
    let n = Math.min(this.n, MAX_BALLS)
    for (const r of this.rest) {
      if (!r.alive) continue
      r.v.multiplyScalar(k)
      r.p.addScaledVector(r.v, dt)
      if (r.p.z > camZ + 1 || Math.abs(r.p.x) > DECK_HALF || !this.deck(r.p.x, r.p.z)) { r.alive = false; continue }
      this.m.makeTranslation(r.p.x, r.p.y, r.p.z)
      this.spheres.setMatrixAt(n++, this.m)
    }
    this.spheres.count = n
    this.pulses.count = Math.min(this.np, MAX_BALLS)
    this.trails.count = this.nt
    this.spheres.instanceMatrix.needsUpdate = true
    this.pulses.instanceMatrix.needsUpdate = true
    this.trails.instanceMatrix.needsUpdate = true
    if (this.trails.instanceColor) this.trails.instanceColor.needsUpdate = true
  }
}
const _z = new THREE.Vector3(0, 0, 1), _d = new THREE.Vector3(), _p = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3()
const _col = new THREE.Color()
