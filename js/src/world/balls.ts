// Every live projectile is drawn as one small silver sphere (instanced) with a short bright streak behind it.
import * as THREE from 'three'
import type { Materials } from './materials.ts'
import { BALL_R } from '../game/sim.ts'

export const MAX_BALLS = 72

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

  constructor(scene: THREE.Scene, mats: Materials) {
    const g = new THREE.SphereGeometry(BALL_R, 20, 14)
    this.spheres = new THREE.InstancedMesh(g, mats.forInstancing(mats.ball), MAX_BALLS)
    this.pulses = new THREE.InstancedMesh(g, mats.ballPulse, MAX_BALLS)
    const tg = new THREE.CylinderGeometry(BALL_R * 0.55, BALL_R * 0.05, 1, 8, 1, true).translate(0, -0.5, 0).rotateX(-Math.PI / 2)
    const tm = new THREE.MeshBasicMaterial({ color: '#FFFFFF', transparent: true, opacity: 0.42, depthWrite: false, blending: THREE.AdditiveBlending })
    this.trails = new THREE.InstancedMesh(tg, tm, MAX_BALLS)
    for (const im of [this.spheres, this.pulses, this.trails]) { im.count = 0; im.frustumCulled = false; im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(im) }
    this.trails.renderOrder = 5
  }
  begin(): void { this.n = 0; this.np = 0; this.nt = 0 }
  add(p: THREE.Vector3, v: THREE.Vector3, pulse: boolean): void {
    const im = pulse ? this.pulses : this.spheres
    const i = pulse ? this.np++ : this.n++
    if (i >= MAX_BALLS) return
    this.m.makeTranslation(p.x, p.y, p.z)
    if (pulse) this.m.scale(this.sc.setScalar(1.35))
    im.setMatrixAt(i, this.m)
    const sp = v.length()
    if (sp > 2 && this.nt < MAX_BALLS) {
      this.q.setFromUnitVectors(_z, _d.copy(v).multiplyScalar(1 / sp))
      this.sc.set(1, 1, Math.min(1.4, sp * 0.035))
      this.m.compose(p, this.q, this.sc)
      this.trails.setMatrixAt(this.nt++, this.m)
    }
  }
  end(): void {
    this.spheres.count = Math.min(this.n, MAX_BALLS)
    this.pulses.count = Math.min(this.np, MAX_BALLS)
    this.trails.count = this.nt
    this.spheres.instanceMatrix.needsUpdate = true
    this.pulses.instanceMatrix.needsUpdate = true
    this.trails.instanceMatrix.needsUpdate = true
  }
}
const _z = new THREE.Vector3(0, 0, 1), _d = new THREE.Vector3()
