// Every live projectile is drawn as a chrome sphere (instanced) with a short soft streak behind it. A ball is drawn a
// little larger than its 0.075 m collision sphere so it reads in flight against any sky. Balls that come down on the
// deck keep rolling, slow to a stop and lie there until the camera has passed them (visual only: they no longer play).
import * as THREE from 'three'
import type { Materials } from './materials.ts'

export const MAX_BALLS = 72
/** drawn radius (m); the simulation's sphere is BALL_R */
export const BALL_VIS_R = 0.11
const MAX_REST = 40
const DECK_HALF = 3.5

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
    const tg = new THREE.CylinderGeometry(BALL_VIS_R * 0.8, BALL_VIS_R * 0.06, 1, 10, 1, true).translate(0, -0.5, 0).rotateX(-Math.PI / 2)
    const tm = new THREE.MeshBasicMaterial({ color: '#E4ECF4', transparent: true, opacity: 0.3, depthWrite: false })
    this.trails = new THREE.InstancedMesh(tg, tm, MAX_BALLS)
    for (const im of [this.spheres, this.pulses, this.trails]) { im.count = 0; im.frustumCulled = false; im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(im) }
    this.trails.renderOrder = 5
    for (let i = 0; i < MAX_REST; i++) this.rest.push({ p: new THREE.Vector3(), v: new THREE.Vector3(), alive: false })
  }

  /** a ball left the simulation on the deck: let it roll on as scenery */
  settle(p: THREE.Vector3, v: THREE.Vector3): void {
    if (Math.abs(p.x) > DECK_HALF - BALL_VIS_R || p.y > 0.6 || p.y < -0.3 || !this.deck(p.x, p.z)) return
    const r = this.rest[this.restNext]
    this.restNext = (this.restNext + 1) % MAX_REST
    r.p.set(p.x, BALL_VIS_R, p.z)
    r.v.set(v.x, 0, v.z)
    r.alive = true
  }
  clearRest(): void { for (const r of this.rest) r.alive = false }

  begin(): void { this.n = 0; this.np = 0; this.nt = 0 }
  add(p: THREE.Vector3, v: THREE.Vector3, pulse: boolean): void {
    const im = pulse ? this.pulses : this.spheres
    const i = pulse ? this.np++ : this.n++
    if (i >= MAX_BALLS) return
    // never drawn sunk into the deck
    const y = p.y < BALL_VIS_R && p.y > -0.2 ? BALL_VIS_R : p.y
    this.m.makeTranslation(p.x, y, p.z)
    if (pulse) this.m.scale(this.sc.setScalar(1.3))
    im.setMatrixAt(i, this.m)
    const sp = v.length()
    if (sp > 4 && this.nt < MAX_BALLS) {
      this.q.setFromUnitVectors(_z, _d.copy(v).multiplyScalar(1 / sp))
      this.sc.set(1, 1, Math.min(1.1, sp * 0.03))
      _p.set(p.x, y, p.z)
      this.m.compose(_p, this.q, this.sc)
      this.trails.setMatrixAt(this.nt++, this.m)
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
  }
}
const _z = new THREE.Vector3(0, 0, 1), _d = new THREE.Vector3(), _p = new THREE.Vector3()
