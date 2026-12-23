// Title (S01), pause / confirm / fail / finale / error panels, loading and tap-to-resume.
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
  private tls: gsap.core.Timeline[] = []
  private titleTl: gsap.core.Timeline | null = null
  /** the Play key's crystal life while the title waits: a light sweep and two glints every few seconds */
  private playIdle: gsap.core.Timeline | null = null

  // ---------- S01 ----------
  showTitle(): void {
    this.title.hidden = false
    const r = Motion.reduced
    const tl = gsap.timeline()
    // back from a game (Play again, Start over): the lift the title left with is undone, so its shading covers the screen
    gsap.set(this.title, { clearProps: 'transform' })
    tl.fromTo(this.title, { opacity: 0 }, { opacity: 1, duration: d(0.3), ease: EASE.OUT })
    // the wordmark settles in, one light sweep crosses it, the Play button follows
    tl.fromTo('#title-logo', { opacity: 0, y: r ? 0 : 14 }, { opacity: 1, y: 0, duration: d(0.6), ease: EASE.OUT }, 0.05)
    if (!r) tl.fromTo('#title-sweep', { xPercent: -140, opacity: 0 }, { xPercent: 560, opacity: 1, duration: 1.1, ease: 'power2.inOut', onComplete: () => { gsap.set('#title-sweep', { opacity: 0 }) } }, 0.45)
    tl.fromTo(this.play, { opacity: 0, y: r ? 0 : 10 }, { opacity: 1, y: 0, duration: d(0.4), ease: EASE.OUT, clearProps: 'transform,opacity' }, 0.55)
    this.tls.push(tl)
    this.titleTl = tl
    // the key's crystal life: every few seconds a soft light sweep crosses it and two small glints wink (none with
    // reduced motion)
    this.playIdle?.kill(); this.playIdle = null
    if (!r) {
      const sparks = this.play.querySelectorAll('.play-spark')
      const idle = gsap.timeline({ repeat: -1, repeatDelay: 3.2, delay: 1.6 })
      idle.fromTo('#play-sheen', { xPercent: -130, opacity: 0.6 }, { xPercent: 330, opacity: 0.6, duration: 1.0, ease: 'power2.inOut' })
      sparks.forEach((el, i) => idle.fromTo(el, { opacity: 0, scale: 0, rotation: 0 }, { keyframes: [{ opacity: 1, scale: 1, rotation: 45, duration: 0.28, ease: EASE.OUT }, { opacity: 0, scale: 0, rotation: 90, duration: 0.32, ease: EASE.IN }] }, 0.3 + i * 0.35))
      this.playIdle = idle
    }
    // keyboard-ready without a focus ring on load (the ring appears once the keyboard is used)
    this.play.focus({ preventScroll: true, focusVisible: false } as FocusOptions)
  }
  hideTitle(): Promise<void> {
    // the endless logo float stops with the title
    const tl = this.titleTl; this.titleTl = null
    tl?.kill()
    this.playIdle?.kill(); this.playIdle = null
    gsap.set(this.play.querySelectorAll('.play-spark'), { opacity: 0, scale: 0 })
    // the key presses in, light runs across its crystal (with the glass note), and the title lifts away
    if (!Motion.reduced) {
      const press = gsap.timeline()
      press.to(this.play, { scale: 0.9, duration: 0.08, ease: EASE.IN })
        .to(this.play, { scale: 1, duration: 0.22, ease: 'back.out(2.2)' })
        .fromTo('#play-sheen', { xPercent: -130, opacity: 1 }, { xPercent: 330, opacity: 1, duration: 0.34, ease: 'power2.out' }, 0.04)
      this.tls.push(press)
    }
    return exit(this.title, { hide: true, dur: 0.3, delay: Motion.reduced ? 0 : 0.18 }).then(() => {
      gsap.set(this.play, { clearProps: 'transform' }); gsap.set('#play-sheen', { clearProps: 'transform,opacity' })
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
  /** the pause card's one switch: Sound on or off (music, effects and voice) */
  setPauseLabel(sound: boolean): void {
    $('btn-sound').textContent = T(sound ? 'soundOn' : 'soundOff')
    $('btn-sound').setAttribute('aria-pressed', String(sound))
  }
  /** run failure: a deep navy shade rises round the edges of the screen (and fades when the run restarts) */
  failGlow(on: boolean): void {
    const el = $('fail-glow')
    gsap.killTweensOf(el)
    if (on) gsap.fromTo(el, { opacity: 0 }, { opacity: 1, duration: d(0.45), ease: EASE.OUT })
    else gsap.to(el, { opacity: 0, duration: d(0.2), ease: EASE.IN })
  }
  /** out of balls: the distance, and (once per run attempt) "Solve to continue" for `rescue` balls before Retry run */
  fail(distance: number, best: number, rescue = 0): void {
    $('fail-distance').textContent = T('distanceReached', { m: distance })
    $('fail-best').textContent = T('bestDistance', { m: best })
    const btn = $('btn-rescue'), note = $('fail-rescue-note'), retry = $('btn-retry')
    btn.hidden = note.hidden = !rescue
    if (rescue) note.textContent = T('bonusRescueNote', { n: rescue })
    retry.classList.toggle('btn--primary', !rescue)
    retry.classList.toggle('btn--ghost', !!rescue)
    this.open(this.failPanel)
  }

  // ---------- S20 ----------
  /** the white flare as the player breaks the prism (opacity only; softer with reduced motion) */
  flash(): void {
    const f = $('final-flash')
    gsap.killTweensOf(f)
    this.tls.push(gsap.timeline().set(f, { opacity: 0 }).to(f, { opacity: Motion.reduced ? 0.35 : 0.9, duration: 0.06, ease: EASE.OUT }).to(f, { opacity: 0, duration: d(0.9), ease: 'power2.in' }))
  }
  /** S20: "Tunnel cleared" stamps down over the exit, "All eight gates unlocked" rises under it */
  finalText(): void {
    this.final.hidden = false; this.again.hidden = true
    gsap.set(this.final, { opacity: 1 }); gsap.set(['#final-row', '#final-stars'], { opacity: 0 })
    const r = Motion.reduced
    const tl = gsap.timeline()
    tl.fromTo('#final-title', { opacity: 0, scale: r ? 1 : 1.7 }, { opacity: 1, scale: 1, duration: d(0.42), ease: 'back.out(1.6)' })
    tl.fromTo('#final-sub', { opacity: 0, y: r ? 0 : 10 }, { opacity: 1, y: 0, duration: d(0.4), ease: EASE.OUT }, d(0.3))
    this.tls.push(tl)
  }
  /** the result: three stars slam in one by one (the earned ones mint, throwing sparks), then the readout rises and
   *  counts up: first-try gates (their eight segments light in turn), crystals taken, balls kept; one light sweep
   *  crosses it. Resolves when it has landed. */
  finalResult(o: { balls: number; gold: number; crystals: number; stars: number },
    cb: { onTick: () => void; onTotal: () => void; onStar: (i: number, earned: boolean) => void; onSegment: (k: number) => void }): Promise<void> {
    const row = $('final-row'), bar = $('final-facets'), starRow = $('final-stars')
    const first = $('final-first'), gems = $('final-crystals'), num = $('final-balls')
    const segs = Array.from({ length: 8 }, (_, i) => {
      const f = document.createElement('i')
      if (o.gold & (1 << i)) f.className = 'is-gold'
      return f
    })
    bar.replaceChildren(...segs)
    let firsts = 0
    for (let i = 0; i < 8; i++) if (o.gold & (1 << i)) firsts++
    bar.setAttribute('aria-label', T('firstTryLabel', { n: firsts }))
    starRow.setAttribute('aria-label', T('starsLabel', { n: o.stars }))
    $('final-balls-sr').textContent = T('ballsKept', { n: o.balls })
    first.textContent = '0'; gems.textContent = '0'; num.textContent = '0'
    const starEls = [...starRow.children] as HTMLElement[]
    starEls.forEach((el, i) => el.classList.toggle('is-on', i < o.stars))
    gsap.set(starRow, { opacity: 1 })
    gsap.set(starEls, { opacity: 0 })
    gsap.set(segs, { opacity: 0.55 })
    const r = Motion.reduced
    return new Promise(res => {
      const tl = gsap.timeline({ onComplete: () => res() })
      // three stars, 0.3 s apart: earned ones slam down from large and throw sparks, the others only fade up
      starEls.forEach((el, i) => {
        const on = i < o.stars
        tl.fromTo(el, { opacity: 0, scale: r ? 1 : on ? 2.4 : 0.6, rotation: r ? 0 : -30 },
          { opacity: 1, scale: 1, rotation: 0, duration: d(on ? 0.36 : 0.3), ease: on ? 'back.out(1.8)' : EASE.OUT,
            onStart: () => cb.onStar(i, on), onComplete: () => { if (on && !r) this.sparks(el) } }, i ? '>-0.06' : 0)
      })
      tl.fromTo(row, { opacity: 0, y: r ? 0 : 24, scale: r ? 1 : 0.92 }, { opacity: 1, y: 0, scale: 1, duration: d(0.4), ease: EASE.POP }, '>+0.1')
      if (!r) tl.fromTo('#report-sheen', { xPercent: -130, opacity: 1 }, { xPercent: 420, duration: 0.9, ease: 'power2.inOut', onComplete: () => { gsap.set('#report-sheen', { opacity: 0 }) } }, '<+0.15')
      // first try: the segments light in turn as the number climbs
      segs.forEach((el, i) => {
        tl.to(el, { opacity: 1, scale: r ? 1 : 1.25, duration: d(0.08), ease: EASE.OUT,
          onStart: () => { first.textContent = String(segs.slice(0, i + 1).filter(e => e.classList.contains('is-gold')).length); if (el.classList.contains('is-gold')) cb.onSegment(i) } }, i ? '>+0.02' : '<+0.2')
        tl.to(el, { scale: 1, duration: d(0.12), ease: EASE.OUT }, '>')
      })
      tl.fromTo(first, { scale: 1.35 }, { scale: 1, duration: d(0.3), ease: 'back.out(3)' }, '>')
      // crystals, then balls kept: each counts up (a tick every few) and bumps when it lands
      const count = (el: HTMLElement, to: number) => {
        const c = { v: 0 }
        let last = 0
        tl.to(c, { v: to, duration: d(Math.min(1.2, 0.45 + to * 0.006)), ease: 'power2.out', onUpdate: () => {
          const v = Math.round(c.v)
          el.textContent = String(v)
          if (v - last >= Math.max(3, Math.ceil(to / 18))) { last = v; cb.onTick() }
        } }, '>-0.1')
        tl.fromTo(el, { scale: 1.35 }, { scale: 1, duration: d(0.3), ease: 'back.out(3)', onStart: cb.onTotal }, '>')
      }
      count(gems, o.crystals)
      count(num, o.balls)
      this.tls.push(tl)
    })
  }
  /** eight mint sparks thrown out of a landed star (transform and opacity only) */
  private sparks(star: HTMLElement): void {
    const b = star.getBoundingClientRect(), cx = b.left + b.width / 2, cy = b.top + b.height / 2
    for (let k = 0; k < 8; k++) {
      const sp = document.createElement('i')
      sp.className = 'star-spark'
      document.body.appendChild(sp)
      const a = (k / 8) * Math.PI * 2 + Math.random() * 0.4, dist = b.width * (0.9 + Math.random() * 0.5)
      gsap.set(sp, { x: cx, y: cy, rotation: 45, scale: 1, opacity: 1 })
      gsap.to(sp, { x: cx + Math.cos(a) * dist, y: cy + Math.sin(a) * dist, scale: 0.2, opacity: 0, duration: 0.55, ease: EASE.OUT, onComplete: () => sp.remove() })
    }
  }
  finalButton(): void {
    this.again.hidden = false
    if (Motion.reduced) enter(this.again, { y: 0, dur: 0.2 })
    else {
      // it pops in, then breathes gently until pressed
      this.tls.push(gsap.timeline()
        .fromTo(this.again, { opacity: 0, scale: 0.4 }, { opacity: 1, scale: 1, duration: 0.4, ease: 'back.out(2.2)' })
        .to(this.again, { scale: 1.06, duration: 0.9, ease: 'sine.inOut', yoyo: true, repeat: -1 }))
    }
    this.again.focus({ preventScroll: true, focusVisible: false } as FocusOptions)
  }
  hideFinal(): void {
    gsap.killTweensOf([this.final, this.again, '#final-flash'])
    gsap.set('#final-flash', { opacity: 0 })
    document.querySelectorAll('.star-spark').forEach(e => e.remove())
    this.final.hidden = true; this.again.hidden = true
  }

  error(titleKey: string, bodyKey: string): void {
    $('error-title').textContent = T(titleKey)
    $('error-text').textContent = T(bodyKey)
    this.errorPanel.hidden = false
    ;($('btn-error-retry') as HTMLButtonElement).focus()
  }
  loading(k: number): void { gsap.set('#loading-fill', { scaleX: k }) }
  booted(): void { document.body.classList.remove('is-booting') }
  /** Skip intro in its corner; while it shows, the caption and hint line keep clear of it (body.has-skip) */
  showSkip(on: boolean): void {
    if (on && this.skip.hidden) { this.skip.hidden = false; document.body.classList.add('has-skip'); enter(this.skip, { y: 6 }) }
    else if (!on && !this.skip.hidden) void exit(this.skip, { hide: true }).then(() => { if (this.skip.hidden) document.body.classList.remove('has-skip') })
  }
  killAll(): void { for (const t of this.tls) t.kill(); this.tls = [] }
}
