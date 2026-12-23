// The modular tunnel: one enclosed corridor from the entrance in the facility hall to the bright exit after Gate 8.
// Every 7 m a thick translucent blue rib carries a graphite frame recessed inside it and a fine lit edge; between the
// ribs the bays alternate deep and shallow. Light bars run along both upper chamfers (none over the middle: the
// central sightline stays dark), cyan rails run at waist height, and the glossy floor carries broad strokes of
// reflected light that end beneath their sources. Supports have bevels and contact shadows.
// Everything is instanced (about a dozen draw calls for the whole tunnel); colours come per module from its zone.
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { TUNNEL_HALF_W, TUNNEL_H, TUNNEL_K, type RouteLayout } from '../core/route.ts'
import { ZONES, zoneAt } from './palette.ts'
import type { Materials } from './materials.ts'

export const MODULE = 7
/** the roof's chamfered corners (m) */
export const CHAMFER = 0.7 * TUNNEL_K
/** the bays' heights grow with the tunnel (K): their centre, their height, their sills */
const K = TUNNEL_K
const RIB_D = 0.55

/** the tunnel's cross-section grown by e (counter-clockwise, x/y); the floor edge sits a little lower */
export function profile(e: number, floorDrop = 0.05): THREE.Vector2[] {
  const W = TUNNEL_HALF_W + e, H = TUNNEL_H + e, c = CHAMFER + e * 0.4142, y0 = -e - floorDrop
  return [new THREE.Vector2(-W, y0), new THREE.Vector2(W, y0), new THREE.Vector2(W, H - c), new THREE.Vector2(W - c, H), new THREE.Vector2(-W + c, H), new THREE.Vector2(-W, H - c)]
}
/** a closed frame between two grown profiles, `depth` deep, centred on z = 0. With `pin`, the floor run of both
 *  profiles stays under the floor plate (a rib standing proud of the walls and roof leaves no sill across the floor) */
export function ring(e0: number, e1: number, depth: number, bevel = 0, pin = false): THREE.BufferGeometry {
  const shape = new THREE.Shape(profile(e1, pin ? -e1 + 0.3 : 0.05))
  shape.holes.push(new THREE.Path(profile(e0, pin ? -e0 + 0.06 : 0.05).reverse()))
  const g = new THREE.ExtrudeGeometry(shape, { depth: depth - bevel * 2, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 1, curveSegments: 1 })
  g.translate(0, 0, -(depth - bevel * 2) / 2)
  return paint(g, '#FFFFFF')
}
/** give a geometry a flat vertex colour (merged parts keep their own shades) */
export function paint(g: THREE.BufferGeometry, c: string, k = 1): THREE.BufferGeometry {
  const col = new THREE.Color(c).multiplyScalar(k)
  const n = g.getAttribute('position').count
  const a = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) { a[i * 3] = col.r; a[i * 3 + 1] = col.g; a[i * 3 + 2] = col.b }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3))
  return g
}
/** a coloured box, non-indexed (so it merges with extrusions), turned about z, then placed */
export function box(w: number, h: number, d: number, x: number, y: number, z: number, c: string, rz = 0, k = 1): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d).toNonIndexed()
  if (rz) g.rotateZ(rz)
  g.translate(x, y, z)
  return paint(g, c, k)
}
export function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const g = mergeGeometries(parts.map(p => { if (p.index) p = p.toNonIndexed(); if (!p.getAttribute('uv')) p.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(p.getAttribute('position').count * 2), 2)); return p }))
  if (!g) throw new Error('tunnel: geometry merge failed')
  for (const p of parts) p.dispose()
  return g
}

function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, repeat = false): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = w; c.height = h
  draw(c.getContext('2d')!)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping
  return t
}

/** a honeycomb hologram: pointy-top hex cells in fine light, a few cells softly lit; it tiles both ways (6 columns
 *  across, 4 row pairs up), so it can scroll */
const HEX_COLS = 6, HEX_PAIRS = 4, HEX_W = 256
const HEX_R = HEX_W / (HEX_COLS * Math.sqrt(3)), HEX_H = Math.round(3 * HEX_R * HEX_PAIRS)
function honeycombTexture(): THREE.CanvasTexture {
  return canvasTexture(HEX_W, HEX_H, g => {
    const r = HEX_R, dx = Math.sqrt(3) * r
    let seed = 7
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
    const cell = (cx: number, cy: number) => {
      g.beginPath()
      for (let k = 0; k < 6; k++) { const a = Math.PI / 6 + (k * Math.PI) / 3; g.lineTo(cx + r * 0.9 * Math.cos(a), cy + r * 0.9 * Math.sin(a)) }
      g.closePath()
      const v = rnd()
      if (v > 0.82) { g.fillStyle = `rgba(255,255,255,${v > 0.95 ? 0.34 : 0.14})`; g.fill() }
      g.stroke()
    }
    g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 1.6; g.lineJoin = 'round'
    // every row (with its neighbours over the edges, so the tile wraps cleanly)
    for (let row = -1; row <= HEX_PAIRS * 2; row++) {
      const cy = row * 1.5 * r, off = row % 2 ? dx / 2 : 0
      for (let col = -1; col <= HEX_COLS; col++) cell(col * dx + off, cy)
    }
  }, true)
}
/** the panel's edges fade out (alpha in green, as alphaMap reads it) and two lit corner brackets frame it */
function panelFadeTexture(): THREE.CanvasTexture {
  return canvasTexture(128, 128, g => {
    const img = g.createImageData(128, 128)
    const ss = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
    for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
      const u = (x + 0.5) / 128, v = (y + 0.5) / 128
      const a = ss(0, 0.2, u) * ss(0, 0.2, 1 - u) * ss(0, 0.16, v) * ss(0, 0.16, 1 - v)
      const o = (y * 128 + x) * 4, c = Math.round(255 * a)
      img.data[o] = img.data[o + 1] = img.data[o + 2] = c; img.data[o + 3] = 255
    }
    g.putImageData(img, 0, 0)
  })
}

/** a reflected stroke of light: bright at the wall edge, fading toward the centre, soft at both ends */
function strokeTexture(): THREE.CanvasTexture {
  return canvasTexture(128, 256, g => {
    const img = g.createImageData(128, 256)
    for (let y = 0; y < 256; y++) for (let x = 0; x < 128; x++) {
      const u = x / 127, v = y / 255
      const across = Math.pow(u, 1.8) // x = 1 at the wall
      const along = Math.pow(Math.sin(Math.PI * v), 0.6)
      const a = across * along
      const i = (y * 128 + x) * 4
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255
      img.data[i + 3] = Math.round(a * 255)
    }
    g.putImageData(img, 0, 0)
  })
}
/** the bay glazing and the ceiling: clean cut crystal, a tidy field of flat facets with fine bright seams (grey: the
 *  zone colour tints it), and a normal map giving each facet its own tilt, so each catches the reflections on its own
 *  like a cut gem (never a painted or streaky texture). The panel's outer edge stays straight */
function facetTextures(cols: number, rows: number): { shade: THREE.CanvasTexture; normal: THREE.CanvasTexture } {
  const S = 1024
  let seed = 9
  const rnd = (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
  const P: [number, number][][] = []
  for (let r = 0; r <= rows; r++) {
    const row: [number, number][] = []
    for (let c = 0; c <= cols; c++) {
      const jx = c === 0 || c === cols ? 0 : (rnd() - 0.5) * 0.72, jy = r === 0 || r === rows ? 0 : (rnd() - 0.5) * 0.72
      row.push([((c + jx) * S) / cols, ((r + jy) * S) / rows])
    }
    P.push(row)
  }
  const tris: [number, number][][] = []
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const a = P[r][c], b = P[r][c + 1], d = P[r + 1][c], e = P[r + 1][c + 1]
    if ((r + c) % 2) tris.push([a, b, e], [a, e, d])
    else tris.push([a, b, d], [b, e, d])
  }
  const looks = tris.map(t => {
    const y = (t[0][1] + t[1][1] + t[2][1]) / (3 * S)
    // a little lighter toward the top, each facet its own shade within a calm range (no patchwork)
    const v = Math.round(255 * (0.3 + 0.14 * (1 - y)) * (0.62 + 0.5 * rnd()))
    const ax = (rnd() - 0.5) * 0.8, ay = (rnd() - 0.5) * 0.8, az = Math.sqrt(Math.max(0, 1 - ax * ax - ay * ay))
    return { v, n: [Math.round((ax * 0.5 + 0.5) * 255), Math.round((ay * 0.5 + 0.5) * 255), Math.round((az * 0.5 + 0.5) * 255)] }
  })
  const path = (g: CanvasRenderingContext2D, t: [number, number][]): void => { g.beginPath(); g.moveTo(t[0][0], t[0][1]); g.lineTo(t[1][0], t[1][1]); g.lineTo(t[2][0], t[2][1]); g.closePath() }
  const shade = canvasTexture(S, S, g => {
    tris.forEach((t, i) => { const v = looks[i].v; g.fillStyle = `rgb(${v},${v},${v})`; path(g, t); g.fill(); g.strokeStyle = `rgb(${v},${v},${v})`; g.lineWidth = 1.5; g.stroke() })
    // fine bright seams between the facets, a crisp lit edge round the panel
    g.strokeStyle = 'rgba(236,242,255,0.78)'; g.lineWidth = 2.4; g.lineJoin = 'round'
    for (const t of tris) { path(g, t); g.stroke() }
    g.fillStyle = 'rgb(240,244,255)'
    g.fillRect(0, 0, S, 5); g.fillRect(0, S - 5, S, 5); g.fillRect(0, 0, 5, S); g.fillRect(S - 5, 0, 5, S)
  })
  const normal = canvasTexture(S, S, g => {
    tris.forEach((t, i) => { const [r, gg, b] = looks[i].n; g.fillStyle = `rgb(${r},${gg},${b})`; g.strokeStyle = g.fillStyle; g.lineWidth = 1.5; path(g, t); g.fill(); g.stroke() })
  })
  normal.colorSpace = THREE.NoColorSpace
  return { shade, normal }
}
/** the instanced material lit by its zone: its emissive is multiplied by the instance colour, and `rim` adds a
 *  fresnel glow at grazing angles (thick glass catching light along its edges) */
function zoneGlow(m: THREE.MeshStandardMaterial, base: number, rim: number): THREE.MeshStandardMaterial {
  m.onBeforeCompile = sh => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      #ifdef USE_COLOR
      float zFr = pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 2.0);
      totalEmissiveRadiance = totalEmissiveRadiance * vColor.rgb * ${base.toFixed(3)} + vColor.rgb * zFr * ${rim.toFixed(3)};
      #endif`)
  }
  m.customProgramCacheKey = () => `zoneGlow${base}_${rim}`
  return m
}
export function shadowTexture(): THREE.CanvasTexture {
  return canvasTexture(64, 64, g => {
    const grd = g.createRadialGradient(32, 32, 2, 32, 32, 31)
    grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.55, 'rgba(255,255,255,0.4)'); grd.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = grd
    g.fillRect(0, 0, 64, 64)
  })
}

/** one module's graphite (bays, wall skirts, chamfers, roof with its dark central channel), bay depth d */
function graphiteModule(d: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = []
  const W = TUNNEL_HALF_W, H = TUNNEL_H, c = CHAMFER, L = MODULE - RIB_D - 0.05, zc = -MODULE / 2
  const deep = d > 0.3
  for (const sd of [-1, 1]) {
    parts.push(box(0.12, 4.0 * K, L, sd * (W + d + 0.06), 2.4 * K, zc, deep ? '#1C3B60' : '#17324F'))
    parts.push(box(d + 0.02, 0.12, L, sd * (W + d / 2), 0.34 * K, zc, '#0F243F'))
    parts.push(box(d + 0.02, 0.12, L, sd * (W + d / 2), 4.46 * K, zc, '#0F243F'))
    for (const ez of [-RIB_D / 2 - 0.06, -MODULE + RIB_D / 2 + 0.06]) parts.push(box(d + 0.12, 4.0 * K, 0.12, sd * (W + d / 2 + 0.06), 2.4 * K, ez, '#10263F'))
    parts.push(box(0.1, 0.4 * K, L, sd * (W + 0.05), 0.2 * K, zc, '#0C1E36'))
    parts.push(box(0.1, 0.12, L, sd * (W + 0.05), 4.46 * K, zc, '#0C1E36'))
    // the chamfer panel (its light bar is in the fixtures)
    const mx = sd * (W - c / 2) + sd * 0.05 * Math.SQRT1_2, my = H - c / 2 + 0.05 * Math.SQRT1_2
    parts.push(box(0.1, c * Math.SQRT2 + 0.04, L, mx, my, zc, '#142D47', sd > 0 ? Math.PI / 4 : -Math.PI / 4))
    // roof plates, either side of the dark central channel
    parts.push(box(W - c - 0.55, 0.1, L, sd * (0.55 + (W - c - 0.55) / 2), H + 0.05, zc, '#0F2442'))
    parts.push(box(0.08, 0.34, L, sd * 0.55, H + 0.17, zc, '#0A1A30'))
  }
  parts.push(box(1.1, 0.1, L, 0, H + 0.38, zc, '#040A16'))
  return merge(parts)
}
/** the glazed back of each bay: one slab of the gates' crystal facing the corridor, 4 m tall, the bay's length */
function glazingModule(d: number): THREE.BufferGeometry {
  const L = MODULE - RIB_D - 0.05
  return merge([-1, 1].map(sd => {
    const p = new THREE.PlaneGeometry(L, 4.0 * K)
    p.rotateY(-sd * Math.PI / 2).translate(sd * (TUNNEL_HALF_W + d - 0.008), 2.4 * K, -MODULE / 2)
    return p
  }))
}
/** the ceiling: lit crystal panels facing down on both sides of the roof's central channel, and on the chamfers
 *  where the walls meet the roof (behind their light bars) */
function ceilingModule(): THREE.BufferGeometry {
  const L = MODULE - RIB_D - 0.05, w = TUNNEL_HALF_W - CHAMFER - 0.55, c = CHAMFER
  const parts = [-1, 1].map(sd => new THREE.PlaneGeometry(w, L).rotateX(Math.PI / 2).translate(sd * (0.55 + w / 2), TUNNEL_H - 0.004, -MODULE / 2))
  for (const sd of [-1, 1]) {
    const k = 0.006 * Math.SQRT1_2
    parts.push(new THREE.PlaneGeometry(c * Math.SQRT2, L).rotateX(Math.PI / 2).rotateZ((-sd * Math.PI) / 4)
      .translate(sd * (TUNNEL_HALF_W - c / 2) - sd * k, TUNNEL_H - c / 2 - k, -MODULE / 2))
  }
  return merge(parts)
}
/** fixtures in the zone's light colour: the chamfer light bars, the waist-high rails and the floor's edge lines */
function fixtureModule(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = []
  const W = TUNNEL_HALF_W, H = TUNNEL_H, c = CHAMFER, zc = -MODULE / 2
  for (const sd of [-1, 1]) {
    const mx = sd * (W - c / 2) - sd * 0.035 * Math.SQRT1_2, my = H - c / 2 - 0.035 * Math.SQRT1_2
    parts.push(box(0.05, 0.16, MODULE - 1.0, mx, my, zc, '#FFFFFF', sd > 0 ? Math.PI / 4 : -Math.PI / 4))
    parts.push(box(0.05, 0.05, MODULE - RIB_D - 0.1, sd * (W - 0.06), 0.95, zc, '#FFFFFF', 0, 0.75))
    parts.push(box(0.09, 0.03, MODULE - RIB_D - 0.1, sd * (W - 0.12), 0.015, zc, '#FFFFFF'))
  }
  // a light line down the middle of the roof's channel
  parts.push(box(0.16, 0.03, MODULE - 1.0, 0, H + 0.3, zc, '#FFFFFF'))
  return merge(parts)
}
/** bay light in the zone's second colour: a tall strip in deep bays, a long low line in shallow ones */
function bayLightModule(d: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = []
  const W = TUNNEL_HALF_W
  for (const sd of [-1, 1]) {
    if (d > 0.3) { parts.push(box(0.04, 3.2 * K, 0.08, sd * (W + d - 0.005), 2.4 * K, -MODULE / 2 - 1.2, '#FFFFFF')); parts.push(box(0.04, 3.2 * K, 0.08, sd * (W + d - 0.005), 2.4 * K, -MODULE / 2 + 1.2, '#FFFFFF')) }
    else parts.push(box(0.04, 0.05, MODULE - 2.2, sd * (W + d - 0.005), 2.95 * K, -MODULE / 2, '#FFFFFF', 0, 0.8))
  }
  return merge(parts)
}

export class Tunnel {
  readonly group = new THREE.Group()
  readonly ribS: number[] = []
  readonly moduleS: number[] = []
  private disposables: { dispose(): void }[] = []
  /** every instanced part with the distances of its instances (ascending): drawn only up to a limit */
  private parts: { m: THREE.InstancedMesh; s: number[] }[] = []
  private limitS = Infinity
  private exit: THREE.Mesh | null = null
  private holo: { tex: THREE.Texture; mat: THREE.MeshBasicMaterial } | null = null

  constructor(route: RouteLayout, mats: Materials, skipRibs: number[]) {
    const s0 = route.tunnelStartS, s1 = route.tunnelEndS
    const n = Math.ceil((s1 - s0) / MODULE)
    for (let i = 0; i < n; i++) this.moduleS.push(s0 + i * MODULE)
    for (let i = 1; i <= n; i++) {
      const s = s0 + i * MODULE
      if (skipRibs.every(g => Math.abs(g - s) > 1.8) && s < s1 - 0.5) this.ribS.push(s)
    }
    const colorAt = (s: number, key: 'rib' | 'light' | 'bay', out: THREE.Color) => {
      const z = zoneAt(route, s)
      return out.set(ZONES[z.a][key]).lerp(new THREE.Color(ZONES[z.b][key]), z.k)
    }
    const M = new THREE.Matrix4(), C = new THREE.Color()
    const inst = (geo: THREE.BufferGeometry, mat: THREE.Material, list: number[], color: ((s: number, out: THREE.Color) => THREE.Color) | null, order = 0) => {
      const m = new THREE.InstancedMesh(geo, mat, list.length)
      list.forEach((s, i) => {
        m.setMatrixAt(i, M.makeTranslation(0, 0, -s))
        if (color) m.setColorAt(i, color(s, C))
      })
      m.frustumCulled = false
      m.renderOrder = order
      this.group.add(m)
      this.parts.push({ m, s: list })
      this.disposables.push(geo)
      return m
    }
    // materials (all share the baked environment through mats.setEnv)
    const graphite = mats.std({ vertexColors: true, roughness: 0.62, metalness: 0.35 })
    const fixture = new THREE.MeshBasicMaterial({ vertexColors: true, fog: true })
    const strokeTex = strokeTexture(), shadowTex = shadowTexture(), facets = facetTextures(5, 5)
    // the floor: the same cut crystal, darker and glossier (each facet tilted, so the light bars break across it)
    const floor = mats.std({ color: '#4A78C0', map: facets.shade, normalMap: facets.normal, roughness: 0.16, metalness: 0.35, emissive: new THREE.Color('#0A1F40'), emissiveIntensity: 1, envMapIntensity: 1.8 })
    const stroke = new THREE.MeshBasicMaterial({ map: strokeTex, transparent: true, opacity: 0.5, depthWrite: false, fog: true })
    const ribGlass = zoneGlow(mats.std({ color: '#FFFFFF', roughness: 0.12, metalness: 0.2, transparent: true, opacity: 0.74, emissive: new THREE.Color('#FFFFFF'), envMapIntensity: 1.4 }), 0.42, 1.25)
    // the bay glazing and the ceiling: clean cut crystal (flat facets, fine bright seams, each facet tilted for the
    // reflections) lit in each zone's colour
    const glazing = zoneGlow(mats.std({ color: '#0B1F3C', roughness: 0.14, metalness: 0.35, emissive: new THREE.Color('#FFFFFF'), emissiveMap: facets.shade, normalMap: facets.normal, envMapIntensity: 1.7 }), 1.1, 0.35)
    const ceiling = zoneGlow(mats.std({ color: '#081A33', roughness: 0.2, metalness: 0.35, emissive: new THREE.Color('#FFFFFF'), emissiveMap: facets.shade, normalMap: facets.normal, envMapIntensity: 1.4 }), 0.85, 0.2)
    const shadow = new THREE.MeshBasicMaterial({ map: shadowTex, color: '#000612', transparent: true, opacity: 0.65, depthWrite: false })
    this.disposables.push(graphite, fixture, floor, stroke, ribGlass, glazing, ceiling, shadow, strokeTex, shadowTex, facets.shade, facets.normal)
    const even = this.moduleS.filter((_, i) => i % 2 === 0), odd = this.moduleS.filter((_, i) => i % 2 === 1)
    const mid = (f: (s: number, o: THREE.Color) => THREE.Color) => (s: number, o: THREE.Color) => f(s + MODULE / 2, o)
    inst(graphiteModule(0.62), graphite, even, null)
    inst(graphiteModule(0.14), graphite, odd, null)
    inst(glazingModule(0.62), glazing, even, mid((s, o) => colorAt(s, 'rib', o)))
    inst(glazingModule(0.14), glazing, odd, mid((s, o) => colorAt(s, 'rib', o).multiplyScalar(0.8)))
    inst(ceilingModule(), ceiling, this.moduleS, mid((s, o) => colorAt(s, 'rib', o)))
    inst(fixtureModule(), fixture, this.moduleS, mid((s, o) => colorAt(s, 'light', o)))
    inst(bayLightModule(0.62), fixture, even, mid((s, o) => colorAt(s, 'bay', o).multiplyScalar(0.9)))
    inst(bayLightModule(0.14), fixture, odd, mid((s, o) => colorAt(s, 'bay', o).multiplyScalar(0.8)))
    // honeycomb holograms: one panel in each deep bay, on the left and the right in turn (so each wall has one every
    // 28 m, never crowded), standing just off the glazing between the bay's two light strips; additive, in the zone's
    // light colour, the cells scrolling slowly up (Tunnel.update)
    const hexTex = honeycombTexture(), fadeTex = panelFadeTexture()
    const PW = 2.1, PH = 1.75 * K
    hexTex.repeat.set(PW / 1.7, PH / (1.7 * HEX_H / HEX_W))
    const holoMat = new THREE.MeshBasicMaterial({ map: hexTex, alphaMap: fadeTex, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, fog: true })
    this.holo = { tex: hexTex, mat: holoMat }
    this.disposables.push(hexTex, fadeTex, holoMat)
    const panel = (sd: number) => {
      const p = new THREE.PlaneGeometry(PW, PH).rotateY(-sd * Math.PI / 2).translate(sd * (TUNNEL_HALF_W + 0.62 - 0.07), 2.5 * K, -MODULE / 2)
      return p
    }
    inst(panel(-1), holoMat, even.filter((_, i) => i % 2 === 0), mid((s, o) => colorAt(s, 'light', o)), 2)
    inst(panel(1), holoMat, even.filter((_, i) => i % 2 === 1), mid((s, o) => colorAt(s, 'light', o)), 2)
    // floor plates (uv across the width, one plate per module)
    const fl = new THREE.BoxGeometry(TUNNEL_HALF_W * 2 + 0.1, 0.2, MODULE).translate(0, -0.1, -MODULE / 2)
    inst(fl, floor, this.moduleS, null)
    // reflected strokes on the floor under both light bars
    const st = merge([-1, 1].map(sd => {
      const p = new THREE.PlaneGeometry(1.7, MODULE - 1.3).rotateX(-Math.PI / 2)
      if (sd < 0) { const uv = p.getAttribute('uv'); for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i)) }
      p.translate(sd * (TUNNEL_HALF_W - 0.95), 0.012, -MODULE / 2)
      return paint(p, '#FFFFFF')
    }))
    inst(st, stroke, this.moduleS, mid((s, o) => colorAt(s, 'light', o)), 1)
    // ribs: translucent glass around a recessed graphite core (and its feet), a fine lit edge on both faces
    inst(ring(-0.2, 0.45, RIB_D, 0.03, true), ribGlass, this.ribS, (s, o) => colorAt(s, 'rib', o), 2)
    const core = merge([ring(0.06, 0.3, RIB_D * 0.6), ...[-1, 1].map(sd => box(0.5, 0.24, 0.9, sd * (TUNNEL_HALF_W - 0.22), 0.12, 0, '#0B1A30'))])
    paintKeep(core, '#142D47')
    inst(core, graphite, this.ribS, null)
    const edge = merge([ring(-0.215, -0.17, 0.02, 0, true).translate(0, 0, RIB_D / 2 + 0.012), ring(-0.215, -0.17, 0.02, 0, true).translate(0, 0, -RIB_D / 2 - 0.012)])
    inst(edge, fixture, this.ribS, (s, o) => colorAt(s, 'light', o), 3)
    const sh = merge([-1, 1].map(sd => paint(new THREE.PlaneGeometry(1.4, 1.6).rotateX(-Math.PI / 2).translate(sd * (TUNNEL_HALF_W - 0.4), 0.01, 0), '#FFFFFF')))
    inst(sh, shadow, this.ribS, null, 1)
    // the bright exit: the profile filled with light at the far end, white-hot at its heart and deepening to
    // sapphire at the frame, so it reads as light beyond the tunnel (never a flat white wall)
    const exitMat = new THREE.ShaderMaterial({
      fog: false,
      uniforms: { c: { value: new THREE.Vector2(0, TUNNEL_H * 0.46) }, r: { value: new THREE.Vector2(TUNNEL_HALF_W, TUNNEL_H * 0.62) },
        hot: { value: new THREE.Color('#F4FBFF') }, mid: { value: new THREE.Color('#8CCBFF') }, rim: { value: new THREE.Color('#2C62C8') } },
      vertexShader: 'varying vec2 vP; void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform vec2 c; uniform vec2 r; uniform vec3 hot; uniform vec3 mid; uniform vec3 rim; varying vec2 vP;
        void main() {
          float d = length((vP - c) / r);
          vec3 col = mix(hot, mid, smoothstep(0.08, 0.6, d));
          col = mix(col, rim, smoothstep(0.55, 1.25, d));
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }`,
    })
    const exit = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(profile(0.2))), exitMat)
    exit.position.z = -s1
    this.group.add(exit)
    this.exit = exit
    this.disposables.push(exit.geometry, exit.material as THREE.Material)
  }
  /** draw modules and ribs only up to distance s (the fog hides what lies beyond; from the hall, only the stretch
   *  inside the facility's first straight is the real tunnel) */
  limit(s: number): void {
    if (Math.abs(s - this.limitS) < 3.5) return
    this.limitS = s
    for (const p of this.parts) {
      let lo = 0, hi = p.s.length
      while (lo < hi) { const mid = (lo + hi) >> 1; if (p.s[mid] <= s) lo = mid + 1; else hi = mid }
      p.m.count = lo
    }
    if (this.exit) this.exit.visible = -this.exit.position.z <= s + 1
  }
  /** the holograms' slow life: the cells rise and the light breathes (still where motion is reduced) */
  update(t: number, reduced: boolean): void {
    if (!this.holo) return
    this.holo.tex.offset.y = reduced ? 0 : -t * 0.045
    this.holo.mat.opacity = reduced ? 0.5 : 0.46 + 0.08 * Math.sin(t * 1.1)
  }
  dispose(): void { for (const d of this.disposables) d.dispose() }
}

/** the core ring was painted white by ring(): make the ring graphite, keep the feet's own shade */
function paintKeep(g: THREE.BufferGeometry, c: string): void {
  const col = g.getAttribute('color') as THREE.BufferAttribute
  const t = new THREE.Color(c)
  for (let i = 0; i < col.count; i++) if (col.getX(i) > 0.99 && col.getY(i) > 0.99) col.setXYZ(i, t.r, t.g, t.b)
}
