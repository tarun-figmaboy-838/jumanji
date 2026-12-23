// Gate diagrams drawn with HTML and CSS (no SVG). js/src/content/diagrams.json describes each figure in design units
// (its original 600 x 300 or 360 x 260 box): lines, polylines (right-angle squares), angles, a shaded region and
// labels. Every part becomes one absolutely placed element: a line is a rounded bar rotated into place, an angle is a
// violet arc line on a soft fill (a disc and its border masked to its angle with a conic gradient), a right-angle square is
// its two sides (its fill is hidden wherever the drawing shows), a region or face is a clip-path polygon, a label is
// text by key. Areas lie under the edges and squares.
// Labels are placed by rule at the size they are actually shown, so they never touch a line at any screen size:
// a side label stands off its edge (outward, clear of any tick), an angle label sits inside its arc on the angle's
// bisector, a point label stands off its vertex. The drawing is cropped to what it shows, centred on its triangle,
// and scaled to fill its cell with one transform; lines draw in by scaleX.
import DATA from '../content/diagrams.json'
import { gsap } from './motion.ts'

export type Pt = [number, number]
export type Prim =
  | { t: 'line'; part: string; a: Pt; b: Pt }
  /** inside: a right-angle square (part 'square', its two free sides a, corner, c) drawn as a box tucked inside its
   *  corner against the inner edges of the two sides, with a soft fill like an angle's wedge (the bonus cards) */
  | { t: 'poly'; part: string; pts: Pt[]; inside?: boolean }
  | { t: 'arc'; part: string; c: Pt; r: number; a0: number; sw: number }
  | { t: 'region'; pts: Pt[] }
  | TextPrim
/** a label: by key; placed beside an edge (side), inside an arc (angle = arc index), off a vertex (at), or at x, y.
 *  gap: a side label's clear gap from its edge's centre line, in CSS px on screen (default 9 design units) */
export type TextPrim = { t: 'text'; x: number; y: number; size: number; key: string; n?: number; side?: string; angle?: number; at?: Pt; gap?: number }
/** centre 'all': the whole drawing (labels too) is centred in its cell instead of its triangle (a lopsided figure whose
 *  wide label on one side would otherwise be matched by as much empty room on the other). stand 'swap': stood up for
 *  a tall cell by a reflection that trades a right triangle's legs (its right angle stays at the bottom-left), not by
 *  a quarter turn */
type Def = { box: [number, number, number, number]; label: string; parts: Prim[]; centre?: 'all'; stand?: 'swap' }
export type Box = { x: number; y: number; w: number; h: number }

const DEFS = DATA as unknown as Record<string, Def>
/** a diagram's triangle corners (its ab, bc, ca edges), design units, y down */
function outlineOf(def: Def): Pt[] | null {
  const edge = (k: string) => def.parts.find(p => p.t === 'line' && p.part === k) as { a: Pt } | undefined
  const A = edge('ab'), B = edge('bc'), C = edge('ca')
  return A && B && C ? [A.a, B.a, C.a] : null
}
/** the triangle of a diagram by id (for the door's pattern) */
export const diagramOutline = (id: string): Pt[] | null => (DEFS[id] ? outlineOf(DEFS[id]) : null)

/** a quarter turn clockwise as seen (y down) inside the box [x, y, w, h]: a wide drawing stood upright for a tall
 *  screen. The new box is [x, y, h, w]; angles turn by 90 degrees; labels stay upright (they are placed by rule) */
function turnPt(q: Pt, b: Def['box']): Pt { return [b[0] + (b[1] + b[3] - q[1]), b[1] + (q[0] - b[0])] }
export function turnPrim(p: Prim, b: Def['box']): Prim {
  switch (p.t) {
    case 'line': return { ...p, a: turnPt(p.a, b), b: turnPt(p.b, b) }
    case 'poly': return { ...p, pts: p.pts.map(q => turnPt(q, b)) }
    case 'region': return { ...p, pts: p.pts.map(q => turnPt(q, b)) }
    case 'arc': return { ...p, c: turnPt(p.c, b), a0: p.a0 + 90 }
    case 'text': { const [x, y] = turnPt([p.x, p.y], b); return { ...p, x, y, ...(p.at ? { at: turnPt(p.at, b) } : {}) } }
  }
}
/** a reflection through the box's rising diagonal (rightwards becomes upwards and upwards rightwards): how a figure
 *  with stand 'swap' stands up for a tall cell. A right triangle with its right angle at the bottom-left keeps it
 *  there, its two legs trading places. The new box is [x, y, h, w]; labels stay upright (they are placed by rule) */
function swapPt(q: Pt, b: Def['box']): Pt { return [b[0] + (b[1] + b[3] - q[1]), b[1] + (b[0] + b[2] - q[0])] }
function swapPrim(p: Prim, b: Def['box']): Prim {
  switch (p.t) {
    case 'line': return { ...p, a: swapPt(p.a, b), b: swapPt(p.b, b) }
    case 'poly': return { ...p, pts: p.pts.map(q => swapPt(q, b)) }
    case 'region': return { ...p, pts: p.pts.map(q => swapPt(q, b)) }
    case 'arc': return { ...p, c: swapPt(p.c, b), a0: -90 - p.a0 - p.sw }
    case 'text': { const [x, y] = swapPt([p.x, p.y], b); return { ...p, x, y, ...(p.at ? { at: swapPt(p.at, b) } : {}) } }
  }
}
/** a drawing stood up for a tall cell: a quarter turn, or the reflection for a figure with stand 'swap' */
const standPrim = (d: Def) => (d.stand === 'swap' ? swapPrim : turnPrim)
const turnDef = (d: Def): Def => ({ ...d, box: [d.box[0], d.box[1], d.box[3], d.box[2]], parts: d.parts.map(p => standPrim(d)(p, d.box)) })
/** does a drawing stand up by the reflection (stand 'swap')? Then it stands up wherever that makes it larger */
export const diagramSwaps = (id: string): boolean => DEFS[id]?.stand === 'swap'
/** width over height of a drawing's lines (design units) */
export function diagramAspect(id: string): number {
  const d = DEFS[id]
  if (!d) return 1
  const xs: number[] = [], ys: number[] = []
  for (const p of d.parts) if (p.t === 'line') { xs.push(p.a[0], p.b[0]); ys.push(p.a[1], p.b[1]) }
  if (!xs.length) return 1
  return (Math.max(...xs) - Math.min(...xs)) / Math.max(1, Math.max(...ys) - Math.min(...ys))
}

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
/** an angle's mark: a disc with a soft fill and its border (w wide) as the arc, masked to its angle with a conic gradient */
function sectorEl(c: Pt, r: number, a0: number, sw: number, w: number, cls: string): HTMLDivElement {
  const e = div(cls)
  const R = r + w / 2
  e.style.left = px(c[0] - R); e.style.top = px(c[1] - R); e.style.width = e.style.height = px(2 * R)
  e.style.borderWidth = px(w)
  e.style.setProperty('mask-image', conic(a0, sw)); e.style.setProperty('-webkit-mask-image', conic(a0, sw))
  return e
}
/** a right-angle square inside its corner (pts: a on one side, the square's far corner, c on the other; the triangle's
 *  vertex is a + c - corner): a box of the square's size tucked against the inner edges of the two sides, so it never
 *  lies over them, its two free sides a w-wide border on a soft fill in its colour (as an angle's wedge) */
function cornerEl(pts: Pt[], w: number, cls: string): HTMLDivElement {
  const [a, b, c] = pts, V: Pt = [a[0] + c[0] - b[0], a[1] + c[1] - b[1]]
  const la = Math.hypot(a[0] - V[0], a[1] - V[1]) || 1, lc = Math.hypot(c[0] - V[0], c[1] - V[1]) || 1
  const u: Pt = [(a[0] - V[0]) / la, (a[1] - V[1]) / la], v: Pt = [(c[0] - V[0]) / lc, (c[1] - V[1]) / lc]
  // the inner corner: half an edge's width in from both sides
  const h = WIDTH.ab / 2, s = (la + lc) / 2
  const e = div('dg-corner ' + cls)
  e.style.left = px(V[0] + (u[0] + v[0]) * h); e.style.top = px(V[1] + (u[1] + v[1]) * h)
  e.style.width = e.style.height = px(s)
  e.style.borderRightWidth = e.style.borderBottomWidth = px(w)
  // the box's own x runs along u and its y along v (mirrored where v turns the other way from u)
  gsap.set(e, { rotation: (Math.atan2(u[1], u[0]) * 180) / Math.PI, scaleY: u[0] * v[1] - u[1] * v[0] < 0 ? -1 : 1, transformOrigin: '0 0' })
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
    case 'poly': {
      if (p.inside && p.part === 'square' && p.pts.length === 3) {
        const e = cornerEl(p.pts, WIDTH.arc + (mark ? MARK_EXTRA : 0), cls); e.dataset.part = p.part; return [e]
      }
      const sides = p.pts.slice(1).map((q, i) => { const e = lineEl(p.pts[i], q, w(p.part), cls); e.dataset.part = p.part; return e })
      if (p.part !== 'square' || p.pts.length !== 3) return sides
      // a right-angle square is filled solid (its fourth corner closes the parallelogram), its two sides on top
      const [a, b, c] = p.pts
      const fill = areaEl([a, b, c, [a[0] + c[0] - b[0], a[1] + c[1] - b[1]]], 'dg-fill ' + cls, box)
      fill.dataset.part = p.part
      return [fill, ...sides]
    }
    case 'arc': { const e = sectorEl(p.c, p.r, p.a0, p.sw, w(p.part), 'dg-wedge ' + cls); e.dataset.part = p.part; return [e] }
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

const words = (p: TextPrim) => T(p.key, p.n !== undefined ? { n: p.n } : undefined)
/** half extents of a label at a size (design units; the display font's bold digits run about 0.62 em wide) */
const extent = (p: TextPrim, size: number) => ({ hw: words(p).length * size * 0.31 + 2, hh: size * 0.5 })

/** a figure: the stage (scaled to its cell), the world inside it in design units, and a layer for the marks */
export class Diagram {
  readonly el = div('dgm')
  readonly world = div('dgm__world')
  readonly marks = div('dgm__marks')
  /** the marks layer under the edges, for wedge and area marks */
  private readonly marksLow = div('dgm__marks')
  readonly def: Def
  readonly els: { prim: Prim; els: HTMLElement[] }[] = []
  /** the marks shown now (amber or green copies of parts, or extra shapes), in the order they were added */
  readonly markParts: { prim: Prim; els: HTMLElement[] }[] = []
  edges: HTMLElement[] = []
  face: HTMLElement | null = null
  private crop: Box = { x: 0, y: 0, w: 1, h: 1 }
  private k = 1
  private texts: { prim: TextPrim; el: HTMLElement; size: number }[] = []
  private centroid: Pt = [0, 0]

  /** turned: stood up for a tall screen (a quarter turn, or the reflection for a figure with stand 'swap') */
  constructor(readonly id: string, readonly turned = false) {
    const raw = DEFS[id]
    if (!raw) throw new Error('Missing diagram ' + id)
    const def = turned ? turnDef(raw) : raw
    this.def = def
    this.el.setAttribute('role', 'img')
    this.el.setAttribute('aria-label', T(def.label))
    this.world.setAttribute('aria-hidden', 'true')
    // one soft glass face behind the triangle's three edges: a single shape, so it never reads as several triangles
    const edge = (k: string) => def.parts.find(p => p.t === 'line' && p.part === k) as { a: Pt } | undefined
    const A = edge('ab'), B = edge('bc'), C = edge('ca')
    if (A && B && C) {
      this.face = areaEl([A.a, B.a, C.a], 'dg-face', def.box); this.world.appendChild(this.face)
      this.centroid = [(A.a[0] + B.a[0] + C.a[0]) / 3, (A.a[1] + B.a[1] + C.a[1]) / 3]
    }
    // filled areas and angle wedges lie under everything else (their marks too), so the edges stay crisp over a
    // wedge and a right-angle square is never covered by the wedge of an angle that shares its corner
    const made = def.parts.map(p => partEls(p, def.box))
    const low = (p: Prim) => p.t === 'region' || p.t === 'arc'
    def.parts.forEach((p, i) => { if (low(p)) made[i].forEach(e => this.world.appendChild(e)) })
    this.world.appendChild(this.marksLow)
    def.parts.forEach((p, i) => { if (!low(p)) made[i].forEach(e => this.world.appendChild(e)) })
    def.parts.forEach((p, i) => {
      const els = made[i]
      this.els.push({ prim: p, els })
      if (p.t === 'line' && (p.part === 'ab' || p.part === 'bc' || p.part === 'ca')) this.edges.push(els[0])
      if (p.t === 'text') this.texts.push({ prim: p, el: els[0], size: p.size })
    })
    this.world.appendChild(this.marks)
    this.el.appendChild(this.world)
    this.placeTexts()
  }

  /** where a label's centre goes at a size */
  private place(p: TextPrim, size: number): Pt {
    const { hw, hh } = extent(p, size)
    const parts = this.def.parts
    if (p.side) {
      const l = parts.find(q => q.t === 'line' && q.part === p.side) as { a: Pt; b: Pt } | undefined
      if (l) {
        const mx = (l.a[0] + l.b[0]) / 2, my = (l.a[1] + l.b[1]) / 2
        const dx = l.b[0] - l.a[0], dy = l.b[1] - l.a[1], len = Math.hypot(dx, dy) || 1
        let nx = -dy / len, ny = dx / len
        if ((mx - this.centroid[0]) * nx + (my - this.centroid[1]) * ny < 0) { nx = -nx; ny = -ny }
        // a tick on this edge (its middle on the line) needs extra room
        const ticked = parts.some(q => q.t === 'line' && q.part === 'tick' && segDist((q.a[0] + q.b[0]) / 2, (q.a[1] + q.b[1]) / 2, l.a, l.b) < 4)
        const gap = p.gap !== undefined ? Math.max(9, p.gap / this.k) : 9
        const d = Math.abs(nx) * hw + Math.abs(ny) * hh + gap + (ticked ? 13 : 0)
        return [mx + nx * d, my + ny * d]
      }
    }
    if (p.angle !== undefined) {
      const a = parts.filter(q => q.t === 'arc')[p.angle] as { c: Pt; r: number; a0: number; sw: number } | undefined
      if (a) {
        const bis = ((a.a0 + a.sw / 2) * Math.PI) / 180, ux = Math.cos(bis), uy = Math.sin(bis)
        const along = Math.abs(ux) * hw + Math.abs(uy) * hh, across = Math.abs(uy) * hw + Math.abs(ux) * hh
        // past the arc, and deep enough into the angle that the label clears both arms
        const d = Math.max(a.r + along + 6, (across + 8) / Math.sin(((a.sw / 2) * Math.PI) / 180))
        return [a.c[0] + ux * d, a.c[1] + uy * d]
      }
    }
    if (p.at) {
      const dx = p.at[0] - this.centroid[0], dy = p.at[1] - this.centroid[1], len = Math.hypot(dx, dy) || 1
      const ux = dx / len, uy = dy / len
      const d = Math.abs(ux) * hw + Math.abs(uy) * hh + 8
      return [p.at[0] + ux * d, p.at[1] + uy * d]
    }
    return [p.x, p.y]
  }
  /** do any two labels' boxes touch, as placed at their current sizes (design units)? */
  private labelsTouch(): boolean {
    const B = this.texts.map(t => { const [x, y] = this.place(t.prim, t.size), e = extent(t.prim, t.size); return { x, y, hw: e.hw, hh: e.hh } })
    for (let i = 0; i < B.length; i++) for (let j = i + 1; j < B.length; j++) {
      const a = B[i], c = B[j]
      if (Math.abs(a.x - c.x) < a.hw + c.hw + 2 && Math.abs(a.y - c.y) < a.hh + c.hh + 1) return true
    }
    return false
  }
  private placeTexts(): void {
    for (const t of this.texts) {
      const [x, y] = this.place(t.prim, t.size)
      t.el.style.left = px(x); t.el.style.top = px(y); t.el.style.fontSize = px(t.size)
    }
  }

  /** the drawn extent in design units (lines, arcs, areas and estimated label boxes), centred across on the triangle */
  bounds(): Box {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    const add = (x: number, y: number, rx = 0, ry = rx) => { x0 = Math.min(x0, x - rx); y0 = Math.min(y0, y - ry); x1 = Math.max(x1, x + rx); y1 = Math.max(y1, y + ry) }
    for (const p of this.def.parts) {
      if (p.t === 'line') { add(p.a[0], p.a[1], 3); add(p.b[0], p.b[1], 3) }
      else if (p.t === 'poly' || p.t === 'region') p.pts.forEach(q => add(q[0], q[1], 3))
      else if (p.t === 'arc') {
        // only the swept part of the arc counts (a whole circle round a corner would leave empty margins)
        add(p.c[0], p.c[1], 3)
        for (let j = 0; j <= 8; j++) { const an = ((p.a0 + (p.sw * j) / 8) * Math.PI) / 180; add(p.c[0] + Math.cos(an) * p.r, p.c[1] + Math.sin(an) * p.r, 3) }
      }
    }
    for (const t of this.texts) {
      const [x, y] = this.place(t.prim, t.size), { hw, hh } = extent(t.prim, t.size)
      add(x, y, hw, hh)
    }
    // the triangle stands on the cell's centre line: the box widens on the narrower side to match the other (unless
    // the whole drawing is to be centred)
    const o = outlineOf(this.def)
    if (o && this.def.centre !== 'all') {
      const xs = o.map(q => q[0]), cx = (Math.min(...xs) + Math.max(...xs)) / 2
      const half = Math.max(cx - x0, x1 - cx)
      x0 = cx - half; x1 = cx + half
    }
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
  }

  /** crop to box (with a slim margin: the drawing fills its cell) */
  /** the stage's crop in design units (after setCrop) */
  get cropBox(): Box { return this.crop }
  setCrop(b: Box): void {
    const pad = Math.max(6, Math.max(b.w, b.h) * 0.02)
    this.crop = { x: b.x - pad, y: b.y - pad, w: b.w + 2 * pad, h: b.h + 2 * pad }
    this.el.style.width = px(this.crop.w); this.el.style.height = px(this.crop.h)
    this.world.style.left = px(-this.crop.x); this.world.style.top = px(-this.crop.y)
  }

  /** scale the stage into a cell, centred; labels stay 22 CSS px or larger (at most 2.2x their drawn size). Returns
   *  the drawing's size on screen, for the recessed screen behind it. */
  fit(cellW: number, cellH: number): { w: number; h: number } {
    // a clear band above and below, so the drawing never touches the question box or the switches
    const gap = Math.min(12, cellH * 0.04)
    const k = Math.max(0.05, Math.min(cellW / this.crop.w, (cellH - 2 * gap) / this.crop.h))
    const w = this.crop.w * k, h = this.crop.h * k
    this.el.style.left = px((cellW - w) / 2); this.el.style.top = px((cellH - h) / 2)
    this.el.style.transform = `scale(${k.toFixed(4)})`
    this.k = k
    // labels 22 CSS px or larger where there is room; where enlarged labels would touch (small angles in a small
    // drawing), they come back down together until they are clear again (never below 80 % of their drawn size)
    let f = 1
    for (let it = 0; it < 14; it++) {
      for (const t of this.texts) t.size = Math.max(t.prim.size * 0.8, Math.min(t.prim.size * 2.2, Math.max(t.prim.size, 22 / k)) * f)
      if (!this.labelsTouch()) break
      f *= 0.9
    }
    this.placeTexts()
    return { w, h }
  }

  /** the triangle's three corners (design units, y down), or null for a figure without one */
  outline(): Pt[] | null { return outlineOf(this.def) }
  /** the triangle's corners on screen (CSS px) as the drawing is laid out now, or null for a figure without one */
  outlineScreen(): Pt[] | null {
    const o = outlineOf(this.def)
    if (!o) return null
    const r = this.el.getBoundingClientRect()
    return o.map(([x, y]) => [r.left + (x - this.crop.x) * this.k, r.top + (y - this.crop.y) * this.k] as Pt)
  }
  /** design units to screen CSS px as laid out now: screen = o + (design - c) * k */
  screenMap(): { ox: number; oy: number; cx: number; cy: number; k: number } {
    const r = this.el.getBoundingClientRect()
    return { ox: r.left, oy: r.top, cx: this.crop.x, cy: this.crop.y, k: this.k }
  }
  /** a design point in px from the stage's own top-left corner (as laid out: no transforms) */
  toStage(x: number, y: number): Pt { return [(x - this.crop.x) * this.k, (y - this.crop.y) * this.k] }

  /** the parts with this name (index picks one, in data order) */
  prims(part: string, index?: number): Prim[] {
    const all = this.def.parts.filter(p => 'part' in p && p.part === part)
    return index === undefined ? all : all.slice(index, index + 1)
  }
  /** a shape given in the drawing's own (unturned) design units, in this drawing's frame */
  local(p: Prim): Prim { const raw = DEFS[this.id]; return this.turned ? standPrim(raw)(p, raw.box) : p }
  /** add a mark (an amber or green copy of a part, or an extra shape) to the marks layer */
  mark(p: Prim, cls: string): HTMLElement[] {
    const els = partEls(p, this.def.box, cls)
    const layer = p.t === 'arc' || p.t === 'region' ? this.marksLow : this.marks
    els.forEach(e => layer.appendChild(e))
    this.markParts.push({ prim: p, els })
    return els
  }
  /** a label by its text key, where and how large it is now shown (e.g. the x of the answer, for its green copy) */
  label(key: string): Prim | undefined {
    const t = this.texts.find(q => q.prim.key === key)
    if (!t) return undefined
    const [x, y] = this.place(t.prim, t.size)
    return { t: 'text', key: t.prim.key, n: t.prim.n, x, y, size: t.size }
  }
  /** a label's own element by its text key (to colour the label itself, rather than draw a copy over it) */
  labelEl(key: string): HTMLElement | undefined { return this.texts.find(q => q.prim.key === key)?.el }
  clearMarks(): void { this.marks.textContent = ''; this.marksLow.textContent = ''; this.markParts.length = 0 }
}

/** distance from (x, y) to the segment a-b */
function segDist(x: number, y: number, a: Pt, b: Pt): number {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1
  const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l2))
  return Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy)
}
