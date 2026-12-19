// The heads-up display: one small ammo pill top centre (ball glyph, stock, 1-5 volley dots), gate progress (eight
// facets) and the run bar on the left, pause and replay-voice on the right, the banked boost bottom left, the run
// note, short toasts, floating +N labels and the 130 ms edge darkening on a collision. All text by key.
import { gsap, enter, exit, pulse, floatLabel, d, Motion, EASE } from './motion.ts'
import type { BoostKind } from '../game/reserve.mjs'

const $ = (id: string) => document.getElementById(id)!
const ICONS: Record<BoostKind, string> = {
  focus: '<svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="13"/><path d="M18 10v8l5 4"/></svg>',
  burst: '<svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="4"/><path d="M18 3v6M18 27v6M3 18h6M27 18h6M7.4 7.4l4.2 4.2M24.4 24.4l4.2 4.2M7.4 28.6l4.2-4.2M24.4 11.6l4.2-4.2"/></svg>',
  flow: '<svg viewBox="0 0 36 36"><path d="M18 18c-3-4.5-6-6.5-9-6.5a6.5 6.5 0 0 0 0 13c3 0 6-2 9-6.5s6-6.5 9-6.5a6.5 6.5 0 0 1 0 13c-3 0-6-2-9-6.5z"/></svg>',
}
const NAME_KEY: Record<BoostKind, string> = { focus: 'boostFocus', burst: 'boostBurst', flow: 'boostFlow' }
export const boostName = (k: BoostKind): string => T(NAME_KEY[k])

export class Hud {
  readonly root = $('hud')
  private ammo = $('ammo')
  private ammoN = $('ammo-n')
  private ammoSr = $('ammo-sr')
  private dots = Array.from($('ammo-dots').children) as HTMLElement[]
  private progress = $('progress')
  private runbar = $('runbar')
  private runFill = $('runbar-fill')
  private note = $('run-note')
  private noteLabel = $('run-note-label')
  private noteText = $('run-note-text')
  private toastEl = $('toast')
  readonly boostBtn = $('boost') as HTMLButtonElement
  private boostArc = $('boost-arc')
  private boostIcon = $('boost-icon')
  private boostName = $('boost-name')
  readonly voiceBtn = $('btn-voice') as HTMLButtonElement
  readonly pauseBtn = $('btn-pause') as HTMLButtonElement
  private fx = $('fx-layer')
  private edge = $('edge')
  private facets: HTMLElement[] = []
  private shown = -1
  private volley = 1
  private lowArmed = true
  private noteLeft = -1
  private toastLeft = -1
  private boostShown: string = ''

  constructor() {
    for (let i = 0; i < 8; i++) {
      const f = document.createElement('i')
      f.className = 'facet'
      this.progress.appendChild(f)
      this.facets.push(f)
    }
  }

  visible(on: boolean): void {
    if (on === !this.root.hidden) return
    this.root.hidden = !on
    if (on) enter(this.root, { y: -6 })
  }
  /** the ammo pill: shown during runs and the practice, dimmed at gates */
  ammoMode(mode: 'on' | 'dim' | 'off'): void {
    this.ammo.style.visibility = mode === 'off' ? 'hidden' : ''
    this.ammo.classList.toggle('is-dim', mode === 'dim')
  }
  /** stock and volley size; the low warning shows once at 5 or fewer and re-arms above 5 */
  setBalls(n: number, volley: number, animate = true): void {
    if (n !== this.shown) {
      const up = n > this.shown && this.shown >= 0
      this.ammoN.textContent = String(n)
      this.ammoSr.textContent = T('ballsLabel', { n })
      if (animate && up) pulse(this.ammo, 1.08)
      this.shown = n
    }
    this.ammo.classList.toggle('is-low', n > 0 && n <= 5)
    this.ammo.classList.toggle('is-empty', n === 0)
    // one brief low-stock warning (a pulse of the amber count, no words); re-armed above 5
    if (n > 5) this.lowArmed = true
    else if (this.lowArmed && animate) { this.lowArmed = false; pulse(this.ammo, 1.15) }
    if (volley !== this.volley) {
      if (volley > this.volley && animate) pulse(this.ammo, 1.12)
      this.volley = volley
      this.ammo.setAttribute('aria-label', T('volleyLabel', { n: volley }))
    }
    this.dots.forEach((dEl, i) => dEl.classList.toggle('is-on', i < volley))
  }
  resetLow(): void { this.lowArmed = true }
  pulseAmmo(): void { pulse(this.ammo, 1.12) }

  /** at a gate only the tools stay (the gate label carries the progress) */
  gateMode(on: boolean): void { this.root.classList.toggle('is-gate', on); this.ammoMode(on ? 'off' : 'on') }
  progressVisible(on: boolean): void { this.progress.style.visibility = on ? '' : 'hidden'; if (on) for (const f of this.facets) gsap.set(f, { opacity: 1, scale: 1 }) }
  /** S20: facet i leaves the display for the prize */
  facetFlown(i: number, delay: number): void { gsap.to(this.facets[i], { opacity: 0, scale: 1.6, duration: d(0.18), delay: d(delay), ease: EASE.IN }) }
  setProgress(mask: number): void {
    let n = 0
    this.facets.forEach((f, i) => { const on = !!(mask & (1 << i)); f.classList.toggle('is-on', on); f.classList.toggle('is-final', on && i === 7); if (on) n++ })
    this.progress.setAttribute('aria-label', T('progressLabel', { n, total: 8 }))
  }
  lightFacet(i: number): void { const f = this.facets[i]; if (f) { f.classList.add('is-on'); if (i === 7) f.classList.add('is-final'); pulse(f, 1.5) } }
  /** screen centre of progress facet i (S02 fold, S20 flight) */
  facetPoint(i: number): { x: number; y: number } {
    const r = this.facets[i].getBoundingClientRect()
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
  }

  private runK = -1
  runBar(on: boolean, k = 0): void {
    this.runbar.classList.toggle('is-on', on)
    const q = Math.round(Math.max(0, Math.min(1, k)) * 272) / 272 // 136 css px bar: half a css pixel per step
    if (q === this.runK) return
    this.runK = q
    gsap.set(this.runFill, { scaleX: q })
  }
  /** "Run 2 / 7" and the instruction: two seconds, then a 180 ms fade */
  runNote(label: string, text: string, sec = 2): void {
    this.noteLabel.textContent = label
    this.noteText.textContent = text
    enter(this.note, { y: -6 })
    this.noteLeft = sec
  }
  hideRunNote(): void { this.noteLeft = -1; gsap.killTweensOf(this.note); gsap.set(this.note, { opacity: 0 }) }
  toast(html: string, sec = 1.6, rich = false): void {
    if (rich) this.toastEl.innerHTML = html
    else this.toastEl.textContent = html
    enter(this.toastEl, { y: 8 })
    this.toastLeft = sec
  }
  /** a +N label rising 16 px over 350 ms from a pickup */
  plus(n: number, x: number, y: number, kind: string): void { floatLabel(this.fx, T('rewardPlus', { n }), x, y, 'fx-plus--' + kind) }
  cost(n: number, x: number, y: number): void { floatLabel(this.fx, '−' + n, x, y, 'fx-cost') }
  /** darken only the screen edges for 130 ms */
  edgeHit(): void {
    gsap.killTweensOf(this.edge)
    gsap.timeline().set(this.edge, { opacity: 0 }).to(this.edge, { opacity: 1, duration: 0.03, ease: 'none' }).to(this.edge, { opacity: 0, duration: 0.1, ease: EASE.IN })
  }

  /** the banked or running boost: one thumb-sized control bottom left */
  setBoost(bank: BoostKind | null, active: BoostKind | null, remaining: number, total: number, usable: boolean): void {
    const kind = active ?? bank
    const key = kind ? kind + (active ? ':a' : ':b') : ''
    if (key !== this.boostShown) {
      this.boostShown = key
      if (!kind) { void exit(this.boostBtn, { hide: true }) }
      else {
        this.boostIcon.innerHTML = ICONS[kind]
        this.boostName.textContent = boostName(kind)
        const label = active ? boostName(kind) : T('boostReady', { name: boostName(kind) })
        this.boostBtn.setAttribute('aria-label', label + '. ' + T(NAME_KEY[kind] + 'Help'))
        this.boostBtn.title = T(NAME_KEY[kind] + 'Help')
        this.boostBtn.classList.toggle('is-active', !!active)
        if (this.boostBtn.hidden) { this.boostBtn.hidden = false; enter(this.boostBtn, { scale: 0.85, y: 0, dur: 0.2 }) }
      }
    }
    if (kind) {
      const frac = active ? remaining / total : 1
      this.boostArc.style.strokeDashoffset = String(201.06 * (1 - frac))
      this.boostBtn.disabled = !active && !usable
    }
  }

  update(dt: number): void {
    if (this.noteLeft >= 0) {
      this.noteLeft -= dt
      if (this.noteLeft < 0) gsap.to(this.note, { opacity: 0, duration: d(0.18), ease: EASE.IN })
    }
    if (this.toastLeft >= 0) {
      this.toastLeft -= dt
      if (this.toastLeft < 0) void exit(this.toastEl)
    }
  }
  clearTransient(): void {
    this.hideRunNote()
    this.toastLeft = -1
    gsap.killTweensOf(this.toastEl)
    gsap.set(this.toastEl, { opacity: 0 })
    this.fx.textContent = ''
  }
  get reduced(): boolean { return Motion.reduced }
}
