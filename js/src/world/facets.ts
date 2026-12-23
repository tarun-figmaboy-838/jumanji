// Clean cut crystal as textures: a tidy field of flat facets (each its own calm shade, with fine bright seams) and a
// normal map giving each facet its own tilt. Used by the tunnel's glazing, ceiling and floor and by the gate walls.
import * as THREE from 'three'

function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = w; c.height = h
  draw(c.getContext('2d')!)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return t
}

/** the bay glazing and the ceiling: clean cut crystal, a tidy field of flat facets with fine bright seams (grey: the
 *  zone colour tints it), and a normal map giving each facet its own tilt, so each catches the reflections on its own
 *  like a cut gem (never a painted or streaky texture). The panel's outer edge stays straight */
export function facetTextures(cols: number, rows: number, seam = 0.78, seed0 = 9): { shade: THREE.CanvasTexture; normal: THREE.CanvasTexture } {
  const S = 1024
  let seed = seed0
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
    g.strokeStyle = `rgba(236,242,255,${seam})`; g.lineWidth = 2.4; g.lineJoin = 'round'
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

let wallTex: THREE.CanvasTexture | null = null
/** the gate walls' crystal: soft irregular cells (mostly five and six sided, never triangles, so nothing competes with
 *  a triangle drawn on the wall), each a calm flat shade tilted a little toward the light, with no seam lines; shared by
 *  every wall, never disposed */
export function wallFacets(): THREE.Texture {
  if (wallTex) return wallTex
  if (typeof document === 'undefined') return new THREE.Texture() // headless (the Node tests): no canvas
  const N = 256, C = 26
  let seed = 41
  const rnd = (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
  // seeds on a jittered grid, so the cells come out even in size
  const pts: { x: number; y: number; v: number; lx: number; ly: number }[] = []
  const gx = 6, gy = 5
  for (let j = 0; j < gy; j++) for (let i = 0; i < gx; i++) {
    if (pts.length >= C + 4) break
    const a = rnd() * Math.PI * 2
    pts.push({ x: ((i + 0.2 + 0.6 * rnd()) / gx) * N, y: ((j + 0.2 + 0.6 * rnd()) / gy) * N, v: 0.36 + 0.16 * rnd(), lx: Math.cos(a), ly: Math.sin(a) })
  }
  wallTex = canvasTexture(N, N, g => {
    const img = g.createImageData(N, N)
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      let best = 0, bd = Infinity
      for (let k = 0; k < pts.length; k++) { const dx = x - pts[k].x, dy = y - pts[k].y, d = dx * dx + dy * dy; if (d < bd) { bd = d; best = k } }
      const q = pts[best], dx = (x - q.x) / N, dy = (y - q.y) / N
      // a flat facet with a slight tilt: lighter on the side its tilt faces
      const v = Math.max(0, Math.min(1, q.v + (dx * q.lx + dy * q.ly) * 0.9))
      const o = (y * N + x) * 4, b = Math.round(v * 255)
      img.data[o] = img.data[o + 1] = img.data[o + 2] = b; img.data[o + 3] = 255
    }
    g.putImageData(img, 0, 0)
  })
  return wallTex
}
