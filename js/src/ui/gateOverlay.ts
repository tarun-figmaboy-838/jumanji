// The maths surface laid over the two real panels of the stopped gate. The panel box is the projected inner face of
// both leaves (grown upward on portrait screens); a dark strip carries the question and a reserved message strip
// sits under it, so hints never shift the figure. G1 and G2 use three equal columns centred over the three switches;
// G3-G8 share one diagram. The switches are the gate's real 3D disks at 25 %, 50 % and 75 % of the viewport width;
// transparent round buttons (at least 48 CSS px) sit exactly over them. Diagrams are drawn with CSS (ui/diagram.ts),
// their words by key, kept at 16 CSS px text or larger.
// Marking animations (second hint and success) draw amber or green copies of the diagram's named parts.
import { PRAISE, type GateData } from '../core/data.ts'
import { Diagram, type Prim } from './diagram.ts'
import type { View } from '../world/view.ts'
import type { GateModel } from '../world/gate.ts'
import { wordSpans, lightWords, type OnWord } from '../audio/voice.ts'
import { gsap, d, DUR, EASE, Motion } from './motion.ts'
import * as THREE from 'three'
import { safeInsets } from './safe.ts'

const HINT = 'is-hint'
const OK = 'is-ok'

type Mark = { fig: number | 'all'; part?: string; index?: number; prim?: Prim; reverse?: boolean }

let measureCtx: CanvasRenderingContext2D | null = null
/** what `lines` lines of `width` hold in one run of text (wrapping wastes some width: past one line, 90 %) */
const msgRoom = (width: number, lines: number): number => width * (lines === 1 ? 1 : lines * 0.9)
/** the least a feedback line may shrink to: 75 % of its size, and 16 CSS px at least */
const msgLeast = (px: number): number => Math.min(1, Math.max(0.75, 16 / px))

export class GateOverlay {
  private root = document.getElementById('gate-ui')!
  private panel!: HTMLElement
  private q!: HTMLElement
  private msg!: HTMLElement
  private msgText!: HTMLElement
  private msgRows = 1
  private fig!: HTMLElement
  private labelsRow!: HTMLElement
  private disksRow!: HTMLElement
  private cells: HTMLElement[] = []
  private labels: HTMLElement[] = []
  private seps: HTMLElement[] = []
  switches: HTMLButtonElement[] = []
  private figs: Diagram[] = []
  private timelines: (gsap.core.Timeline | gsap.core.Tween)[] = []
  private gate: GateData | null = null
  private gateIndex = -1
  private demo = false
  private stacked = false
  private enabled = false
  /** answers already tried and wrong: they stay greyed and cannot be picked again */
  readonly ruledOut = new Set<number>()
  mounted = false
  onPick: ((i: number) => void) | null = null
  /** after every layout: each figure's triangle corners in page px (the gate raises them as blocks) */
  onFigures: ((outlines: [number, number][][]) => void) | null = null

  mount(gate: GateData | null, index: number): void {
    this.unmount()
    this.mounted = true
    this.gate = gate
    this.gateIndex = index
    this.demo = !gate
    const p = document.createElement('div')
    p.className = 'gate-panel' + (this.demo ? ' gate-panel--demo' : '')
    p.innerHTML = `<h2 class="gate-q"><span class="gate-q__text"></span><span class="gate-msg__text" aria-live="polite" hidden></span></h2>
      <div class="gate-fig"></div>
      <div class="gate-labels" aria-hidden="true"></div>
      <div class="gate-disks"></div>`
    this.panel = p
    this.q = p.querySelector('.gate-q__text')!
    this.msg = p.querySelector('.gate-q')!
    this.msgText = p.querySelector('.gate-msg__text')!
    this.fig = p.querySelector('.gate-fig')!
    this.labelsRow = p.querySelector('.gate-labels')!
    this.disksRow = p.querySelector('.gate-disks')!
    if (gate) {
      this.q.textContent = T(gate.question)
      for (const id of gate.diagrams) {
        const cell = document.createElement('div')
        cell.className = 'gate-fig__cell' + (gate.diagrams.length === 1 ? ' gate-fig__cell--wide' : '')
        const fig = new Diagram(id)
        cell.appendChild(fig.el)
        this.fig.appendChild(cell)
        this.cells.push(cell)
        this.figs.push(fig)
      }
      if (gate.diagrams.length === 3) for (let i = 0; i < 2; i++) { const s = document.createElement('i'); s.className = 'gate-sep'; this.fig.appendChild(s); this.seps.push(s) }
    } else {
      this.q.textContent = T('s04Demo')
    }
    const opts = gate ? gate.options : [{ key: 'optA' }, { key: 'optB' }, { key: 'optC' }]
    opts.forEach((o, i) => {
      const text = T(o.key, o.n !== undefined ? { n: o.n } : undefined)
      const b = document.createElement('button')
      b.type = 'button'
      b.className = 'switch'
      b.disabled = true
      b.setAttribute('aria-label', T('switchLabel', { n: i + 1, option: text }))
      b.innerHTML = '<span class="switch__glow"></span><span class="switch__ring"></span>' // no icons: the 3D dome and its ring carry the state
      // the answer value sits on the button's dome
      const lab = document.createElement('span')
      lab.className = 'gate-label switch__label'
      lab.setAttribute('aria-hidden', 'true')
      // a value with a unit sits on two lines on the dome: the number large, the unit small under it
      const m = /^(.*\d)\s+(\p{L}+)$/u.exec(text)
      if (m) {
        lab.classList.add('switch__label--unit')
        const num = document.createElement('b'), unit = document.createElement('small')
        num.textContent = m[1]; unit.textContent = m[2]
        lab.append(num, unit)
      } else lab.textContent = text
      gsap.set(lab, { xPercent: -50, yPercent: -50 }) // centred on the dome at any size
      b.appendChild(lab)
      this.labels.push(lab)
      b.addEventListener('click', e => { e.preventDefault(); if (this.canPick(i)) this.onPick?.(i) })
      gsap.set(b, { xPercent: -50, yPercent: -50 })
      this.disksRow.appendChild(b)
      this.switches.push(b)
    })
    gsap.set(p, { opacity: 0 })
    this.root.appendChild(p)
    this.root.hidden = false
  }

  /** place the panel over the projected gate and the buttons over the 3D disks (also on every resize) */
  layout(view: View, model: GateModel): void {
    if (!this.mounted) return
    const W = view.width, H = view.height
    const ins = safeInsets()
    const sl = ins.l, sr = ins.r, st = ins.t, sb = ins.b
    const z = -model.s + 0.161
    view.camera.updateMatrixWorld()
    const tl = view.project(_a.set(-3.425, 3.343, z))
    const br = view.project(_b.set(3.425, 0.057, z))
    const hudBottom = st + 8 + 48 + 6 // the pause / voice buttons
    let left = Math.max(tl.x, sl + 8), right = Math.min(br.x, W - sr - 8)
    let top = tl.y, bottom = Math.min(br.y, H - sb - 6)
    const portrait = W / H < 0.9
    this.panel.classList.toggle('is-portrait', portrait)
    if (portrait) top = hudBottom // portrait: the panel grows up to the tools, on its own dark glass backing
    // keep clear of the top-right tools when the panel reaches them
    const toolsLeft = W - sr - 14 - 48 * 2 - 10
    top = Math.max(top, right > toolsLeft ? hudBottom : st + 8)
    if (right - left < 200) { left = sl + 8; right = W - sr - 8 }
    const w = right - left, h = bottom - top
    // the disks (already laid out at 25/50/75 % by GateModel.layoutDisks)
    const disks = model.disks.map(dk => { const c = view.project(_a.copy(dk.world)); const e = view.project(_b.copy(dk.world).setX(dk.world.x + dk.r)); return { x: c.x - left, y: c.y - top, r: Math.abs(e.x - c.x) } })
    const rPx = Math.max(...disks.map(k => k.r))
    const btn = Math.max(48, Math.round(rPx * 2 + 10))
    const diskTop = Math.min(...disks.map(k => k.y)) - btn / 2 - 4
    const diskH = Math.max(btn + 6, h - diskTop)
    this.panel.style.width = w + 'px'
    this.panel.style.height = h + 'px'
    this.panel.style.left = left + 'px'
    this.panel.style.top = top + 'px'
    this.panel.style.setProperty('--disk-h', diskH + 'px')
    // the strip reserves one line when every message this gate can show fits on one line, else two (no reflow later)
    // the box's row is reserved for the most lines it will ever need here (question or any feedback), so nothing
    // below it moves when its words change; the box itself fits its words
    const fs = parseFloat(getComputedStyle(this.msg).fontSize) || 20
    this.panel.style.setProperty('--q-h', Math.ceil(fs * (0.3 + 0.56 + 1.2 * this.msgLines()) + 8) + 'px')
    this.fitMsg()
    this.switches.forEach((b, i) => { b.style.width = b.style.height = btn + 'px'; b.style.left = disks[i].x + 'px'; b.style.top = (disks[i].y - (h - diskH)) + 'px' })
    // values on the domes: as large as the dome allows, 16 CSS px at least
    const domePx = (btn - 10) * 0.78
    this.labels.forEach(l => {
      const big = l.querySelector('b'), len = Math.max(2, ((big ?? l).textContent || '').length)
      l.style.fontSize = Math.max(16, Math.min(btn * (big ? 0.36 : 0.34), (domePx * (big ? 1.45 : 1.55)) / len)) + 'px'
    })
    this.panel.style.setProperty('--label-h', '0px')
    // figure cells: three columns centred over the disks, or one shared figure
    const figRect = { w, h: 0 }
    const spacing = disks.length > 1 ? Math.abs(disks[1].x - disks[0].x) : w / 3
    const three = this.cells.length === 3
    this.stacked = three && spacing < 150
    this.fig.classList.toggle('is-stacked', this.stacked)
    requestAnimationFrame(() => {
      if (!this.mounted) return
      this.cropFigures()
      figRect.h = this.fig.clientHeight
      if (three && !this.stacked) {
        this.cells.forEach((c, i) => { c.style.left = disks[i].x + 'px'; c.style.width = spacing * 0.96 + 'px'; c.style.top = '0'; c.style.height = '100%' })
        this.seps.forEach((s, i) => { s.hidden = false; s.style.left = (disks[i].x + disks[i + 1].x) / 2 + 'px' })
      } else if (three) {
        const rowH = figRect.h / 3
        this.cells.forEach((c, i) => { c.style.left = (w / 2 + 14) + 'px'; c.style.width = (w - 64) + 'px'; c.style.top = rowH * i + 'px'; c.style.height = rowH + 'px'; c.dataset.letter = T(this.gate!.options[i].key) })
        this.seps.forEach(s => { s.hidden = true })
      } else if (this.cells.length) {
        const c = this.cells[0]
        c.style.left = w / 2 + 'px'; c.style.width = (w - 16) + 'px'; c.style.top = '0'; c.style.height = '100%'
      }
      this.fitPlates()
      this.cropFigures() // labels grew to their shown size: crop and fit once more
      this.fitPlates()
      this.onFigures?.(this.figureOutlines())
    })
  }
  /** crop each diagram to what it draws (plus a margin). Side-by-side diagrams share one box, so their relative
   *  sizes stay true. */
  private cropFigures(): void {
    if (!this.figs.length) return
    const boxes = this.figs.map(f => f.bounds())
    // one shared box keeps the choices at one scale (Gate 1 compares lengths); stacked on a phone, the angle choices
    // (Gate 2) each fill their own row instead, or they would be too small to read
    if (boxes.length === 1 || (this.stacked && this.gateIndex !== 0)) { this.figs.forEach((f, i) => f.setCrop(boxes[i])); return }
    // one crop size for all (one scale); each crop is centred on its own triangle and shares the bottom line, so the
    // three triangles stand on one baseline, each over its own answer
    const W = Math.max(...boxes.map(b => b.w)), H = Math.max(...boxes.map(b => b.h))
    this.figs.forEach((f, i) => { const b = boxes[i]; f.setCrop({ x: b.x + b.w / 2 - W / 2, y: b.y + b.h - H, w: W, h: H }) })
  }
  /** scale each drawing into its cell and size the recessed screen behind it to the drawing */
  private fitPlates(): void {
    this.figs.forEach((f, i) => {
      const cell = this.cells[i]
      if (!cell || !cell.clientWidth || !cell.clientHeight) return
      const s = f.fit(cell.clientWidth, cell.clientHeight)
      cell.style.setProperty('--pw', s.w.toFixed(0) + 'px')
      cell.style.setProperty('--ph', s.h.toFixed(0) + 'px')
    })
  }
  /** each figure's triangle corners in page px, from the laid-out offsets (no transforms, so an entrance in flight
   *  does not move them) */
  figureOutlines(): [number, number][][] {
    const out: [number, number][][] = []
    const P = this.panel, F = this.fig
    if (P.classList.contains('is-portrait')) return out // the drawing is not over the door: no blocks
    this.figs.forEach((f, i) => {
      const cell = this.cells[i], o = f.outline()
      if (!cell || !o) return
      const x0 = P.offsetLeft + F.offsetLeft + cell.offsetLeft - cell.offsetWidth / 2 + f.el.offsetLeft
      const y0 = P.offsetTop + F.offsetTop + cell.offsetTop + f.el.offsetTop
      out.push(o.map(([x, y]) => { const [sx, sy] = f.toStage(x, y); return [x0 + sx, y0 + sy] as [number, number] }))
    })
    return out
  }
  /** the width one line of the box can hold: the plate's widest box less its angled sides and padding (as styled
   *  now: slimmer on narrow screens) */
  private msgWidth(): number {
    const cs = getComputedStyle(this.msg)
    return this.panel.clientWidth * 0.956 - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0) - 4
  }
  /** lines the box needs at the current width for the longest thing it shows here (question, hints, success). A
   *  feedback line a little longer than the question shrinks to fit the question's lines instead (see fitMsg), so
   *  the figure keeps the room the question leaves it; one much longer still gets its own line. */
  private msgLines(): number {
    const g = this.gate
    const cs = getComputedStyle(this.msg)
    const px = parseFloat(cs.fontSize) || 16
    const ctx = (measureCtx ??= document.createElement('canvas').getContext('2d'))
    if (!ctx) return 2
    const avail = this.msgWidth()
    ctx.font = `700 ${px}px ${getComputedStyle(document.documentElement).getPropertyValue('--display').trim() || cs.fontFamily}`
    // the canvas leaves out the letter-spacing: count each text 5 % wider
    const wide = (text: string, scale = 1) => ctx.measureText(text).width * scale * 1.05
    const lines = (text: string, scale = 1) => Math.ceil(wide(text, scale) / avail)
    const qLines = lines(this.q.textContent ?? '')
    let most = qLines
    if (g) {
      const said = [...g.hints.map(h => T('tryAgainHint', { hint: T(h) })), ...PRAISE.map(p => T(p))]
      const need = Math.max(...said.map(s => wide(s, 0.9) / msgRoom(avail, qLines)))
      if (1 / need < msgLeast(px * 0.9)) for (const s of said) most = Math.max(most, lines(s, 0.9))
    }
    return (this.msgRows = Math.max(1, Math.min(3, most)))
  }
  /** the feedback on show shrinks (to 16 px at least) when it is longer than the box's reserved lines, measured as
   *  laid out, so it never wraps over the figure */
  private fitMsg(): void {
    const t = this.msgText
    if (t.hidden) return
    t.style.setProperty('--msg-fit', '1')
    t.style.whiteSpace = 'nowrap'
    const w = t.offsetWidth
    t.style.whiteSpace = ''
    const room = msgRoom(this.msgWidth(), this.msgRows)
    const fit = w <= room ? 1 : Math.max(msgLeast(parseFloat(getComputedStyle(t).fontSize) || 16), (room / w) * 0.98)
    t.style.setProperty('--msg-fit', fit.toFixed(3))
  }
  /** the panel, then the figure in 180 ms */
  introduce(): Promise<void> {
    return new Promise(res => {
      const tl = gsap.timeline({ onComplete: res })
      tl.fromTo(this.panel, { opacity: 0, y: Motion.reduced ? 0 : 10 }, { opacity: 1, y: 0, duration: d(DUR.NORMAL), ease: EASE.OUT })
      tl.fromTo(this.fig, { opacity: 0, scale: Motion.reduced ? 1 : 0.97 }, { opacity: 1, scale: 1, duration: d(0.18), ease: EASE.OUT })
      tl.fromTo(this.labelsRow, { opacity: 0 }, { opacity: 1, duration: d(0.18), ease: EASE.OUT }, '<')
      // the crystal draws itself in: its three edges, then the face lights up; the value badges pop in
      this.figs.forEach((f, i) => {
        f.edges.forEach((e, k) => tl.fromTo(e, { scaleX: 0 }, { scaleX: 1, duration: d(0.22), ease: 'power1.inOut' }, 0.12 + i * 0.06 + k * 0.08))
        if (f.face) tl.fromTo(f.face, { opacity: 0 }, { opacity: 1, duration: d(0.3), ease: EASE.OUT }, d(0.36 + i * 0.06))
      })
      tl.fromTo(this.labels, { opacity: 0, scale: Motion.reduced ? 1 : 0.6 }, { opacity: 1, scale: 1, duration: d(0.22), ease: 'back.out(2.2)', stagger: d(0.06) }, d(0.3))
      this.timelines.push(tl)
    })
  }
  enable(on: boolean): void {
    this.enabled = on
    this.switches.forEach((b, i) => { b.disabled = !on || this.ruledOut.has(i) })
    if (on && document.activeElement === document.body) { /* keyboard users reach the switches with Tab */ }
  }
  get isEnabled(): boolean { return this.enabled }
  /** this answer can be picked now (enabled, and not already ruled out) */
  canPick(i: number): boolean { return this.enabled && !this.ruledOut.has(i) && i >= 0 && i < this.switches.length }

  /** ONE box: it shows the question, or (in place of the question) what the voice says next: try again + hint, the
   *  solved equation. The box fits its words and takes the state's colour; the swap is a quick fade and settle
   *  (opacity and transform only). `syncFrom`: words from that index on light up with the voice (pass the returned
   *  listener to Voice.say); the words before it (e.g. "Try again.") show at once. */
  message(text: string, kind: 'hint' | 'ok' | 'demo' | 'note', syncFrom = -1): OnWord {
    const dim = wordSpans(this.msgText, text, syncFrom)
    this.swapBox(() => { this.q.hidden = true; this.msgText.hidden = false; this.panel.dataset.state = kind; this.fitMsg() })
    return (i, n) => lightWords(dim, i, n)
  }
  /** the question's words light up as it is read */
  syncQuestion(): OnWord {
    const dim = wordSpans(this.q, this.q.textContent ?? '', 0)
    return (i, n) => lightWords(dim, i, n)
  }
  private swapBox(change: () => void): void {
    const box = this.msg
    gsap.killTweensOf([box, this.q, this.msgText])
    change()
    gsap.set(box, { opacity: 1, scale: 1, x: 0 })
    // the box never blinks: it takes its new colour at once and only its words settle in
    const kind = this.panel.dataset.state
    const tl = gsap.timeline()
    tl.fromTo(kind ? this.msgText : this.q, { opacity: 0.15 }, { opacity: 1, duration: d(0.3), ease: 'power3.out' })
    if (!Motion.reduced && kind === 'ok') tl.to(box, { scale: 1.05, duration: 0.14, ease: 'power2.out', yoyo: true, repeat: 1 }, 0)
    if (!Motion.reduced && kind === 'hint') tl.to(box, { keyframes: [{ x: -6 }, { x: 6 }, { x: -4 }, { x: 3 }, { x: 0 }], duration: 0.4, ease: 'none' }, 0)
    this.timelines.push(tl)
  }

  /** wrong: only the chosen switch compresses 80 ms and returns over 160 ms; its amber ring pulses and stays lit
   *  (with the amber dome) until the next attempt starts. No icons. */
  wrong(i: number): void {
    const b = this.switches[i]
    // ruled out: greyed and no longer pickable (it stays so until the gate is solved)
    this.ruledOut.add(i)
    b.classList.add('is-out')
    this.labels[i]?.classList.add('is-out')
    const glow = b.querySelector('.switch__glow')!
    const tl = gsap.timeline()
    tl.to(b, { scale: 0.9, duration: 0.08, ease: EASE.OUT }).to(b, { scale: 1, duration: 0.16, ease: EASE.OUT })
    tl.fromTo(glow, { opacity: 0 }, { opacity: 1, duration: d(0.12), ease: EASE.OUT, yoyo: true, repeat: 2, repeatDelay: d(0.08) }, 0)
    this.timelines.push(tl)
  }
  /** the next attempt starts: the old amber mark goes */
  clearWrong(): void {
    for (const b of this.switches) {
      const glow = b.querySelector('.switch__glow')!
      gsap.killTweensOf(glow)
      gsap.to(glow, { opacity: 0, duration: d(0.1), ease: EASE.IN })
    }
  }
  /** correct: the green ring locks on over 160 ms (the dome turns green in 3D). No icons. */
  right(i: number): void {
    // the other answers step back
    this.switches.forEach((b, j) => { if (j !== i) b.classList.add('is-faded') })
    this.labels.forEach((l, j) => { if (j !== i) l.classList.add('is-faded') })
    const ring = this.switches[i].querySelector('.switch__ring')!
    const tl = gsap.timeline()
    tl.fromTo(ring, { opacity: 0, scale: Motion.reduced ? 1 : 0.8 }, { opacity: 1, scale: 1, duration: d(0.16), ease: EASE.OUT })
    this.timelines.push(tl)
  }

  // ---------- marks ----------
  private resolve(m: Mark, cls: string): HTMLElement[] {
    const targets = m.fig === 'all' ? this.figs.map((_, i) => i) : [m.fig]
    const out: HTMLElement[] = []
    for (const i of targets) {
      const f = this.figs[i]
      for (let p of m.prim ? [m.prim] : f.prims(m.part!, m.index)) {
        if (m.reverse && p.t === 'line') p = { ...p, a: p.b, b: p.a }
        out.push(...f.mark(p, cls))
      }
    }
    return out
  }
  /** lines draw along their length; arcs, squares and areas grow in */
  private draw(tl: gsap.core.Timeline, marks: Mark[], cls: string, at: number, dur: number): HTMLElement[] {
    const els = marks.flatMap(m => this.resolve(m, cls))
    for (const e of els) {
      if (e.classList.contains('dg-line')) tl.fromTo(e, { scaleX: 0 }, { scaleX: 1, duration: d(dur), ease: 'power1.inOut' }, d(at))
      else tl.fromTo(e, { opacity: 0, scale: Motion.reduced ? 1 : 0.7 }, { opacity: 1, scale: 1, duration: d(dur), ease: EASE.OUT }, d(at))
    }
    return els
  }
  private pulseMarks(tl: gsap.core.Timeline, marks: Mark[], cls: string, at: number): HTMLElement[] {
    const els = marks.flatMap(m => this.resolve(m, cls))
    for (const e of els) {
      gsap.set(e, { opacity: 0 })
      tl.to(e, { opacity: 1, duration: d(0.18), ease: EASE.OUT, yoyo: true, repeat: 4, repeatDelay: d(0.08) }, d(at)) // three pulses, then it stays lit
    }
    return els
  }
  private fadeOut(tl: gsap.core.Timeline, els: HTMLElement[], at: number): void {
    tl.to(els, { opacity: 0, duration: d(0.35), ease: EASE.IN, onComplete: () => els.forEach(e => e.remove()) }, d(at))
  }
  private clearMarks(): void { for (const f of this.figs) f.clearMarks() }

  /** the hint's marking animation on the diagram, on every wrong answer: it points at what to look at (never the
   *  answer); each step starts on the word that names it when the hint is spoken */
  hintMarks(at: (word: string, nth?: number) => number | null = () => null): void {
    const g = this.gateIndex
    // each step starts on the word that names it (the spoken hint), else at its own fixed time
    const on = (word: string, fallback: number, nth = 1) => { const t = at(word, nth); return t === null ? fallback : t }
    this.clearMarks()
    const tl = gsap.timeline()
    this.timelines.push(tl)
    let all: HTMLElement[] = []
    switch (g) {
      case 0: // trace each side across all three triangles in the same order
        { const t0 = on('three', 0); ['ab', 'bc', 'ca'].forEach((part, k) => { all = all.concat(this.draw(tl, [{ fig: 'all', part }], HINT, t0 + k * 0.45, 0.4)) })
        this.fadeOut(tl, all, t0 + 2.2) } break
      case 1: // pulse the angle arcs in every choice equally
        this.pulseMarks(tl, [{ fig: 'all', part: 'arc' }], HINT, on('angles', 0)); break
      case 2: // pulse the square
        this.pulseMarks(tl, [{ fig: 0, part: 'square' }], HINT, on('right', 0)); break
      case 3: // the matching ticks, then both base arcs
        this.pulseMarks(tl, [{ fig: 0, part: 'tick' }], HINT, 0)
        this.pulseMarks(tl, [{ fig: 0, part: 'arc', index: 1 }, { fig: 0, part: 'arc', index: 2 }], HINT, on('divide', 1.0)); break
      case 4: // all three matching ticks together
        this.pulseMarks(tl, [{ fig: 0, part: 'tick' }], HINT, on('side', 0)); break
      case 5: // AB, BD, AD together, then the square at A (the x wedge stays distinct)
        { const t1 = on('whole', 0.7)
        all = this.draw(tl, [{ fig: 0, part: 'ab' }, { fig: 0, prim: { t: 'line', part: 'ab', a: [110, 43], b: [302.258, 154] } }, { fig: 0, part: 'ad' }], HINT, 0, 0.5)
        all = all.concat(this.pulseMarks(tl, [{ fig: 0, part: 'square' }], HINT, t1))
        this.fadeOut(tl, all, t1 + 1.7) } break
      case 6: // the two legs, then the square
        { const t0 = on('6', 0), t1 = Math.max(t0 + 0.6, on('8', 0.6) + 0.5)
        all = this.draw(tl, [{ fig: 0, part: 'ab' }, { fig: 0, part: 'ca' }], HINT, t0, 0.45)
        all = all.concat(this.pulseMarks(tl, [{ fig: 0, part: 'square' }], HINT, t1))
        this.fadeOut(tl, all, t1 + 1.7) } break
      default: // the sloping 13 cm side, then the 5 cm leg
        { const t0 = on('13', 0), t1 = Math.max(t0 + 0.55, on('subtract', 0.55))
        all = this.draw(tl, [{ fig: 0, part: 'bc' }], HINT, t0, 0.45)
        all = all.concat(this.draw(tl, [{ fig: 0, part: 'ab' }], HINT, t1, 0.35))
        this.fadeOut(tl, all, t1 + 1.75) }
    }
  }

  /** the success marking for this gate (stays until the overlay retracts) */
  successMarks(): void {
    const g = this.gateIndex
    const c = this.gate?.correctIndex ?? 0
    this.clearMarks()
    const tl = gsap.timeline()
    this.timelines.push(tl)
    switch (g) {
      case 0: { // three edge glints meet at the apex
        this.draw(tl, [{ fig: c, part: 'ab' }, { fig: c, part: 'bc', reverse: true }, { fig: c, part: 'ca' }], OK, 0, 0.36)
        const f = this.figs[c]
        const [ab, bc, ca] = (['ab', 'bc', 'ca'].map(k => f.prims(k)[0]) as { a: [number, number]; b: [number, number] }[])
        if (!ab || !bc || !ca) break
        const mid = (l: { a: [number, number]; b: [number, number] }) => ({ x: (l.a[0] + l.b[0]) / 2, y: (l.a[1] + l.b[1]) / 2 })
        const apex = { x: ab.b[0], y: ab.b[1] }
        ;[mid(ab), mid(bc), mid(ca)].forEach((s, k) => {
          const dot = document.createElement('div')
          dot.className = 'dg-dot'
          f.marks.appendChild(dot)
          gsap.set(dot, { x: s.x, y: s.y, opacity: 0 })
          tl.to(dot, { opacity: 1, duration: d(0.06) }, d(0.18 + k * 0.12))
          tl.to(dot, { x: apex.x, y: apex.y, duration: d(0.3), ease: 'power2.in' }, d(0.18 + k * 0.12))
          tl.to(dot, { opacity: 0, scale: 1.8, duration: d(0.25), ease: EASE.OUT }, d(0.5 + k * 0.12))
        })
        break
      }
      case 1: // pair the equal arcs
        this.draw(tl, [{ fig: c, part: 'arc', index: 0 }], OK, 0, 0.25)
        this.draw(tl, [{ fig: c, part: 'arc', index: 2 }], OK, 0.32, 0.25); break
      case 2: // the square lights, then the side opposite it (no line across the triangle: it would split it in two)
        this.draw(tl, [{ fig: 0, part: 'square' }], OK, 0, 0.25)
        this.draw(tl, [{ fig: 0, part: 'ca' }], OK, 0.25, 0.35); break
      case 3: // two matching arc sweeps at the base in 350 ms
        this.draw(tl, [{ fig: 0, part: 'arc', index: 1 }, { fig: 0, part: 'arc', index: 2 }], OK, 0, 0.35); break
      case 4: // trace the perimeter once over 0.6 s
        this.draw(tl, [{ fig: 0, part: 'ab' }], OK, 0, 0.2)
        this.draw(tl, [{ fig: 0, part: 'bc' }], OK, 0.2, 0.2)
        this.draw(tl, [{ fig: 0, part: 'ca' }], OK, 0.4, 0.2); break
      case 5: // the x wedge between AD and AC fills green
        this.draw(tl, [{ fig: 0, part: 'arc' }], OK, 0, 0.35); break
      case 6: // each leg, then the slanted side, in 0.55 s
        this.draw(tl, [{ fig: 0, part: 'ab' }], OK, 0, 0.18)
        this.draw(tl, [{ fig: 0, part: 'ca' }], OK, 0.18, 0.18)
        this.draw(tl, [{ fig: 0, part: 'bc' }], OK, 0.36, 0.19); break
      default: { // accent x along the horizontal top edge
        this.draw(tl, [{ fig: 0, part: 'ca' }], OK, 0, 0.4)
        const x = this.figs[0]?.label('varX')
        if (x) this.draw(tl, [{ fig: 0, prim: x }], OK, 0.2, 0.3)
      }
    }
  }

  /** draw the overlay back into the gate over 160 ms */
  retract(model: GateModel): Promise<void> {
    this.enable(false)
    return new Promise(res => {
      const k = { v: 0 }
      const tl = gsap.timeline({ onComplete: res })
      tl.to(this.panel, { opacity: 0, scale: Motion.reduced ? 1 : 0.96, transformOrigin: '50% 60%', duration: d(0.16), ease: EASE.IN })
      tl.to(k, { v: 1, duration: d(0.16), ease: EASE.IN, onUpdate: () => model.retractDisks(k.v) }, 0)
      this.timelines.push(tl)
    })
  }
  unmount(): void {
    for (const t of this.timelines) t.kill()
    this.timelines = []
    if (this.panel) gsap.killTweensOf([this.panel, this.fig, this.labelsRow, this.msgText, this.msg])
    this.root.textContent = ''
    this.root.hidden = true
    this.cells = []; this.labels = []; this.seps = []; this.switches = []; this.figs = []
    this.enabled = false
    this.ruledOut.clear()
    this.mounted = false
    this.gate = null
  }
  /** for the demo: the middle button reads "pressed" */
  pressVisual(i: number): void {
    const b = this.switches[i]
    if (!b) return
    this.timelines.push(gsap.timeline().to(b, { scale: 0.9, duration: 0.08, ease: EASE.OUT }).to(b, { scale: 1, duration: 0.16, ease: EASE.OUT }))
  }
}
const _a = new THREE.Vector3(), _b = new THREE.Vector3()
