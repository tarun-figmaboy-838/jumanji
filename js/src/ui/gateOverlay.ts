// The live, accessible maths on the gate wall. One layout drives both the words and the wall: the wall's face is
// projected to the screen; all the words sit on one line at the top (about 14 % down), the drawing fills the space
// between that line and the answer keys (about 80 %), centred and as large as fits, and the keys stand on columns at
// 25 %, 50 % and 75 % of the wall's width with clear gaps between them. The key row is unprojected onto the wall (the
// guided ball aims there); the drawing's triangles are unprojected too and set into the wall as crystal plates, so
// the lines lie on the wall rather than float over it. The top line shows one thing at a time: the question, or "Try
// again." and the hint (the question returns once the hint has been read), or the praise and then the compact
// working. Its height is reserved for the longest of these, so nothing ever moves the drawing. Recomputed on font
// load, resize, zoom and rotation. In portrait the wall is wider than the screen: the rows use the screen's width,
// are pulled up to keep the keys on the wall, the keys shrink to the columns, and G01-G02's three fields stack (each
// tagged with its letter). The keys are simple, futuristic round keys drawn in HTML (css/gate.css): the value big on
// top, its unit small underneath. States carry no icons, rings or glows and never break the row: a wrong key turns
// amber and presses in a little; the right key turns mint and grows a little.
// G01-G02 are answered by shooting the drawing itself (a gate with answer 'shoot'): no keys show; each answer button
// lies invisibly over its drawing (keyboard focus and screen readers keep it; taps pass through to the wall, where
// the ball lands), the layout is otherwise the same, and a ruled-out drawing dims where it stands.
import { type GateData } from '../core/data.ts'
import { Diagram, diagramAspect, diagramSwaps, type Prim } from './diagram.ts'
import type { View } from '../world/view.ts'
import type { GateWall } from '../world/gateWall.ts'
import { wordSpans, lightWords, type OnWord } from '../audio/voice.ts'
import { gsap, d, DUR, EASE, Motion } from './motion.ts'
import * as THREE from 'three'
import { safeInsets } from './safe.ts'
import { WALL_HALF_W } from '../core/route.ts'
import { SOCKET_D, KEY_R, gateEtch } from '../world/gateWall.ts'
import { EtchPainter } from './etchPainter.ts'
import type { WallMap } from '../world/etch.ts'
import type { TracePath, V2 } from '../world/traceBolts.ts'

const HINT = 'is-hint'
const OK = 'is-ok'
type Mark = { fig: number | 'all'; part?: string; index?: number; prim?: Prim; reverse?: boolean }

/** the rows' heights as fractions of the screen (landscape, and portrait where there is more height): the top line
 *  and the key row; the drawing takes everything between them */
const ROWS = { land: { q: 0.14, sw: 0.8 }, port: { q: 0.15, sw: 0.81 } }

export class GateOverlay {
  private root = document.getElementById('gate-ui')!
  private panel!: HTMLElement
  private q!: HTMLElement
  private qText!: HTMLElement
  private msg!: HTMLElement
  private msgText!: HTMLElement
  private measure!: HTMLElement
  /** which of the top line's two layers is showing */
  private showing: 'q' | 'msg' = 'q'
  private wall: GateWall | null = null
  private figRow!: HTMLElement
  private cells: HTMLElement[] = []
  private texts: HTMLElement[] = []
  private keys: HTMLElement[] = []
  switches: HTMLButtonElement[] = []
  private figs: Diagram[] = []
  /** portrait with three fields: they stack in rows (fitFigures sizes the rows) */
  private stacked = false
  private timelines: (gsap.core.Timeline | gsap.core.Tween)[] = []
  /** the words and the drawings are engraved in the wall from this layout (the HTML stays as the accessible copy and
   *  the answer buttons' hit areas, but is not drawn) */
  private painter = new EtchPainter()
  private etchMap: WallMap | null = null
  private etchPpm = 1
  private textRect: [number, number, number, number] = [0, 0, 0, 0]
  private figRect: [number, number, number, number] = [0, 0, 0, 0]
  private gate: GateData | null = null
  private enabled = false
  readonly ruledOut = new Set<number>()
  /** electric tracing: the wall-local paths of a hint's or a right answer's marks, with when each is drawn */
  onTrace: ((paths: TracePath[], kind: 'hint' | 'ok') => void) | null = null
  private zaps: TracePath[] = []
  /** the drawings are the targets (G01-G02): no keys; areas: each drawing's extent and its triangle's incentre (wall
   *  metres), laid out with the drawings */
  shoot = false
  private areas: { box: [number, number, number, number]; x: number; y: number }[] = []
  mounted = false
  onPick: ((i: number) => void) | null = null

  /** a single wide drawing stands upright (a quarter turn) on a tall screen, where its width would make it small */
  private wantTurn(count: number, id: string, portrait: boolean): boolean { return portrait && count === 1 && diagramAspect(id) > 1.5 }

  /** card: lay the question out on an HTML card (a bonus question) instead of engraving it in a wall; its keys and
   *  drawing are drawn in HTML and the keys are tapped directly */
  mount(gate: GateData | null, _index: number, card = false): void {
    this.unmount()
    this.mounted = true
    this.gate = gate
    this.card = card
    this.shoot = !card && gate?.answer === 'shoot'
    const p = document.createElement('div')
    p.className = 'gate-panel' + (card ? ' gate-panel--card' : ' is-etched') + (gate ? '' : ' gate-panel--demo') + (this.shoot ? ' is-shoot' : '')
    p.innerHTML = `<h2 class="gate-q gate-top"><span class="gate-q__text"></span></h2>
      <p class="gate-msg gate-top" aria-live="polite"><span class="gate-msg__text"></span></p>
      <p class="gate-measure gate-top" aria-hidden="true"></p>
      <div class="gate-fig"></div>
      <div class="gate-switches"></div>`
    this.panel = p
    this.q = p.querySelector('.gate-q')!
    this.qText = p.querySelector('.gate-q__text')!
    this.msg = p.querySelector('.gate-msg')!
    this.msgText = p.querySelector('.gate-msg__text')!
    this.measure = p.querySelector('.gate-measure')!
    this.showing = 'q'
    this.figRow = p.querySelector('.gate-fig')!
    const swRow = p.querySelector('.gate-switches')!
    if (gate) {
      this.qText.textContent = T(gate.question)
      for (const id of gate.diagrams) {
        const cell = document.createElement('div')
        cell.className = 'gate-fig__cell'
        cell.dataset.tag = T(gate.options[this.cells.length]?.key ?? '')
        const fig = new Diagram(id, this.wantTurn(gate.diagrams.length, id, innerWidth / Math.max(1, innerHeight) < 0.9))
        cell.appendChild(fig.el)
        this.figRow.appendChild(cell)
        this.cells.push(cell)
        this.figs.push(fig)
      }
    } else this.qText.textContent = T('s04Demo')
    const opts = gate ? gate.options : [{ key: 'optA' }, { key: 'optB' }, { key: 'optC' }]
    opts.forEach((o, i) => {
      const text = T(o.key, o.n !== undefined ? { n: o.n } : undefined)
      const b = document.createElement('button')
      b.type = 'button'
      b.className = 'switch'
      b.disabled = true
      b.setAttribute('aria-label', T('switchLabel', { n: i + 1, option: text }))
      b.innerHTML = '<span class="switch__key" aria-hidden="true"><span class="switch__face"><span class="switch__text"><span class="switch__num"></span><span class="switch__unit"></span></span></span></span>'
      const label = b.querySelector<HTMLElement>('.switch__text')!
      // a measure reads value over unit ("18" over "cm"); a one-part answer ("40°", "A") stands alone
      const parts = /^(.*\d\S*)\s+(\S+)$/.exec(text)
      const unit = b.querySelector<HTMLElement>('.switch__unit')!
      b.querySelector<HTMLElement>('.switch__num')!.textContent = parts ? parts[1] : text
      unit.textContent = parts ? parts[2] : ''
      unit.hidden = !parts
      this.texts.push(label)
      this.keys.push(b.querySelector<HTMLElement>('.switch__key')!)
      b.addEventListener('click', e => { e.preventDefault(); if (this.canPick(i)) this.onPick?.(i) })
      // the wall's key under the pointer (or with the focus) lifts and brightens
      const hover = (on: boolean) => this.wall?.hoverKey(i, on && this.canPick(i))
      b.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') hover(true) })
      b.addEventListener('pointerleave', () => hover(false))
      b.addEventListener('focus', () => hover(b.matches(':focus-visible')))
      b.addEventListener('blur', () => hover(false))
      swRow.appendChild(b)
      this.switches.push(b)
    })
    gsap.set(this.msg, { autoAlpha: 0 })
    gsap.set(p, { opacity: 0 })
    this.root.appendChild(p)
    this.root.hidden = false
    if (!card) this.painter.attach(p)
  }
  private card = false

  /** lay a card question out inside the card's rectangle (screen px): the top line, the drawing between it and the
   *  keys, the three round keys on columns along the card's foot */
  layoutCard(cardEl: HTMLElement): void {
    if (!this.mounted || !this.card) return
    const r = cardEl.getBoundingClientRect()
    const portrait = r.width / Math.max(1, r.height) < 0.9
    const padX = Math.max(16, r.width * 0.05), padY = Math.max(16, r.height * 0.05)
    const x0 = r.left + padX, ww = r.width - 2 * padX
    this.panel.classList.toggle('is-portrait', portrait)
    this.panel.style.setProperty('--wall-l', x0 + 'px')
    this.panel.style.setProperty('--wall-w', ww + 'px')
    const three = this.cells.length === 3, stack = three && ww < 560
    this.stacked = stack
    const span = three && !stack ? 0.31 : 0.27
    const col = (k: number) => x0 + ww * (0.5 + span * k)
    const bd = Math.round(Math.min(96, Math.max(56, ww * 0.19, r.height * 0.12)))
    const q0 = r.top + padY
    const qw = Math.min(ww - 8, 900)
    this.q.style.maxWidth = this.msg.style.maxWidth = qw + 'px'
    const lineH = this.reserve(qw)
    for (const e of [this.q, this.msg]) { e.style.top = q0 + 'px'; e.style.height = lineH + 'px' }
    const sy = Math.round(r.bottom - padY - bd / 2)
    const figTop = q0 + lineH + 12, figH = Math.max(60, sy - bd / 2 - 18 - figTop)
    this.figRow.style.top = figTop + 'px'
    this.figRow.style.height = figH + 'px'
    this.cells.forEach((c, i) => {
      const cw = stack ? Math.min(ww - 40, 360) : three ? ww * 0.31 : ww * 0.92
      const ch = stack ? figH / 3 : figH
      c.style.left = (three && !stack ? col(i - 1) : x0 + ww / 2) - cw / 2 + 14 * +stack + 'px'
      c.style.top = (stack ? i * ch : 0) + 'px'
      c.style.width = cw + 'px'
      c.style.height = ch + 'px'
      c.classList.toggle('is-tagged', stack)
    })
    // one drawing stands up on a tall card where it is wide (as on the wall), or, where it stands up by trading its
    // legs (a right triangle), in whichever way it is drawn larger in its cell
    if (this.figs.length === 1 && this.gate) {
      const id = this.gate.diagrams[0], c = this.cells[0]
      const turn = diagramSwaps(id) ? this.standsLarger(id, parseFloat(c.style.width), parseFloat(c.style.height)) : this.wantTurn(1, id, portrait)
      if (turn !== this.figs[0].turned) { const fig = new Diagram(id, turn); c.replaceChildren(fig.el); this.figs[0] = fig }
    }
    const kd = Math.max(44, Math.round(bd * 0.9))
    let fs = Math.min(36, Math.max(16, Math.round(kd * 0.36)))
    this.switches.forEach((b, i) => {
      b.style.width = b.style.height = bd + 'px'; b.style.fontSize = fs + 'px'
      b.style.left = col(i - 1) - bd / 2 + 'px'; b.style.top = sy - bd / 2 + 'px'
      const k = this.keys[i]
      if (k) k.style.width = k.style.height = kd + 'px'
    })
    // the widest words fit 62 % of the key, so about a fifth of its width stays clear on each side of them
    const widest = Math.max(1, ...this.texts.map(t => t.offsetWidth))
    if (widest > kd * 0.62) {
      fs = Math.max(13, Math.floor((fs * kd * 0.62) / widest))
      for (const b of this.switches) b.style.fontSize = fs + 'px'
    }
    requestAnimationFrame(() => { if (this.mounted) this.fitFigures() })
  }
  /** is a drawing larger in a cw x ch cell stood up than lying flat (by its drawn extent, labels included)? */
  private standsLarger(id: string, cw: number, ch: number): boolean {
    const scale = (f: Diagram) => { const b = f.bounds(); return Math.min(cw / b.w, ch / b.h) }
    return scale(new Diagram(id, true)) > scale(new Diagram(id, false))
  }

  /** lay the words and buttons out from the wall's projection, put the sockets under the buttons and set the
   *  drawing's triangles into the wall */
  layout(view: View, wall: GateWall): void {
    if (!this.mounted) return
    this.wall = wall
    const W = view.width, H = view.height
    const ins = safeInsets()
    view.camera.updateMatrixWorld()
    const z = -wall.s + 0.16
    // the wall's face (its visible width between the guides) on screen
    const l = view.project(_a.set(-WALL_HALF_W, 1.7, z)), r = view.project(_b.set(WALL_HALF_W, 1.7, z))
    let x0 = l.x, x1 = r.x
    /** CSS px per metre on the wall's face */
    const ppm = (r.x - l.x) / (2 * WALL_HALF_W)
    const portrait = W / H < 0.9
    const R = portrait ? ROWS.port : ROWS.land
    // a phone turned while the gate shows: a wide drawing stands up (or lies down again) to suit
    if (this.figs.length === 1 && this.gate) {
      const id = this.gate.diagrams[0], turn = this.wantTurn(1, id, portrait)
      if (turn !== this.figs[0].turned) {
        const fig = new Diagram(id, turn)
        this.cells[0].replaceChildren(fig.el)
        this.figs[0] = fig
      }
    }
    // where the wall runs off the screen, the columns use the screen's width (inside the safe area)
    x0 = Math.max(x0, ins.l + 10); x1 = Math.min(x1, W - ins.r - 10)
    const ww = x1 - x0
    this.panel.classList.toggle('is-portrait', portrait)
    this.panel.style.setProperty('--wall-l', x0 + 'px')
    this.panel.style.setProperty('--wall-w', ww + 'px')
    // the key columns: 25 % of the wall apart, or under the three drawings (31 % apart) where three stand side by side
    const sideBySide = this.cells.length === 3 && !portrait
    const span = sideBySide ? 0.31 : 0.25
    const col = (k: number) => x0 + ww * (0.5 + span * k)
    // the round keys at full size, or shrunk to leave clear gaps between the columns where they are close (portrait)
    // or to a fifth of the height on a short screen, so the drawing keeps its room; each button is 48 CSS px across
    // or more
    const ks = Math.min(1, (ww * 0.25 * 0.88) / (SOCKET_D * ppm), (H * 0.2) / (SOCKET_D * ppm))
    const bd = Math.max(48, Math.round(SOCKET_D * ppm * ks))
    // the top line, under the HUD: one height reserved for the longest thing it will show
    const q0 = Math.max(Math.round(H * R.q), hudFoot() + 10)
    const qw = Math.min(ww - 16, 980)
    this.q.style.maxWidth = this.msg.style.maxWidth = qw + 'px'
    const lineH = this.reserve(qw)
    for (const e of [this.q, this.msg]) { e.style.top = q0 + 'px'; e.style.height = lineH + 'px' }
    // the key row at about 80 %, standing 12 px above the wall's inset foot wherever that is higher on screen
    const foot = view.project(_a.set(0, 0.32, z)).y
    const sy = Math.round(Math.min(H * R.sw, foot - bd / 2 - 12))
    // the drawing takes all the room between the top line and the keys: three fields on the columns (stacked and
    // tagged in portrait, where the columns are too narrow to draw in), or one large drawing in the middle
    // (shot drawings have no keys under them: the field runs down to the wall's foot, so they are larger to aim at)
    const figTop = q0 + lineH + 10, figBot = this.shoot ? Math.min(H - ins.b - 14, foot - 14) : sy - bd / 2 - 14
    const figH = Math.max(60, figBot - figTop)
    this.figRow.style.top = figTop + 'px'
    this.figRow.style.height = figH + 'px'
    const three = this.cells.length === 3
    const stack = three && portrait
    this.stacked = stack
    this.cells.forEach((c, i) => {
      // side by side, each of the three fields stands right over its own key (the same columns, 31 % apart) and
      // takes the full width of its column, so the drawings are as large as they can be
      const cw = stack ? Math.min(ww - 64, 360) : three ? ww * 0.31 : Math.min(ww * (portrait ? 0.96 : 0.82), figH * 2.4)
      const ch = stack ? figH / 3 : figH
      c.style.left = (three && !stack ? col(i - 1) : x0 + ww / 2) - cw / 2 + 14 * +stack + 'px'
      c.style.top = (stack ? i * ch : 0) + 'px'
      c.style.width = cw + 'px'
      c.style.height = ch + 'px'
      c.classList.toggle('is-tagged', stack)
    })
    // the round answer buttons, each with its key (nearly the button's size, 44 CSS px or more); the value about a
    // third of the key's width high (18 CSS px or larger), smaller where the widest would not fit with room round it
    const kd = Math.max(44, Math.round(bd * 0.9))
    let fs = Math.min(40, Math.max(18, Math.round(kd * 0.34)))
    this.switches.forEach((b, i) => {
      b.style.width = b.style.height = bd + 'px'; b.style.fontSize = fs + 'px'
      b.style.left = col(i - 1) - bd / 2 + 'px'; b.style.top = sy - bd / 2 + 'px'
      const k = this.keys[i]
      if (k) k.style.width = k.style.height = kd + 'px'
    })
    const widest = Math.max(1, ...this.texts.map(t => t.offsetWidth))
    if (widest > kd * 0.62) {
      fs = Math.max(16, Math.floor((fs * kd * 0.62) / widest))
      for (const b of this.switches) b.style.fontSize = fs + 'px'
    }
    // the same words on the wall's keys: the value as large on screen as on the button, inside 62 % of the cap
    const capPx = 2 * KEY_R * ppm * ks
    const wNow = Math.max(1, ...this.texts.map(t => t.offsetWidth))
    let ratio = fs / capPx
    if (wNow > capPx * 0.62) ratio *= (capPx * 0.62) / wNow
    const numEl = this.switches[0]?.querySelector<HTMLElement>('.switch__num')
    wall.setKeyFaces(this.switches.map(b => {
      const u = b.querySelector<HTMLElement>('.switch__unit')!
      return { num: b.querySelector<HTMLElement>('.switch__num')!.textContent ?? '', unit: u.hidden ? '' : u.textContent ?? '' }
    }), ratio, numEl ? getComputedStyle(numEl).fontFamily : 'sans-serif')
    // the sockets: the key row unprojected onto the plane the shots aim at (keyWorld's), so each aim point sits
    // exactly behind its button whatever the screen
    const kz = wall.keyWorld(0, _c).z
    const xs = [-1, 0, 1].map(k => view.unprojectToZ(col(k), sy, kz, _c).x)
    const wy = view.unprojectToZ(W / 2, sy, kz, _c).y
    wall.setSockets(xs, wy - wall.offset, ks)
    // the engraving: screen to wall (the camera looks square at the wall, so the map is a scale and an offset), and the
    // wall's rectangles for the top line and the drawings
    const fz = wall.faceZ
    const A = view.unprojectToZ(x0, q0, fz, _c).clone(), B = view.unprojectToZ(x1, sy, fz, _d)
    const ax = (B.x - A.x) / Math.max(1, x1 - x0), bx = A.x - ax * x0
    const ay = (B.y - A.y) / Math.max(1, sy - q0), by = A.y - ay * q0
    this.etchMap = { ax, bx, ay, by }
    this.etchPpm = 1 / Math.max(1e-6, Math.abs(ax))
    const wxOf = (v: number) => ax * v + bx, wyOf = (v: number) => ay * v + by
    this.textRect = [wxOf(x0), wyOf(q0 + lineH + 10), wxOf(x1), wyOf(q0 - 10)]
    this.figRect = [wxOf(x0 - 4), wyOf(figTop + figH + 8), wxOf(x1 + 4), wyOf(figTop - 8)]
    wall.etchOn = 1
    this.painter.invalidate()
    requestAnimationFrame(() => { if (this.mounted) this.fitFigures() })
  }
  /** the height of the tallest thing the top line will show at this width: the question, each "Try again." with its
   *  hint, and the working (in their own styles) */
  private reserve(width: number): number {
    const m = this.measure, gate = this.gate
    m.style.maxWidth = width + 'px'
    const items: [string, string | string[]][] = [['gate-q', this.qText.textContent ?? '']]
    if (gate) {
      for (const h of gate.hints) items.push(['gate-msg', T('tryAgainHint', { hint: T(h) })])
      items.push(['gate-msg', gate.working.map(w => T(w))])
    }
    let h = 0
    for (const [cls, text] of items) {
      m.className = `gate-measure gate-top ${cls}`
      m.textContent = ''
      const s = document.createElement('span')
      if (Array.isArray(text)) { s.className = 'gate-msg__work'; for (const t of text) { const e = document.createElement('span'); e.textContent = t; s.appendChild(e) } }
      else s.textContent = text
      m.appendChild(s)
      h = Math.max(h, m.offsetHeight)
    }
    return Math.ceil(h)
  }
  /** crop each drawing to what it shows; three fields share one scale (Gate 1 compares lengths); then set each
   *  triangle into the wall as a crystal plate under its lines */
  private fitFigures(): void {
    if (!this.figs.length) return
    // twice: the first fit sets each label's size for its scale; the second crops to those labels and fits again,
    // so labels made larger on a small screen keep their room
    this.fitOnce()
    this.fitOnce()
    if (this.shoot) this.placeTargets()
    this.painter.invalidate()
  }
  /** shooting the drawings: each answer button lies over its drawing (its lines and labels), and the same extent in
   *  wall metres is where a ball must land to choose it */
  private placeTargets(): void {
    const m = this.etchMap, tris = this.wallTriangles()
    this.areas = []
    if (!m) return
    this.figs.forEach((f, i) => {
      const b = f.bounds(), sm = f.screenMap(), pad = 6
      const x0 = sm.ox + (b.x - sm.cx) * sm.k - pad, y0 = sm.oy + (b.y - sm.cy) * sm.k - pad
      const x1 = sm.ox + (b.x + b.w - sm.cx) * sm.k + pad, y1 = sm.oy + (b.y + b.h - sm.cy) * sm.k + pad
      const sw = this.switches[i]
      if (sw) { sw.style.left = x0 + 'px'; sw.style.top = y0 + 'px'; sw.style.width = x1 - x0 + 'px'; sw.style.height = y1 - y0 + 'px' }
      const wx = [m.ax * x0 + m.bx, m.ax * x1 + m.bx], wy = [m.ay * y0 + m.by, m.ay * y1 + m.by]
      const t = tris[i]
      const ic = t ? incentre(t) : { x: (wx[0] + wx[1]) / 2, y: (wy[0] + wy[1]) / 2 }
      this.areas.push({ box: [Math.min(...wx), Math.min(...wy), Math.max(...wx), Math.max(...wy)], x: ic.x, y: ic.y })
    })
  }
  /** which drawing a ball landing at (x, y) on the wall chose (-1: none; between two, the one whose triangle is
   *  nearer) */
  figureAt(x: number, y: number): number {
    let best = -1, bd = Infinity
    this.areas.forEach((a, i) => {
      const [x0, y0, x1, y1] = a.box
      if (x < x0 || x > x1 || y < y0 || y > y1) return
      const d = Math.hypot(x - a.x, y - a.y)
      if (d < bd) { bd = d; best = i }
    })
    return best
  }
  /** the middle of drawing i's triangle on the wall (a keyboard or screen-reader answer aims there) */
  targetOf(i: number): { x: number; y: number } | null { const a = this.areas[i]; return a ? { x: a.x, y: a.y } : null }
  private fitOnce(): void {
    const boxes = this.figs.map(f => f.bounds())
    if (boxes.length === 1) this.figs[0].setCrop(boxes[0])
    else if (this.stacked && boxes.length === this.cells.length) {
      // stacked rows (portrait): one shared width and scale, but each row only as tall as its own drawing, so one
      // tall figure does not shrink the other two (the rows share the field's height in proportion)
      const Wd = Math.max(...boxes.map(b => b.w))
      this.figs.forEach((f, i) => { const b = boxes[i]; f.setCrop({ x: b.x + b.w / 2 - Wd / 2, y: b.y, w: Wd, h: b.h }) })
      const total = this.figRow.clientHeight, hs = this.figs.map(f => f.cropBox.h), sum = hs.reduce((a, h) => a + h, 0)
      let y = 0
      this.cells.forEach((c, i) => { const ch = (total * hs[i]) / sum; c.style.top = y + 'px'; c.style.height = ch + 'px'; y += ch })
    } else {
      const Wd = Math.max(...boxes.map(b => b.w)), Hd = Math.max(...boxes.map(b => b.h))
      this.figs.forEach((f, i) => { const b = boxes[i]; f.setCrop({ x: b.x + b.w / 2 - Wd / 2, y: b.y + b.h - Hd, w: Wd, h: Hd }) })
    }
    this.figs.forEach((f, i) => { const c = this.cells[i]; if (c?.clientWidth) f.fit(c.clientWidth, c.clientHeight) })
  }
  /** once a frame while mounted: the engraving follows the layout (a bake when it changed) and its live state */
  etchFrame(): void {
    if (!this.mounted || !this.wall || !this.etchMap) return
    this.painter.frame(gateEtch(), {
      panel: this.panel, q: this.q, msg: this.msg, showing: this.showing, figs: this.figs, cells: this.cells, stacked: this.stacked,
      map: this.etchMap, ppm: this.etchPpm, textRect: this.textRect, figRect: this.figRect,
    })
  }

  /** the panel fades up, the drawings draw themselves in, the choices settle */
  introduce(): Promise<void> {
    return new Promise(res => {
      const tl = gsap.timeline({ onComplete: res })
      tl.fromTo(this.panel, { opacity: 0 }, { opacity: 1, duration: d(DUR.NORMAL), ease: EASE.OUT })
      tl.fromTo(this.q, { opacity: 0, y: Motion.reduced ? 0 : 8 }, { opacity: 1, y: 0, duration: d(0.25), ease: EASE.OUT }, 0)
      this.figs.forEach((f, i) => {
        f.edges.forEach((e, k) => tl.fromTo(e, { scaleX: 0 }, { scaleX: 1, duration: d(0.22), ease: 'power1.inOut' }, d(0.12 + i * 0.06 + k * 0.08)))
        if (f.face) tl.fromTo(f.face, { opacity: 0 }, { opacity: 1, duration: d(0.3), ease: EASE.OUT }, d(0.36 + i * 0.06))
      })
      tl.fromTo(this.texts, { opacity: 0, y: Motion.reduced ? 0 : 6 }, { opacity: 1, y: 0, duration: d(0.2), ease: EASE.OUT, stagger: d(0.06) }, d(0.3))
      this.timelines.push(tl)
    })
  }
  enable(on: boolean): void {
    this.enabled = on
    this.switches.forEach((b, i) => { b.disabled = !on || this.ruledOut.has(i); if (!on) this.wall?.hoverKey(i, false) })
    this.wall?.setKeysLive(on, Motion.reduced)
  }
  get isEnabled(): boolean { return this.enabled }
  canPick(i: number): boolean { return this.enabled && !this.ruledOut.has(i) && i >= 0 && i < this.switches.length }

  /** the question's words light up as it is read */
  syncQuestion(): OnWord {
    const dim = wordSpans(this.qText, this.qText.textContent ?? '', 0)
    return (i, n) => lightWords(dim, i, n)
  }
  /** the top line shows one layer at a time: the question, or a message. The old layer fades out, `fill` writes the
   *  new one, which fades in */
  private show(to: 'q' | 'msg', fill?: () => void): void {
    const out = this.showing === 'q' ? this.q : this.msg, into = to === 'q' ? this.q : this.msg
    gsap.killTweensOf([this.q, this.msg])
    const tl = gsap.timeline()
    tl.to(out, { autoAlpha: 0, duration: d(0.14), ease: EASE.IN })
    tl.add(() => { fill?.(); gsap.set(to === 'q' ? this.msg : this.q, { autoAlpha: 0 }) })
    tl.fromTo(into, { autoAlpha: 0, y: Motion.reduced ? 0 : 6 }, { autoAlpha: 1, y: 0, duration: d(0.22), ease: EASE.OUT })
    this.showing = to
    this.timelines.push(tl)
  }
  /** a message takes the top line in place of the question: "Try again." and the hint, or the praise (in mint).
   *  Words from `syncFrom` on light with the voice */
  message(text: string, kind: 'hint' | 'ok', syncFrom = -1): OnWord {
    let dim: HTMLElement[] = []
    this.show('msg', () => {
      this.msg.dataset.state = kind
      dim = wordSpans(this.msgText, text, syncFrom)
      // "Try again." is feedback (amber); the hint after it reads in white
      if (kind === 'hint') {
        const lead = T('tryAgainHint', { hint: '' }).trim().split(/\s+/).filter(Boolean).length
        this.msgText.querySelectorAll('.vw').forEach((w, k) => { if (k < lead) w.classList.add('vw-lead') })
      }
    })
    return (i, n) => lightWords(dim, i, n)
  }
  /** the question comes back once a hint has been read (all its words lit) */
  showQuestion(): void {
    if (!this.mounted || this.showing === 'q') return
    this.show('q', () => this.qText.querySelectorAll('.is-dim').forEach(e => e.classList.remove('is-dim')))
  }
  /** after a right answer: the compact working takes the top line from the praise (one or two lines) */
  working(lines: string[]): void {
    this.show('msg', () => {
      this.msg.dataset.state = 'ok'
      this.msgText.textContent = ''
      const s = document.createElement('span')
      s.className = 'gate-msg__work'
      for (const t of lines) { const e = document.createElement('span'); e.textContent = t; s.appendChild(e) }
      this.msgText.appendChild(s)
    })
  }

  /** wrong: the key turns amber and sinks into its socket, a little smaller; it stays disabled and nothing else
   *  moves */
  wrong(i: number): void {
    const b = this.switches[i]
    this.ruledOut.add(i)
    b.classList.add('is-wrong')
    const c = this.shoot ? this.cells[i] : null
    // a shot drawing flickers with the shock and then stays dimmed where it is, ruled out
    if (c) this.timelines.push(Motion.reduced ? gsap.to(c, { opacity: 0.4, duration: 0.2, ease: EASE.OUT })
      : gsap.timeline().to(c, { opacity: 0.3, duration: 0.06, ease: EASE.OUT }).to(c, { opacity: 0.95, duration: 0.08, ease: EASE.OUT })
        .to(c, { opacity: 0.35, duration: 0.07, ease: EASE.OUT }).to(c, { opacity: 0.9, duration: 0.08, ease: EASE.OUT }).to(c, { opacity: 0.4, duration: 0.45, ease: EASE.IN }, '+=0.15'))
    else this.timelines.push(gsap.fromTo(this.keys[i], { scale: 1 }, { scale: Motion.reduced ? 1 : 0.94, duration: d(0.16), ease: EASE.OUT }))
  }
  /** a new attempt: the ruled-out keys stay amber; the top line changes with the next judgement */
  clearWrong(): void { /* the ruled-out keys stay amber */ }
  /** right: the key turns mint in 160 ms and stands forward with its words; the other choices step back */
  right(i: number): void {
    const b = this.switches[i]
    b.classList.add('is-right')
    this.switches.forEach((o, j) => o.classList.toggle('is-faded', j !== i))
    // a shot drawing: the other drawings step back where they stand
    if (this.shoot) this.cells.forEach((c, j) => { if (j !== i && !this.ruledOut.has(j)) this.timelines.push(gsap.to(c, { opacity: 0.55, duration: d(0.25), ease: EASE.OUT })) })
    else this.timelines.push(gsap.fromTo(this.keys[i], { scale: 1 }, { scale: Motion.reduced ? 1 : 1.06, duration: d(0.22), ease: EASE.POP }))
  }

  /** a shot drawing has broken open: it leaves the engraving at once; the other drawings stay as they are (stepped
   *  back), and so does the top line for the praise and the working */
  dropDrawing(i: number): void {
    const c = this.cells[i]
    if (!c) return
    gsap.killTweensOf(c)
    gsap.set(c, { opacity: 0 })
  }

  // ---------- marks on the drawings ----------
  private resolve(m: Mark, cls: string): HTMLElement[] {
    // every drawing still in play (a shot, ruled-out drawing is dimmed: a mark on it would read as a muddy smear)
    const targets = m.fig === 'all' ? this.figs.map((_, i) => i).filter(i => !this.ruledOut.has(i)) : [m.fig]
    const out: HTMLElement[] = []
    for (const i of targets) {
      const f = this.figs[i]
      if (!f) continue
      for (let p of m.prim ? [f.local(m.prim)] : f.prims(m.part!, m.index)) {
        if (m.reverse && p.t === 'line') p = { ...p, a: p.b, b: p.a }
        out.push(...f.mark(p, cls))
      }
    }
    return out
  }
  /** each mark element's path on the wall (wall-local metres): a line's two ends, a square's two free sides, an
   *  angle's arc; labels and fills have none */
  private wallPaths(els: HTMLElement[]): { el: HTMLElement; pts: V2[] }[] {
    const m = this.etchMap, out: { el: HTMLElement; pts: V2[] }[] = []
    if (!m) return out
    for (const f of this.figs) {
      const sm = f.screenMap()
      const W = (q: readonly number[]): V2 => [m.ax * (sm.ox + (q[0] - sm.cx) * sm.k) + m.bx, m.ay * (sm.oy + (q[1] - sm.cy) * sm.k) + m.by]
      for (const mp of f.markParts) {
        const p = mp.prim, sides = mp.els.filter(e => !e.classList.contains('dg-fill'))
        for (const el of mp.els) {
          if (!els.includes(el) || el.classList.contains('dg-fill')) continue
          let pts: (readonly number[])[] | null = null
          if (p.t === 'line') pts = [p.a, p.b]
          else if (p.t === 'poly') { const k = sides.indexOf(el); pts = el.classList.contains('dg-corner') ? p.pts : k >= 0 && p.pts[k + 1] ? [p.pts[k], p.pts[k + 1]] : null }
          else if (p.t === 'arc') { const n = 14, a0 = (p.a0 * Math.PI) / 180, sw = (p.sw * Math.PI) / 180; pts = Array.from({ length: n }, (_, i) => [p.c[0] + Math.cos(a0 + (sw * i) / (n - 1)) * p.r, p.c[1] + Math.sin(a0 + (sw * i) / (n - 1)) * p.r]) }
          if (pts) out.push({ el, pts: pts.map(W) })
        }
      }
    }
    return out
  }
  private draw(tl: gsap.core.Timeline, marks: Mark[], cls: string, at: number, dur: number): HTMLElement[] {
    const els = marks.flatMap(m => this.resolve(m, cls))
    // a line is traced by a running bolt; an angle or a square crackles while it fades in
    for (const w of this.wallPaths(els)) this.zaps.push(w.el.classList.contains('dg-line') ? { pts: w.pts, t0: at, dur, mode: 'run' } : { pts: w.pts, t0: at, dur: dur + 0.5, mode: 'buzz' })
    for (const e of els) {
      if (e.classList.contains('dg-line')) tl.fromTo(e, { scaleX: 0 }, { scaleX: 1, duration: d(dur), ease: 'power1.inOut' }, d(at))
      else tl.fromTo(e, { opacity: 0, scale: Motion.reduced ? 1 : 0.7 }, { opacity: 1, scale: 1, duration: d(dur), ease: EASE.OUT }, d(at))
    }
    return els
  }
  /** marks that fade in and breathe twice (never blinking off), ending lit */
  private pulseMarks(tl: gsap.core.Timeline, marks: Mark[], cls: string, at: number): HTMLElement[] {
    const els = marks.flatMap(m => this.resolve(m, cls))
    for (const w of this.wallPaths(els)) this.zaps.push({ pts: w.pts, t0: at, dur: 1.35, mode: 'buzz' })
    for (const e of els) {
      gsap.set(e, { opacity: 0 })
      tl.to(e, { opacity: 1, duration: d(0.22), ease: EASE.OUT }, d(at))
      if (!Motion.reduced) tl.to(e, { opacity: 0.45, duration: 0.26, ease: 'sine.inOut', yoyo: true, repeat: 3 }, at + 0.3)
    }
    return els
  }
  private clearMarks(): void { for (const f of this.figs) f.clearMarks() }
  /** which drawing's marks to play: by the drawing (g01 to g08), not the gate's place, since the gates are reordered */
  private figCase(): number {
    const m = /^g0(\d)/.exec(this.gate?.diagrams[0] ?? '')
    return m ? Number(m[1]) - 1 : -1
  }

  /** a geometric cue on the drawing after a wrong answer (stronger on the second): it points at what to look at,
   *  never at the answer; each step starts on the word that names it when the hint is spoken */
  hintMarks(second: boolean, at: (word: string, nth?: number) => number | null = () => null): void {
    const g = this.figCase()
    const on = (word: string, fallback: number, nth = 1) => { const t = at(word, nth); return t === null ? fallback : t }
    this.clearMarks()
    this.zaps = []
    const tl = gsap.timeline()
    this.timelines.push(tl)
    let all: HTMLElement[] = []
    switch (g) {
      case 0:
        { const t0 = on('three', 0); ['ab', 'bc', 'ca'].forEach((part, k) => { all = all.concat(this.draw(tl, [{ fig: 'all', part }], HINT, t0 + k * 0.45, 0.4)) }) } break
      case 1: all = this.pulseMarks(tl, [{ fig: 'all', part: 'arc' }], HINT, on('angles', 0)); break
      case 2: all = this.pulseMarks(tl, [{ fig: 0, part: 'square' }], HINT, on('right', 0)); break
      case 3:
        all = this.pulseMarks(tl, [{ fig: 0, part: 'tick' }], HINT, 0)
        all = all.concat(this.pulseMarks(tl, [{ fig: 0, part: 'arc', index: 1 }, { fig: 0, part: 'arc', index: 2 }], HINT, on('divide', 1.0))); break
      case 4: all = this.pulseMarks(tl, [{ fig: 0, part: 'tick' }], HINT, on('side', 0)); break
      case 5:
        { const t1 = on('whole', 0.7)
        all = this.draw(tl, [{ fig: 0, part: 'ab' }, { fig: 0, prim: { t: 'line', part: 'ab', a: [110, 43], b: [302.258, 154] } }, { fig: 0, part: 'ad' }], HINT, 0, 0.5)
        // (no right-angle square on this drawing: the question states angle A, so x's wedge pulses instead)
        all = all.concat(this.pulseMarks(tl, [{ fig: 0, part: 'arc' }], HINT, t1)) } break
      case 6:
        { const t0 = on('6', 0), t1 = Math.max(t0 + 0.6, on('8', 0.6) + 0.5)
        all = this.draw(tl, [{ fig: 0, part: 'ab' }, { fig: 0, part: 'ca' }], HINT, t0, 0.45)
        all = all.concat(this.pulseMarks(tl, [{ fig: 0, part: 'square' }], HINT, t1)) } break
      case 7:
        { const t0 = on('13', 0), t1 = Math.max(t0 + 0.55, on('subtract', 0.55))
        all = this.draw(tl, [{ fig: 0, part: 'bc' }], HINT, t0, 0.45)
        all = all.concat(this.draw(tl, [{ fig: 0, part: 'ab' }], HINT, t1, 0.35)) } break
      default: break
    }
    // the first hint's marks clear a moment after they finish, so the question comes back on a clean drawing; the
    // second hint's stay until the answer (held for real seconds, so they are seen with reduced motion too)
    if (!second && all.length) tl.to(all, { opacity: 0, duration: d(0.35), ease: EASE.IN, onComplete: () => all.forEach(e => e.remove()) }, tl.duration() + 1)
    if (this.zaps.length && !Motion.reduced) this.onTrace?.(this.zaps, 'hint')
  }

  /** the relationship, animated once the answer is confirmed (stays until the overlay retracts) */
  successMarks(): void {
    const g = this.figCase()
    const c = this.gate?.correctIndex ?? 0
    this.clearMarks()
    this.zaps = []
    const tl = gsap.timeline()
    this.timelines.push(tl)
    switch (g) {
      case 0: this.draw(tl, [{ fig: c, part: 'ab' }, { fig: c, part: 'bc', reverse: true }, { fig: c, part: 'ca' }], OK, 0, 0.36); break
      case 1:
        // the base angles pulse, then the equal slopes
        this.draw(tl, [{ fig: c, part: 'arc', index: 0 }, { fig: c, part: 'arc', index: 2 }], OK, 0, 0.25)
        this.draw(tl, [{ fig: c, part: 'ab' }, { fig: c, part: 'bc', reverse: true }], OK, 0.35, 0.3); break
      case 2:
        this.draw(tl, [{ fig: 0, part: 'square' }], OK, 0, 0.25)
        this.draw(tl, [{ fig: 0, part: 'ca' }], OK, 0.25, 0.35); break
      case 3: this.draw(tl, [{ fig: 0, part: 'arc', index: 1 }, { fig: 0, part: 'arc', index: 2 }], OK, 0, 0.35); break
      case 4:
        this.draw(tl, [{ fig: 0, part: 'ab' }], OK, 0, 0.2)
        this.draw(tl, [{ fig: 0, part: 'bc' }], OK, 0.2, 0.2)
        this.draw(tl, [{ fig: 0, part: 'ca' }], OK, 0.4, 0.2); break
      case 5:
        // trace ABD, then the 30 degree wedge
        this.draw(tl, [{ fig: 0, part: 'ab' }, { fig: 0, prim: { t: 'line', part: 'ab', a: [110, 43], b: [302.258, 154] } }, { fig: 0, part: 'ad' }], OK, 0, 0.4)
        this.draw(tl, [{ fig: 0, part: 'arc' }], OK, 0.45, 0.35); break
      case 6:
        this.draw(tl, [{ fig: 0, part: 'ab' }], OK, 0, 0.18)
        this.draw(tl, [{ fig: 0, part: 'ca' }], OK, 0.18, 0.18)
        this.draw(tl, [{ fig: 0, part: 'bc' }], OK, 0.36, 0.19); break
      case 7: {
        this.draw(tl, [{ fig: 0, part: 'ca' }], OK, 0, 0.4)
        // the answer's x turns green where it stands (a copy drawn over it sat off it, far off on a turned drawing)
        const x = this.figs[0]?.labelEl('varX')
        if (x) tl.call(() => x.classList.add('dg-mark', OK), [], d(0.3))
        break
      }
      default: break
    }
    if (this.zaps.length && !Motion.reduced) this.onTrace?.(this.zaps, 'ok')
  }

  /** the answers lock before the wall releases (the engraving then drains out to the latches with the release) */
  retract(): Promise<void> {
    this.enable(false)
    return new Promise(res => { this.timelines.push(gsap.delayedCall(d(0.16), res)) })
  }
  unmount(): void {
    for (const t of this.timelines) t.kill()
    this.timelines = []
    if (this.panel) gsap.killTweensOf([this.panel, this.q, this.msg, this.qText])
    this.root.textContent = ''
    this.root.hidden = true
    this.cells = []; this.texts = []; this.keys = []; this.switches = []; this.figs = []
    this.enabled = false
    this.ruledOut.clear()
    this.shoot = false
    this.areas = []
    this.mounted = false
    this.gate = null
    this.painter.detach()
    if (this.wall) { this.wall.etchOn = 0; gateEtch().clear() }
    this.etchMap = null
    this.wall = null
  }
  /** the demo: the middle button reads "pressed" */
  pressVisual(i: number): void {
    const b = this.switches[i]
    if (b) this.timelines.push(gsap.timeline().to(b, { scale: 0.9, duration: 0.08, ease: EASE.OUT }).to(b, { scale: 1, duration: 0.16, ease: EASE.OUT }))
  }
  /** a switch's centre on screen */
  /** the drawings' triangles in wall metres, as engraved, in figure order (empty before the layout) */
  wallTriangles(): [number, number][][] {
    const m = this.etchMap
    if (!m) return []
    const out: [number, number][][] = []
    for (const f of this.figs) { const o = f.outlineScreen(); if (o) out.push(o.map(([x, y]) => [m.ax * x + m.bx, m.ay * y + m.by] as [number, number])) }
    return out
  }
  switchPoint(i: number): { x: number; y: number; top: number } | null {
    const r = this.switches[i]?.getBoundingClientRect()
    return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2, top: r.top } : null
  }
}
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3()
/** a triangle's incentre (the safest point inside it) */
function incentre(t: [number, number][]): { x: number; y: number } {
  const [A, B, C] = t
  const a = Math.hypot(B[0] - C[0], B[1] - C[1]), b = Math.hypot(A[0] - C[0], A[1] - C[1]), c = Math.hypot(A[0] - B[0], A[1] - B[1]), p = a + b + c || 1
  return { x: (a * A[0] + b * B[0] + c * C[0]) / p, y: (a * A[1] + b * B[1] + c * C[1]) / p }
}
/** the lowest edge of the HUD's facets and tools (CSS px; 0 when hidden) */
function hudFoot(): number {
  let y = 0
  for (const id of ['progress', 'btn-pause']) {
    const e = document.getElementById(id)
    if (e?.offsetParent) y = Math.max(y, e.getBoundingClientRect().bottom)
  }
  return y
}
