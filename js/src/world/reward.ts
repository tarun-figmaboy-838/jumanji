// S20's prize from reward.glb: a parent Reward (the faceted prism) with Orbit and Shard01..Shard08. Each shard's local
// rest transform is cached on load; facets fly home relative to that parent along curved paths, one every 115 ms.
// Then the eight facets fold into the centre (no ring is ever shown), the centre turns 45 degrees with one highlight
// sweep, and the whole prize hovers. Then the climax is the player's: armed, the prize turns and breathes; each hit
// (charge) punches it, flashes it and turns it faster; the last one (burst) breaks it, the eight facets flying out
// from the centre as the centre flares and is gone. It hangs in the open air over the crystal city, past the tunnel's
// mouth (js/src/core/ending.ts places it), so there is no deck under it: nothing but the city far below.
import * as THREE from 'three'
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { dress, type Materials } from './materials.ts'
import { solidCrystal, prismCrystal } from './crystal.ts'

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
  private y: number
  /** the climax: armed (waiting for hits), the last hit's age and level, the burst's age */
  private armed = false
  private chargeT = -1
  private level = 0
  private turn = 0
  private burstT = -1
  private burstDir: THREE.Vector3[] = []

  constructor(gltf: GLTF, mats: Materials, s: number, y: number, glowTex: THREE.Texture) {
    this.y = y
    const scene = gltf.scene.clone(true)
    this.root = scene.getObjectByName('Reward')!
    this.orbit = scene.getObjectByName('Orbit')!
    if (!this.root || !this.orbit) throw new Error('reward.glb is missing Reward/Orbit')
    dress(scene, mats)
    // the prize is solid crystal like everything outside (js/src/world/crystal.ts), cut in the title prism's neon pink
    // so it stands out from the blue sky and the blue city: the shards share one material, the centre its own (the
    // title prism's own crystal, brightened by its colour) so the highlight sweep and the flashes touch only it
    const shardMat = solidCrystal(SHARD_PINK, 0.8)
    scene.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh && o !== this.root) m.material = shardMat })
    const centre = this.root as THREE.Mesh
    if ((centre as THREE.Mesh).isMesh) {
      const c = prizeCrystal()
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
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: '#FFB3EA', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }))
      glow.scale.setScalar(0.5)
      node.add(glow)
      this.shards.push({ node, restP: node.position.clone(), restQ: node.quaternion.clone(), from: new THREE.Vector3(), ctrl: new THREE.Vector3(), t: -1, start: 0, glow })
    }
    this.glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: GLOW_PINK, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }))
    this.glow.scale.setScalar(4.5)
    this.group.add(this.glow)
    this.reset()
  }
  attach(scene: THREE.Scene): void { scene.add(this.group) }

  reset(): void {
    this.time = 0; this.appear = -1; this.lockT = -1; this.flying = false; this.spin = 0; this.spinRate = 0.35
    this.group.visible = false
    this.group.scale.setScalar(0.001)
    this.root.rotation.set(0, 0, 0)
    this.ring.rotation.set(0, 0, 0)
    this.orbit.visible = false
    for (const s of this.shards) { s.t = -1; s.node.visible = false; s.node.position.copy(s.restP); s.node.quaternion.copy(s.restQ); s.node.scale.setScalar(1); (s.glow.material as THREE.SpriteMaterial).opacity = 0 }
    for (const m of this.centreMats) m.color.setScalar(1)
    this.armed = false; this.chargeT = -1; this.level = 0; this.turn = 0; this.burstT = -1
    this.root.visible = true; this.root.scale.setScalar(1)
  }
  /** the centre turns and breathes, waiting to be hit */
  arm(): void { this.armed = true; this.level = 0 }
  /** a hit (level 1, 2 ...): a punch, a flash, a faster turn */
  charge(level: number): void { this.level = level; this.chargeT = 0 }
  /** the last hit: the centre flares and is gone, the eight facets fly out from it, turning */
  burst(): void {
    this.armed = false
    this.burstT = 0
    this.burstDir = this.shards.map((_s, i) => {
      const a = (i / 8) * Math.PI * 2 + 0.3
      return new THREE.Vector3(Math.cos(a) * 3.2, Math.sin(a) * 2.4 + 0.6, 1.2 + (i % 3) * 0.5)
    })
    for (const s of this.shards) { s.node.visible = true; s.node.position.set(0, 0, 0); s.node.scale.setScalar(1); (s.glow.material as THREE.SpriteMaterial).opacity = 0.9 }
  }
  /** the prize's centre in world space (the hint hand points at it) */
  centre(out: THREE.Vector3): THREE.Vector3 { return this.group.getWorldPosition(out) }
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
      this.shards.forEach(s => {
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
    // armed: the centre turns (faster with every hit) and breathes; a hit punches it out and flashes it
    if (this.armed) {
      this.turn += dt * (0.8 + this.level * 1.6)
      this.root.rotation.y = Math.PI / 4 + this.turn
      let punch = 0, flash = 0
      if (this.chargeT >= 0) {
        this.chargeT += dt
        punch = Math.exp(-this.chargeT * 7) * (reduced ? 0.05 : 0.22)
        flash = Math.exp(-this.chargeT * 5)
      }
      const breathe = reduced ? 0 : Math.sin(this.time * 5) * 0.025 * (1 + this.level)
      this.root.scale.setScalar(1 + breathe + punch)
      for (const m of this.centreMats) m.color.setScalar(1 + 0.25 * (0.5 + 0.5 * Math.sin(this.time * 5)) + 1.2 * flash + 0.15 * this.level)
      ;(this.glow.material as THREE.SpriteMaterial).opacity = 0.25 + 0.12 * this.level + 0.5 * flash
    }
    // the burst: a white flare as the centre goes, the facets flying out and shrinking away
    if (this.burstT >= 0) {
      this.burstT += dt
      const t = this.burstT
      const c = Math.min(1, t / 0.22)
      this.root.scale.setScalar(Math.max(0.001, (1 + 0.6 * c) * (1 - c)))
      if (c >= 1) this.root.visible = false
      ;(this.glow.material as THREE.SpriteMaterial).opacity = Math.max(0, 1.6 * Math.exp(-t * 2.2))
      this.glow.scale.setScalar(4.5 + 6 * (1 - Math.exp(-t * 4)))
      const D = reduced ? 0.4 : 1.8
      const k = Math.min(1, t / D), e = 1 - Math.pow(1 - k, 3)
      this.shards.forEach((s, i) => {
        s.node.position.copy(this.burstDir[i]).multiplyScalar(e)
        s.node.rotation.set(e * 4 * (i % 2 ? 1 : -1), e * 6, e * 3)
        s.node.scale.setScalar(Math.max(0.001, (1 + 0.9 * e) * (1 - k * k)))
        ;(s.glow.material as THREE.SpriteMaterial).opacity = 0.9 * (1 - k)
        if (k >= 1) s.node.visible = false
      })
      if (k >= 1 && t > 2.5) { this.burstT = -1; this.glow.scale.setScalar(4.5); (this.glow.material as THREE.SpriteMaterial).opacity = 0 }
    }
  }
}
/** the prize's pinks: the facets, and its glow in the open air */
const SHARD_PINK = '#FF6FD2', GLOW_PINK = '#FF4FC4'
/** the centre: the title prism's crystal (neon pink, solid), its light scaled by the material's colour so a hit can
 *  flash it and the lock's sweep can brighten it */
function prizeCrystal(): THREE.MeshMatcapMaterial {
  const m = prismCrystal()
  const cut = m.onBeforeCompile.bind(m)
  m.onBeforeCompile = (sh, r) => {
    cut(sh, r)
    sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', 'outgoingLight *= diffuseColor.rgb;\n#include <opaque_fragment>')
  }
  m.customProgramCacheKey = () => 'prismCrystal:pink:prize'
  return m
}
const _m = new THREE.Matrix4()
