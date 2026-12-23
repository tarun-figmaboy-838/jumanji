// The facility hall: what the opening flight reveals from above, then flies down into. A massive enclosed hall (walls
// with light columns, a trussed ceiling far above), the glass tunnel network laid out in four long rows joined by
// U-turns and side connectors, the eight gate housings along it and the bright exit dome at its end, machine
// installations, lit pathways on the floor, and the approach plaza in front of the main
// entrance: tall glass monoliths and illuminated frames the drone passes between, and the entrance facade itself.
// It is a lightweight stand-in (merged boxes, a few instanced parts, nothing breakable): drawn only for the title and
// the opening flight, never during play. The first straight of its tunnel shell wraps the real tunnel exactly.
import * as THREE from 'three'
import { mulberry32 } from '../game/fracture.ts'
import { TUNNEL_HALF_W, TUNNEL_H } from '../core/route.ts'
import type { Materials } from './materials.ts'
import { COL } from './palette.ts'
import { box, merge, paint, profile } from './tunnel.ts'
import { prismGeometry } from './shapes.ts'

const FLOOR_Y = -0.4
/** the proxy route: entrance straight along -z, then four rows joined by U-turns */
export const ROWS = { z0: -56, gap: 44, x0: -16, x1: -150, count: 4 }

function grid(): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const g = c.getContext('2d')!
  g.fillStyle = '#7C8CA6'
  g.fillRect(0, 0, 256, 256)
  g.fillStyle = 'rgba(160,220,255,0.9)'
  g.fillRect(0, 0, 256, 2); g.fillRect(0, 0, 2, 256)
  g.fillStyle = 'rgba(160,220,255,0.35)'
  g.fillRect(0, 128, 256, 1); g.fillRect(128, 0, 1, 256)
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return t
}

/** points along the proxy tunnel's centre line (x, z), from the entrance to the exit dome, every ~4 m */
export function proxyPath(): THREE.Vector2[] {
  const pts: THREE.Vector2[] = []
  for (let z = -4; z > ROWS.z0; z -= 4) pts.push(new THREE.Vector2(0, z))
  // the first bend to the left into row 1
  const r0 = 16
  for (let a = 0; a <= 90; a += 6) { const t = (a * Math.PI) / 180; pts.push(new THREE.Vector2(-r0 + r0 * Math.cos(t), ROWS.z0 - r0 * Math.sin(t))) }
  let z = ROWS.z0 - r0
  for (let row = 0; row < ROWS.count; row++) {
    const left = row % 2 === 0
    const xa = left ? -r0 : ROWS.x1, xb = left ? ROWS.x1 : -r0
    for (let i = 1; i <= 30; i++) pts.push(new THREE.Vector2(xa + ((xb - xa) * i) / 30, z))
    if (row === ROWS.count - 1) break
    const R = ROWS.gap / 2, cx = xb, cz = z - R
    for (let a = 6; a <= 180; a += 6) {
      const t = (a * Math.PI) / 180
      pts.push(new THREE.Vector2(cx + (left ? -1 : 1) * R * Math.sin(t), cz + R * Math.cos(t)))
    }
    z -= ROWS.gap
  }
  return pts
}

export class Facility {
  readonly group = new THREE.Group()
  /** the suspended crystal prism of the title (its own group: it is lit and turned on its own) */
  readonly prism = new THREE.Group()
  private prismSpin = new THREE.Group()
  /** the glowing core and inner reflections: they turn slowly against the crystal (depth as it turns) */
  private prismCore = new THREE.Group()
  /** the plaza and the facade near the entrance: kept a little longer than the rest as the drone flies in */
  readonly near = new THREE.Group()
  readonly gatesAt: THREE.Vector3[] = []
  private pulses: { m: THREE.InstancedMesh; path: THREE.Vector2[]; len: number[]; total: number; n: number; speed: number }[] = []
  private disposables: { dispose(): void }[] = []
  private time = 0

  constructor(mats: Materials) {
    const rnd = mulberry32(7)
    const g = this.group
    g.add(this.near)
    const frameMat = mats.std({ vertexColors: true, roughness: 0.5, metalness: 0.45 })
    const lightMat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: true })
    const glassMat = mats.std({ color: '#2C6FB8', roughness: 0.08, metalness: 0.15, transparent: true, opacity: 0.55, emissive: new THREE.Color('#0B2E5E'), emissiveIntensity: 1, envMapIntensity: 1.6, depthWrite: false })
    const tex = grid()
    tex.repeat.set(90, 90)
    const floorMat = mats.std({ color: '#0A1A33', map: tex, roughness: 0.42, metalness: 0.45 })
    this.disposables.push(frameMat, lightMat, glassMat, floorMat, tex)
    // ---- the hall: floor, walls with light columns, a trussed ceiling
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(900, 900).rotateX(-Math.PI / 2), floorMat)
    floor.position.set(-70, FLOOR_Y, -80)
    g.add(floor)
    const hall: THREE.BufferGeometry[] = [], hallLight: THREE.BufferGeometry[] = []
    const HX0 = -330, HX1 = 190, HZ0 = -340, HZ1 = 200, HH = 340
    for (const [x, z, w, d] of [[HX0, -70, 4, HZ1 - HZ0], [HX1, -70, 4, HZ1 - HZ0], [-70, HZ0, HX1 - HX0, 4], [-70, HZ1, HX1 - HX0, 4]] as number[][]) {
      hall.push(box(w, HH, d, x, HH / 2 + FLOOR_Y, z, '#0C1C34'))
    }
    for (let x = HX0 + 40; x < HX1; x += 40) for (const z of [HZ0 + 2.5, HZ1 - 2.5]) hallLight.push(box(1.6, HH * 0.8, 0.4, x, HH * 0.45, z, x % 80 ? COL.cyan : COL.violet, 0, 0.55))
    for (let z = HZ0 + 40; z < HZ1; z += 40) for (const x of [HX0 + 2.5, HX1 - 2.5]) hallLight.push(box(0.4, HH * 0.8, 1.6, x, HH * 0.45, z, z % 80 ? COL.cyan : COL.violet, 0, 0.55))
    // ceiling trusses with light rows between them
    for (let z = HZ0 + 30; z < HZ1; z += 30) {
      hall.push(box(HX1 - HX0, 3, 2, -70, HH - 6, z, '#10223D'))
      hallLight.push(box(HX1 - HX0 - 20, 0.6, 0.6, -70, HH - 8, z + 15, '#BFEFFF', 0, 0.45))
    }
    for (let x = HX0 + 30; x < HX1; x += 30) hall.push(box(2, 2.4, HZ1 - HZ0, x, HH - 4, -70, '#0E1F38'))
    g.add(new THREE.Mesh(merge(hall), frameMat), new THREE.Mesh(merge(hallLight), lightMat))
    // ---- the tunnel network: shells, glass roofs with a lit spine, ribs across, eight gate housings
    const path = proxyPath()
    const shell: THREE.BufferGeometry[] = [], spine: THREE.BufferGeometry[] = [], roofs: THREE.BufferGeometry[] = []
    const W = TUNNEL_HALF_W + 0.8, H = TUNNEL_H + 0.8
    const seg = (a: THREE.Vector2, b: THREE.Vector2, near: boolean) => {
      const dx = b.x - a.x, dz = b.y - a.y, L = Math.hypot(dx, dz), ang = Math.atan2(dx, dz)
      const mid = new THREE.Vector3((a.x + b.x) / 2, 0, (a.y + b.y) / 2)
      const place = (gg: THREE.BufferGeometry) => gg.rotateY(ang).translate(mid.x, 0, mid.z)
      // the first straight wraps the real tunnel: its inside is never seen (the real tunnel is inside it)
      const w = near ? W + 0.2 : W
      for (const sd of [-1, 1]) shell.push(place(box(0.5, H - FLOOR_Y, L + 0.1, sd * (w - 0.25), (H + FLOOR_Y) / 2, 0, '#132A46')))
      // (the first straight has no floor of its own: the real tunnel's floor plates lie exactly at its top, y = 0,
      // and two coplanar floors flicker in blocks as the drone flies in)
      if (!near) shell.push(place(box(w * 2, 0.4, L + 0.1, 0, FLOOR_Y + 0.2, 0, '#0B1830')))
      roofs.push(place(box(w * 2 - 0.4, 0.3, L + 0.05, 0, H, 0, '#FFFFFF')))
      spine.push(place(box(0.5, 0.12, L, 0, H + 0.2, 0, COL.cyan, 0, 0.9)))
      for (const sd of [-1, 1]) spine.push(place(box(0.14, 0.12, L, sd * (w - 0.6), H + 0.18, 0, COL.violet, 0, 0.6)))
    }
    for (let i = 1; i < path.length; i++) seg(path[i - 1], path[i], path[i].y > ROWS.z0 + 1 && path[i].x === 0)
    // ribs every ~7 m along the whole network (instanced)
    const ribGeo = paint(new THREE.BoxGeometry(W * 2 + 0.6, 0.5, 0.6).translate(0, H + 0.1, 0), '#FFFFFF')
    let acc = 0
    const ribM: THREE.Matrix4[] = []
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1], b = path[i], L = a.distanceTo(b)
      acc += L
      if (acc >= 7) { acc -= 7; ribM.push(new THREE.Matrix4().makeRotationY(Math.atan2(b.x - a.x, b.y - a.y)).setPosition(b.x, 0, b.y)) }
    }
    const ribs = new THREE.InstancedMesh(ribGeo, mats.std({ color: '#3E86D6', roughness: 0.2, metalness: 0.3, emissive: new THREE.Color('#123F7A'), emissiveIntensity: 1 }), ribM.length)
    ribM.forEach((m, i) => ribs.setMatrixAt(i, m))
    // the eight gate housings: taller blocks with lit edges and a violet crown, evenly along the network after the
    // first straight; then the exit dome at the end
    const total = path.reduce((s, p, i) => (i ? s + p.distanceTo(path[i - 1]) : 0), 0)
    const housing: THREE.BufferGeometry[] = [], housingLight: THREE.BufferGeometry[] = []
    const at = (d: number) => {
      let s = 0
      for (let i = 1; i < path.length; i++) {
        const L = path[i].distanceTo(path[i - 1])
        if (s + L >= d) { const k = (d - s) / L; return { p: path[i - 1].clone().lerp(path[i], k), ang: Math.atan2(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y) } }
        s += L
      }
      return { p: path[path.length - 1].clone(), ang: 0 }
    }
    for (let k = 0; k < 8; k++) {
      const { p, ang } = at(70 + ((total - 110) * (k + 0.5)) / 8)
      this.gatesAt.push(new THREE.Vector3(p.x, 0, p.y))
      const place = (gg: THREE.BufferGeometry) => gg.rotateY(ang).translate(p.x, 0, p.y)
      housing.push(place(box(W * 2 + 5, H + 5, 7, 0, (H + 5) / 2 + FLOOR_Y, 0, '#18365A')))
      housing.push(place(box(W * 2 + 3, 1.2, 5, 0, H + 5.2, 0, '#0F2440')))
      housingLight.push(place(box(W * 2 + 3.4, 0.3, 0.3, 0, H + 5.9, 2.6, COL.violet, 0, 0.9)))
      housingLight.push(place(box(W * 2 + 3.4, 0.3, 0.3, 0, H + 5.9, -2.6, COL.violet, 0, 0.9)))
      for (const sd of [-1, 1]) housingLight.push(place(box(0.3, H + 4, 0.3, sd * (W + 2.5), (H + 4) / 2, 3.6, COL.cyan, 0, 0.8)))
    }
    const end = path[path.length - 1]
    // the exit: a faceted glass dome lit from inside, with a lit ring at its foot
    const domeMat = mats.std({ color: '#9FD8F2', roughness: 0.08, metalness: 0.2, transparent: true, opacity: 0.55, emissive: new THREE.Color('#3C8FD0'), emissiveIntensity: 0.9, flatShading: true, depthWrite: false })
    const dome = new THREE.Mesh(new THREE.SphereGeometry(16, 12, 5, 0, Math.PI * 2, 0, Math.PI / 2), domeMat)
    dome.position.set(end.x + 18, FLOOR_Y, end.y)
    const domeEdges = new THREE.LineSegments(new THREE.EdgesGeometry(dome.geometry), new THREE.LineBasicMaterial({ color: '#BFF6FF', fog: true }))
    domeEdges.position.copy(dome.position)
    const domeCore = new THREE.Mesh(new THREE.SphereGeometry(7, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#F1FAFF', fog: true }))
    domeCore.position.copy(dome.position)
    g.add(domeCore, dome, domeEdges)
    this.disposables.push(domeMat)
    // side connectors between the rows (the network is interconnected)
    for (let row = 0; row < ROWS.count - 1; row++) for (const x of [-48, -92, -126]) {
      const z = ROWS.z0 - 16 - row * ROWS.gap - ROWS.gap / 2
      shell.push(box(4.2, 4.2, ROWS.gap - W * 2 - 1, x, 2.1 + FLOOR_Y, z, '#132A46'))
      spine.push(box(0.3, 0.1, ROWS.gap - W * 2 - 1, x, 4.45 + FLOOR_Y, z, COL.cyan, 0, 0.7))
    }
    // ---- installations: a few tanks, machine blocks and low towers between the rows, kept sparse and plain so the
    // network reads clearly from above (no lit rings: from high up they read as stray circles)
    const inst: THREE.BufferGeometry[] = [], instLight: THREE.BufferGeometry[] = []
    for (let i = 0; i < 24; i++) {
      const row = Math.floor(rnd() * ROWS.count), x = ROWS.x1 + 8 + rnd() * (ROWS.x0 - ROWS.x1 - 10)
      const z = ROWS.z0 - 16 - row * ROWS.gap + (rnd() < 0.5 ? -1 : 1) * (13 + rnd() * 6)
      const kind = rnd()
      if (kind < 0.35) {
        const r = 2 + rnd() * 2, h = 4 + rnd() * 5
        inst.push(paint(new THREE.CylinderGeometry(r, r, h, 20).translate(x, h / 2 + FLOOR_Y, z), '#1A3A60'))
      } else if (kind < 0.85) {
        const w = 5 + rnd() * 8, d = 4 + rnd() * 6, h = 2.5 + rnd() * 4
        inst.push(box(w, h, d, x, h / 2 + FLOOR_Y, z, '#16304F'))
        instLight.push(box(w + 0.1, 0.2, 0.2, x, h - 0.4 + FLOOR_Y, z + d / 2, COL.cyan, 0, 0.7))
      } else {
        const h = 7 + rnd() * 5
        inst.push(box(3, h, 3, x, h / 2 + FLOOR_Y, z, '#13284A'))
        instLight.push(box(3.1, 0.2, 0.2, x, h - 0.5 + FLOOR_Y, z + 1.55, COL.violet, 0, 0.8))
      }
    }
    // ---- lit pathways on the floor beside the tunnels and across the plaza
    const paths: THREE.BufferGeometry[] = []
    for (let row = 0; row < ROWS.count; row++) {
      const z = ROWS.z0 - 16 - row * ROWS.gap
      for (const sd of [-1, 1]) paths.push(box(ROWS.x0 - ROWS.x1, 0.06, 0.5, (ROWS.x0 + ROWS.x1) / 2, FLOOR_Y + 0.03, z + sd * 8.5, COL.cyan, 0, 0.55))
    }
    for (const sd of [-1, 1]) paths.push(box(0.5, 0.06, 150, sd * 9, FLOOR_Y + 0.03, 40, COL.cyan, 0, 0.55))
    paths.push(box(60, 0.06, 0.5, 0, FLOOR_Y + 0.03, 5, COL.violet, 0, 0.6))
    // moving light pulses along the pathways (subtle movement seen from above)
    const pulseGeo = new THREE.BoxGeometry(0.7, 0.1, 3.5)
    const pulseMat = new THREE.MeshBasicMaterial({ color: '#E8FBFF', fog: true })
    this.disposables.push(pulseGeo, pulseMat)
    const addPulses = (pts: THREE.Vector2[], n: number, speed: number) => {
      const len = [0]
      for (let i = 1; i < pts.length; i++) len.push(len[i - 1] + pts[i].distanceTo(pts[i - 1]))
      const m = new THREE.InstancedMesh(pulseGeo, pulseMat, n)
      m.frustumCulled = false
      g.add(m)
      this.pulses.push({ m, path: pts, len, total: len[len.length - 1], n, speed })
    }
    addPulses(path.map(p => new THREE.Vector2(p.x, p.y)), 14, 9)
    for (const sd of [-1, 1]) addPulses([new THREE.Vector2(sd * 9, 110), new THREE.Vector2(sd * 9, -30)], 4, 6)
    g.add(new THREE.Mesh(merge(shell), frameMat), new THREE.Mesh(merge(spine), lightMat), new THREE.Mesh(merge(roofs), glassMat), ribs)
    g.add(new THREE.Mesh(merge(housing), frameMat), new THREE.Mesh(merge(housingLight), lightMat))
    g.add(new THREE.Mesh(merge(inst), frameMat), new THREE.Mesh(merge(instLight), lightMat), new THREE.Mesh(merge(paths), lightMat))
    // ---- the approach plaza: glass monoliths either side, illuminated frames over the axis
    const plaza: THREE.BufferGeometry[] = [], plazaLight: THREE.BufferGeometry[] = [], mono: THREE.BufferGeometry[] = []
    for (const [z, h] of [[22, 34], [44, 42], [66, 30], [88, 38]]) for (const sd of [-1, 1]) {
      const x = sd * (17 + (z % 3))
      mono.push(paint(new THREE.CylinderGeometry(3.2, 3.6, h, 3).rotateY(sd > 0 ? 0.4 : -0.3).translate(x, h / 2 + FLOOR_Y, z), '#FFFFFF'))
      plaza.push(box(8, 0.8, 8, x, FLOOR_Y + 0.4, z, '#132A46'))
      plazaLight.push(box(0.16, h, 0.16, x + sd * -2.6, h / 2 + FLOOR_Y, z + 1.4, COL.cyan, 0, 0.9))
    }
    for (const [z, w, h] of [[12, 30, 21], [32, 34, 24], [54, 38, 27]]) {
      plaza.push(box(1.4, h, 1.4, -w / 2, h / 2 + FLOOR_Y, z, '#18365A'), box(1.4, h, 1.4, w / 2, h / 2 + FLOOR_Y, z, '#18365A'), box(w + 1.4, 1.4, 1.4, 0, h + FLOOR_Y, z, '#18365A'))
      plazaLight.push(box(0.2, h - 1, 0.2, -w / 2 + 0.75, h / 2 + FLOOR_Y, z + 0.75, COL.cyan), box(0.2, h - 1, 0.2, w / 2 - 0.75, h / 2 + FLOOR_Y, z + 0.75, COL.cyan), box(w - 1, 0.2, 0.2, 0, h - 0.75 + FLOOR_Y, z + 0.75, COL.cyan))
    }
    // ---- the entrance facade: a tall chamfered block round the tunnel's mouth, lit along its opening
    const fShape = new THREE.Shape([new THREE.Vector2(-15, FLOOR_Y - 0.3), new THREE.Vector2(15, FLOOR_Y - 0.3), new THREE.Vector2(15, 12), new THREE.Vector2(11, 16), new THREE.Vector2(-11, 16), new THREE.Vector2(-15, 12)])
    fShape.holes.push(new THREE.Path(profile(0.02, 0.45).reverse()))
    const facade = paint(new THREE.ExtrudeGeometry(fShape, { depth: 3, bevelEnabled: false, curveSegments: 1 }).translate(0, 0, -3), '#16304F')
    plaza.push(facade.translate(0, 0, -3.45))
    plazaLight.push(...ringLines(0.35, -3.42), box(22, 0.25, 0.25, 0, 15.6, -3.4, COL.cyan, 0, 0.8))
    // the facade's light: vertical strips either side of the mouth, and a prism outline (the game's emblem) over it
    for (const sd of [-1, 1]) for (const [x, h] of [[6.2, 12], [9.2, 12], [12.2, 11.4], [14.6, 11.8]]) plazaLight.push(box(0.14, h - 0.6, 0.14, sd * x, FLOOR_Y + h / 2, -3.38, sd * x > 13 ? COL.violet : COL.cyan, 0, 0.75))
    const tri = (ax: number, ay: number, bx: number, by: number, c: string) => box(Math.hypot(bx - ax, by - ay), 0.26, 0.26, (ax + bx) / 2, (ay + by) / 2, -3.36, c, Math.atan2(by - ay, bx - ax))
    plazaLight.push(tri(-4.6, 6.6, 0, 14.4, COL.cyan), tri(0, 14.4, 4.6, 6.6, COL.cyan), tri(-4.6, 6.6, 4.6, 6.6, COL.violet))
    // the drone's cradle beside the plaza axis (it waits here before the flight)
    plaza.push(box(3, 0.6, 3, 0, FLOOR_Y + 0.3, 24, '#18365A'))
    plazaLight.push(box(2.4, 0.08, 2.4, 0, FLOOR_Y + 0.64, 24, COL.cyan, 0, 0.7))
    this.near.add(new THREE.Mesh(merge(plaza), frameMat), new THREE.Mesh(merge(plazaLight), lightMat))
    const monoMat = mats.std({ color: '#7FC4F0', roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.32, emissive: new THREE.Color('#1A4C8A'), emissiveIntensity: 0.8, envMapIntensity: 2, depthWrite: false, flatShading: true })
    this.disposables.push(monoMat)
    const monoMesh = new THREE.Mesh(merge(mono), monoMat)
    monoMesh.renderOrder = 5
    this.near.add(monoMesh)
    // ---- the title prism: a large crystal suspended high over the network
    // a triangular crystal, its long axis toward the first frame of the flight (the game turns the group to face it).
    // Transparent and solid at once: its far facets show through (deep, lit from inside), a glowing core floats in it,
    // and its near faces are clear glass that turns bright at grazing angles; every edge is bevelled and catches the
    // light as it turns full circle (update)
    const outline: number[] = []
    for (let i = 0; i < 3; i++) { const a = Math.PI / 2 + (i * 2 * Math.PI) / 3; outline.push(Math.cos(a) * 7.5, Math.sin(a) * 7.5) }
    const pg = prismGeometry(outline, 9, 0.9)
    const back = mats.std({ color: '#3E86E0', roughness: 0.04, metalness: 0.2, emissive: new THREE.Color('#1D5DB8'), emissiveIntensity: 0.55, envMapIntensity: 2.6, flatShading: true, side: THREE.BackSide, transparent: true, opacity: 0.62, depthWrite: false })
    const core = mats.std({ color: '#BFF4FF', roughness: 0.1, metalness: 0, emissive: new THREE.Color('#7FE3FF'), emissiveIntensity: 1.1, flatShading: true, transparent: true, opacity: 0.55, depthWrite: false })
    const front = mats.std({ color: '#E4FAFF', roughness: 0.02, metalness: 0.15, emissive: new THREE.Color('#2C6FC8'), emissiveIntensity: 0.12, envMapIntensity: 3.4, flatShading: true, transparent: true, opacity: 1, depthWrite: false })
    // clear where it faces the camera, bright glass where it grazes (Fresnel)
    front.onBeforeCompile = sh => {
      sh.fragmentShader = sh.fragmentShader.replace('#include <dithering_fragment>', `#include <dithering_fragment>
        float pFr = pow(1.0 - abs(dot(normalize(normal), normalize(vViewPosition))), 2.4);
        gl_FragColor.a = mix(0.16, 0.92, pFr);`)
    }
    const backMesh = new THREE.Mesh(pg, back), frontMesh = new THREE.Mesh(pg, front)
    const coreMesh = new THREE.Mesh(prismGeometry(outline.map(v => v * 0.42), 9 * 0.62, 0.5), core)
    backMesh.renderOrder = 1; coreMesh.renderOrder = 2; frontMesh.renderOrder = 3
    // internal reflections: a fainter, smaller set of the crystal's edges inside it, turning against it
    const inner = new THREE.LineSegments(new THREE.EdgesGeometry(prismGeometry(outline.map(v => v * 0.6), 9 * 0.7, 0.5), 20), new THREE.LineBasicMaterial({ color: '#9FE8FF', fog: true, transparent: true, opacity: 0.32, depthWrite: false }))
    inner.renderOrder = 2
    this.prismCore.add(coreMesh, inner)
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(pg, 20), new THREE.LineBasicMaterial({ color: '#E6FCFF', fog: true, transparent: true, opacity: 0.85 }))
    edges.renderOrder = 4
    this.prismSpin.add(backMesh, this.prismCore, frontMesh, edges)
    this.disposables.push(back, core, front)
    this.prism.add(this.prismSpin)
    this.prism.position.set(-62, 182, -96)
    g.add(this.prism)
  }

  /** slow motion while the hall is on screen: light pulses along the paths and the prism's turn (a full circle
   *  every 10 s about its own long axis; held still with reduced motion) */
  update(dt: number, reduced = false): void {
    this.time += dt
    const M = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), sc = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3()
    for (const P of this.pulses) {
      for (let i = 0; i < P.n; i++) {
        let d = (this.time * P.speed + (i * P.total) / P.n) % P.total
        let j = 1
        while (j < P.len.length - 1 && P.len[j] < d) j++
        const a = P.path[j - 1], b = P.path[j], k = (d - P.len[j - 1]) / Math.max(1e-6, P.len[j] - P.len[j - 1])
        p.set(a.x + (b.x - a.x) * k, TUNNEL_H + 1.35, a.y + (b.y - a.y) * k)
        if (P.path.length === 2) p.y = FLOOR_Y + 0.12
        q.setFromAxisAngle(up, Math.atan2(b.x - a.x, b.y - a.y))
        P.m.setMatrixAt(i, M.compose(p, q, sc))
        d = 0
      }
      P.m.instanceMatrix.needsUpdate = true
    }
    // turned three-quarters to the lens (an end face and a side face both show), it rolls about its own long axis,
    // so it reads as a triangular prism at every angle (Euler XYZ: the z spin is applied first, in the prism's frame)
    this.prismSpin.rotation.set(-0.3, 0.5, reduced ? 0 : (this.time * Math.PI * 2) / 10)
    this.prismCore.rotation.z = reduced ? 0 : -(this.time * Math.PI * 2) / 16
  }
  dispose(): void { for (const d of this.disposables) d.dispose() }
}

/** lit lines round the tunnel's mouth on the facade */
function ringLines(e: number, z: number): THREE.BufferGeometry[] {
  const p = profile(e, 0.4)
  const out: THREE.BufferGeometry[] = []
  for (let i = 1; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length]
    if (i === p.length - 1 && b.y < 0) continue
    const L = a.distanceTo(b), ang = Math.atan2(b.y - a.y, b.x - a.x)
    out.push(box(L, 0.16, 0.16, (a.x + b.x) / 2, (a.y + b.y) / 2, z, COL.cyan, ang))
  }
  return out
}
