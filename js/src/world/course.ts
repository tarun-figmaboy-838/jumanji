// The floating track and the open scenery around it. track.glb (a 7 x 8 m module) is tiled along -Z as instanced
// meshes, one per material, stretched to fill each deck segment exactly; open-air gaps sit under every rotor and
// between short floating segments in the later runs. Around it, outside the closed rooms of every run (realms.ts),
// tinted monoliths rise out of the dark and hang high above, frames stand over the deck (some broken), light shafts
// fall and mist drifts below: seen round the title, the practice and the finale, and past each gate's doorway. Everything is instanced or merged (a handful of draw calls) and follows the sky's colour script.
import * as THREE from 'three'
import { roomShade } from './realms.ts'
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { RouteLayout } from '../core/route.ts'
import type { Materials } from './materials.ts'
import { mulberry32 } from '../game/fracture.ts'
import { BEND_GLSL, bendUniforms } from './bend.ts'

export function buildTrack(scene: THREE.Scene, gltf: GLTF, route: RouteLayout, mats: Materials, floor?: THREE.Material): THREE.Object3D[] {
  const out: THREE.Object3D[] = []
  const parts: THREE.Mesh[] = []
  gltf.scene.updateMatrixWorld(true)
  gltf.scene.traverse(o => { if ((o as THREE.Mesh).isMesh) parts.push(o as THREE.Mesh) })
  const mods: { z: number; len: number }[] = []
  for (const [a, b] of route.segments) {
    const L = b - a
    const n = Math.max(1, Math.ceil(L / 8 - 0.01))
    for (let i = 0; i < n; i++) mods.push({ z: -(a + (i + 0.5) * (L / n)), len: L / n })
  }
  const m = new THREE.Matrix4(), s = new THREE.Matrix4()
  for (const p of parts) {
    const geo = p.geometry.clone()
    geo.applyMatrix4(p.matrixWorld)
    // with a floor material the deck is part of the room (Smash style: no lit runway); else the kit's own materials
    const mat = floor ?? mats.forInstancing(mats.byName((p.material as THREE.Material).name.replace(/\.\d+$/, '')))
    const im = new THREE.InstancedMesh(geo, mat, mods.length)
    mods.forEach((md, i) => { m.makeTranslation(0, 0, md.z); s.makeScale(1, 1, md.len / 8); im.setMatrixAt(i, m.clone().multiply(s)) })
    im.instanceMatrix.needsUpdate = true
    im.computeBoundingSphere()
    im.frustumCulled = false
    scene.add(im)
    out.push(im)
  }
  // the final tip: edges converge to a point under the prize
  const tip = buildTip(route.trackEndS, route.tipEndS, mats)
  scene.add(tip)
  out.push(tip)
  return out
}

function buildTip(s0: number, s1: number, mats: Materials): THREE.Group {
  const g = new THREE.Group()
  const L = s1 - s0
  const shape = new THREE.Shape()
  shape.moveTo(-3.5, 0); shape.lineTo(3.5, 0); shape.lineTo(0.12, L); shape.lineTo(-0.12, L); shape.closePath()
  const deck = new THREE.ExtrudeGeometry(shape, { depth: 0.19, bevelEnabled: false })
  deck.rotateX(-Math.PI / 2) // shape y -> -z (forward), extrusion -> up
  deck.translate(0, -0.19, 0) // top face level with the deck
  const dm = new THREE.Mesh(deck, mats.byName('Glacier'))
  g.add(dm)
  const edgeMat = mats.byName('Pearl')
  for (const sx of [-1, 1]) {
    const len = Math.hypot(3.38, L)
    const e = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.012, len), edgeMat)
    e.position.set(sx * (3.44 + 0.12) / 2, 0.006, -L / 2)
    e.rotation.y = sx * Math.atan2(3.32, L)
    g.add(e)
  }
  const th = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.011, L * 0.92), mats.byName('Accent'))
  th.position.set(0, 0.006, -L * 0.46)
  g.add(th)
  g.position.z = -s0
  return g
}

export class Scenery {
  readonly group = new THREE.Group()
  readonly blockMat: THREE.MeshStandardMaterial
  private stripMat: THREE.MeshStandardMaterial
  private shaftMat: THREE.ShaderMaterial
  private puffMat: THREE.ShaderMaterial
  private accent: THREE.MeshStandardMaterial

  constructor(scene: THREE.Scene, route: RouteLayout, mats: Materials, lowDetail: boolean) {
    const rnd = mulberry32(20261217)
    const start = -40, end = route.prismS + 170
    // things the open frames keep clear of (the practice pane, gates, the prize)
    const clear = [route.practicePaneS, route.demoGateS, ...route.gateS, route.prismS, route.finalRestS]
    const blocks: THREE.Matrix4[] = [], tints: THREE.Color[] = [], strips: THREE.Matrix4[] = []
    const q = new THREE.Quaternion(), e = new THREE.Euler(), pos = new THREE.Vector3(), sc = new THREE.Vector3()
    const put = (x: number, y: number, z: number, w: number, h: number, d: number, ry = 0, light = 0.85 + rnd() * 0.3): THREE.Matrix4 => {
      q.setFromEuler(e.set(0, ry, 0))
      const M = new THREE.Matrix4().compose(pos.set(x, y, z), q, sc.set(w, h, d))
      blocks.push(M); tints.push(new THREE.Color().setScalar(light))
      return M
    }
    const strip = (M: THREE.Matrix4, ox: number, oz: number, sx: number, sy: number, sz: number, oy = 0) => {
      strips.push(M.clone().multiply(new THREE.Matrix4().compose(pos.set(ox, oy, oz), q.identity(), sc.set(sx, sy, sz))))
    }
    // 1. monoliths: towers rising out of the dark below, blocks hanging high above, low floating slabs
    for (let sAt = start; sAt < end; sAt += 7 + rnd() * 9) {
      for (const side of [-1, 1]) {
        if (rnd() < 0.28) continue
        const near = rnd() < 0.42
        const cx = side * (near ? 8.5 + rnd() * 7 : 17 + rnd() * 48)
        const w = 1.6 + rnd() * (near ? 3 : 6), d = 1.6 + rnd() * 7
        const r = rnd(), z = -(sAt + (rnd() - 0.5) * 6)
        let M: THREE.Matrix4
        if (r < 0.58) { const h = 14 + rnd() * 42; M = put(cx, -24 + h / 2 + rnd() * 6, z, w, h, d, rnd() < 0.7 ? 0 : (rnd() - 0.5) * 0.6) }
        else if (r < 0.84) { const h = 5 + rnd() * 18; M = put(cx, 9 + rnd() * 12 + h / 2, z, w, h, d) }
        else M = put(cx, -1.5 - rnd() * 7, z, w * 1.8, 0.6 + rnd() * 1.4, d * 1.6)
        if (rnd() < 0.35) strip(M, -side * 0.5, 0.5, 0.025, 1, 0.025)
      }
    }
    // 2. wide slabs high over the course, with gaps (open sky between them, never a roof)
    for (let sAt = start + 20; sAt < end; sAt += 26 + rnd() * 30) {
      const w = 6 + rnd() * 10
      put((rnd() - 0.5) * 10, 11 + rnd() * 6, -sAt, w, 0.7 + rnd() * 1.2, 4 + rnd() * 9, 0, 0.7 + rnd() * 0.2)
    }
    // 3. open frames over the deck every 22-34 m (some broken: one post, half a beam)
    for (let sAt = 6; sAt < route.trackEndS - 4; sAt += 22 + rnd() * 12) {
      if (clear.some(c => Math.abs(c - sAt) < 8)) continue
      const px = 5.3 + rnd() * 0.8, top = 7.2 + rnd() * 1.6, z = -sAt, broken = rnd() < 0.3 ? (rnd() < 0.5 ? -1 : 1) : 0
      for (const side of [-1, 1]) {
        if (broken === side) continue
        const h = top + 16
        const P = put(side * px, top - h / 2, z, 0.8, h, 0.8)
        strip(P, -side * 0.5, 0.5, 0.03, 1, 0.03)
      }
      const span = broken ? px + 0.4 : 2 * px + 0.8
      const L = put(broken ? -broken * px / 2 : 0, top + 0.4, z, span, 0.8, 0.8)
      strip(L, 0, 0.5, 1, 0.03, 0.03, -0.5)
    }
    // dark glass blocks lined in neon (the rooms' material: the same grid of glowing lines)
    this.blockMat = roomShade(new THREE.MeshStandardMaterial({ color: '#FFFFFF', metalness: 0.4, roughness: 0.3 }), 0.8, 1.1, 20)
    const box = new THREE.BoxGeometry(1, 1, 1)
    const bm = new THREE.InstancedMesh(box, this.blockMat, blocks.length)
    blocks.forEach((m, i) => { bm.setMatrixAt(i, m); bm.setColorAt(i, tints[i]) })
    bm.frustumCulled = false
    this.group.add(bm)
    this.stripMat = new THREE.MeshStandardMaterial({ color: '#FFFFFF', emissive: new THREE.Color('#7FF3FF'), emissiveIntensity: 1.4, metalness: 0, roughness: 0.4 })
    const st = new THREE.InstancedMesh(box, this.stripMat, strips.length)
    strips.forEach((m, i) => st.setMatrixAt(i, m))
    st.frustumCulled = false
    this.group.add(st)
    // 4. light shafts falling through the gaps: additive slanted quads that fade with the fog
    const shafts = lowDetail ? 26 : 52
    const P: number[] = [], UV: number[] = []
    for (let i = 0; i < shafts; i++) {
      const sAt = start + rnd() * (end - start), side = rnd() < 0.5 ? -1 : 1
      const x = side * (5 + rnd() * 28), w = 1.5 + rnd() * 4.5, h = 46 + rnd() * 20, lean = (rnd() - 0.5) * 10
      const zc = -sAt, yb = -10, yt = yb + h
      const c = [[x - w / 2, yb, zc], [x + w / 2, yb, zc], [x + w / 2 + lean, yt, zc - 6], [x - w / 2 + lean, yt, zc - 6]]
      for (const k of [0, 1, 2, 0, 2, 3]) { P.push(...c[k]); UV.push(k === 0 || k === 3 ? -1 : 1, k >= 2 ? 1 : 0) }
    }
    const sg = new THREE.BufferGeometry()
    sg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3))
    sg.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2))
    this.shaftMat = new THREE.ShaderMaterial({
      uniforms: { ...THREE.UniformsLib.fog, ...bendUniforms(), uGlow: { value: new THREE.Color('#7FF3FF') }, uStrength: { value: 0.22 } },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        #include <fog_pars_vertex>
        ${BEND_GLSL}
        void main() {
          vUv = uv;
          vec4 mvPosition = viewMatrix * bendWorld(modelMatrix * vec4(position, 1.0));
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uGlow; uniform float uStrength;
        varying vec2 vUv;
        #include <fog_pars_fragment>
        void main() {
          float across = 1.0 - vUv.x * vUv.x;
          float a = across * across * smoothstep(0.0, 0.35, vUv.y) * pow(1.0 - vUv.y, 0.6) * uStrength;
          #ifdef USE_FOG
            a *= 1.0 - smoothstep(fogNear, fogFar * 1.15, vFogDepth) * 0.75;
          #endif
          gl_FragColor = vec4(uGlow * a, a);
        }`,
      transparent: true, depthWrite: false, fog: true, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    })
    const sm = new THREE.Mesh(sg, this.shaftMat)
    sm.frustumCulled = false
    sm.renderOrder = 3
    this.group.add(sm)
    // 5. slow banks of mist below the deck
    const puffs: number[] = []
    const count = lowDetail ? 36 : 72
    for (let i = 0; i < count; i++) {
      const sAt = start + rnd() * (end - start)
      const side = rnd() < 0.5 ? -1 : 1
      puffs.push(side * (7 + rnd() * 50), -9 + rnd() * 5, -sAt, 12 + rnd() * 18)
    }
    this.puffMat = new THREE.ShaderMaterial({
      uniforms: { ...THREE.UniformsLib.fog, ...bendUniforms(), uLit: { value: new THREE.Color('#2B6068') }, uShade: { value: new THREE.Color('#0A1D22') } },
      vertexShader: /* glsl */ `
        attribute vec4 aPuff;
        varying vec2 vUv;
        #include <fog_pars_vertex>
        ${BEND_GLSL}
        void main() {
          vUv = uv;
          vec4 c = viewMatrix * bendWorld(vec4(aPuff.xyz, 1.0));
          vec4 mvPosition = c + vec4(position.xy * aPuff.w * vec2(1.6, 0.8), 0.0, 0.0);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uLit; uniform vec3 uShade;
        varying vec2 vUv;
        #include <fog_pars_fragment>
        void main() {
          vec2 p = vUv - 0.5;
          float r = length(p * vec2(1.0, 1.3));
          float a = smoothstep(0.5, 0.12, r);
          vec3 col = mix(uShade, uLit, smoothstep(-0.25, 0.25, p.y));
          gl_FragColor = vec4(col, a * 0.6);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
      transparent: true, depthWrite: false, fog: true,
    })
    const pg = new THREE.InstancedBufferGeometry()
    const quad = new THREE.PlaneGeometry(1, 1)
    pg.index = quad.index
    pg.setAttribute('position', quad.getAttribute('position'))
    pg.setAttribute('uv', quad.getAttribute('uv'))
    pg.setAttribute('aPuff', new THREE.InstancedBufferAttribute(new Float32Array(puffs), 4))
    pg.instanceCount = count
    const pm = new THREE.Mesh(pg, this.puffMat)
    pm.frustumCulled = false
    pm.renderOrder = -5
    this.group.add(pm)
    this.accent = mats.byName('Accent') as THREE.MeshStandardMaterial
    scene.add(this.group)
  }

  /** follow the sky's colour script */
  update(sky: { solidColor: THREE.Color; glowColor: THREE.Color }, fog: THREE.Color): void {
    this.blockMat.color.copy(sky.solidColor)
    this.blockMat.emissive.copy(sky.solidColor).multiplyScalar(0.22)
    this.stripMat.emissive.copy(sky.glowColor)
    this.stripMat.color.copy(sky.glowColor)
    this.shaftMat.uniforms.uGlow.value.copy(sky.glowColor)
    this.puffMat.uniforms.uLit.value.copy(fog).multiplyScalar(1.05)
    this.puffMat.uniforms.uShade.value.copy(fog).multiplyScalar(0.32)
    this.accent.color.copy(sky.glowColor)
    this.accent.emissive.copy(sky.glowColor)
  }
}
