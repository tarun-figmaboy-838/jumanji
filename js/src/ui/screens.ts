// Title (S01), mission facets (S02), pause / confirm / fail / finale / error panels, loading and tap-to-resume.
// Words come from data-i18n in index.html or T(key) here; motion from motion.ts.
import { gsap, enter, exit, d, EASE, Motion } from './motion.ts'

const $ = (id: string) => document.getElementById(id)!

export class Screens {
  readonly title = $('title')
  readonly play = $('btn-play') as HTMLButtonElement
  readonly skip = $('btn-skip') as HTMLButtonElement
  readonly pausePanel = $('pause-panel')
  readonly confirmPanel = $('confirm-panel')
  readonly failPanel = $('fail-panel')
  readonly final = $('final')
  readonly again = $('btn-again') as HTMLButtonElement
  readonly errorPanel = $('error-panel')
  readonly resumeTap = $('resume-tap')
  private missionBox = $('mission-facets')
  private tls: gsap.core.Timeline[] = []
  private titleTl: gsap.core.Timeline | null = null

  // ---------- S01 ----------
  showTitle(): void {
    this.title.hidden = false
    const r = Motion.reduced
    const tl = gsap.timeline()
    tl.fromTo(this.title, { opacity: 0 }, { opacity: 1, duration: d(0.3), ease: EASE.OUT })
    // the wordmark settles in, one light sweep crosses it, the line and the Play button follow
    tl.fromTo('#title-logo', { opacity: 0, y: r ? 0 : 14 }, { opacity: 1, y: 0, duration: d(0.6), ease: EASE.OUT }, 0.05)
    if (!r) tl.fromTo('#title-sweep', { xPercent: -140, opacity: 0 }, { xPercent: 560, opacity: 1, duration: 1.1, ease: 'power2.inOut', onComplete: () => { gsap.set('#title-sweep', { opacity: 0 }) } }, 0.45)
    tl.fromTo('#title-sub', { opacity: 0, y: r ? 0 : 8 }, { opacity: 1, y: 0, duration: d(0.4), ease: EASE.OUT }, 0.35)
    tl.fromTo(this.play, { opacity: 0, y: r ? 0 : 10 }, { opacity: 1, y: 0, duration: d(0.4), ease: EASE.OUT, clearProps: 'transform,opacity' }, 0.55)
    this.tls.push(tl)
    this.titleTl = tl
    // keyboard-ready without a focus ring on load (the ring appears once the keyboard is used)
    this.play.focus({ preventScroll: true, focusVisible: false } as FocusOptions)
  }
  hideTitle(): Promise<void> {
    // the endless logo float stops with the title
    const tl = this.titleTl; this.titleTl = null
    return exit(this.title, { hide: true, dur: 0.3 }).then(() => { tl?.kill() })
  }

  // ---------- S02: eight empty facets fold into the progress display ----------
  mission(): Promise<void> {
    const box = this.missionBox
    box.textContent = ''
    box.hidden = false
    gsap.set(box, { opacity: 1 })
    const fs: HTMLElement[] = []
    for (let i = 0; i < 8; i++) { const f = document.createElement('i'); f.className = 'facet'; box.appendChild(f); fs.push(f) }
    return new Promise(res => {
      const tl = gsap.timeline({ onComplete: () => { box.hidden = true; box.textContent = ''; res() } })
      // the eight facets light one by one, then empty: eight gates still to unlock
      tl.fromTo(fs, { opacity: 0, scale: 0.6 }, { opacity: 1, scale: 1, duration: d(0.2), ease: EASE.OUT, stagger: d(0.05) })
      fs.forEach((f, i) => tl.add(() => f.classList.add('is-lit'), d(0.12 + i * 0.05)))
      tl.add(() => fs.forEach(f => f.classList.remove('is-lit')), d(0.85))
      // then they shrink and fade where they are (no progress display to fold into)
      tl.to(fs, { opacity: 0, scale: Motion.reduced ? 1 : 0.6, duration: d(0.3), ease: EASE.IN, stagger: d(0.03) }, d(1.15))
      this.tls.push(tl)
    })
  }

  // ---------- panels ----------
  open(panel: HTMLElement): void {
    panel.hidden = false
    enter(panel, { y: 0, dur: 0.15 })
    enter(panel.querySelector('.panel'), { y: 10, dur: 0.2 })
    const first = panel.querySelector('button:not([hidden])') as HTMLButtonElement | null
    first?.focus({ preventScroll: true })
  }
  /** show at once (while paused, animations are frozen) */
  openNow(panel: HTMLElement): void {
    gsap.killTweensOf(panel)
    panel.hidden = false
    panel.style.opacity = '1'
    const inner = panel.querySelector('.panel') as HTMLElement | null
    if (inner) { gsap.killTweensOf(inner); inner.style.opacity = '1'; inner.style.transform = 'none' }
    ;(panel.querySelector('button:not([hidden])') as HTMLButtonElement | null)?.focus({ preventScroll: true })
  }
  close(panel: HTMLElement): void { if (!panel.hidden) void exit(panel, { hide: true, dur: 0.12 }) }
  closeNow(panel: HTMLElement): void { gsap.killTweensOf(panel); panel.hidden = true; panel.style.opacity = '' }
  setPauseLabels(sound: boolean, voice: boolean, reduced: boolean): void {
    $('btn-sound').textContent = T(sound ? 'soundOn' : 'soundOff')
    $('btn-voice-toggle').textContent = T(voice ? 'voiceOn' : 'voiceOff')
    $('btn-motion').textContent = T(reduced ? 'motionReduced' : 'motionFull')
    $('btn-sound').setAttribute('aria-pressed', String(sound))
    $('btn-voice-toggle').setAttribute('aria-pressed', String(voice))
    $('btn-motion').setAttribute('aria-pressed', String(reduced))
  }
  /** run failure: a deep navy shade rises round the edges of the screen (and fades when the run restarts) */
  failGlow(on: boolean): void {
    const el = $('fail-glow')
    gsap.killTweensOf(el)
    if (on) gsap.fromTo(el, { opacity: 0 }, { opacity: 1, duration: d(0.45), ease: EASE.OUT })
    else gsap.to(el, { opacity: 0, duration: d(0.2), ease: EASE.IN })
  }
  fail(distance: number, best: number): void {
    $('fail-distance').textContent = T('distanceReached', { m: distance })
    $('fail-best').textContent = T('bestDistance', { m: best })
    this.open(this.failPanel)
  }

  // ---------- S20 ----------
  /** S20: "Tunnel cleared" and "All eight gates unlocked" rise over the prism */
  finalText(): void {
    this.final.hidden = false; this.again.hidden = true
    gsap.set(this.final, { opacity: 1 }); gsap.set(['#final-row', '#final-stars'], { opacity: 0 })
    const r = Motion.reduced
    const tl = gsap.timeline()
    tl.fromTo('#final-title', { opacity: 0, y: r ? 0 : 12 }, { opacity: 1, y: 0, duration: d(0.5), ease: EASE.OUT })
    tl.fromTo('#final-sub', { opacity: 0, y: r ? 0 : 8 }, { opacity: 1, y: 0, duration: d(0.4), ease: EASE.OUT }, d(0.25))
    this.tls.push(tl)
  }
  /** the result without words: the eight facets pop in one by one (gold for a gate answered right first time,
   *  onFacet(i, gold) for each), the balls you kept count up with a tick every few (onTick), the total bumps
   *  (onTotal), then three stars land one by one, the earned ones gold (onStar(i, earned)). Resolves when it has landed. */
  finalResult(balls: number, gold: number, stars: number, cb: { onFacet: (i: number, gold: boolean) => void; onTick: () => void; onTotal: () => void; onStar: (i: number, earned: boolean) => void }): Promise<void> {
    const row = $('final-row'), facets = $('final-facets'), num = $('final-balls'), starRow = $('final-stars')
    facets.replaceChildren(...Array.from({ length: 8 }, (_, i) => {
      const f = document.createElement('i')
      if (gold & (1 << i)) f.className = 'is-gold'
      return f
    }))
    num.textContent = '0'
    let firsts = 0
    for (let i = 0; i < 8; i++) if (gold & (1 << i)) firsts++
    facets.setAttribute('aria-label', T('firstTryLabel', { n: firsts }))
    starRow.setAttribute('aria-label', T('starsLabel', { n: stars }))
    $('final-balls-sr').textContent = T('ballsKept', { n: balls })
    const starEls = [...starRow.children] as HTMLElement[]
    starEls.forEach((el, i) => el.classList.toggle('is-on', i < stars))
    gsap.set(starRow, { opacity: 1 })
    gsap.set(starEls, { opacity: 0 })
    return new Promise(res => {
      const tl = gsap.timeline({ onComplete: () => res() })
      tl.fromTo(row, { opacity: 0, y: Motion.reduced ? 0 : 16, scale: Motion.reduced ? 1 : 0.9 }, { opacity: 1, y: 0, scale: 1, duration: d(0.35), ease: EASE.POP })
      ;[...facets.children].forEach((f, i) => {
        tl.fromTo(f, { opacity: 0, scale: Motion.reduced ? 1 : 0.2 }, { opacity: 1, scale: 1, duration: d(0.26), ease: 'back.out(2.6)', onStart: () => cb.onFacet(i, !!(gold & (1 << i))) }, d(0.25 + i * 0.12))
      })
      // the count runs longer for a bigger total (0.6-1.8 s), ticking every third ball
      const c = { v: 0 }
      let last = 0
      tl.to(c, { v: balls, duration: d(Math.min(1.8, 0.6 + balls * 0.016)), ease: 'power2.out', onUpdate: () => {
        const v = Math.round(c.v)
        num.textContent = String(v)
        if (v - last >= 3) { last = v; cb.onTick() }
      } }, d(1.3))
      tl.fromTo(num, { scale: 1.3 }, { scale: 1, duration: d(0.4), ease: 'back.out(3)', onStart: cb.onTotal }, '>')
      // three stars, 0.32 s apart: earned ones spin in gold and overshoot, the others only fade up
      starEls.forEach((el, i) => {
        const on = i < stars
        tl.fromTo(el, { opacity: 0, scale: Motion.reduced ? 1 : 0.2, rotation: Motion.reduced ? 0 : -40 },
          { opacity: on ? 1 : 0.4, scale: 1, rotation: 0, duration: d(0.45), ease: on ? 'back.out(2.4)' : EASE.OUT, onStart: () => cb.onStar(i, on) }, i ? '>-0.13' : '>+0.15')
      })
      this.tls.push(tl)
    })
  }
  finalButton(): void {
    this.again.hidden = false
    enter(this.again, { y: 10, dur: 0.25 })
    this.again.focus({ preventScroll: true, focusVisible: false } as FocusOptions)
  }
  hideFinal(): void { gsap.killTweensOf([this.final, this.again]); this.final.hidden = true; this.again.hidden = true }

  error(titleKey: string, bodyKey: string): void {
    $('error-title').textContent = T(titleKey)
    $('error-text').textContent = T(bodyKey)
    this.errorPanel.hidden = false
    ;($('btn-error-retry') as HTMLButtonElement).focus()
  }
  loading(k: number): void { gsap.set('#loading-fill', { scaleX: k }) }
  booted(): void { document.body.classList.remove('is-booting') }
  showSkip(on: boolean): void {
    if (on && this.skip.hidden) { this.skip.hidden = false; enter(this.skip, { y: 6 }) }
    else if (!on && !this.skip.hidden) void exit(this.skip, { hide: true })
  }
  killAll(): void { for (const t of this.tls) t.kill(); this.tls = [] }
}
