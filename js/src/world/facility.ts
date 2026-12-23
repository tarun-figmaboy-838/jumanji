// The facility outside: what the opening flight reveals from above, then flies down into. A crystal megastructure
// suspended over a deep energy chamber. One continuous route (a lit sapphire road between solid crystal parapets,
// silver ribs, crystal points hanging into the glow) leaves the entrance plaza on its floating foundation, climbs into
// an elevated S, coils down a spiral round the reactor tower, dips through a descending passage and climbs to the exit
// beacon; the eight gates stand on it as eight different crystal portals, each in its run's light, and faceted crystal
// formations rise from the depths around it. Every part carries something or holds something up: no stray blocks, no
// grid. It is drawn only for the title and the opening flight, never during play; the first straight of its corridor
// wraps the real tunnel exactly. Every crystal out here, the title prism included, is solid (never see-through): cut
// in flat facets, each lit from a Figma AI crystal sphere; the metal shines in a Figma AI studio light (both in
// js/src/world/crystal.ts).
import * as THREE from 'three'
import { mulberry32 } from '../game/fracture.ts'
import { TUNNEL_HALF_W, TUNNEL_H, FLOOR_Y as SHELL_Y } from '../core/route.ts'
import type { Materials } from './materials.ts'
import { COL, ZONES } from './palette.ts'
import { box, merge, paint, profile, ring, CHAMFER } from './tunnel.ts'
import { prismGeometry } from './shapes.ts'
import { studio, solidCrystal, prismCrystal, realCrystal } from './crystal.ts'
import { CrystalWorld, GROUND_Y } from './crystalWorld.ts'
import { CityBuilder, HUES, type Isle } from './city.ts'

const FLOOR_Y = -0.4
/** the corridor's outer size (it wraps the real tunnel with 0.8 m to spare) */
const W = TUNNEL_HALF_W + 0.8, H = TUNNEL_H + 0.8
/** the depth the pylons and formations reach down to (lost in the chamber's glow) */
const DEEP = -120
/** the first straight wraps the real tunnel: x = 0, y = 0 (the shell's floor: the whole site stands at SHELL_Y), from
 *  the mouth to here */
const STRAIGHT_END = -56

/** the route's floor centre line after the first straight (x, y, z): out of the plaza with a gentle climb to the left,
 *  an elevated S, round and down a spiral about the reactor tower (1.25 turns, 12 m between its levels), a descending
 *  passage, and a last climb to the exit beacon */
const ROUTE: [number, number, number][] = [
  [0, 0, STRAIGHT_END], [0, 0.2, -64], [-3, 1.6, -76], [-13, 5, -90], [-31, 10, -99], [-53, 13, -95],
  [-71, 13, -80], [-90, 11, -66], [-113, 9, -66], [-132, 9, -82], [-142, 10, -106],
  // the spiral: centre (-114, -136), radius 24, clockwise seen from above, losing 12 m a turn
  [-138, 9, -134], [-128, 7.5, -156], [-108, 6, -160], [-92, 4.5, -146], [-92, 3, -126], [-106, 1.5, -113],
  [-126, 0, -116], [-138, -1.5, -134], [-128, -3, -156], [-108, -4.5, -162],
  // the descending passage, then the climb to the exit
  [-84, -7, -168], [-60, -8, -168], [-38, -5, -162], [-18, 0, -150], [0, 4, -134], [18, 6, -120],
]
export const SPIRAL = { x: -114, z: -136 }

/** the points the title's establishing shot frames: the route past the plaza, the reactor tower's point and the exit
 *  dome's round foundation (the game adds the portals' tops) */
export function aerialPoints(): THREE.Vector3[] {
  const S = routeSamples(), end = S[S.length - 1], ex = end.p.clone().addScaledVector(end.t, 21)
  const pts = S.filter((q, i) => i % 3 === 0 && q.s > 30).map(q => q.p.clone())
  pts.push(new THREE.Vector3(SPIRAL.x, 42, SPIRAL.z), ex.clone().setY(ex.y + 17))
  for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4; pts.push(new THREE.Vector3(ex.x + Math.cos(a) * 24, ex.y, ex.z + Math.sin(a) * 24)) }
  for (const q of pts) q.y += SHELL_Y
  return pts
}

export interface RouteSample { p: THREE.Vector3; t: THREE.Vector3; r: THREE.Vector3; n: THREE.Vector3; s: number }

/** the whole route, every ~2 m: position, tangent, right and up (banked a little into the turns), distance from
 *  the mouth. The first straight is exact (it lies over the real tunnel) */
export function routeSamples(): RouteSample[] {
  const out: RouteSample[] = []
  const up = new THREE.Vector3(0, 1, 0)
  for (let z = -4; z > STRAIGHT_END + 1e-6; z -= 2) out.push({ p: new THREE.Vector3(0, 0, z), t: new THREE.Vector3(0, 0, -1), r: new THREE.Vector3(1, 0, 0), n: up.clone(), s: -4 - z })
  const curve = new THREE.CatmullRomCurve3(ROUTE.map(([x, y, z]) => new THREE.Vector3(x, y, z)), false, 'centripetal')
  const L = curve.getLength(), N = Math.ceil(L / 2)
  const s0 = -4 - STRAIGHT_END
  let bank = 0
  for (let i = 0; i <= N; i++) {
    const u = i / N
    const p = curve.getPointAt(u), t = curve.getTangentAt(u).normalize()
    // the bank follows the horizontal turn rate (smoothed), at most 9 degrees
    const t2 = curve.getTangentAt(Math.min(1, u + 1 / N))
    const turn = Math.atan2(t.x * t2.z - t.z * t2.x, t.x * t2.x + t.z * t2.z) / 2
    bank += (Math.max(-0.16, Math.min(0.16, -turn * 9)) - bank) * 0.25
    const r = new THREE.Vector3().crossVectors(t, up).normalize()
    const n = new THREE.Vector3().crossVectors(r, t).normalize()
    r.applyAxisAngle(t, bank); n.applyAxisAngle(t, bank)
    out.push({ p, t, r, n, s: s0 + u * L })
  }
  return out
}

/** a profile (x across, y up from the floor line) swept along the route: one ring per sample, flat-shaded faces */
function sweep(S: RouteSample[], pts: [number, number][], closed: boolean, color: string, k = 1): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], idx: number[] = []
  const m = pts.length, v = new THREE.Vector3()
  for (const q of S) for (let j = 0; j < m; j++) {
    v.copy(q.p).addScaledVector(q.r, pts[j][0]).addScaledVector(q.n, pts[j][1])
    pos.push(v.x, v.y, v.z); uv.push(q.s / 8, j / (m - 1))
  }
  const segs = closed ? m : m - 1
  for (let i = 1; i < S.length; i++) for (let j = 0; j < segs; j++) {
    const a = (i - 1) * m + j, b = (i - 1) * m + ((j + 1) % m), c = i * m + j, d = i * m + ((j + 1) % m)
    idx.push(a, c, b, b, c, d)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(idx)
  const flat = g.toNonIndexed()
  g.dispose()
  flat.computeVertexNormals()
  return paint(flat, color, k)
}
/** the matrix that stands an object (built in x across, y up, z back along the route) on a sample */
function frameAt(q: RouteSample, out = new THREE.Matrix4()): THREE.Matrix4 {
  const back = new THREE.Vector3().copy(q.t).negate()
  return out.makeBasis(q.r, q.n, back).setPosition(q.p)
}

/** polished metal in the studio light (silver trims, sapphire structure) */
function metal(color: string, rough: number, metalness: number, vertexColors = false): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness, vertexColors, envMapIntensity: 1.6 })
  if (studio.on) m.envMap = studio.tex
  return m
}

/** the title prism's halo: its colour (neon pink) and its size (in the prism's own units; the crystal spans ~19) */
const HALO_PINK = '#FF3FC0', HALO_SIZE = 44
/** the title prism's halo: a soft radial light, white at its heart (hidden behind the crystal), a pink rim, then
 *  gone (neutral here: tinted by HALO_PINK) */
function haloTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const g = c.getContext('2d')!
  const r = g.createRadialGradient(128, 128, 0, 128, 128, 128)
  r.addColorStop(0, 'rgba(255,255,255,1)')
  r.addColorStop(0.3, 'rgba(255,255,255,0.9)')
  r.addColorStop(0.4, 'rgba(255,255,255,0.62)')
  r.addColorStop(0.52, 'rgba(255,255,255,0.3)')
  r.addColorStop(0.66, 'rgba(255,255,255,0.1)')
  r.addColorStop(0.82, 'rgba(255,255,255,0.025)')
  r.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = r
  g.fillRect(0, 0, 256, 256)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}
/** the chamber's glow far below: a soft radial light, cyan at its heart, violet, then gone */
function glowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const g = c.getContext('2d')!
  const r = g.createRadialGradient(128, 128, 0, 128, 128, 128)
  r.addColorStop(0, 'rgba(150,236,255,0.95)')
  r.addColorStop(0.18, 'rgba(70,170,255,0.6)')
  r.addColorStop(0.45, 'rgba(110,90,230,0.28)')
  r.addColorStop(0.75, 'rgba(40,40,120,0.08)')
  r.addColorStop(1, 'rgba(0,0,0,0)')
  g.fillStyle = r
  g.fillRect(0, 0, 256, 256)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}
/** large floor plates for the plaza's foundation: quiet variation and fine seams (no lit grid) */
function plateTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const g = c.getContext('2d')!
  const rnd = mulberry32(11)
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
    const l = 44 + Math.floor(rnd() * 12)
    g.fillStyle = `rgb(${l - 18},${l + 10},${l + 52})`
    g.fillRect(x * 64, y * 64, 64, 64)
  }
  g.fillStyle = 'rgba(4,12,26,0.75)'
  for (let i = 0; i <= 4; i++) { g.fillRect(i * 64 - 1, 0, 2, 256); g.fillRect(0, i * 64 - 1, 256, 2) }
  g.fillStyle = 'rgba(150,215,255,0.32)'
  for (let i = 0; i < 4; i++) { g.fillRect(i * 64 + 1, 0, 1, 256); g.fillRect(0, i * 64 + 1, 256, 1) }
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return t
}

/** each gate's portal outline (x, y about the corridor's centre): triangle, diamond, hexagon, circle, pentagon,
 *  octagon, square and star, one per gate in order */
function portalOutline(k: number): THREE.Vector2[] {
  const poly = (n: number, r: number, a0: number) => Array.from({ length: n }, (_, i) => new THREE.Vector2(Math.cos(a0 + (i * 2 * Math.PI) / n) * r, Math.sin(a0 + (i * 2 * Math.PI) / n) * r))
  switch (k) {
    case 0: return poly(3, 16.5, Math.PI / 2)
    case 1: return poly(4, 11, Math.PI / 2)
    case 2: return poly(6, 10, 0)
    case 3: return poly(24, 9.4, 0)
    case 4: return poly(5, 10.6, Math.PI / 2)
    case 5: return poly(8, 10, Math.PI / 8)
    case 6: return poly(4, 11.6, Math.PI / 4)
    default: return Array.from({ length: 16 }, (_, i) => { const a = Math.PI / 2 + (i * Math.PI) / 8, r = i % 2 ? 8.6 : 12; return new THREE.Vector2(Math.cos(a) * r, Math.sin(a) * r) })
  }
}

export class Facility {
  readonly group = new THREE.Group()
  /** the suspended crystal prism of the title (its own group: it is lit and turned on its own) */
  readonly prism = new THREE.Group()
  private prismSpin = new THREE.Group()
  /** the title prism's tumble: a full turn every 7 s about an axis that wanders smoothly (new phases each load) */
  private tumblePhase = [Math.random() * 100, Math.random() * 100, Math.random() * 100]
  private tumbleAxis = new THREE.Vector3()
  private tumbleStep = new THREE.Quaternion()
  private prismHalo: THREE.Sprite | null = null
  private prismEdges: THREE.LineBasicMaterial | null = null
  /** the plaza and the facade near the entrance: kept a little longer than the rest as the drone flies in */
  readonly near = new THREE.Group()
  readonly gatesAt: THREE.Vector3[] = []
  private pulses: { m: THREE.InstancedMesh; S: RouteSample[]; total: number; n: number; speed: number; lift: number }[] = []
  private reactorRings: THREE.Mesh[] = []
  private beacons: THREE.Mesh[] = []
  private disposables: { dispose(): void }[] = []
  private time = 0
  /** the sky and the crystal plain far below (lent to the ending while the drone is out over the city) */
  readonly world: CrystalWorld

  constructor(mats: Materials) {
    const rnd = mulberry32(7)
    const g = this.group
    g.add(this.near)
    const S = routeSamples()
    const curved = S.filter(q => q.s >= -4 - STRAIGHT_END - 1e-6)
    const straight = S.filter(q => q.s <= -2 - STRAIGHT_END + 1e-6)
    const total = S[S.length - 1].s
    const lightMat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: true })
    const deckMat = metal('#FFFFFF', 0.36, 0.7, true)
    const silver = metal('#D9E8F6', 0.26, 0.62)
    silver.emissive.set('#2A5C8F'); silver.emissiveIntensity = 0.45
    const graphite = metal('#FFFFFF', 0.42, 0.75, true)
    const wallCrystal = solidCrystal('#7FC4FF', 0.65)
    this.disposables.push(lightMat, deckMat, silver, graphite, wallCrystal)

    // ---- the crystal world round it all: a sky, and a faceted crystal plain far below with spires rising from it
    this.world = new CrystalWorld()
    g.add(this.world.group)
    // ---- the energy below: a soft pool of light on the plain under the facility (and a fainter, wider one round it)
    const glowTex = glowTexture()
    const glowMat = new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })
    for (const [y, s, x, z, a] of [[GROUND_Y + 14, 640, -70, -100, 0.6], [GROUND_Y + 6, 1100, -40, -60, 0.28]]) {
      const pl = new THREE.Mesh(new THREE.PlaneGeometry(s, s).rotateX(-Math.PI / 2), glowMat.clone())
      ;(pl.material as THREE.MeshBasicMaterial).opacity = a
      pl.position.set(x, y, z)
      pl.renderOrder = -2
      g.add(pl)
      this.disposables.push(pl.geometry, pl.material as THREE.Material)
    }
    this.disposables.push(glowTex, glowMat)

    // ---- the corridor: a lit sapphire road between solid crystal parapets (open to the sky), silver ribs over it.
    // Over the first straight the crystal closes into a roof: it wraps the real tunnel, which the drone enters by
    // its mouth
    const c = CHAMFER + 0.8 * 0.4142
    const PH = 2.6, PT = 0.9
    // (a section's faces show on the right of the way its points run)
    const parapet = (sd: number): [number, number][] => sd < 0
      ? [[-W, -0.1], [-W, PH], [-W - PT + 0.4, PH], [-W - PT, PH - 0.4], [-W - PT, -1.1]]
      : [[W + PT, -1.1], [W + PT, PH - 0.4], [W + PT - 0.4, PH], [W, PH], [W, -0.1]]
    const RT = H + PT
    const shellPts: [number, number][] = [[W + PT, -0.2], [W + PT, H - c], [W - c + PT, RT], [-W + c - PT, RT], [-W - PT, H - c], [-W - PT, -0.2]]
    const tube = new THREE.Mesh(merge([sweep(curved, parapet(-1), false, '#FFFFFF'), sweep(curved, parapet(1), false, '#FFFFFF'), sweep(straight, shellPts, false, '#FFFFFF')]), wallCrystal)
    // the deck: under the whole curved route (the first straight stands on the real tunnel's floor)
    const deckPts: [number, number][] = [[-W - 0.3, -1.1], [W + 0.3, -1.1], [W + 0.3, -0.1], [-W - 0.3, -0.1]]
    const deck = new THREE.Mesh(merge([sweep(curved, deckPts, true, '#13294A'), sweep(curved, [[-W - 0.32, -0.45], [W + 0.32, -0.45]], false, '#2A5C93')]), deckMat)
    // lit lines: the deck's centre in cyan, its edges in violet, a fine spine along the roof
    const lines = merge([
      // the deck's lit floor (sapphire), seen through the glass from above: the route reads as a lit road
      // (a flat strip faces up when its points run from right to left)
      sweep(curved, [[W - 0.15, 0.06], [-W + 0.15, 0.06]], false, '#2F6FC0', 0.95),
      sweep(curved, [[0.45, 0.14], [-0.45, 0.14]], false, COL.cyan, 1),
      sweep(curved, [[-W + 0.75, 0.12], [-W + 0.3, 0.12]], false, COL.violet, 0.95),
      sweep(curved, [[W - 0.3, 0.12], [W - 0.75, 0.12]], false, COL.violet, 0.95),
      // over the first straight the crystal roof carries the same lit road as the rest of the route
      sweep(straight, [[W - c, RT + 0.04], [-W + c, RT + 0.04]], false, '#2F6FC0', 0.95),
      sweep(straight, [[0.45, RT + 0.1], [-0.45, RT + 0.1]], false, COL.cyan, 1),
      sweep(straight, [[-W + c + 0.8, RT + 0.08], [-W + c + 0.35, RT + 0.08]], false, COL.violet, 0.95),
      sweep(straight, [[W - c - 0.35, RT + 0.08], [W - c - 0.8, RT + 0.08]], false, COL.violet, 0.95),
    ])
    lines.computeVertexNormals()
    const lineMesh = new THREE.Mesh(lines, lightMat)
    // silver ribs every 14 m (one frame, instanced)
    const ribGeo = ring(0.8, 1.12, 0.42, 0.06)
    const ribAt = S.filter((_, i) => i % 8 === 2)
    const ribs = new THREE.InstancedMesh(ribGeo, silver, ribAt.length)
    ribAt.forEach((q, i) => ribs.setMatrixAt(i, frameAt(q)))
    this.disposables.push(ribGeo)
    g.add(deck, lineMesh, ribs, tube)

    // ---- the plaza's floating foundation: a chamfered slab in three stepped tiers, its top in large plates, a lit
    // edge round it
    const plates = plateTexture()
    plates.repeat.set(9, 22)
    // glossy sapphire plates: they catch the studio light, with light inlaid in them (below), never a flat painted top
    const slabTop = metal('#FFFFFF', 0.28, 0.6)
    slabTop.emissive.set('#0E2C58'); slabTop.emissiveIntensity = 0.55
    slabTop.map = plates
    this.disposables.push(plates, slabTop)
    const tier = (x0: number, x1: number, z0: number, z1: number, ch: number, y: number, d: number) => {
      const sh = new THREE.Shape([new THREE.Vector2(x0 + ch, z0), new THREE.Vector2(x1 - ch, z0), new THREE.Vector2(x1, z0 + ch), new THREE.Vector2(x1, z1 - ch), new THREE.Vector2(x1 - ch, z1), new THREE.Vector2(x0 + ch, z1), new THREE.Vector2(x0, z1 - ch), new THREE.Vector2(x0, z0 + ch)])
      const geo = new THREE.ExtrudeGeometry(sh, { depth: d, bevelEnabled: true, bevelThickness: 0.4, bevelSize: 0.4, bevelSegments: 1, curveSegments: 1 })
      // the bevel's top at y (the first tier's top lies under the real tunnel's floor, never level with it)
      geo.rotateX(Math.PI / 2).translate(0, y - 0.4, 0)
      return geo
    }
    const PX = 38, PZ0 = -72, PZ1 = 118
    const topGeo = tier(-PX, PX, PZ0, PZ1, 16, FLOOR_Y, 4)
    // plate uvs from world x, z (the extrusion's own are per face)
    const tp = topGeo.getAttribute('position'), tuv = topGeo.getAttribute('uv')
    for (let i = 0; i < tp.count; i++) tuv.setXY(i, (tp.getX(i) + PX) / (2 * PX), (tp.getZ(i) - PZ0) / (PZ1 - PZ0))
    const found = new THREE.Mesh(topGeo, slabTop)
    const under = new THREE.Mesh(merge([
      paint(tier(-PX + 8, PX - 8, PZ0 + 8, PZ1 - 8, 12, FLOOR_Y - 4.4, 7), '#0E203A'),
      paint(tier(-PX + 18, PX - 18, PZ0 + 20, PZ1 - 20, 8, FLOOR_Y - 11.8, 10), '#0B1A30'),
      paint(new THREE.ConeGeometry(14, 40, 6).rotateX(Math.PI).translate(0, FLOOR_Y - 42, (PZ0 + PZ1) / 2), '#0A1628'),
    ]), graphite)
    this.disposables.push(topGeo)
    // the slab's lit edge
    const edge: THREE.BufferGeometry[] = []
    const rim: [number, number][] = [[-PX + 16, PZ0], [PX - 16, PZ0], [PX, PZ0 + 16], [PX, PZ1 - 16], [PX - 16, PZ1], [-PX + 16, PZ1], [-PX, PZ1 - 16], [-PX, PZ0 + 16]]
    for (let i = 0; i < rim.length; i++) {
      const [ax, az] = rim[i], [bx, bz] = rim[(i + 1) % rim.length]
      const L = Math.hypot(bx - ax, bz - az)
      const e = box(L, 0.22, 0.22, 0, 0, 0, COL.cyan, 0, 0.8)
      e.rotateY(-Math.atan2(bz - az, bx - ax)).translate((ax + bx) / 2, FLOOR_Y + 0.05, (az + bz) / 2)
      edge.push(e)
    }
    // light inlaid in the plates: a border a little inside the rim (violet) and a soft pool of light round the corridor
    const IN = 5
    const inset: [number, number][] = [[-PX + 16, PZ0 + IN], [PX - 16, PZ0 + IN], [PX - IN, PZ0 + 16], [PX - IN, PZ1 - 16], [PX - 16, PZ1 - IN], [-PX + 16, PZ1 - IN], [-PX + IN, PZ1 - 16], [-PX + IN, PZ0 + 16]]
    for (let i = 0; i < inset.length; i++) {
      const [ax, az] = inset[i], [bx, bz] = inset[(i + 1) % inset.length]
      const e = box(Math.hypot(bx - ax, bz - az), 0.04, 0.32, 0, 0, 0, COL.violet, 0, 0.7)
      e.rotateY(-Math.atan2(bz - az, bx - ax)).translate((ax + bx) / 2, FLOOR_Y + 0.03, (az + bz) / 2)
      edge.push(e)
    }
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(64, 96).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, opacity: 0.42, depthWrite: false, blending: THREE.AdditiveBlending, fog: true }))
    pool.position.set(0, FLOOR_Y + 0.06, -30)
    this.disposables.push(pool.geometry, pool.material as THREE.Material)
    g.add(found, under, new THREE.Mesh(merge(edge), lightMat), pool)

    // ---- pylons: a tapered column and a crosshead under the deck every ~24 m, down into the glow (or to the slab)
    const onSlab = (x: number, z: number) => Math.abs(x) < PX - 2 && z > PZ0 + 2 && z < PZ1 - 2
    // the pylons are solid crystal: on the slab, columns down to it; over the chamber, a short crystal keel point
    // under the road
    const colGeo = paint(new THREE.CylinderGeometry(1.15, 0.05, 1, 6).translate(0, -0.5, 0), '#B4E4FF')
    const pylonGlass = solidCrystal('#FFFFFF', 0.7, true)
    this.disposables.push(pylonGlass)
    const headGeo = merge([box(W * 2 + 1.2, 0.7, 1.6, 0, -0.35, 0, '#22446C'), box(W * 2 + 1.3, 0.12, 0.12, 0, -0.05, 0.82, COL.cyan, 0, 0.7)])
    const colM: THREE.Matrix4[] = [], headM: THREE.Matrix4[] = []
    const addPylon = (q: RouteSample) => {
      const top = q.p.y - 1.1
      let bottom = onSlab(q.p.x, q.p.z) ? FLOOR_Y : Math.max(DEEP, top - 9 - (q.s % 5))
      // a point never reaches a corridor that passes below it (the spiral's lower levels)
      for (const o of S) if (o.p.y < q.p.y - 2 && Math.hypot(o.p.x - q.p.x, o.p.z - q.p.z) < W + PT + 2.5) bottom = Math.max(bottom, o.p.y + PH + 1)
      if (top - bottom < 3) return
      colM.push(new THREE.Matrix4().compose(new THREE.Vector3(q.p.x, top, q.p.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(q.t.x, q.t.z)), new THREE.Vector3(1, top - bottom, 1)))
      headM.push(frameAt({ ...q, p: q.p.clone().addScaledVector(q.n, -1.1) }))
    }
    for (let i = 6; i < curved.length; i += 18) addPylon(curved[i])
    const cols = new THREE.InstancedMesh(colGeo, pylonGlass, colM.length)
    colM.forEach((m, i) => cols.setMatrixAt(i, m))
    const heads = new THREE.InstancedMesh(headGeo, deckMat, headM.length)
    headM.forEach((m, i) => heads.setMatrixAt(i, m))
    this.disposables.push(colGeo, headGeo)
    g.add(cols, heads)

    // ---- the eight gates: a crystal portal round the corridor each, its own outline and its run's light, on a pylon
    const at = (d: number) => S.reduce((best, q) => (Math.abs(q.s - d) < Math.abs(best.s - d) ? q : best), S[0])
    const portalGlass: THREE.Material[] = []
    for (let k = 0; k < 8; k++) {
      const q = at(70 + ((total - 120) * (k + 0.4)) / 8)
      this.gatesAt.push(q.p.clone().setY(q.p.y + SHELL_Y))
      const z = ZONES[Math.min(ZONES.length - 1, k + 1)]
      const outline = portalOutline(k)
      const sh = new THREE.Shape(outline.map(v => new THREE.Vector2(v.x, v.y + H / 2)))
      const hole = new THREE.Path()
      hole.absarc(0, H / 2, 6.7, 0, Math.PI * 2, true)
      sh.holes.push(hole)
      const geo = new THREE.ExtrudeGeometry(sh, { depth: 1.2, bevelEnabled: true, bevelThickness: 0.35, bevelSize: 0.35, bevelSegments: 2, curveSegments: 32 }).translate(0, 0, -0.6)
      const mat = solidCrystal(z.bay, 0.75)
      portalGlass.push(mat)
      const portal = new THREE.Mesh(geo, mat)
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 30), new THREE.LineBasicMaterial({ color: '#F1FAFF', fog: true, transparent: true, opacity: 0.7 }))
      const trim = new THREE.Mesh(new THREE.TorusGeometry(6.75, 0.24, 6, 48).translate(0, H / 2, 0), silver)
      // the gate's beacon: a crystal in its run's light floating over the portal (each gate's mark from above)
      const top = Math.max(...outline.map(v => v.y)) + H / 2
      const beaconMat = solidCrystal(z.bay, 0.85)
      const beacon = new THREE.Mesh(new THREE.OctahedronGeometry(2.2, 0).scale(1, 1.7, 1), beaconMat)
      beacon.position.set(0, top + 6.5, 0)
      this.beacons.push(beacon)
      const pg = new THREE.Group()
      pg.add(portal, edges, trim, beacon)
      pg.scale.setScalar(1.3)
      pg.applyMatrix4(frameAt(q))
      g.add(pg)
      this.disposables.push(beaconMat, beacon.geometry)
      this.disposables.push(geo, edges.geometry, edges.material as THREE.Material, trim.geometry)
      addPylon(q)
    }
    // the gates' pylons were added after the instanced ones were sized: give them their own
    const extra = colM.length - cols.count
    if (extra > 0) {
      const c2 = new THREE.InstancedMesh(colGeo, pylonGlass, extra), h2 = new THREE.InstancedMesh(headGeo, deckMat, extra)
      for (let i = 0; i < extra; i++) { c2.setMatrixAt(i, colM[cols.count + i]); h2.setMatrixAt(i, headM[cols.count + i]) }
      g.add(c2, h2)
    }
    this.disposables.push(...portalGlass)

    // ---- the reactor tower the spiral coils round: a tall solid crystal column, open round the reactor (its glowing
    // core held in three turning silver rings), then a crystal crown and point above the top level
    const towerMat = solidCrystal('#8E6BFF', 0.75)
    // it stands on a floating island of its own (a lit slab, a faceted point below), like the city round it
    const tower = new THREE.Mesh(merge([
      new THREE.CylinderGeometry(4.4, 5.4, 36, 6).translate(0, -6, 0),
      new THREE.CylinderGeometry(9, 9.6, 2.4, 6).translate(0, -25.2, 0),
      new THREE.CylinderGeometry(9.6, 0, 22, 6).translate(0, -37.4, 0),
      new THREE.CylinderGeometry(2.4, 4.4, 2.4, 6).translate(0, 13.2, 0),
      new THREE.CylinderGeometry(4.4, 2.4, 2.4, 6).translate(0, 22.8, 0),
      new THREE.CylinderGeometry(5.2, 4.4, 4, 6).translate(0, 26, 0),
      new THREE.ConeGeometry(5.2, 14, 6).translate(0, 35, 0),
    ]), towerMat)
    tower.position.set(SPIRAL.x, 0, SPIRAL.z)
    const coreMat = new THREE.MeshBasicMaterial({ color: '#E8FCFF', fog: true })
    const core = new THREE.Mesh(new THREE.IcosahedronGeometry(3.2, 0), coreMat)
    core.position.set(SPIRAL.x, 18, SPIRAL.z)
    g.add(core, tower)
    for (let i = 0; i < 3; i++) {
      const r = new THREE.Mesh(new THREE.TorusGeometry(6.6 + i * 1.4, 0.28, 6, 64), silver)
      r.position.copy(core.position)
      r.rotation.set(i * 1.05, i * 0.6, 0)
      this.reactorRings.push(r)
      g.add(r)
      this.disposables.push(r.geometry)
    }
    this.disposables.push(towerMat, coreMat, core.geometry)

    // ---- the exit: a crystal dome on its own round foundation, a beam of light straight up over it
    const end = S[S.length - 1]
    const ex = end.p.clone().addScaledVector(end.t, 21)
    const domeMat = solidCrystal('#5FB8FF', 0.6)
    const dome = new THREE.Mesh(new THREE.SphereGeometry(17, 10, 3, 0, Math.PI * 2, 0, Math.PI / 2), domeMat)
    dome.position.set(ex.x, end.p.y - 1.1, ex.z)
    const baseGlass = solidCrystal('#4F8FE8', 0.75)
    this.disposables.push(baseGlass)
    const base = new THREE.Mesh(merge([
      new THREE.CylinderGeometry(24, 22, 3, 16).translate(0, -1.5, 0),
      new THREE.CylinderGeometry(19, 6, 30, 16).translate(0, -18, 0),
    ]), baseGlass)
    base.position.copy(dome.position)
    const baseRim = new THREE.Mesh(merge([paint(new THREE.TorusGeometry(24, 0.3, 6, 64).rotateX(Math.PI / 2), COL.cyan), paint(new THREE.TorusGeometry(19.5, 0.18, 6, 64).rotateX(Math.PI / 2).translate(0, 0.05, 0), COL.violet)]), lightMat)
    baseRim.position.copy(dome.position)
    g.add(baseRim)
    this.disposables.push(baseRim.geometry)
    const beamTex = (() => {
      const cv = document.createElement('canvas'); cv.width = 4; cv.height = 128
      const gg = cv.getContext('2d')!, gr = gg.createLinearGradient(0, 0, 0, 128)
      gr.addColorStop(0, 'rgba(160,240,255,0)'); gr.addColorStop(0.55, 'rgba(160,240,255,0.16)'); gr.addColorStop(1, 'rgba(230,252,255,0.55)')
      gg.fillStyle = gr; gg.fillRect(0, 0, 4, 128)
      const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t
    })()
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 4.2, 110, 16, 1, true).translate(0, 55, 0), new THREE.MeshBasicMaterial({ map: beamTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false }))
    beam.position.copy(dome.position)
    beam.renderOrder = 6
    g.add(base, dome, beam)
    this.disposables.push(domeMat, dome.geometry, base.geometry, beamTex, beam.geometry, beam.material as THREE.Material)

    // ---- the city round the structure: floating districts (never through it, never between it and the lens), built
    // by the city's own hand (js/src/world/city.ts): a skyline in one hue on each faceted rock, and traffic circling it
    const clear = (x: number, z: number, r: number) => S.every(q => Math.hypot(q.p.x - x, q.p.z - z) > r + W + 6) && !onSlab(x, z) && Math.hypot(x - SPIRAL.x, z - SPIRAL.z) > r + 34 && Math.hypot(x - ex.x, z - ex.z) > r + 36
    const city = new CityBuilder(rnd)
    const isles: Isle[] = []
    // the title's lens stands high over the plaza looking out along (-0.17, -0.98): a district is kept out of the lower
    // third of its frame (where the play key sits) and off the plaza's side of the structure
    const lensAlong = (x: number, z: number) => (x + 20) * -0.17 + (z - 12) * -0.98
    const lensSide = (x: number, z: number) => Math.abs((x + 20) * -0.98 - (z - 12) * -0.17)
    for (let tries = 0; tries < 1400 && isles.length < 13; tries++) {
      const a = rnd() * Math.PI * 2, d = 80 + rnd() * 130
      const cx = -60 + Math.cos(a) * d, cz = -100 + Math.sin(a) * d * 0.75
      const R = 9 + rnd() * 5
      const along = lensAlong(cx, cz)
      if (cz > -6 || along < 100 || (along < 150 && lensSide(cx, cz) < 55) || !clear(cx, cz, R) || isles.some(o => Math.hypot(o.x - cx, o.z - cz) < o.R + R + 16)) continue
      const top = -16 + rnd() * 16, spin = rnd() * Math.PI, H0 = 30 + rnd() * 20
      isles.push({ x: cx, z: cz, R, top, H0 })
      city.district(isles[isles.length - 1], spin, HUES[isles.length % 3], isles.length)
    }
    const built = city.build(lightMat)
    g.add(...built.meshes)
    this.disposables.push(...built.disposables)

    // ---- light pulses running along the deck inside the glass, and along the plaza's approach lines
    const pulseGeo = new THREE.BoxGeometry(0.45, 0.08, 2.8)
    const pulseMat = new THREE.MeshBasicMaterial({ color: '#E8FBFF', fog: true })
    this.disposables.push(pulseGeo, pulseMat)
    const addPulses = (path: RouteSample[], n: number, speed: number, lift: number, geo: THREE.BufferGeometry = pulseGeo) => {
      const m = new THREE.InstancedMesh(geo, pulseMat, n)
      m.frustumCulled = false
      g.add(m)
      this.pulses.push({ m, S: path, total: path[path.length - 1].s - path[0].s, n, speed, lift })
    }
    addPulses(S, 22, 14, 0.05)
    const straightLine = (x: number): RouteSample[] => [110, -66].map((z, i) => ({ p: new THREE.Vector3(x, FLOOR_Y + 0.1, z), t: new THREE.Vector3(0, 0, -1), r: new THREE.Vector3(1, 0, 0), n: new THREE.Vector3(0, 1, 0), s: i * 176 }))
    for (const sd of [-1, 1]) addPulses(straightLine(sd * 9), 4, 6, 0)
    // the city's traffic: lights circling each district at two heights, the two streams going opposite ways
    const trafficGeo = new THREE.BoxGeometry(0.5, 0.35, 2.6)
    const laneMat = new THREE.LineBasicMaterial({ color: '#9FEFFF', transparent: true, opacity: 0.4, fog: true })
    this.disposables.push(trafficGeo, laneMat)
    const loop = (o: { x: number; z: number; R: number }, y: number, rad: number, dir: number): RouteSample[] => {
      const N = 48, out: RouteSample[] = []
      for (let i = 0; i <= N; i++) {
        const a = dir * (i / N) * Math.PI * 2
        const t = new THREE.Vector3(-Math.sin(a) * dir, 0, Math.cos(a) * dir)
        out.push({ p: new THREE.Vector3(o.x + Math.cos(a) * rad, y, o.z + Math.sin(a) * rad), t, r: new THREE.Vector3().crossVectors(t, new THREE.Vector3(0, 1, 0)), n: new THREE.Vector3(0, 1, 0), s: (i / N) * Math.PI * 2 * rad })
      }
      return out
    }
    isles.forEach((o, i) => {
      // each stream flies a faint lit lane (so the lights read as traffic on its way, never as loose sparks)
      for (const [y, rad, dir, n, v] of [[o.top + o.H0 * 0.38, o.R + 4.5, 1, 8, 9 + (i % 3)], [o.top + o.H0 * 0.62, o.R + 2.5, -1, 6, 7 + (i % 2)]]) {
        const path = loop(o, y, rad, dir)
        addPulses(path, n, v, 0, trafficGeo)
        const lane = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(path.slice(0, -1).map(q => q.p)), laneMat)
        g.add(lane)
        this.disposables.push(lane.geometry)
      }
    })

    // ---- the approach plaza: crystal clusters either side (a tall hexagonal crystal with a cut point and two lower ones
    // leaning out from the same root, on a stepped base), the lit approach lines
    const plaza: THREE.BufferGeometry[] = [], plazaLight: THREE.BufferGeometry[] = [], mono: THREE.BufferGeometry[] = [], gold: THREE.BufferGeometry[] = []
    /** a hexagonal crystal from (x, y, z): h tall, radius r, its point `pt` of its height, leaning `lean` toward bearing a */
    const shard = (x: number, y: number, z: number, h: number, r: number, lean: number, a: number, hue: string, pt = 0.24) => {
      const g = merge([new THREE.CylinderGeometry(r * 0.92, r, h * (1 - pt), 6).translate(0, (h * (1 - pt)) / 2, 0), new THREE.ConeGeometry(r * 0.92, h * pt, 6).translate(0, h * (1 - pt) + (h * pt) / 2, 0)])
      mono.push(paint(g.rotateZ(-lean).rotateY(-a).translate(x, y, z), hue))
    }
    for (const [z, h] of [[22, 34], [44, 42], [66, 30], [88, 38]]) for (const sd of [-1, 1]) {
      const x = sd * (17 + (z % 3)), hue = sd > 0 ? '#5FB4FF' : '#9A84FF', out = sd > 0 ? 0 : Math.PI
      shard(x, FLOOR_Y + 0.6, z, h, 2.6, 0, 0, hue)
      shard(x + sd * 1.6, FLOOR_Y + 0.6, z + 1.2, h * 0.58, 1.7, 0.2, out - sd * 0.5, hue)
      shard(x + sd * 0.8, FLOOR_Y + 0.6, z - 1.8, h * 0.42, 1.4, 0.24, out + sd * 0.9, hue)
      plaza.push(paint(new THREE.CylinderGeometry(4.6, 5.2, 0.9, 8).translate(x, FLOOR_Y + 0.45, z), '#132A46'), paint(new THREE.CylinderGeometry(3.9, 4.3, 0.5, 8).translate(x, FLOOR_Y + 1.1, z), '#18365A'))
      gold.push(new THREE.CylinderGeometry(4.66, 4.66, 0.18, 8).translate(x, FLOOR_Y + 0.86, z))
    }
    for (const sd of [-1, 1]) plazaLight.push(box(0.5, 0.06, 176, sd * 9, FLOOR_Y + 0.03, 22, COL.cyan, 0, 0.55))
    plazaLight.push(box(60, 0.06, 0.5, 0, FLOOR_Y + 0.03, 5, COL.violet, 0, 0.6))
    // ---- the processional way: three pointed crystal arches over the approach, growing toward the gate (the drone
    // flies through them): deep crystal ribs on stepped bases, a gold band round the outer edge, light along the inner
    // one and a crystal keystone rising from each crown
    const Y0 = FLOOR_Y - 0.3
    for (const [z, w, h, hue] of [[12, 14, 26, '#7FB8FF'], [32, 16, 30, '#9A8CFF'], [54, 18, 34, '#6FD0FF']] as [number, number, number, string][]) {
      const ys = h - 1.5 * w, r = 1.625 * w, t = 2.6, D = 3.2
      mono.push(paint(archRing(w, ys, r, t, Y0, D - 0.9, 0.45).translate(0, 0, z), hue))
      gold.push(archRing(w + t - 0.7, ys, r + t - 0.7, 0.55, Y0, 0.3, 0).translate(0, 0, z + D / 2 + 0.05))
      plazaLight.push(...archLine(w + 0.25, ys, r + 0.25, z + D / 2 + 0.02, COL.cyan, 0.2))
      for (const sd of [-1, 1]) {
        const x = sd * (w + t / 2)
        plaza.push(box(t + 2.2, 2.4, D + 1.6, x, FLOOR_Y + 1.2, z, '#132E55'), box(t + 1.4, 0.8, D + 0.8, x, FLOOR_Y + 2.8, z, '#18365A'))
        gold.push(box(t + 2.3, 0.2, D + 1.7, x, FLOOR_Y + 2.4, z, '#FFFFFF'))
      }
      shard(0, h + t * 0.4, z, 7 + w * 0.2, 1.1, 0, 0, '#BDF0FF', 0.5)
    }
    // ---- the entrance: a citadel gate of crystal and gold round the tunnel's mouth, over forty metres high. A deep
    // pointed crystal frame, two crystal archivolts receding inside it to the gate wall of deep sapphire (the mouth cut
    // through it, a lit pointed hood over it, light fanning out from it), a gatehouse behind under a crystal roof; a
    // crown of crystal spires fans out along the frame's crown, the tallest rising from its apex; either side a wall
    // steps down past three crystal towers on stepped bases, banded in gold, each with a lamp on its point
    const FZ = -3.45
    const wallSh = new THREE.Shape([new THREE.Vector2(12, Y0), ...archCurve(12, 16, 23, 12), new THREE.Vector2(-12, Y0)])
    wallSh.holes.push(new THREE.Path(profile(0.02, 0.45).reverse()))
    plaza.push(paint(new THREE.ExtrudeGeometry(wallSh, { depth: 3, bevelEnabled: false, curveSegments: 1 }).translate(0, 0, FZ - 3), '#10284A'))
    plazaLight.push(...ringLines(0.35, FZ + 0.03))
    // the frame: its face 1.85 m proud of the gate wall, a gold band along its outer edge, light along its inner edge;
    // the archivolts step in and back from it (all on the frame's centres, so every curve runs parallel)
    const GZ = -4.1, frontZ = GZ + 2.5
    mono.push(paint(archRing(11, 16, 22, 4, Y0, 3.6, 0.7, 12).translate(0, 0, GZ), '#86C8FF'))
    gold.push(archRing(14.1, 16, 25.1, 0.75, Y0, 0.3, 0, 12).translate(0, 0, frontZ + 0.15))
    plazaLight.push(...archLine(11.3, 16, 22.3, frontZ + 0.05, COL.cyan, 0.26, 12))
    mono.push(paint(archRing(9.4, 16, 20.4, 1.6, Y0, 2.4, 0.3, 12).translate(0, 0, -3.9), '#6FA8FF'))
    mono.push(paint(archRing(7.9, 16, 18.9, 1.5, Y0, 1.8, 0.3, 12).translate(0, 0, -4.2), '#9A8CFF'))
    plazaLight.push(...archLine(8.05, 16, 19.05, -3.28, '#DDF6FF', 0.16, 12))
    // the gatehouse behind the frame, under a pitched crystal roof
    const houseSh = new THREE.Shape([new THREE.Vector2(-15.2, Y0), new THREE.Vector2(15.2, Y0), new THREE.Vector2(15.2, 24), new THREE.Vector2(-15.2, 24)])
    houseSh.holes.push(new THREE.Path(profile(0.02, 0.45).reverse()))
    plaza.push(paint(new THREE.ExtrudeGeometry(houseSh, { depth: 12, bevelEnabled: false, curveSegments: 1 }).translate(0, 0, -18.6), '#132E55'))
    const roof = new THREE.Shape([new THREE.Vector2(-15.6, 23.6), new THREE.Vector2(15.6, 23.6), new THREE.Vector2(0, 35)])
    mono.push(paint(new THREE.ExtrudeGeometry(roof, { depth: 11.6, bevelEnabled: true, bevelThickness: 0.3, bevelSize: 0.3, bevelSegments: 1 }).translate(0, 0, -18.6), '#7FC4FF'))
    gold.push(box(31.2, 0.5, 12.6, 0, 23.4, -12.6, '#FFFFFF'))
    // the hood over the mouth, and the light fanning from the mouth's head to the inner archivolt (cyan and ice white)
    const HOOD: [number, number, number] = [7.2, 7.0, 12.0]
    plazaLight.push(...archLine(...HOOD, FZ + 0.04, COL.cyan, 0.22))
    const inArch = (x: number, y: number, w: number, ys: number, r: number) => (y <= ys ? Math.abs(x) < w : Math.hypot(Math.abs(x) - (w - r), y - ys) < r)
    for (let i = 0; i < 9; i++) {
      const a = ((18 + i * 18) * Math.PI) / 180, dx = Math.cos(a), dy = Math.sin(a), oy = TUNNEL_H + 0.02
      let t0 = 0
      while (inArch(dx * t0, oy + dy * t0, ...HOOD)) t0 += 0.05
      let t1 = t0
      while (inArch(dx * t1, oy + dy * t1, 7.6, 16, 18.6)) t1 += 0.05
      t0 += 0.6; t1 -= 0.2
      if (t1 - t0 < 1) continue
      const tm = (t0 + t1) / 2
      plazaLight.push(box(t1 - t0, 0.2, 0.1, dx * tm, oy + dy * tm, FZ + 0.04, i % 2 ? '#DDF6FF' : COL.cyan, a, i % 2 ? 0.9 : 0.85))
    }
    // the crown: the tallest spire from the apex, three more fanning out each side along the frame's crown
    const spire = (x: number, y: number, z: number, ang: number, L: number, r: number, hue: string) => {
      const q = (g: THREE.BufferGeometry) => g.rotateZ(ang).translate(x, y, z)
      gold.push(q(new THREE.CylinderGeometry(r * 1.3, r * 1.55, 1.4, 6).translate(0, 0.7, 0)))
      mono.push(paint(q(merge([new THREE.CylinderGeometry(r, r * 1.2, L * 0.38, 6).translate(0, 1.4 + L * 0.19, 0), new THREE.ConeGeometry(r, L * 0.62, 6).translate(0, 1.4 + L * 0.38 + L * 0.31, 0)])), hue))
      plazaLight.push(q(paint(new THREE.OctahedronGeometry(0.7, 0).scale(1, 1.6, 1).translate(0, 1.4 + L + 1.4, 0), '#F4FCFF')))
    }
    spire(0, 38.4, GZ, 0, 40, 2.7, '#BDF0FF')
    for (const sd of [-1, 1]) for (const [deg, L] of [[10, 11], [28, 15], [46, 20]]) {
      const th = (deg * Math.PI) / 180, R0 = 25.4
      const px = -11 + R0 * Math.cos(th), py = 16 + R0 * Math.sin(th)
      const dx = 0.45 * Math.cos(th), dy = 0.45 * Math.sin(th) + 0.55
      spire(sd * px, py, GZ, Math.atan2(-sd * dx, dy), L, 1.15, '#A9E4FF')
    }
    // the walls either side, stepping down outward from tower to tower: sapphire, a crystal coping, a gold band and a
    // lit line under it
    for (const sd of [-1, 1]) for (const [x0, x1, top] of [[15.2, 21.4, 21], [21.4, 28.6, 16], [28.6, 34.4, 11]]) {
      const w = x1 - x0, xc = sd * (x0 + x1) / 2, zc = -5.4, d = 4.6
      plaza.push(box(w, top - Y0, d, xc, (top + Y0) / 2, zc, '#132E55'))
      mono.push(box(w + 0.2, 0.9, d + 0.6, xc, top + 0.45, zc, '#7FC4FF'))
      gold.push(box(w + 0.1, 0.45, d + 0.4, xc, top - 0.6, zc, '#FFFFFF'))
      plazaLight.push(box(w, 0.16, 0.12, xc, top - 1.6, zc + d / 2 + 0.04, COL.cyan, 0, 0.85))
    }
    // the towers: tapered crystal shafts on stepped bases, gold rings, a gold collar under a crystal point, a lit seam
    // up the front edge
    for (const sd of [-1, 1]) for (const [x, z, r0, r1, h, cone, rings, hue, seam] of [
      [21.4, -5.2, 3.8, 2.9, 50, 15, [21.5, 36], '#5E9BFF', COL.cyan], [28.6, -5.3, 2.9, 2.2, 38, 11, [16.5, 28], '#8F7DFF', COL.violet],
      [34.4, -5.4, 2.2, 1.6, 26, 8, [11.5], '#5FD3FF', COL.cyan]] as [number, number, number, number, number, number, number[], string, string][]) {
      const X = sd * x
      plaza.push(paint(new THREE.CylinderGeometry(r0 + 1.3, r0 + 1.8, 2.6, 6).translate(X, FLOOR_Y + 1.3, z), '#132E55'))
      gold.push(new THREE.CylinderGeometry(r0 + 1.36, r0 + 1.36, 0.3, 6).translate(X, FLOOR_Y + 2.5, z))
      mono.push(paint(merge([new THREE.CylinderGeometry(r1, r0, h, 6).translate(X, Y0 + h / 2, z), new THREE.ConeGeometry(r1, cone, 6).translate(X, Y0 + h + 0.7 + cone / 2, z)]), hue))
      for (const y of rings) { const rr = r0 + (r1 - r0) * ((y - Y0) / h) + 0.25; gold.push(new THREE.CylinderGeometry(rr, rr, 1.1, 6).translate(X, y, z)) }
      gold.push(new THREE.CylinderGeometry(r1 + 0.3, r1 + 0.3, 1.4, 6).translate(X, Y0 + h + 0.2, z))
      plazaLight.push(paint(new THREE.OctahedronGeometry(0.8, 0).scale(1, 1.6, 1).translate(X, Y0 + h + 0.9 + cone + 1.6, z), '#F4FCFF'))
      const L = Math.hypot(h - 4, r0 - r1)
      plazaLight.push(paint(new THREE.BoxGeometry(0.2, L, 0.2).toNonIndexed().rotateX(-Math.atan2(r0 - r1, h)).translate(X, Y0 + 3 + (h - 4) / 2, z + (r0 + r1) / 2 + 0.06), seam))
    }
    // the drone's cradle beside the plaza axis (it waits here before the flight)
    plaza.push(box(3, 0.6, 3, 0, FLOOR_Y + 0.3, 24, '#18365A'))
    plazaLight.push(box(2.4, 0.08, 2.4, 0, FLOOR_Y + 0.64, 24, COL.cyan, 0, 0.7))
    const frameMat = mats.std({ vertexColors: true, roughness: 0.5, metalness: 0.45 })
    this.disposables.push(frameMat)
    this.near.add(new THREE.Mesh(merge(plaza), frameMat), new THREE.Mesh(merge(plazaLight), lightMat))
    const monoMat = realCrystal(undefined, true)
    // the gate's gold: polished, warm, lit a little from within so it stays gold (never copper) in the blue light
    const goldMat = metal('#FFD27A', 0.28, 0.9)
    goldMat.emissive.set('#B07A1E'); goldMat.emissiveIntensity = 0.5; goldMat.envMapIntensity = 1.2
    this.disposables.push(monoMat, goldMat)
    this.near.add(new THREE.Mesh(merge(mono), monoMat), new THREE.Mesh(merge(gold.map(g => paint(g, '#FFFFFF'))), goldMat))
    // ---- the whole site stands with the real tunnel's floor (route.ts: the drone floats on the section's centre
    // line), so the first straight still wraps the shell and the mouth frames it; the crystal world round it and the
    // title prism (placed by the game) stay where they are
    const site = new THREE.Group()
    site.position.y = SHELL_Y
    for (const o of [...g.children]) if (o !== this.world.group) site.add(o)
    g.add(site)

    // ---- the title prism: a large solid crystal suspended beside the facility, cut in bevelled facets. Each facet
    // reads its own part of the Figma AI crystal sphere (js/src/world/crystal.ts): neon pink, deep magenta to pink-white,
    // with a light sweep across each facet (prismCrystal), so the hero stands out from the blue world; its
    // edges are cut in pale pink light
    const outline: number[] = []
    for (let i = 0; i < 3; i++) { const a = Math.PI / 2 + (i * 2 * Math.PI) / 3; outline.push(Math.cos(a) * 7.5, Math.sin(a) * 7.5) }
    const pg = prismGeometry(outline, 9, 1.15)
    const prismMat = prismCrystal()
    const body = new THREE.Mesh(pg, prismMat)
    const edgeGeo = new THREE.EdgesGeometry(pg, 12)
    const edges = new THREE.LineSegments(edgeGeo, new THREE.LineBasicMaterial({ color: '#FFD9F3', transparent: true, opacity: 1, fog: false }))
    this.prismSpin.add(body, edges)
    this.prismEdges = edges.material as THREE.LineBasicMaterial
    // a soft neon glow round it: a camera-facing halo of pink light (a radial gradient drawn here), hung behind the
    // whole crystal (the group faces the lens, +z towards it) so it rims the silhouette and never veils a facet;
    // it breathes slowly with the edges (held at rest with reduced motion)
    const haloTex = haloTexture()
    this.prismHalo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex, color: HALO_PINK, transparent: true, opacity: 0.8, depthWrite: false, fog: false }))
    this.prismHalo.scale.setScalar(HALO_SIZE)
    this.prismHalo.position.z = -10
    this.prismHalo.renderOrder = -1
    this.prism.add(this.prismHalo)
    this.disposables.push(pg, prismMat, edgeGeo, edges.material as THREE.Material, haloTex, this.prismHalo.material)
    this.prismSpin.rotation.set(-0.3 + Math.random() * 0.6, 0.5 + Math.random() * 2, Math.random() * Math.PI * 2)
    this.prism.add(this.prismSpin)
    this.prism.position.set(-62, 182, -96)
    g.add(this.prism)
  }

  /** slow motion while the facility is on screen: light pulses along the route, the reactor's rings, the prism's
   *  turn (a full circle every 10 s about its own long axis; held still with reduced motion) */
  update(dt: number, reduced = false): void {
    this.time += dt
    this.world.update(dt, reduced)
    const M = new THREE.Matrix4(), p = new THREE.Vector3()
    for (const P of this.pulses) {
      const s0 = P.S[0].s
      let j = 1
      const ds = Array.from({ length: P.n }, (_, i) => (this.time * P.speed + (i * P.total) / P.n) % P.total).sort((a, b) => a - b)
      ds.forEach((d, i) => {
        while (j < P.S.length - 1 && P.S[j].s - s0 < d) j++
        const a = P.S[j - 1], b = P.S[j], k = (d - (a.s - s0)) / Math.max(1e-6, b.s - a.s)
        p.copy(a.p).lerp(b.p, k).addScaledVector(a.n, P.lift)
        frameAt({ ...a, p }, M)
        P.m.setMatrixAt(i, M)
      })
      P.m.instanceMatrix.needsUpdate = true
    }
    // the prism's glow: one slow breath every 2.8 s
    const breath = reduced ? 0.5 : 0.5 - 0.5 * Math.cos((this.time * Math.PI * 2) / 2.8)
    if (this.prismHalo) { this.prismHalo.material.opacity = 0.68 + 0.24 * breath; this.prismHalo.scale.setScalar(HALO_SIZE - 2 + 4 * breath) }
    if (this.prismEdges) this.prismEdges.opacity = 0.7 + 0.3 * breath
    if (!reduced) {
      this.reactorRings.forEach((r, i) => { r.rotation.y += dt * (0.25 + i * 0.12); r.rotation.x += dt * 0.08 * (i - 1) })
      for (const b of this.beacons) b.rotation.y += dt * 0.6
    }
    // it tumbles through full turns in every direction, its axis drifting at random (still, turned three-quarters to
    // the lens, with reduced motion)
    if (reduced) this.prismSpin.rotation.set(-0.3, 0.5, 0)
    else {
      const t = this.time, f = this.tumblePhase
      this.tumbleAxis.set(
        Math.sin(t * 0.23 + f[0]) + 0.5 * Math.sin(t * 0.51 + f[1]),
        Math.sin(t * 0.19 + f[1]) + 0.5 * Math.sin(t * 0.43 + f[2]),
        Math.sin(t * 0.29 + f[2]) + 0.5 * Math.sin(t * 0.37 + f[0]),
      )
      if (this.tumbleAxis.lengthSq() < 1e-6) this.tumbleAxis.set(0, 1, 0)
      this.tumbleStep.setFromAxisAngle(this.tumbleAxis.normalize(), Math.min(dt, 0.1) * (Math.PI * 2) / 7)
      this.prismSpin.quaternion.premultiply(this.tumbleStep).normalize()
    }
  }
  dispose(): void { for (const d of this.disposables) d.dispose(); this.world.dispose() }
}

/** lit lines round the tunnel's mouth on the facade: both walls, both chamfers and the head (never the floor), each
 *  run overlapping the next by its width so the corners close */
function ringLines(e: number, z: number): THREE.BufferGeometry[] {
  const p = profile(e, 0.4)
  const out: THREE.BufferGeometry[] = []
  for (let i = 1; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length]
    const L = a.distanceTo(b) + 0.16, ang = Math.atan2(b.y - a.y, b.x - a.x)
    out.push(box(L, 0.16, 0.16, (a.x + b.x) / 2, (a.y + b.y) / 2, z, COL.cyan, ang))
  }
  return out
}

/** a pointed arch's curve: from its right springline (w, ys) up an arc of radius r (its centre r - w beyond the
 *  middle) to the apex and down its mirror to (-w, ys), in `seg` facets each side */
function archCurve(w: number, ys: number, r: number, seg = 9): THREE.Vector2[] {
  const c = w - r, ta = Math.acos(-c / r), out: THREE.Vector2[] = []
  for (let i = 0; i <= seg; i++) { const a = (ta * i) / seg; out.push(new THREE.Vector2(c + r * Math.cos(a), ys + r * Math.sin(a))) }
  for (let i = seg - 1; i >= 0; i--) { const a = (ta * i) / seg; out.push(new THREE.Vector2(-(c + r * Math.cos(a)), ys + r * Math.sin(a))) }
  return out
}
/** a pointed arch t thick standing from y0 (inner curve archCurve(w, ys, r), outer one t beyond it on the same
 *  centres), `depth` deep about z = 0, its edges bevelled */
function archRing(w: number, ys: number, r: number, t: number, y0: number, depth: number, bevel: number, seg = 9): THREE.BufferGeometry {
  const pts = [new THREE.Vector2(w + t, y0), ...archCurve(w + t, ys, r + t, seg), new THREE.Vector2(-w - t, y0), new THREE.Vector2(-w, y0), ...archCurve(w, ys, r, seg).reverse(), new THREE.Vector2(w, y0)]
  const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts), { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, curveSegments: 1 })
  return g.translate(0, 0, -depth / 2)
}
/** a lit line along a pointed arch on a face at z, from the floor up one leg, over the crown and down the other; each
 *  run overlaps the next by its width so the corners close */
function archLine(w: number, ys: number, r: number, z: number, color: string, width: number, seg = 9): THREE.BufferGeometry[] {
  const p = [new THREE.Vector2(w, FLOOR_Y + 0.1), ...archCurve(w, ys, r, seg), new THREE.Vector2(-w, FLOOR_Y + 0.1)]
  const out: THREE.BufferGeometry[] = []
  for (let i = 0; i < p.length - 1; i++) {
    const a = p[i], b = p[i + 1]
    out.push(box(a.distanceTo(b) + width, width, width * 0.6, (a.x + b.x) / 2, (a.y + b.y) / 2, z, color, Math.atan2(b.y - a.y, b.x - a.x)))
  }
  return out
}
