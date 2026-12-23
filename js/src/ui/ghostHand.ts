// The ghost hand: a simple drawn hand (the studio's hint hand) that shows the player where to tap. It glides in from
// the lower right, taps, and drifts away. It is drawn over the game and takes no input, and with reduced motion it
// is not shown at all. GSAP only, transform and opacity only: the outer box carries the position, the inner one the
// tap.
import { gsap, Motion, EASE } from './motion.ts'

const AWAY = { x: 46, y: 60, scale: 1.06, opacity: 0 }
const OVER = { x: 0, y: 0, scale: 1, opacity: 0.92 }
const DOWN = { y: 6, scale: 0.94 }

export class GhostHand {
  private el = document.getElementById('ghost-hand') as HTMLElement
  private hand = this.el.querySelector('.ghost-hand__in') as HTMLElement
  private tl: gsap.core.Timeline | null = null

  /** is a gesture playing now? */
  get busy(): boolean { return !!this.tl }

  /** tap `taps` times on the screen point (x, y), CSS px; `onPress` runs as the finger first goes down. The
   *  promise settles when the hand has gone (or at once, with reduced motion, after `onPress`). */
  tap(x: number, y: number, taps = 2, onPress?: () => void): Promise<void> {
    this.stop()
    if (Motion.reduced) { onPress?.(); return Promise.resolve() }
    gsap.set(this.el, { x, y })
    gsap.set(this.hand, AWAY)
    this.el.hidden = false
    return new Promise(res => {
      const tl = gsap.timeline({ onComplete: () => { this.tl = null; this.el.hidden = true; res() } })
      tl.to(this.hand, { ...OVER, duration: 0.42, ease: EASE.OUT })
      for (let i = 0; i < taps; i++) {
        tl.to(this.hand, { ...DOWN, duration: 0.12, ease: EASE.IN })
        if (i === 0 && onPress) tl.add(onPress)
        tl.to(this.hand, { y: 0, scale: 1, duration: 0.16, ease: EASE.OUT })
        if (i < taps - 1) tl.to({}, { duration: 0.12 })
      }
      tl.to(this.hand, { ...AWAY, duration: 0.4, ease: EASE.IN }, '+=0.25')
      this.tl = tl
    })
  }
  /** tap once on each screen point in turn, gliding from one to the next (G01's drawings: any of them can be shot,
   *  so the hand shows them all and favours none). Settles when the hand has gone; nothing with reduced motion */
  tour(pts: { x: number; y: number }[]): Promise<void> {
    this.stop()
    if (Motion.reduced || !pts.length) return Promise.resolve()
    gsap.set(this.el, { x: pts[0].x, y: pts[0].y })
    gsap.set(this.hand, AWAY)
    this.el.hidden = false
    return new Promise(res => {
      const tl = gsap.timeline({ onComplete: () => { this.tl = null; this.el.hidden = true; res() } })
      tl.to(this.hand, { ...OVER, duration: 0.42, ease: EASE.OUT })
      pts.forEach((p, i) => {
        if (i) tl.to(this.el, { x: p.x, y: p.y, duration: 0.38, ease: 'power2.inOut' }, '+=0.08')
        tl.to(this.hand, { ...DOWN, duration: 0.12, ease: EASE.IN })
        tl.to(this.hand, { y: 0, scale: 1, duration: 0.16, ease: EASE.OUT })
      })
      tl.to(this.hand, { ...AWAY, duration: 0.4, ease: EASE.IN }, '+=0.25')
      this.tl = tl
    })
  }
  /** take the hand away now (a tap, a skip, a reset) */
  stop(): void {
    this.tl?.kill()
    this.tl = null
    gsap.killTweensOf([this.hand, this.el])
    this.el.hidden = true
  }
}
