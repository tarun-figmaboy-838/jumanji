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
import { studio, solidCrystal, prismCrystal } from './crystal.ts'
import { CrystalWorld, GROUND_Y } from './crystalWorld.ts'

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
  private world: CrystalWorld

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

    // ---- the city round the structure: floating districts (never through it, never between it and the lens). Each
    // stands on a faceted rock coming to a point below, flat on top with a lit rim, and carries a skyline in one hue:
    // a tall central tower and needle, stepped, sky-deck and blade towers graded round it, every one with lit floor
    // bands, its edges cut in light and a beacon on its roof, sky bridges from the centre, and traffic circling it
    const clear = (x: number, z: number, r: number) => S.every(q => Math.hypot(q.p.x - x, q.p.z - z) > r + W + 6) && !onSlab(x, z) && Math.hypot(x - SPIRAL.x, z - SPIRAL.z) > r + 34 && Math.hypot(x - ex.x, z - ex.z) > r + 36
    const rockGeo: THREE.BufferGeometry[] = [], bodyGeo: THREE.BufferGeometry[] = [], bandGeo: THREE.BufferGeometry[] = [], edgePos: number[] = []
    const isles: { x: number; z: number; R: number; top: number; H0: number }[] = []
    // body, its crown and its light bands: sapphire, violet, teal
    const HUES = [['#2E5FC0', '#8CC4FF', COL.cyan], ['#5B3FC8', '#C3B2FF', '#C9B8FF'], ['#1C7F9A', '#9FF0FF', '#7DF9E0']]
    /** one section of a tower: a prism of `seg` sides from y0 to y1 (radius r0 at its foot, r1 at its head, stretched
     *  sx by sz), lit floor bands every 2.6 m, its edges in light */
    const section = (x: number, z: number, y0: number, y1: number, r0: number, r1: number, seg: number, turn: number, sx: number, sz: number, hue: string, band: string, bands = true) => {
      const h = y1 - y0
      const geo = new THREE.CylinderGeometry(r1, r0, h, seg).rotateY(Math.PI / seg).scale(sx, 1, sz).rotateY(turn).translate(x, y0 + h / 2, z)
      const eg = new THREE.EdgesGeometry(geo, 25), ea = eg.getAttribute('position')
      for (let i = 0; i < ea.count; i++) edgePos.push(ea.getX(i), ea.getY(i), ea.getZ(i))
      eg.dispose()
      bodyGeo.push(paint(geo, hue))
      if (bands) for (let y = y0 + 1.8; y < y1 - 1; y += 2.6) {
        const r = (r0 + (r1 - r0) * ((y - y0) / h)) * 1.03 + 0.05
        bandGeo.push(paint(new THREE.CylinderGeometry(r, r, 0.26, seg, 1, true).rotateY(Math.PI / seg).scale(sx, 1, sz).rotateY(turn).translate(x, y, z), band))
      }
    }
    const lamp = (x: number, y: number, z: number, k = 1) => bandGeo.push(paint(new THREE.OctahedronGeometry(0.55 * k, 0).scale(1, 1.6, 1).translate(x, y, z), '#F4FCFF'))
    const cityTower = (x: number, z: number, y: number, h: number, r: number, kind: number, [hue, crown, band]: string[]) => {
      const turn = rnd() * Math.PI
      if (kind === 0) { // needle: a hex shaft tapering into a long point
        section(x, z, y, y + h * 0.8, r, r * 0.78, 6, turn, 1, 1, hue, band)
        section(x, z, y + h * 0.8, y + h, r * 0.78, 0.02, 6, turn, 1, 1, crown, band, false)
        lamp(x, y + h + 0.9, z)
      } else if (kind === 1) { // stepped: three setbacks, an antenna
        section(x, z, y, y + h * 0.5, r, r * 0.95, 8, turn, 1, 1, hue, band)
        section(x, z, y + h * 0.5, y + h * 0.78, r * 0.74, r * 0.7, 8, turn, 1, 1, hue, band)
        section(x, z, y + h * 0.78, y + h * 0.9, r * 0.5, r * 0.46, 8, turn, 1, 1, crown, band)
        bodyGeo.push(paint(new THREE.CylinderGeometry(0.1, 0.16, h * 0.14, 4).translate(x, y + h * 0.97, z), '#E8F6FF'))
        lamp(x, y + h * 1.04 + 0.6, z, 0.8)
      } else if (kind === 2) { // sky deck: a slim shaft, a wide disc deck near the top, a short spire
        section(x, z, y, y + h * 0.7, r * 0.62, r * 0.5, 8, turn, 1, 1, hue, band)
        bodyGeo.push(paint(new THREE.CylinderGeometry(r * 1.45, r * 0.6, h * 0.08, 16).translate(x, y + h * 0.74, z), crown))
        bandGeo.push(paint(new THREE.CylinderGeometry(r * 1.47, r * 1.47, 0.34, 16, 1, true).translate(x, y + h * 0.765, z), band))
        section(x, z, y + h * 0.78, y + h * 0.9, r * 0.4, r * 0.3, 8, turn, 1, 1, hue, band)
        section(x, z, y + h * 0.9, y + h, r * 0.3, 0.02, 8, turn, 1, 1, crown, band, false)
        lamp(x, y + h + 0.8, z, 0.8)
      } else { // blade: a slim slab with a slanted crown
        section(x, z, y, y + h * 0.88, r, r, 4, turn, 1.5, 0.62, hue, band)
        section(x, z, y + h * 0.88, y + h, r, r * 0.35, 4, turn, 1.5, 0.62, crown, band, false)
      }
      return turn
    }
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
      const look = HUES[isles.length % 3]
      // the rock: a bevelled top slab, then a faceted point down into the glow
      rockGeo.push(paint(new THREE.CylinderGeometry(R * 0.96, R, 1.2, 10).rotateY(spin).translate(cx, top - 0.6, cz), '#1E3768'))
      rockGeo.push(paint(new THREE.CylinderGeometry(R, R * 0.55, 3, 10).rotateY(spin).translate(cx, top - 2.7, cz), '#203F78'))
      rockGeo.push(paint(new THREE.CylinderGeometry(R * 0.55, 0, R * 1.5, 10).rotateY(spin).translate(cx, top - 4.2 - R * 0.75, cz), '#24346E'))
      bandGeo.push(paint(new THREE.CylinderGeometry(R + 0.08, R + 0.08, 0.3, 10, 1, true).rotateY(spin).translate(cx, top - 0.35, cz), look[2]))
      // the skyline: the central tower, then a ring of lower ones (graded down, alternate kinds)
      cityTower(cx, cz, top, H0, R * 0.2, Math.floor(rnd() * 3), look)
      const n = 5 + Math.floor(rnd() * 3)
      for (let i = 0; i < n; i++) {
        const ang = spin + (i / n) * Math.PI * 2 + (rnd() - 0.5) * 0.3, rr = R * (0.55 + 0.15 * (i % 2))
        const tx = cx + Math.cos(ang) * rr, tz = cz + Math.sin(ang) * rr
        const h = H0 * (0.32 + 0.4 * rnd()), r = R * (0.1 + 0.05 * rnd())
        cityTower(tx, tz, top, h, r, (i + isles.length) % 4, look)
        // a sky bridge from the centre to every other tower, a little under the lower one's head
        if (i % 2 === 0) {
          const L = rr - R * 0.2 - r, y = top + h * (0.45 + 0.2 * rnd())
          const mid = new THREE.Vector3(cx + Math.cos(ang) * (R * 0.2 + L / 2), y, cz + Math.sin(ang) * (R * 0.2 + L / 2))
          bodyGeo.push(paint(new THREE.BoxGeometry(L, 0.7, 1.1).rotateY(-ang).translate(mid.x, mid.y, mid.z), '#1B3A6E'))
          bandGeo.push(paint(new THREE.BoxGeometry(L, 0.12, 0.3).rotateY(-ang).translate(mid.x, mid.y + 0.41, mid.z), look[2]))
        }
      }
    }
    const rockMat = solidCrystal('#FFFFFF', 0.55, true), cityMat = solidCrystal('#FFFFFF', 0.72, true)
    const cityEdges = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(edgePos, 3))
    const edgeMat = new THREE.LineBasicMaterial({ color: '#CFF4FF', transparent: true, opacity: 0.55, fog: true })
    const rocks = new THREE.Mesh(merge(rockGeo), rockMat), towers = new THREE.Mesh(merge(bodyGeo), cityMat), bands = new THREE.Mesh(merge(bandGeo), lightMat)
    g.add(rocks, towers, bands, new THREE.LineSegments(cityEdges, edgeMat))
    this.disposables.push(rockMat, cityMat, edgeMat, cityEdges, rocks.geometry, towers.geometry, bands.geometry)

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

    // ---- the approach plaza: crystal monoliths either side, framed gateways over the axis, the lit approach lines
    const plaza: THREE.BufferGeometry[] = [], plazaLight: THREE.BufferGeometry[] = [], mono: THREE.BufferGeometry[] = []
    for (const [z, h] of [[22, 34], [44, 42], [66, 30], [88, 38]]) for (const sd of [-1, 1]) {
      const x = sd * (17 + (z % 3))
      mono.push(paint(merge([new THREE.CylinderGeometry(3.2, 3.6, h, 3).translate(0, h / 2, 0), new THREE.ConeGeometry(3.2, 5, 3).translate(0, h + 2.5, 0)]).rotateY(sd > 0 ? 0.4 : -0.3).translate(x, FLOOR_Y, z), sd > 0 ? '#5FB4FF' : '#9A84FF'))
      plaza.push(box(8, 0.8, 8, x, FLOOR_Y + 0.4, z, '#132A46'))
      plazaLight.push(box(0.16, h, 0.16, x + sd * -2.6, h / 2 + FLOOR_Y, z + 1.4, COL.cyan, 0, 0.9))
    }
    for (const [z, w, h] of [[12, 30, 21], [32, 34, 24], [54, 38, 27]]) {
      plaza.push(box(1.4, h, 1.4, -w / 2, h / 2 + FLOOR_Y, z, '#18365A'), box(1.4, h, 1.4, w / 2, h / 2 + FLOOR_Y, z, '#18365A'), box(w + 1.4, 1.4, 1.4, 0, h + FLOOR_Y, z, '#18365A'))
      plazaLight.push(box(0.2, h - 1, 0.2, -w / 2 + 0.75, h / 2 + FLOOR_Y, z + 0.75, COL.cyan), box(0.2, h - 1, 0.2, w / 2 - 0.75, h / 2 + FLOOR_Y, z + 0.75, COL.cyan), box(w - 1, 0.2, 0.2, 0, h - 0.75 + FLOOR_Y, z + 0.75, COL.cyan))
    }
    for (const sd of [-1, 1]) plazaLight.push(box(0.5, 0.06, 176, sd * 9, FLOOR_Y + 0.03, 22, COL.cyan, 0, 0.55))
    plazaLight.push(box(60, 0.06, 0.5, 0, FLOOR_Y + 0.03, 5, COL.violet, 0, 0.6))
    // ---- the entrance facade: a tall chamfered block round the tunnel's mouth, lit along its opening
    const fShape = new THREE.Shape([new THREE.Vector2(-15, FLOOR_Y - 0.3), new THREE.Vector2(15, FLOOR_Y - 0.3), new THREE.Vector2(15, 12), new THREE.Vector2(11, 16), new THREE.Vector2(-11, 16), new THREE.Vector2(-15, 12)])
    fShape.holes.push(new THREE.Path(profile(0.02, 0.45).reverse()))
    const facade = paint(new THREE.ExtrudeGeometry(fShape, { depth: 3, bevelEnabled: false, curveSegments: 1 }).translate(0, 0, -3), '#16304F')
    plaza.push(facade.translate(0, 0, -3.45))
    plazaLight.push(...ringLines(0.35, -3.42), box(22, 0.25, 0.25, 0, 15.6, -3.4, COL.cyan, 0, 0.8))
    // the facade's light: vertical strips either side of the mouth, and a prism outline (the game's emblem) over it
    for (const sd of [-1, 1]) for (const [x, h] of [[7.2, 12], [9.6, 12], [12.0, 11.4], [14.4, 11.8]]) plazaLight.push(box(0.14, h - 0.6, 0.14, sd * x, FLOOR_Y + h / 2, -3.38, sd * x > 13 ? COL.violet : COL.cyan, 0, 0.75))
    const tri = (ax: number, ay: number, bx: number, by: number, cc: string) => box(Math.hypot(bx - ax, by - ay), 0.26, 0.26, (ax + bx) / 2, (ay + by) / 2, -3.36, cc, Math.atan2(by - ay, bx - ax))
    const ty0 = TUNNEL_H + 1.4, ty1 = 15.2
    plazaLight.push(tri(-3.4, ty0, 0, ty1, COL.cyan), tri(0, ty1, 3.4, ty0, COL.cyan), tri(-3.4, ty0, 3.4, ty0, COL.violet))
    // the drone's cradle beside the plaza axis (it waits here before the flight)
    plaza.push(box(3, 0.6, 3, 0, FLOOR_Y + 0.3, 24, '#18365A'))
    plazaLight.push(box(2.4, 0.08, 2.4, 0, FLOOR_Y + 0.64, 24, COL.cyan, 0, 0.7))
    const frameMat = mats.std({ vertexColors: true, roughness: 0.5, metalness: 0.45 })
    this.disposables.push(frameMat)
    this.near.add(new THREE.Mesh(merge(plaza), frameMat), new THREE.Mesh(merge(plazaLight), lightMat))
    const monoMat = solidCrystal('#FFFFFF', 0.8, true)
    this.disposables.push(monoMat)
    const monoMesh = new THREE.Mesh(merge(mono), monoMat)
    this.near.add(monoMesh)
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
