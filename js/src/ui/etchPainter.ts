// Mirrors the gate overlay's layout into the wall's engraving (js/src/world/etch.ts). The overlay's HTML stays the
// layout engine and the accessible copy (screen readers, focus, the answer buttons' hit areas), but it is not drawn:
// the words, the drawings' lines, labels and areas are cut into the crystal at exactly the places the layout gives
// them. A bake runs only when the content or the layout changes (new words, a hint's marks, a resize); every frame
// copies each element's colour, opacity and drawn-in progress into the engraving's state.
import { Etch, idStyle, ETCH_IDS, type WallMap } from '../world/etch.ts'
import type { Diagram, Prim, Pt } from './diagram.ts'
import { gsap } from './motion.ts'

type Kind = 'text' | 'stroke' | 'fill' | 'face' | 'arc' | 'frame'
/** style: 0 a cut (words) or a full pane, 1 a crystal line (and only a faint tint where it is an area) */
interface Entry { ns: 0 | 1; id: number; el: Element; kind: Kind; key: string; rgb: [number, number, number]; under: number; style: number }

/** what the painter reads from the overlay */
export interface EtchSource {
  panel: HTMLElement
  q: HTMLElement
  msg: HTMLElement
  showing: 'q' | 'msg'
  figs: Diagram[]
  cells: HTMLElement[]
  stacked: boolean
  /** screen to wall map and the screen's CSS px per wall metre */
  map: WallMap
  ppm: number
  /** wall-local rectangles (x0, y0, x1, y1) of the top line and of the drawings */
  textRect: [number, number, number, number]
  figRect: [number, number, number, number]
}

/** stroke widths in design units, by part (as the drawings use them); marks draw 3 wider */
const WIDTH: Record<string, number> = { ab: 6, bc: 6, ca: 6, ad: 6, tick: 5, square: 5, arc: 4.5, leader: 3 }
const FACE_RGB: [number, number, number] = [0.62, 0.86, 1]
/** the top line's corner brackets: the readout frame in the structure cyan (#7FE6FF) */
const FRAME_RGB: [number, number, number] = [0.5, 0.9, 1]
const DPR = () => Math.min(2, Math.max(1, window.devicePixelRatio || 1))

function parseRgb(s: string): [number, number, number] {
  const m = /rgba?\(([^)]+)\)/.exec(s)
  if (!m) return [1, 1, 1]
  const v = m[1].split(/[ ,/]+/).filter(Boolean).map(Number)
  return [(v[0] ?? 255) / 255, (v[1] ?? 255) / 255, (v[2] ?? 255) / 255]
}
/** vertical offset an element's own animated transform adds (a dimmed word's drop, a fading layer's rise) */
function ty(el: Element): number {
  const t = getComputedStyle(el).transform
  if (!t || t === 'none') return 0
  const m = /matrix\(([^)]+)\)/.exec(t)
  return m ? Number(m[1].split(',')[5]) || 0 : 0
}

export class EtchPainter {
  private entries: Entry[] = []
  private dirty = true
  private active: HTMLElement | null = null
  private obs = new MutationObserver(() => { this.dirty = true })

  attach(panel: HTMLElement): void { this.obs.disconnect(); this.obs.observe(panel, { childList: true, subtree: true, characterData: true }); this.dirty = true; this.active = null }
  detach(): void { this.obs.disconnect(); this.entries = []; this.active = null }
  invalidate(): void { this.dirty = true }

  /** once a frame while a gate is up: bake if needed, then copy the live state */
  frame(etch: Etch, src: EtchSource): void {
    const active = this.pickActive(src)
    if (active !== this.active) { this.active = active; this.dirty = true }
    if (this.dirty) { this.dirty = false; this.bake(etch, src) }
    this.sync(etch, src)
  }

  /** the top line shows one layer at a time: the one fading or shown (both at 0 between them: the one coming) */
  private pickActive(src: EtchSource): HTMLElement {
    const op = (e: HTMLElement) => (e.style.visibility === 'hidden' ? 0 : e.style.opacity === '' ? 1 : Number(e.style.opacity))
    const a = op(src.q), b = op(src.msg)
    if (a > 0.001 && b <= 0.001) return src.q
    if (b > 0.001 && a <= 0.001) return src.msg
    return src.showing === 'q' ? src.q : src.msg
  }

  private bake(etch: Etch, src: EtchSource): void {
    this.entries = []
    const ppm = src.ppm * DPR() * 1.5
    etch.density = DPR()
    // ---- the top line: every word cut where the layout put it
    const t = src.textRect
    const c0 = etch.begin(0, t[0], t[1], t[2], t[3], ppm, src.map)
    let id = 0
    const layer = this.active ?? src.q
    const lift = ty(layer)
    const words = { l: Infinity, t: Infinity, r: -Infinity, b: -Infinity }
    this.textNodes(layer).forEach(tn => {
      const el = tn.parentElement!
      this.paintWords(c0, tn, el, id, ty(el) + lift, words)
      this.entries.push({ ns: 0, id, el, kind: 'text', key: '', rgb: [1, 1, 1], under: -1, style: 0 })
      id = (id + 1) % ETCH_IDS
    })
    // the readout frame: four crystal corner brackets round the words, inside the layer's own rectangle
    if (words.r > words.l) {
      const m = src.map, sx = (wx: number) => (wx - m.bx) / m.ax, sy = (wy: number) => (wy - m.by) / m.ay
      const X0 = Math.min(sx(t[0]), sx(t[2])) + 3, X1 = Math.max(sx(t[0]), sx(t[2])) - 3
      const Y0 = Math.min(sy(t[1]), sy(t[3])) + 3, Y1 = Math.max(sy(t[1]), sy(t[3])) - 3
      const fs = parseFloat(getComputedStyle(layer).fontSize) || 24
      const l = Math.max(X0, words.l - fs * 0.75), r = Math.min(X1, words.r + fs * 0.75)
      const tp = Math.max(Y0, words.t - fs * 0.22), bt = Math.min(Y1, words.b + fs * 0.22)
      const arm = Math.min(fs * 0.62, (bt - tp) * 0.42), lw = Math.max(2.2, fs * 0.075)
      const i = id
      this.entries.push({ ns: 0, id: i, el: layer, kind: 'frame', key: 'frame', rgb: FRAME_RGB, under: -1, style: 1 })
      id = (id + 1) % ETCH_IDS
      c0.strokeStyle = idStyle(i, 0); c0.lineWidth = lw; c0.lineCap = 'square'; c0.lineJoin = 'miter'
      for (const [x, y, dx, dy] of [[l, tp, 1, 1], [r, tp, -1, 1], [l, bt, 1, -1], [r, bt, -1, -1]]) {
        c0.beginPath(); c0.moveTo(x, y + dy * arm); c0.lineTo(x, y); c0.lineTo(x + dx * arm, y); c0.stroke()
      }
    }
    etch.end(0)
    // ---- the drawings: lines and labels cut, areas frosted
    const f = src.figRect
    const c1 = etch.begin(1, f[0], f[1], f[2], f[3], ppm, src.map)
    const c2 = etch.begin(2, f[0], f[1], f[2], f[3], ppm, src.map)
    id = 0
    const idOf = new Map<Element, number>()
    const next: Next = (el, kind, under, style = kind === 'stroke' || kind === 'arc' ? 1 : 0) => {
      const i = id
      this.entries.push({ ns: 1, id: i, el, kind, key: '', rgb: [1, 1, 1], under: under ? idOf.get(under) ?? -1 : -1, style })
      idOf.set(el, i)
      id = (id + 1) % ETCH_IDS
      return i
    }
    src.figs.forEach((fig, fi) => {
      const m = fig.screenMap()
      const S = (q: Pt): Pt => [m.ox + (q[0] - m.cx) * m.k, m.oy + (q[1] - m.cy) * m.k]
      const outline = fig.outline()
      if (fig.face && outline) { const i = next(fig.face, 'face'); fillPoly(c2, outline.map(S), i) }
      // angle arcs first, so the sides are cut over their ends and an arc never crosses a side
      const arcsFirst = [...fig.els].sort((u, v) => Number(v.prim.t === 'arc') - Number(u.prim.t === 'arc'))
      for (const { prim, els } of arcsFirst) this.paintPrim(c1, c2, prim, els, S, m.k, false, next)
      // a mark copied from a part: where it is hidden or not drawn in yet, that part shows. A mark that has faded out
      // and been removed is not cut again (cut over its part with nothing to show, it would hide the part's line)
      for (const { prim, els } of fig.markParts) if (els.some(e => e.isConnected)) this.paintPrim(c1, c2, prim, els, S, m.k, true, next, fig.els.find(e => samePrim(e.prim, prim))?.els)
      fig.el.querySelectorAll<HTMLElement>('.dg-text').forEach(el => {
        const tn = this.textNodes(el)[0]
        if (!tn) return
        const i = next(el, 'text')
        this.paintWords(c1, tn, el, i, 0)
      })
      // portrait: each stacked field's letter in a ring to its left
      const cell = src.cells[fi]
      if (src.stacked && cell?.dataset.tag) {
        const r = cell.getBoundingClientRect()
        const cx = r.left - 16, cy = r.top + r.height / 2
        const i = next(cell, 'text')
        c1.strokeStyle = c1.fillStyle = idStyle(i, 0)
        c1.lineWidth = 2
        c1.beginPath(); c1.arc(cx, cy, 13, 0, Math.PI * 2); c1.stroke()
        c1.font = '700 16px Inter, system-ui, sans-serif'
        c1.textAlign = 'center'; c1.textBaseline = 'middle'
        c1.fillText(cell.dataset.tag, cx, cy + 1)
        c1.textAlign = 'left'; c1.textBaseline = 'alphabetic'
      }
    })
    etch.end(1); etch.end(2)
  }

  private textNodes(root: Element): Text[] {
    const out: Text[] = []
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    for (let n = w.nextNode(); n; n = w.nextNode()) if ((n as Text).data.trim() && n.parentElement && !n.parentElement.closest('.gate-measure')) out.push(n as Text)
    return out
  }

  /** each word of a text node at its laid-out box (less any animated vertical offset), in its own font */
  private paintWords(ctx: CanvasRenderingContext2D, tn: Text, el: HTMLElement, id: number, dy: number, ext?: { l: number; t: number; r: number; b: number }): void {
    const st = getComputedStyle(el)
    const box = el.getBoundingClientRect()
    const scale = el.offsetWidth > 0 ? box.width / el.offsetWidth : 1
    const fs = parseFloat(st.fontSize) * (isFinite(scale) && scale > 0 ? scale : 1)
    ctx.font = `${st.fontStyle} ${st.fontWeight} ${fs.toFixed(2)}px ${st.fontFamily}`
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'
    ctx.fillStyle = idStyle(id)
    const asc = ctx.measureText('Hg').fontBoundingBoxAscent
    const range = document.createRange()
    const re = /\S+/g
    for (let mm = re.exec(tn.data); mm; mm = re.exec(tn.data)) {
      range.setStart(tn, mm.index); range.setEnd(tn, mm.index + mm[0].length)
      const r = range.getClientRects()[0]
      if (!r) continue
      ctx.fillText(mm[0], r.left, r.top - dy + asc)
      if (ext) { ext.l = Math.min(ext.l, r.left); ext.r = Math.max(ext.r, r.right); ext.t = Math.min(ext.t, r.top - dy); ext.b = Math.max(ext.b, r.bottom - dy) }
    }
  }

  /** one part of a drawing: strokes cut (each drawing in from its start), wedges and areas frosted with an outline */
  private paintPrim(c1: CanvasRenderingContext2D, c2: CanvasRenderingContext2D, p: Prim, els: HTMLElement[], S: (q: Pt) => Pt, k: number, mark: boolean, next: Next, base?: HTMLElement[]): void {
    // a mark (a hint's amber, a right answer's green) is a rod cut in its own colour (style MARK_STYLE), not near-white
    const ms = mark ? MARK_STYLE : undefined
    // never thinner than 3.4 CSS px, so every line reads clearly at any size
    const w = Math.max(3.4, ((('part' in p) ? WIDTH[p.part] : 5) ?? 5) * k * 1.12) + (mark ? Math.max(2, 3 * k) : 0)
    switch (p.t) {
      case 'line': if (els[0]) strokeSeg(c1, S(p.a), S(p.b), w, next(els[0], 'stroke', base?.[0], ms)); break
      case 'poly': {
        let j = 0
        // a right-angle square is its two shiny sides only (no filled block)
        if (p.part === 'square' && p.pts.length === 3 && els.length === 3) j = 1
        p.pts.slice(1).forEach((q, i) => { const el = els[j + i]; if (el) strokeSeg(c1, S(p.pts[i]), S(q), w, next(el, 'stroke', base?.[j + i], ms)) })
        break
      }
      case 'arc': {
        if (!els[0]) break
        // the angle: a soft fill in its colour (frosted layer, tinted) under one shiny crystal arc line
        const c = S(p.c), r = p.r * k, a0 = (p.a0 * Math.PI) / 180, a1 = ((p.a0 + p.sw) * Math.PI) / 180
        if (!mark) {
          c2.fillStyle = idStyle(next(els[0], 'fill', base?.[0], 1))
          c2.beginPath(); c2.moveTo(c[0], c[1]); c2.arc(c[0], c[1], r, a0, a1); c2.closePath(); c2.fill()
        }
        const i = next(els[0], 'arc', base?.[0], ms)
        const lw = Math.max(3, 4.5 * k * 1.1) + (mark ? Math.max(2, 3 * k) : 0)
        // kept inside its angle: cut off square where it meets each side, never poking out past them
        c1.save()
        c1.beginPath(); c1.moveTo(c[0], c[1]); c1.arc(c[0], c[1], r + lw, a0, a1); c1.closePath(); c1.clip()
        c1.strokeStyle = idStyle(i, 0); c1.lineWidth = lw; c1.lineCap = 'butt'
        c1.beginPath(); c1.arc(c[0], c[1], r, a0 - 0.2, a1 + 0.2); c1.stroke()
        c1.restore()
        break
      }
      case 'region': if (els[0]) fillPoly(c2, p.pts.map(S), next(els[0], 'fill', base?.[0])); break
      default: break
    }
  }

  /** every frame: each element's colour, opacity (its own and its containers', up to the panel) and drawn-in part */
  private sync(etch: Etch, src: EtchSource): void {
    for (const e of this.entries) {
      // gone (until the next bake): hidden, and a mark's part shows through where it was cut
      if (!e.el.isConnected) { etch.set(e.ns, e.id, 0, 0, 0, 0, 0, e.under); continue }
      let a = 1
      for (let n: Element | null = e.el; n && n !== src.panel.parentElement; n = n.parentElement) {
        const s = (n as HTMLElement).style
        if (s.visibility === 'hidden') { a = 0; break }
        if (s.opacity !== '') a *= Number(s.opacity)
      }
      if (a > 0) {
        const cs = e.kind === 'text' ? getComputedStyle(e.el) : null
        if (cs) a *= Number(cs.opacity)
        const key = e.el.className + '|' + ((e.el.closest('.gate-msg') as HTMLElement | null)?.dataset.state ?? '')
        if (key !== e.key) {
          e.key = key
          const st = cs ?? getComputedStyle(e.el)
          e.rgb = e.kind === 'frame' ? FRAME_RGB : e.kind === 'face' ? FACE_RGB : e.kind === 'text' ? parseRgb(st.color) : e.el.classList.contains('dg-region') ? parseRgb(st.backgroundColor) : parseRgb(st.color)
        }
      }
      const tr = e.kind === 'stroke' ? Number(gsap.getProperty(e.el, 'scaleX')) : 1
      etch.set(e.ns, e.id, e.rgb[0], e.rgb[1], e.rgb[2], a, isFinite(tr) ? tr : 1, e.under, e.style)
    }
    etch.flush()
  }
}

type Next = (el: Element, kind: Kind, under?: Element, style?: number) => number
/** the style of a mark's rod: still a crystal line (over 0.5), told apart in the shader (under 0.9) */
const MARK_STYLE = 0.75
/** the same part of a drawing (a mark's line may run the other way) */
function samePrim(a: Prim, b: Prim): boolean {
  if (a.t !== b.t || !('part' in a) || !('part' in b) || a.part !== b.part) return false
  const eq = (u: Pt, v: Pt) => Math.abs(u[0] - v[0]) < 0.01 && Math.abs(u[1] - v[1]) < 0.01
  if (a.t === 'line' && b.t === 'line') return (eq(a.a, b.a) && eq(a.b, b.b)) || (eq(a.a, b.b) && eq(a.b, b.a))
  if (a.t === 'poly' && b.t === 'poly') return a.pts.length === b.pts.length && a.pts.every((q, i) => eq(q, b.pts[i]))
  if (a.t === 'arc' && b.t === 'arc') return eq(a.c, b.c) && Math.abs(a.a0 - b.a0) < 0.01
  return false
}
function strokeSeg(ctx: CanvasRenderingContext2D, a: Pt, b: Pt, w: number, id: number): void {
  const g = ctx.createLinearGradient(a[0], a[1], b[0], b[1])
  g.addColorStop(0, idStyle(id, 0)); g.addColorStop(1, idStyle(id, 1))
  ctx.strokeStyle = g
  ctx.lineWidth = w
  ctx.lineCap = 'round'
  ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke()
}
function fillPoly(ctx: CanvasRenderingContext2D, pts: Pt[], id: number): void {
  if (pts.length < 3) return
  ctx.fillStyle = idStyle(id)
  ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1])
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1])
  ctx.closePath(); ctx.fill()
}
