// The heads-up display, laid out for 1280 x 720 with 24-36 px margins and the safe area: the ball count top left (a
// disc showing 1-5 balls per tap, then the stock), the run bar in the centre, Pause in its own corner with the voice
// replay beside it (the eight facets of progress and "Run 02 / 07" or "Gate 02 / 08" are for screen readers only)
// at gates, the one banked boost bottom left, one short instruction near the lower edge (shown once, cleared once it
// has been done), floating +N labels on pickups and the 130 ms edge shade on a collision. At a gate the combat HUD
// parks. All text by key.
import { gsap, enter, exit, pulse, floatLabel, d, Motion, EASE } from './motion.ts'
import type { BoostKind } from '../game/reserve.mjs'

const $ = (id: string) => document.getElementById(id)!
// solid glyphs (no outlines): an hourglass (time slows), a burst star, a fast-forward pair (free fire)
const ICONS: Record<BoostKind, string> = {
  focus: '<svg viewBox="0 0 36 36"><path d="M10 5h16v3.5c0 4.2-3.6 6.8-5.6 9.5 2 2.7 5.6 5.3 5.6 9.5V31H10v-3.5c0-4.2 3.6-6.8 5.6-9.5C13.6 15.3 10 12.7 10 8.5z"/></svg>',
  burst: '<svg viewBox="0 0 36 36"><path d="M18 2l3.6 9.3 9.7-2.6-6.1 8 6.1 8-9.7-2.6L18 34l-3.6-11.9-9.7 2.6 6.1-8-6.1-8 9.7 2.6z"/></svg>',
  flow: '<svg viewBox="0 0 36 36"><path d="M5 8l13 10L5 28zM18 8l13 10-13 10z"/></svg>',
}
const NAME_KEY: Record<BoostKind, string> = { focus: 'boostFocus', burst: 'boostBurst', flow: 'boostFlow' }
export const boostName = (k: BoostKind): string => T(NAME_KEY[k])

export class Hud {
  readonly root = $('hud')
  private ammo = $('ammo')
  private ammoN = $('ammo-n')
  private ammoSr = $('ammo-sr')
  private disc = $('ammo-dots')
  private dots = Array.from(this.disc.children) as HTMLElement[]
  private progress = $('progress')
  private runbar = $('runbar')
  private runFill = $('runbar-fill')
  private toastEl = $('toast')
  readonly boostBtn = $('boost') as HTMLButtonElement
  private boostFill = $('boost-fill')
  private boostIcon = $('boost-icon')
  private boostName = $('boost-name')
  readonly voiceBtn = $('btn-voice') as HTMLButtonElement
  readonly pauseBtn = $('btn-pause') as HTMLButtonElement
  /** the optional bonus beside a low count, and Back out of a bonus wall */
  readonly bonusBtn = $('btn-bonus') as HTMLButtonElement
  private bonusText = $('btn-bonus-text')
  readonly backBtn = $('btn-back') as HTMLButtonElement
  private fx = $('fx-layer')
  private edge = $('edge')
  private flash = $('hit-flash')
  private countEl = $('run-count')
  private hintEl = $('hint-line')
  private hintKey = ''
  private facets: HTMLElement[] = []
  private shown = -1
  private volley = 1
  private lowArmed = true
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
      const prev = this.shown
      this.ammoN.textContent = String(n)
      this.ammoSr.textContent = T('ballsLabel', { n })
      if (animate && up) pulse(this.ammo, 1.08)
      // the count itself bounces: up with a springy pop, down with a quick squash
      if (animate && prev >= 0 && !Motion.reduced) {
        gsap.killTweensOf(this.ammoN)
        gsap.fromTo(this.ammoN, { scale: up ? 1.32 : 0.82, y: up ? -3 : 2 }, { scale: 1, y: 0, duration: up ? 0.38 : 0.22, ease: up ? 'back.out(3)' : 'back.out(2)' })
      }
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
    this.disc.dataset.n = String(Math.max(1, Math.min(5, volley)))
    this.dots.forEach((dEl, i) => dEl.classList.toggle('is-on', i < volley))
  }
  resetLow(): void { this.lowArmed = true }
  pulseAmmo(): void { pulse(this.ammo, 1.12) }

  /** at a gate the combat HUD parks: the facets, the counter and the tools stay */
  gateMode(on: boolean): void {
    gsap.killTweensOf(this.ammo)
    this.ammo.style.opacity = this.ammo.style.transition = ''
    this.root.classList.toggle('is-gate', on); this.ammoMode(on ? 'off' : 'on')
  }
  /** at a gate (where the count is hidden): show it while a reward flies in, then fade it away again */
  peekAmmo(sec: number): void {
    if (!this.root.classList.contains('is-gate')) return
    const a = this.ammo
    gsap.killTweensOf(a)
    a.style.transition = 'none'
    a.style.visibility = 'visible' // over .hud.is-gate .ammo { visibility: hidden }
    gsap.timeline()
      .fromTo(a, { opacity: 0 }, { opacity: 1, duration: d(0.2), ease: EASE.OUT })
      .to(a, { opacity: 0, duration: d(0.3), ease: EASE.IN }, sec)
      .add(() => { a.style.visibility = this.root.classList.contains('is-gate') ? 'hidden' : ''; a.style.opacity = a.style.transition = '' })
  }
  /** "Run 02 / 07" or "Gate 02 / 08", for screen readers (null: none) */
  count(kind: 'run' | 'gate' | null, n = 0, total = 0): void {
    this.countEl.textContent = kind ? T(kind === 'run' ? 'runCounter' : 'gateCounter', { n: String(n).padStart(2, '0'), total: String(total).padStart(2, '0') }) : ''
  }
  /** the one short instruction near the lower edge (null clears it) */
  instruction(key: string | null): void {
    if (key === this.hintKey) return
    this.hintKey = key ?? ''
    gsap.killTweensOf(this.hintEl)
    if (key) {
      this.hintEl.textContent = T(key)
      this.hintEl.hidden = false
      gsap.fromTo(this.hintEl, { opacity: 0, y: Motion.reduced ? 0 : 8 }, { opacity: 1, y: 0, duration: d(0.25), ease: EASE.OUT })
    } else if (!this.hintEl.hidden) {
      gsap.to(this.hintEl, { opacity: 0, duration: d(0.2), ease: EASE.IN, onComplete: () => { this.hintEl.hidden = true } })
    }
  }
  get instructing(): boolean { return this.hintKey !== '' }
  progressVisible(on: boolean): void { this.progress.style.visibility = on ? '' : 'hidden'; if (on) for (const f of this.facets) gsap.set(f, { opacity: 1, scale: 1 }) }
  /** S20: facet i leaves the display for the prize */
  facetFlown(i: number, delay: number): void { gsap.to(this.facets[i], { opacity: 0, scale: 1.6, duration: d(0.18), delay: d(delay), ease: EASE.IN }) }
  setProgress(mask: number): void {
    let n = 0
    this.facets.forEach((f, i) => { const on = !!(mask & (1 << i)); f.classList.toggle('is-on', on); if (on) n++ })
    this.progress.setAttribute('aria-label', T('progressLabel', { n, total: 8 }))
  }
  lightFacet(i: number): void { const f = this.facets[i]; if (f) { f.classList.add('is-on'); pulse(f, 1.5) } }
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
  toast(html: string, sec = 1.6, rich = false): void {
    if (rich) this.toastEl.innerHTML = html
    else this.toastEl.textContent = html
    enter(this.toastEl, { y: 8 })
    this.toastLeft = sec
  }
  /** B01: "Solve for +10" beside a low count; it springs in, and leaves without a fuss */
  bonusOffer(on: boolean, n: number): void {
    const b = this.bonusBtn
    if (on === !b.hidden) return
    if (on) {
      this.bonusText.textContent = T('bonusOffer', { n })
      b.setAttribute('aria-label', T('bonusOfferLabel', { n }))
      b.hidden = false
      enter(b, { scale: 0.8, y: 0, dur: 0.24 })
    } else {
      gsap.killTweensOf(b)
      b.hidden = true
    }
  }
  /** a +N label rising 16 px over 350 ms from a pickup */
  plus(n: number, x: number, y: number, kind: string): void { floatLabel(this.fx, T('rewardPlus', { n }), x, y, 'fx-plus--' + kind) }
  /**
   * A crash: a quick flash at the impact point, small glass chips flying out of it, and the cost popping there
   * (scales past full size and settles, then rises and fades). Reduced motion keeps the flash and the number, still.
   */
  impact(n: number, x: number, y: number, tint: string): void {
    const f = this.flash
    gsap.killTweensOf(f)
    f.style.setProperty('--fx', Math.round(x) + 'px')
    f.style.setProperty('--fy', Math.round(y) + 'px')
    gsap.timeline().set(f, { opacity: 0 }).to(f, { opacity: Motion.reduced ? 0.3 : 0.7, duration: 0.04, ease: 'none' }).to(f, { opacity: 0, duration: 0.26, ease: EASE.IN })
    if (!Motion.reduced) {
      for (let i = 0; i < 14; i++) {
        const c = document.createElement('div')
        c.className = 'fx-chip'
        c.style.setProperty('--chip', tint)
        this.fx.appendChild(c)
        const a = (i / 14) * Math.PI * 2 + Math.random() * 0.4, dist = 90 + Math.random() * 120, s = 0.6 + Math.random() * 0.9
        gsap.set(c, { x: x - 8, y: y - 7, rotation: Math.random() * 360, scale: s, opacity: 1 })
        gsap.to(c, { x: x - 8 + Math.cos(a) * dist, y: y - 7 + Math.sin(a) * dist + 30, rotation: '+=' + (Math.random() * 540 - 270), scale: s * 0.4, opacity: 0, duration: 0.5 + Math.random() * 0.2, ease: 'power3.out', onComplete: () => c.remove() })
      }
    }
    if (n > 0) this.pop('−' + n, x, y, 'fx-impact', 0.66)
  }
  /** a gate's reward: "+n" pops big in mint over the key and holds a moment (what the tutorial's +3 shows) */
  reward(n: number, x: number, y: number): void { this.pop(T('rewardPlus', { n }), x, y, 'fx-impact fx-impact--gain', 1.1) }
  /** a number that pops (past full size, settles), rises and fades; reduced motion: it only appears and fades */
  private pop(text: string, x: number, y: number, cls: string, hold: number): void {
    const el = document.createElement('div')
    el.className = cls
    el.textContent = text
    this.fx.appendChild(el)
    const w = el.offsetWidth, h = el.offsetHeight
    gsap.set(el, { x: x - w / 2, y: y - h / 2, scale: Motion.reduced ? 1 : 0.4, opacity: 1, transformOrigin: '50% 50%' })
    const tl = gsap.timeline({ onComplete: () => el.remove() })
    if (!Motion.reduced) tl.to(el, { scale: 1.4, duration: 0.14, ease: 'back.out(3)' }).to(el, { scale: 1, duration: 0.18, ease: 'power2.out' })
    tl.to(el, { y: y - h / 2 - (Motion.reduced ? 0 : 46), duration: hold - 0.04, ease: 'power2.out' }, 0.2)
      .to(el, { opacity: 0, duration: 0.26, ease: EASE.IN }, hold)
  }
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
      gsap.set(this.boostFill, { scaleY: frac }) // a running boost drains like a glass emptying
      this.boostBtn.disabled = !active && !usable
    }
  }

  update(dt: number): void {
    if (this.toastLeft >= 0) {
      this.toastLeft -= dt
      if (this.toastLeft < 0) void exit(this.toastEl)
    }
  }
  clearTransient(): void {
    this.instruction(null)
    this.toastLeft = -1
    gsap.killTweensOf(this.toastEl)
    gsap.set(this.toastEl, { opacity: 0 })
    this.fx.textContent = ''
    this.bonusOffer(false, 0)
  }
  get reduced(): boolean { return Motion.reduced }
}
