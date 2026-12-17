// The maths surface laid over the two real panels of the stopped gate. The panel box is the projected inner face of
// both leaves (grown upward on portrait screens); a dark strip carries the question and a reserved message strip
// sits under it, so hints never shift the figure. G1 and G2 use three equal columns centred over the three switches;
// G3-G8 share one diagram. The switches are the gate's real 3D disks at 25 %, 50 % and 75 % of the viewport width;
// transparent round buttons (at least 48 CSS px) sit exactly over them. Diagram SVGs are sanitised, scoped to the
// question, given their words by key, and kept at 16 CSS px text or larger.
// Marking animations (second hint and success) draw amber or green copies of the diagram's data-part paths.
import { diagramSource, type GateData } from '../core/data.ts'
import type { View } from '../world/view.ts'
import type { GateModel } from '../world/gate.ts'
import { gsap, enter, exit, d, drawPath, DUR, EASE, Motion } from './motion.ts'
import * as THREE from 'three'
import { safeInsets } from './safe.ts'

const SVGNS = 'http://www.w3.org/2000/svg'
const CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.2 4.2L19 7"/></svg>'
const HINT = 'var(--hint)'
const OK = '#8CF5C3'

type Mark = { svg: number | 'all'; part?: string; index?: number; d?: string; reverse?: boolean }

function sanitise(src: string): SVGSVGElement {
  const doc = new DOMParser().parseFromString(src, 'image/svg+xml')
  const svg = doc.documentElement as unknown as SVGSVGElement
  if (svg.nodeName !== 'svg') throw new Error('bad diagram')
  svg.querySelectorAll('script, foreignObject, style, image, a').forEach(n => n.remove())
  const walk = (el: Element) => {
    for (const a of Array.from(el.attributes)) {
      const n = a.name.toLowerCase()
      if (n.startsWith('on') || ((n === 'href' || n === 'xlink:href') && !a.value.startsWith('#'))) el.removeAttribute(a.name)
    }
    for (const c of Array.from(el.children)) walk(c)
  }
  walk(svg)
  return document.importNode(svg, true) as SVGSVGElement
}
function reverseLine(dAttr: string): string {
  const m = dAttr.match(/^M\s*([-\d.]+)[ ,]([-\d.]+)\s*L\s*([-\d.]+)[ ,]([-\d.]+)$/)
  return m ? `M${m[3]},${m[4]} L${m[1]},${m[2]}` : dAttr
}

export class GateOverlay {
  private root = document.getElementById('gate-ui')!
  private panel!: HTMLElement
  private q!: HTMLElement
  private msg!: HTMLElement
  private msgText!: HTMLElement
  private fig!: HTMLElement
  private labelsRow!: HTMLElement
  private disksRow!: HTMLElement
  private cells: HTMLElement[] = []
  private labels: HTMLElement[] = []
  private seps: HTMLElement[] = []
  switches: HTMLButtonElement[] = []
  private svgs: SVGSVGElement[] = []
  private marks: SVGGElement[] = []
  private timelines: (gsap.core.Timeline | gsap.core.Tween)[] = []
  private gate: GateData | null = null
  private gateIndex = -1
  private demo = false
  private compact = false
  private stacked = false
  private enabled = false
  mounted = false
  onPick: ((i: number) => void) | null = null

  mount(gate: GateData | null, index: number): void {
    this.unmount()
    this.mounted = true
    this.gate = gate
    this.gateIndex = index
    this.demo = !gate
    const p = document.createElement('div')
    p.className = 'gate-panel' + (this.demo ? ' gate-panel--demo' : '')
    p.innerHTML = `<h2 class="gate-q"><span class="gate-q__text"></span></h2>
      <div class="gate-msg" aria-live="polite"><span class="gate-msg__text"></span></div>
      <div class="gate-fig"></div>
      <div class="gate-labels" aria-hidden="true"></div>
      <div class="gate-disks"></div>`
    this.panel = p
    this.q = p.querySelector('.gate-q__text')!
    this.msg = p.querySelector('.gate-msg')!
    this.msgText = p.querySelector('.gate-msg__text')!
    this.fig = p.querySelector('.gate-fig')!
    this.labelsRow = p.querySelector('.gate-labels')!
    this.disksRow = p.querySelector('.gate-disks')!
    if (gate) {
      this.q.textContent = T(gate.question)
      for (const file of gate.diagrams) {
        const cell = document.createElement('div')
        cell.className = 'gate-fig__cell' + (gate.diagrams.length === 1 ? ' gate-fig__cell--wide' : '')
        const svg = sanitise(diagramSource(file))
        svg.setAttribute('focusable', 'false')
        svg.setAttribute('preserveAspectRatio', 'xMidYMid meet')
        I18n.applyStatic(svg)
        const g = document.createElementNS(SVGNS, 'g') as SVGGElement
        g.setAttribute('class', 'marks')
        svg.appendChild(g)
        cell.appendChild(svg)
        this.fig.appendChild(cell)
        this.cells.push(cell)
        this.svgs.push(svg)
        this.marks.push(g)
      }
      if (gate.diagrams.length === 3) for (let i = 0; i < 2; i++) { const s = document.createElement('i'); s.className = 'gate-sep'; this.fig.appendChild(s); this.seps.push(s) }
    } else {
      this.q.textContent = T('s04Demo')
    }
    const opts = gate ? gate.options : [{ key: 'optA' }, { key: 'optB' }, { key: 'optC' }]
    opts.forEach((o, i) => {
      const text = T(o.key, o.n !== undefined ? { n: o.n } : undefined)
      const lab = document.createElement('span')
      lab.className = 'gate-label'
      lab.textContent = text
      this.labelsRow.appendChild(lab)
      this.labels.push(lab)
      const b = document.createElement('button')
      b.type = 'button'
      b.className = 'switch'
      b.disabled = true
      b.setAttribute('aria-label', T('switchLabel', { n: i + 1, option: text }))
      b.innerHTML = `<span class="switch__glow"></span><span class="switch__ring"></span><span class="switch__mark">${CHECK}</span>`
      b.addEventListener('click', e => { e.preventDefault(); if (this.enabled) this.onPick?.(i) })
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
    this.compact = h < 430
    this.panel.classList.toggle('is-compact', this.compact)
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
    this.panel.style.setProperty('--msg-h', (this.compact ? 2.7 : 2.9) + 'em')
    this.switches.forEach((b, i) => { b.style.width = b.style.height = btn + 'px'; b.style.left = disks[i].x + 'px'; b.style.top = (disks[i].y - (h - diskH)) + 'px' })
    this.labels.forEach((l, i) => { l.style.left = disks[i].x + 'px' })
    // figure cells: three columns centred over the disks, or one shared figure
    const figRect = { w, h: 0 }
    const spacing = disks.length > 1 ? Math.abs(disks[1].x - disks[0].x) : w / 3
    const three = this.cells.length === 3
    this.stacked = three && spacing < 150
    this.fig.classList.toggle('is-stacked', this.stacked)
    requestAnimationFrame(() => {
      if (!this.mounted) return
      figRect.h = this.fig.clientHeight
      if (three && !this.stacked) {
        this.cells.forEach((c, i) => { c.style.left = disks[i].x + 'px'; c.style.width = spacing * 0.96 + 'px'; c.style.top = '0'; c.style.height = '100%' })
        this.seps.forEach((s, i) => { s.hidden = false; s.style.left = (disks[i].x + disks[i + 1].x) / 2 + 'px' })
      } else if (three) {
        const rowH = figRect.h / 3
        this.cells.forEach((c, i) => { c.style.left = (w / 2 + 14) + 'px'; c.style.width = Math.min(w - 64, rowH * 1.9) + 'px'; c.style.top = rowH * i + 'px'; c.style.height = rowH + 'px'; c.dataset.letter = T(this.gate!.options[i].key) })
        this.seps.forEach(s => { s.hidden = true })
      } else if (this.cells.length) {
        const c = this.cells[0]
        c.style.left = w / 2 + 'px'; c.style.width = (w - 16) + 'px'; c.style.top = '0'; c.style.height = '100%'
      }
      this.fitText()
    })
  }
  /** keep diagram words at 16 CSS px or more (at most 1.5x their drawn size) */
  private fitText(): void {
    for (const svg of this.svgs) {
      const vb = svg.viewBox.baseVal
      const r = svg.getBoundingClientRect()
      if (!vb || !vb.width || !r.width) continue
      const scale = Math.min(r.width / vb.width, r.height / vb.height)
      svg.querySelectorAll('text').forEach(t => {
        const base = parseFloat(t.dataset.fs || t.getAttribute('font-size') || '28')
        t.dataset.fs = String(base)
        const want = Math.min(base * 1.5, Math.max(base, 16 / scale))
        t.setAttribute('font-size', want.toFixed(1))
      })
    }
  }

  /** the panel, then the figure in 180 ms */
  introduce(): Promise<void> {
    return new Promise(res => {
      const tl = gsap.timeline({ onComplete: res })
      tl.fromTo(this.panel, { opacity: 0, y: Motion.reduced ? 0 : 10 }, { opacity: 1, y: 0, duration: d(DUR.NORMAL), ease: EASE.OUT })
      tl.fromTo(this.fig, { opacity: 0, scale: Motion.reduced ? 1 : 0.97 }, { opacity: 1, scale: 1, duration: d(0.18), ease: EASE.OUT })
      tl.fromTo(this.labelsRow, { opacity: 0 }, { opacity: 1, duration: d(0.18), ease: EASE.OUT }, '<')
      this.timelines.push(tl)
    })
  }
  enable(on: boolean): void {
    this.enabled = on
    for (const b of this.switches) b.disabled = !on
    if (on && document.activeElement === document.body) { /* keyboard users reach the switches with Tab */ }
  }
  get isEnabled(): boolean { return this.enabled }

  /** one message at a time in the reserved strip */
  message(text: string, kind: 'hint' | 'ok' | 'demo' | 'note'): void {
    const el = this.msgText
    gsap.killTweensOf(el)
    this.msg.classList.remove('is-hint', 'is-ok', 'is-demo', 'is-note')
    this.msg.classList.add('is-' + kind)
    el.textContent = text
    enter(el, { y: 6, dur: DUR.NORMAL })
  }
  clearMessage(): void { void exit(this.msgText) }

  /** wrong: compress 80 ms, return 160 ms, amber pulse */
  wrong(i: number): void {
    const b = this.switches[i]
    const glow = b.querySelector('.switch__glow')!
    const tl = gsap.timeline()
    tl.to(b, { scale: 0.9, duration: 0.08, ease: EASE.OUT }).to(b, { scale: 1, duration: 0.16, ease: EASE.OUT })
    tl.fromTo(glow, { opacity: 0 }, { opacity: 1, duration: d(0.12), ease: EASE.OUT, yoyo: true, repeat: 1, repeatDelay: d(0.1) }, 0)
    this.timelines.push(tl)
  }
  /** correct: green ring + check over 160 ms */
  right(i: number): void {
    const b = this.switches[i]
    const ring = b.querySelector('.switch__ring')!, mark = b.querySelector('.switch__mark')!
    const path = mark.querySelector('path') as SVGPathElement | null
    const tl = gsap.timeline()
    tl.fromTo(ring, { opacity: 0, scale: Motion.reduced ? 1 : 0.8 }, { opacity: 1, scale: 1, duration: d(0.16), ease: EASE.OUT })
    tl.fromTo(mark, { opacity: 0 }, { opacity: 1, duration: d(0.1), ease: EASE.OUT }, 0)
    if (path) tl.add(drawPath(path, 0.16), 0)
    this.timelines.push(tl)
  }

  // ---------- marks ----------
  private paths(svgI: number, part: string, index?: number): SVGPathElement[] {
    const all = Array.from(this.svgs[svgI].querySelectorAll(`[data-part="${part}"]`)) as SVGPathElement[]
    return index === undefined ? all : all.slice(index, index + 1)
  }
  private overlay(svgI: number, dAttr: string, color: string, width: number, fill = false): SVGPathElement {
    const p = document.createElementNS(SVGNS, 'path') as SVGPathElement
    p.setAttribute('d', dAttr)
    p.setAttribute('class', 'mark-path')
    if (fill) { p.setAttribute('fill', color); p.setAttribute('stroke', 'none'); p.setAttribute('opacity', '0') }
    else { p.setAttribute('stroke', color); p.setAttribute('stroke-width', String(width)); p.setAttribute('fill', 'none') }
    this.marks[svgI].appendChild(p)
    return p
  }
  private resolve(m: Mark, color: string, width: number): SVGPathElement[] {
    const targets = m.svg === 'all' ? this.svgs.map((_, i) => i) : [m.svg]
    const out: SVGPathElement[] = []
    for (const i of targets) {
      if (m.d) { out.push(this.overlay(i, m.d, color, width)); continue }
      for (const src of this.paths(i, m.part!, m.index)) {
        let dd = src.getAttribute('d') || ''
        if (m.reverse) dd = reverseLine(dd)
        out.push(this.overlay(i, dd, color, Math.max(width, parseFloat(src.getAttribute('stroke-width') || '4') + 2)))
      }
    }
    return out
  }
  private draw(tl: gsap.core.Timeline, marks: Mark[], color: string, at: number, dur: number, width = 6): SVGPathElement[] {
    const ps = marks.flatMap(m => this.resolve(m, color, width))
    for (const p of ps) { gsap.set(p, { opacity: 1 }); tl.add(drawPath(p, dur), d(at)) }
    return ps
  }
  private pulseMarks(tl: gsap.core.Timeline, marks: Mark[], color: string, at: number, width = 7): SVGPathElement[] {
    const ps = marks.flatMap(m => this.resolve(m, color, width))
    for (const p of ps) {
      gsap.set(p, { opacity: 0 })
      tl.to(p, { opacity: 1, duration: d(0.18), ease: EASE.OUT, yoyo: true, repeat: 3, repeatDelay: d(0.08) }, d(at))
    }
    return ps
  }
  private fadeOut(tl: gsap.core.Timeline, ps: SVGPathElement[], at: number): void {
    tl.to(ps, { opacity: 0, duration: d(0.35), ease: EASE.IN, onComplete: () => ps.forEach(p => p.remove()) }, d(at))
  }
  private clearMarks(): void { for (const g of this.marks) g.textContent = '' }

  /** the second hint's marking animation (repeated on later errors) */
  hintMarks(): void {
    const g = this.gateIndex
    this.clearMarks()
    const tl = gsap.timeline()
    this.timelines.push(tl)
    let all: SVGPathElement[] = []
    switch (g) {
      case 0: // trace each side across all three triangles in the same order
        ['ab', 'bc', 'ca'].forEach((part, k) => { all = all.concat(this.draw(tl, [{ svg: 'all', part }], HINT, k * 0.45, 0.4)) })
        this.fadeOut(tl, all, 2.2); break
      case 1: // pulse the angle arcs in every choice equally
        all = this.pulseMarks(tl, [{ svg: 'all', part: 'arc' }], HINT, 0); break
      case 2: // pulse the square
        all = this.pulseMarks(tl, [{ svg: 0, part: 'square' }], HINT, 0, 8); break
      case 3: // the matching ticks, then both base corners
        all = this.pulseMarks(tl, [{ svg: 0, part: 'tick' }], HINT, 0, 8)
        all = all.concat(this.pulseMarks(tl, [{ svg: 0, part: 'arc', index: 1 }, { svg: 0, d: 'M379.022,237.111 A35 35 0 0 0 355.993,270.000' }], HINT, 1.0)); break
      case 4: // all three matching ticks together
        all = this.pulseMarks(tl, [{ svg: 0, part: 'tick' }], HINT, 0, 8); break
      case 5: // AB, BD, AD together, then the square at A (the x wedge stays distinct)
        all = this.draw(tl, [{ svg: 0, part: 'ab' }, { svg: 0, d: 'M110,43 L302.258,154' }, { svg: 0, part: 'ad' }], HINT, 0, 0.5)
        all = all.concat(this.pulseMarks(tl, [{ svg: 0, part: 'square' }], HINT, 0.7, 8))
        this.fadeOut(tl, all, 2.4); break
      case 6: // the two legs, then the square
        all = this.draw(tl, [{ svg: 0, part: 'ab' }, { svg: 0, part: 'ca' }], HINT, 0, 0.45)
        all = all.concat(this.pulseMarks(tl, [{ svg: 0, part: 'square' }], HINT, 0.6, 8))
        this.fadeOut(tl, all, 2.3); break
      default: // the sloping 13 cm side, then the 5 cm leg
        all = this.draw(tl, [{ svg: 0, part: 'bc' }], HINT, 0, 0.45)
        all = all.concat(this.draw(tl, [{ svg: 0, part: 'ab' }], HINT, 0.55, 0.35))
        this.fadeOut(tl, all, 2.3)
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
        this.draw(tl, [{ svg: c, part: 'ab' }, { svg: c, part: 'bc', reverse: true }, { svg: c, part: 'ca' }], OK, 0, 0.36)
        const svg = this.svgs[c], apex = { x: 180, y: 28 }
        const starts = [{ x: 132.66, y: 110 }, { x: 227.34, y: 110 }, { x: 180, y: 192 }]
        starts.forEach((s, k) => {
          const dot = document.createElementNS(SVGNS, 'circle')
          dot.setAttribute('r', '7'); dot.setAttribute('fill', '#FFFFFF'); dot.setAttribute('cx', '0'); dot.setAttribute('cy', '0')
          this.marks[c].appendChild(dot)
          gsap.set(dot, { x: s.x, y: s.y, opacity: 0 })
          tl.to(dot, { opacity: 1, duration: d(0.06) }, d(0.18 + k * 0.12))
          tl.to(dot, { x: apex.x, y: apex.y, duration: d(0.3), ease: 'power2.in' }, d(0.18 + k * 0.12))
          tl.to(dot, { opacity: 0, scale: 1.8, transformOrigin: '50% 50%', duration: d(0.25), ease: EASE.OUT }, d(0.5 + k * 0.12))
        })
        void svg
        break
      }
      case 1: // pair the equal arcs
        this.draw(tl, [{ svg: c, part: 'arc', index: 0 }], OK, 0, 0.25, 6)
        this.draw(tl, [{ svg: c, part: 'arc', index: 2 }], OK, 0.32, 0.25, 6); break
      case 2: // from the square across to B
        this.draw(tl, [{ svg: 0, d: 'M461,69 L300,161' }], OK, 0, 0.3, 4)
        this.draw(tl, [{ svg: 0, part: 'ca' }], OK, 0.3, 0.35); break
      case 3: // two matching arc sweeps at the base in 350 ms
        this.draw(tl, [{ svg: 0, part: 'arc', index: 1 }, { svg: 0, d: 'M379.022,237.111 A35 35 0 0 0 355.993,270.000' }], OK, 0, 0.35, 6); break
      case 4: // trace the perimeter once over 0.6 s
        this.draw(tl, [{ svg: 0, part: 'ab' }], OK, 0, 0.2)
        this.draw(tl, [{ svg: 0, part: 'bc' }], OK, 0.2, 0.2)
        this.draw(tl, [{ svg: 0, part: 'ca' }], OK, 0.4, 0.2); break
      case 5: { // sweep the smaller wedge from AD to AC over 350 ms
        const wedge = this.overlay(0, 'M110,265 L172.354,229 A72 72 0 0 1 182,265 Z', 'rgba(140,245,195,0.45)', 0, true)
        this.draw(tl, [{ svg: 0, part: 'arc' }], OK, 0, 0.35, 6)
        tl.to(wedge, { opacity: 1, duration: d(0.35), ease: EASE.OUT }, 0); break
      }
      case 6: // each leg, then the slanted side, in 0.55 s
        this.draw(tl, [{ svg: 0, part: 'ab' }], OK, 0, 0.18)
        this.draw(tl, [{ svg: 0, part: 'ca' }], OK, 0.18, 0.18)
        this.draw(tl, [{ svg: 0, part: 'bc' }], OK, 0.36, 0.19); break
      default: { // accent x along the horizontal top edge
        this.draw(tl, [{ svg: 0, part: 'ca' }], OK, 0, 0.4, 7)
        const x = Array.from(this.svgs[0].querySelectorAll('text')).find(t => t.textContent === 'x')
        if (x) tl.fromTo(x, { fill: '#F5FAFF' }, { fill: OK, duration: d(0.3) }, d(0.2))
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
    if (this.panel) gsap.killTweensOf([this.panel, this.fig, this.labelsRow, this.msgText])
    this.root.textContent = ''
    this.root.hidden = true
    this.cells = []; this.labels = []; this.seps = []; this.switches = []; this.svgs = []; this.marks = []
    this.enabled = false
    this.mounted = false
    this.gate = null
  }
  /** for the demo: the middle button reads "pressed" */
  pressVisual(i: number): void {
    const b = this.switches[i]
    if (!b) return
    this.timelines.push(gsap.timeline().to(b, { scale: 0.9, duration: 0.08, ease: EASE.OUT }).to(b, { scale: 1, duration: 0.16, ease: EASE.OUT }))
  }
  focusFirst(): void { this.switches[0]?.focus({ preventScroll: true }) }
  get isCompact(): boolean { return this.compact }
}
const _a = new THREE.Vector3(), _b = new THREE.Vector3()
