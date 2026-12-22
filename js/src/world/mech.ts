// Machinery dressing for the moving obstacles, so each one reads as a working machine: toothed gears that turn with
// the motion they drive, toothed racks, piston cylinders, bolted housings and neon-and-dark warning bands.
// Visual only: nothing here is solid and nothing reaches into the lane, so the dressing never makes an obstacle
// harder. Every obstacle picks one of three looks (data.look, or from its id), so the same kind of hazard is built
// differently along the course.
import * as THREE from 'three'
import type { Materials } from './materials.ts'

interface MechMats { steel: THREE.MeshStandardMaterial; dark: THREE.MeshStandardMaterial; neon: THREE.MeshStandardMaterial; band: THREE.MeshStandardMaterial }
const cache = new WeakMap<Materials, MechMats>()
/** the machine materials, made once per material set (they take the course's reflections) */
export function mechMats(mats: Materials): MechMats {
  let m = cache.get(mats)
  if (!m) {
    m = {
      steel: new THREE.MeshStandardMaterial({ color: '#7088BC', metalness: 0.9, roughness: 0.22, envMap: mats.env }),
      dark: new THREE.MeshStandardMaterial({ color: '#121A36', metalness: 0.7, roughness: 0.3, envMap: mats.env }),
      neon: new THREE.MeshStandardMaterial({ color: '#5FE8FF', metalness: 0.2, roughness: 0.35, emissive: new THREE.Color('#2FB8E0'), emissiveIntensity: 0.85 }),
      band: new THREE.MeshStandardMaterial({ map: bandTexture(), metalness: 0.2, roughness: 0.5 }),
    }
    cache.set(mats, m)
  }
  return m
}

let bandTex: THREE.Texture | null = null
/** diagonal neon cyan and dark stripes for warning bands (futuristic, not industrial yellow and black) */
function bandTexture(): THREE.Texture {
  if (bandTex) return bandTex
  const c = document.createElement('canvas')
  c.width = 64; c.height = 64
  const g = c.getContext('2d')!
  g.fillStyle = '#0E1630'; g.fillRect(0, 0, 64, 64)
  g.fillStyle = '#3FD8FF'
  for (let i = -64; i < 128; i += 32) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 16, 0); g.lineTo(i + 16 - 64, 64); g.lineTo(i - 64, 64); g.closePath(); g.fill() }
  bandTex = new THREE.CanvasTexture(c)
  bandTex.wrapS = bandTex.wrapT = THREE.RepeatWrapping
  bandTex.colorSpace = THREE.SRGBColorSpace
  return bandTex
}

const gearGeos = new Map<string, THREE.BufferGeometry>()
/** a toothed gear facing +z, centred on its axle: r is the pitch radius, `teeth` trapezoid teeth, a round bore */
export function gearGeometry(r: number, teeth: number, thick: number): THREE.BufferGeometry {
  const key = `${r}|${teeth}|${thick}`
  const hit = gearGeos.get(key)
  if (hit) return hit
  const s = new THREE.Shape()
  const ro = r + 0.09 * r * 1.6, ri = r - 0.09 * r * 1.4, step = (Math.PI * 2) / teeth
  for (let i = 0; i < teeth; i++) {
    const a = i * step
    const pts: [number, number][] = [[ri, a], [ro, a + step * 0.18], [ro, a + step * 0.42], [ri, a + step * 0.6]]
    pts.forEach(([rr, t], j) => { const x = Math.cos(t) * rr, y = Math.sin(t) * rr; if (i === 0 && j === 0) s.moveTo(x, y); else s.lineTo(x, y) })
  }
  s.closePath()
  const hole = new THREE.Path()
  hole.absarc(0, 0, r * 0.22, 0, Math.PI * 2, true)
  s.holes.push(hole)
  // lightening holes in a bigger wheel
  if (r > 0.3) for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2, h = new THREE.Path()
    h.absarc(Math.cos(a) * r * 0.55, Math.sin(a) * r * 0.55, r * 0.14, 0, Math.PI * 2, true)
    s.holes.push(h)
  }
  const g = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.01, bevelSegments: 1, curveSegments: 10 })
  g.translate(0, 0, -thick / 2)
  gearGeos.set(key, g)
  return g
}
export function gear(mats: Materials, r: number, teeth: number, thick = 0.08, dark = false): THREE.Mesh {
  const m = mechMats(mats)
  return new THREE.Mesh(gearGeometry(r, teeth, thick), dark ? m.dark : m.steel)
}
/** a ring of n bolt heads of radius r, facing +z */
export function bolts(mats: Materials, r: number, n: number, size = 0.035): THREE.Group {
  const g = new THREE.Group(), geo = new THREE.CylinderGeometry(size, size, size * 0.9, 6).rotateX(Math.PI / 2)
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, b = new THREE.Mesh(geo, mechMats(mats).steel)
    b.position.set(Math.cos(a) * r, Math.sin(a) * r, 0)
    g.add(b)
  }
  return g
}
/** a warning band (a box with diagonal stripes) */
export function band(mats: Materials, w: number, h: number, d: number): THREE.Mesh {
  const geo = new THREE.BoxGeometry(w, h, d)
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * Math.max(1, w / 0.25), uv.getY(i) * Math.max(1, h / 0.25))
  return new THREE.Mesh(geo, mechMats(mats).band)
}
/** a toothed rack along +y: a dark bar with steel teeth on its +x face (flip with sx = -1) */
export function rack(mats: Materials, len: number, sx = 1): THREE.Group {
  const g = new THREE.Group(), m = mechMats(mats)
  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.07, len, 0.12), m.dark)
  g.add(bar)
  const tooth = new THREE.BoxGeometry(0.05, 0.05, 0.1)
  for (let y = -len / 2 + 0.06; y < len / 2 - 0.04; y += 0.12) {
    const t = new THREE.Mesh(tooth, m.steel)
    t.position.set(sx * 0.055, y, 0)
    g.add(t)
  }
  return g
}
/** a piston: a fat cylinder (y 0..len) with a bright rod that slides out of its top; set the rod with pistonTo */
export function piston(mats: Materials, len: number, r = 0.12): { group: THREE.Group; rod: THREE.Mesh } {
  const g = new THREE.Group(), m = mechMats(mats)
  const body = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.08, len, 16), m.dark)
  body.position.y = len / 2
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.18, r * 1.18, 0.1, 16), m.neon)
  collar.position.y = len
  const rodGeo = new THREE.CylinderGeometry(r * 0.42, r * 0.42, 1, 12)
  rodGeo.translate(0, 0.5, 0)
  const rod = new THREE.Mesh(rodGeo, m.steel)
  rod.position.y = len
  g.add(body, collar, rod)
  return { group: g, rod }
}
/** stretch a piston's rod from its cylinder top (y0, in the piston's frame) up to y */
export function pistonTo(rod: THREE.Mesh, y0: number, y: number): void { rod.position.y = y0; rod.scale.y = Math.max(0.01, y - y0) }

/** one of three looks for an obstacle: its data's own, else from its id */
export function lookOf(id: string, look?: number): number {
  if (look !== undefined) return ((look % 3) + 3) % 3
  let h = 0
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0
  return h % 3
}
