// S20's prize from reward.glb: a parent Reward (the faceted prism) with Orbit and Shard01..Shard08. Each shard's local
// rest transform is cached on load; facets fly home relative to that parent along curved paths, one every 115 ms.
// Then the eight facets fold into the centre (no ring is ever shown), the centre turns 45 degrees with one highlight
// sweep, and the whole prize hovers.
// Small light patches on the deck follow the facets (the "moving reflections").
import * as THREE from 'three'
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { dress, type Materials } from './materials.ts'
import { solidCrystal } from './crystal.ts'

interface Shard { node: THREE.Object3D; restP: THREE.Vector3; restQ: THREE.Quaternion; from: THREE.Vector3; ctrl: THREE.Vector3; t: number; start: number; glow: THREE.Sprite }

export class Reward {
  readonly group = new THREE.Group()
  private root: THREE.Object3D
  /** Orbit and the eight shards, moved under one group so the centre can turn on its own */
  private ring = new THREE.Group()
  private orbit: THREE.Object3D
  private spin = 0
  private spinRate = 0.35
  private lockFrom = 0
  private lockTo = 0
  private shards: Shard[] = []
  private centreMats: THREE.MeshMatcapMaterial[] = []
  private time = 0
  private appear = -1
  private lockT = -1
  private flying = false
  private glow: THREE.Sprite
  private deckGlow: THREE.Sprite[] = []
  private y: number

  constructor(gltf: GLTF, mats: Materials, s: number, y: number, glowTex: THREE.Texture) {
    this.y = y
    const scene = gltf.scene.clone(true)
    this.root = scene.getObjectByName('Reward')!
    this.orbit = scene.getObjectByName('Orbit')!
    if (!this.root || !this.orbit) throw new Error('reward.glb is missing Reward/Orbit')
    dress(scene, mats)
    // the prize is solid crystal like everything outside (js/src/world/crystal.ts): the shards share one material, the
    // centre its own so the highlight sweep touches only it
    const shardMat = solidCrystal('#7FD8FF', 0.45)
    scene.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh && o !== this.root) m.material = shardMat })
    const centre = this.root as THREE.Mesh
    if ((centre as THREE.Mesh).isMesh) {
      const c = solidCrystal('#FFFFFF', 0)
      this.centreMats.push(c)
      centre.material = c
    }
    this.group.add(scene)
    this.group.position.set(0, y, -s)
    scene.add(this.ring)
    this.ring.add(this.orbit)
    for (let i = 1; i <= 8; i++) {
      const node = scene.getObjectByName('Shard0' + i)!
      if (!node) throw new Error('reward.glb is missing Shard0' + i)
      this.ring.add(node)
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: '#9FE8FF', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }))
      glow.scale.setScalar(0.5)
      node.add(glow)
      this.shards.push({ node, restP: node.position.clone(), restQ: node.quaternion.clone(), from: new THREE.Vector3(), ctrl: new THREE.Vector3(), t: -1, start: 0, glow })
      const dg = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: '#C4F4FF', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: true }))
      dg.scale.set(0.9, 0.35, 1)
      this.deckGlow.push(dg)
    }
    this.glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: '#7FE0FF', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }))
    this.glow.scale.setScalar(4.5)
    this.group.add(this.glow)
    this.reset()
  }
  /** deck reflections live in the scene, not under the prize */
  attach(scene: THREE.Scene): void { scene.add(this.group); for (const d of this.deckGlow) scene.add(d) }

  reset(): void {
    this.time = 0; this.appear = -1; this.lockT = -1; this.flying = false; this.spin = 0; this.spinRate = 0.35
    this.group.visible = false
    this.group.scale.setScalar(0.001)
    this.root.rotation.set(0, 0, 0)
    this.ring.rotation.set(0, 0, 0)
    this.orbit.visible = false
    for (const s of this.shards) { s.t = -1; s.node.visible = false; s.node.position.copy(s.restP); s.node.quaternion.copy(s.restQ); s.node.scale.setScalar(1); (s.glow.material as THREE.SpriteMaterial).opacity = 0 }
    for (const d of this.deckGlow) (d.material as THREE.SpriteMaterial).opacity = 0
    for (const m of this.centreMats) m.color.setScalar(1)
  }
  /** 0-1.6 s: the glint grows into the prize */
  grow(): void { this.group.visible = true; this.appear = 0 }
  /** send facet i home from a world point (the HUD facet, unprojected in front of the camera) */
  fly(i: number, fromWorld: THREE.Vector3, delay: number): void {
    const s = this.shards[i]
    this.group.updateMatrixWorld(true)
    const inv = _m.copy(this.ring.matrixWorld).invert()
    s.from.copy(fromWorld).applyMatrix4(inv)
    s.ctrl.copy(s.from).lerp(s.restP, 0.5)
    s.ctrl.y += 1.6
    s.ctrl.x += (i % 2 ? 1 : -1) * 1.2
    s.t = 0
    s.start = delay
    s.node.visible = false
    this.flying = true
  }
  /** 2.6-3.4 s: the facets fold into the centre, which turns 45 degrees as one highlight sweeps across it */
  lock(): void {
    this.lockT = 0
    this.orbit.visible = false
    this.lockFrom = this.spin
    this.lockTo = Math.ceil(this.spin / (Math.PI / 4) + 0.35) * (Math.PI / 4)
    this.spinRate = 0
  }

  update(dt: number, reduced: boolean): void {
    if (!this.group.visible) return
    this.time += dt
    if (this.appear >= 0 && this.appear < 1) {
      this.appear = Math.min(1, this.appear + dt / (reduced ? 0.2 : 1.6))
      const k = 1 - Math.pow(1 - this.appear, 3)
      this.group.scale.setScalar(Math.max(0.001, k))
      ;(this.glow.material as THREE.SpriteMaterial).opacity = 0.9 * (1 - k) + 0.25
    }
    // hover (no camera shake: only the prize moves)
    this.group.position.y = this.y + Math.sin(this.time * 1.3) * 0.06
    // the facet ring orbits slowly until it locks
    this.spin += dt * this.spinRate
    this.ring.rotation.z = this.spin
    if (this.flying) {
      let any = false
      this.shards.forEach((s, i) => {
        if (s.t < 0) return
        s.t += dt
        const tt = s.t - s.start
        if (tt < 0) { any = true; return }
        s.node.visible = true
        const D = reduced ? 0.05 : 0.45
        const k = Math.min(1, tt / D), e = 1 - Math.pow(1 - k, 3), u = 1 - e
        s.node.position.set(0, 0, 0).addScaledVector(s.from, u * u).addScaledVector(s.ctrl, 2 * u * e).addScaledVector(s.restP, e * e)
        s.node.quaternion.copy(s.restQ)
        s.node.rotateZ((1 - e) * Math.PI * 2)
        ;(s.glow.material as THREE.SpriteMaterial).opacity = k < 1 ? 0.9 : Math.max(0, 0.9 - (tt - D) * 2)
        // a light patch on the deck under the moving facet
        const dg = this.deckGlow[i]
        s.node.getWorldPosition(_w)
        dg.position.set(_w.x * 0.8, 0.03, _w.z + 1.2)
        ;(dg.material as THREE.SpriteMaterial).opacity = k < 1 ? 0.5 * Math.sin(k * Math.PI) : 0
        if (k < 1 || tt - D < 0.5) any = true
      })
      this.flying = any
    }
    if (this.lockT >= 0) {
      this.lockT += dt
      const D = reduced ? 0.05 : 0.8
      const k = Math.min(1, this.lockT / D)
      const e = k * k * (3 - 2 * k)
      this.root.rotation.y = (Math.PI / 4) * e
      // the facets ease into place at the next eighth of a turn as they fold into the centre and are gone
      this.spin = this.lockFrom + (this.lockTo - this.lockFrom) * e
      const fold = Math.min(1, k * 1.4), fe = fold * fold
      for (const sh of this.shards) { sh.node.position.copy(sh.restP).multiplyScalar(1 - fe); sh.node.scale.setScalar(Math.max(0.001, 1 - fe)); if (fold >= 1) sh.node.visible = false }
      // one highlight sweep across the centre
      const sweep = Math.exp(-Math.pow((k - 0.5) * 5, 2))
      for (const m of this.centreMats) m.color.setScalar(1 + 0.9 * sweep)
      if (k >= 1) this.lockT = -1
    }
  }
}
const _m = new THREE.Matrix4(), _w = new THREE.Vector3()
