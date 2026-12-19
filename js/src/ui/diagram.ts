// Gate diagrams drawn with HTML and CSS (no SVG). js/src/content/diagrams.json describes each figure in design units
// (its original 600 x 300 or 360 x 260 box): lines, polylines (right-angle squares), angle arcs, a shaded region and
// labels. Every part becomes one absolutely placed element: a line is a rounded bar rotated into place, an arc is a
// ring masked to its angle with a conic gradient, a region or face is a clip-path polygon, a label is text by key.
// The drawing is cropped to what it shows and scaled to its cell with one transform; lines draw in by scaleX.
import DATA from '../content/diagrams.json'
import { gsap } from './motion.ts'

export type Pt = [number, number]
export type Prim =
  | { t: 'line'; part: string; a: Pt; b: Pt }
  | { t: 'poly'; part: string; pts: Pt[] }
  | { t: 'arc'; part: string; c: Pt; r: number; a0: number; sw: number }
  | { t: 'region'; pts: Pt[] }
  | { t: 'sector'; c: Pt; r: number; a0: number; sw: number }
  | { t: 'text'; x: number; y: number; size: number; key: string; n?: number }
type Def = { box: [number, number, number, number]; label: string; parts: Prim[] }
export type Box = { x: number; y: number; w: number; h: number }

const DEFS = DATA as unknown as Record<string, Def>
export const hasDiagram = (id: string): boolean => id in DEFS

/** stroke widths in design units, by part (the marks draw a little wider) */
const WIDTH: Record<string, number> = { ab: 6, bc: 6, ca: 6, ad: 6, tick: 5, square: 5, arc: 4.5, leader: 3 }
const MARK_EXTRA = 3

function div(cls: string): HTMLDivElement { const e = document.createElement('div'); e.className = cls; return e }
const px = (v: number) => v.toFixed(2) + 'px'
const conic = (a0: number, sw: number) => `conic-gradient(from ${(a0 + 90).toFixed(2)}deg, #000 0deg ${sw.toFixed(2)}deg, transparent ${sw.toFixed(2)}deg)`
const poly = (pts: Pt[]) => `polygon(${pts.map(p => px(p[0]) + ' ' + px(p[1])).join(', ')})`

/** one bar from a to b, its round caps reaching past both ends by half its width (so corners close) */
export function lineEl(a: Pt, b: Pt, w: number, cls: string): HTMLDivElement {
  const e = div('dg-line ' + cls)
  const len = Math.hypot(b[0] - a[0], b[1] - a[1])
  e.style.left = px(a[0] - w / 2); e.style.top = px(a[1] - w / 2)
  e.style.width = px(len + w); e.style.height = px(w)
  gsap.set(e, { rotation: (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI, transformOrigin: `${px(w / 2)} 50%` })
  return e
}
function arcEl(c: Pt, r: number, a0: number, sw: number, w: number, cls: string): HTMLDivElement {
  const e = div('dg-arc ' + cls)
  const s = 2 * r + w
  e.style.left = px(c[0] - r - w / 2); e.style.top = px(c[1] - r - w / 2)
  e.style.width = e.style.height = px(s); e.style.borderWidth = px(w)
  e.style.setProperty('mask-image', conic(a0, sw)); e.style.setProperty('-webkit-mask-image', conic(a0, sw))
  return e
}
function sectorEl(c: Pt, r: number, a0: number, sw: number, cls: string): HTMLDivElement {
  const e = div('dg-sector ' + cls)
  e.style.left = px(c[0] - r); e.style.top = px(c[1] - r); e.style.width = e.style.height = px(2 * r)
  e.style.setProperty('mask-image', conic(a0, sw)); e.style.setProperty('-webkit-mask-image', conic(a0, sw))
  return e
}
function areaEl(pts: Pt[], cls: string, box: Def['box']): HTMLDivElement {
  const e = div(cls)
  e.style.width = px(box[2]); e.style.height = px(box[3]); e.style.clipPath = poly(pts)
  return e
}

/** the elements one part becomes (a polyline is one bar per segment); mark = an amber or green copy, drawn wider */
export function partEls(p: Prim, box: Def['box'], mark = ''): HTMLElement[] {
  const cls = mark ? 'dg-mark ' + mark : 'dg-part'
  const w = (k: string) => (WIDTH[k] ?? 5) + (mark ? MARK_EXTRA : 0)
  switch (p.t) {
    case 'line': { const e = lineEl(p.a, p.b, w(p.part), cls); e.dataset.part = p.part; return [e] }
    case 'poly': return p.pts.slice(1).map((q, i) => { const e = lineEl(p.pts[i], q, w(p.part), cls); e.dataset.part = p.part; return e })
    case 'arc': { const e = arcEl(p.c, p.r, p.a0, p.sw, w(p.part), cls); e.dataset.part = p.part; return [e] }
    case 'sector': return [sectorEl(p.c, p.r, p.a0, p.sw, cls)]
    case 'region': return [areaEl(p.pts, 'dg-region ' + cls, box)]
    case 'text': {
      const e = document.createElement('span')
      e.className = 'dg-text ' + cls
      e.textContent = T(p.key, p.n !== undefined ? { n: p.n } : undefined)
      e.style.left = px(p.x); e.style.top = px(p.y); e.style.fontSize = px(p.size)
      e.dataset.key = p.key; e.dataset.fs = String(p.size)
      gsap.set(e, { xPercent: -50, yPercent: -50 })
      return [e]
    }
  }
}

/** a figure: the stage (scaled to its cell), the world inside it in design units, and a layer for the marks */
export class Diagram {
  readonly el = div('dgm')
  readonly world = div('dgm__world')
  readonly marks = div('dgm__marks')
  readonly def: Def
  readonly els: { prim: Prim; els: HTMLElement[] }[] = []
  edges: HTMLElement[] = []
  face: HTMLElement | null = null
  private crop: Box = { x: 0, y: 0, w: 1, h: 1 }

  constructor(readonly id: string) {
    const def = DEFS[id]
    if (!def) throw new Error('Missing diagram ' + id)
    this.def = def
    this.el.setAttribute('role', 'img')
    this.el.setAttribute('aria-label', T(def.label))
    this.world.setAttribute('aria-hidden', 'true')
    // one soft glass face behind the triangle's three edges: a single shape, so it never reads as several triangles
    const edge = (k: string) => def.parts.find(p => p.t === 'line' && p.part === k) as { a: Pt } | undefined
    const A = edge('ab'), B = edge('bc'), C = edge('ca')
    if (A && B && C) { this.face = areaEl([A.a, B.a, C.a], 'dg-face', def.box); this.world.appendChild(this.face) }
    for (const p of def.parts) {
      const els = partEls(p, def.box)
      els.forEach(e => this.world.appendChild(e))
      this.els.push({ prim: p, els })
      if (p.t === 'line' && (p.part === 'ab' || p.part === 'bc' || p.part === 'ca')) this.edges.push(els[0])
    }
    this.world.appendChild(this.marks)
    this.el.appendChild(this.world)
  }

  /** the drawn extent in design units: lines, arcs, areas and (estimated) label boxes */
  bounds(): Box {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    const add = (x: number, y: number, rx = 0, ry = rx) => { x0 = Math.min(x0, x - rx); y0 = Math.min(y0, y - ry); x1 = Math.max(x1, x + rx); y1 = Math.max(y1, y + ry) }
    for (const p of this.def.parts) {
      if (p.t === 'line') { add(p.a[0], p.a[1], 3); add(p.b[0], p.b[1], 3) }
      else if (p.t === 'poly' || p.t === 'region') p.pts.forEach(q => add(q[0], q[1], 3))
      else if (p.t === 'arc' || p.t === 'sector') add(p.c[0], p.c[1], p.r)
      else if (p.t === 'text') add(p.x, p.y, (T(p.key, p.n !== undefined ? { n: p.n } : undefined).length * p.size * 0.62) / 2, p.size * 0.62)
    }
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
  }

  /** crop to box (with a margin) */
  setCrop(b: Box): void {
    const pad = Math.max(b.w, b.h) * 0.07
    this.crop = { x: b.x - pad, y: b.y - pad, w: b.w + 2 * pad, h: b.h + 2 * pad }
    this.el.style.width = px(this.crop.w); this.el.style.height = px(this.crop.h)
    this.world.style.left = px(-this.crop.x); this.world.style.top = px(-this.crop.y)
  }

  /** scale the stage into a cell, centred; labels stay 16 CSS px or larger (at most 1.5x their drawn size). Returns
   *  the drawing's size on screen, for the recessed screen behind it. */
  fit(cellW: number, cellH: number): { w: number; h: number } {
    const k = Math.max(0.05, Math.min(cellW / this.crop.w, cellH / this.crop.h))
    const w = this.crop.w * k, h = this.crop.h * k
    this.el.style.left = px((cellW - w) / 2); this.el.style.top = px((cellH - h) / 2)
    this.el.style.transform = `scale(${k.toFixed(4)})`
    this.el.querySelectorAll<HTMLElement>('.dg-text').forEach(t => {
      const base = parseFloat(t.dataset.fs || '28')
      t.style.fontSize = px(Math.min(base * 1.5, Math.max(base, 16 / k)))
    })
    return { w, h }
  }

  /** the parts with this name (index picks one, in data order) */
  prims(part: string, index?: number): Prim[] {
    const all = this.def.parts.filter(p => 'part' in p && p.part === part)
    return index === undefined ? all : all.slice(index, index + 1)
  }
  /** add a mark (an amber or green copy of a part, or an extra shape) to the marks layer */
  mark(p: Prim, cls: string): HTMLElement[] {
    const els = partEls(p, this.def.box, cls)
    els.forEach(e => this.marks.appendChild(e))
    return els
  }
  /** a label element by its text key (e.g. the x of the answer) */
  label(key: string): Prim | undefined { return this.def.parts.find(p => p.t === 'text' && p.key === key) }
  clearMarks(): void { this.marks.textContent = '' }
}
