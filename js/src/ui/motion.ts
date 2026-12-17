// The only way UI motion is made (animation skill + motion catalog): GSAP, bundled locally. Only transform, opacity,
// stroke-dashoffset and colour are animated. Ease-out on the way in, ease-in on the way out. With reduced motion
// every duration collapses to (almost) nothing and travel distances drop to zero; states still change.
import { gsap } from 'gsap'

export const DUR = { INSTANT: 0.08, FAST: 0.15, NORMAL: 0.25, SLOW: 0.4, REVEAL: 0.6 }
export const EASE = { OUT: 'power3.out', IN: 'power2.in', INOUT: 'power2.inOut', POP: 'back.out(1.2)', SNAP: 'expo.out' }

const mq = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null
let override: boolean | null = null
export const Motion = {
  /** true when the player (or the system) asked for less motion */
  get reduced(): boolean { return override ?? !!mq?.matches },
  set(v: boolean | null): void { override = v },
  systemReduced(): boolean { return !!mq?.matches },
}
/** a duration, scaled to ~0 under reduced motion */
export const d = (s: number): number => (Motion.reduced ? Math.min(s, 0.01) : s)
/** a travel distance, 0 under reduced motion */
const px = (n: number): number => (Motion.reduced ? 0 : n)

type El = Element | null | undefined
const will = (el: Element) => { (el as HTMLElement).style.willChange = 'transform, opacity' }
const unwill = (el: Element) => { (el as HTMLElement).style.willChange = '' }

export function enter(el: El, opts: { y?: number; dur?: number; delay?: number; scale?: number } = {}): gsap.core.Tween | null {
  if (!el) return null
  gsap.killTweensOf(el)
  will(el)
  return gsap.fromTo(el, { opacity: 0, y: px(opts.y ?? 8), scale: opts.scale ?? 1 }, { opacity: 1, y: 0, scale: 1, duration: d(opts.dur ?? DUR.FAST), delay: opts.delay ?? 0, ease: EASE.OUT, onComplete: () => unwill(el) })
}
export function exit(el: El, opts: { dur?: number; delay?: number; hide?: boolean } = {}): Promise<void> {
  if (!el) return Promise.resolve()
  gsap.killTweensOf(el)
  will(el)
  return new Promise(res => {
    gsap.to(el, { opacity: 0, y: px(-6), scale: 0.98, duration: d(opts.dur ?? DUR.FAST), delay: opts.delay ?? 0, ease: EASE.IN, onComplete: () => { unwill(el); if (opts.hide) (el as HTMLElement).hidden = true; res() } })
  })
}
export function show(el: El): void { if (el) { gsap.killTweensOf(el); gsap.set(el, { opacity: 1, y: 0, scale: 1 }) } }
export function hideNow(el: El): void { if (el) { gsap.killTweensOf(el); gsap.set(el, { opacity: 0 }) } }
export function pulse(el: El, scale = 1.04): void {
  if (!el || Motion.reduced) return
  gsap.fromTo(el, { scale: 1 }, { scale, duration: DUR.NORMAL / 2, ease: EASE.INOUT, yoyo: true, repeat: 1 })
}
/** a press: scale down over `downMs`, back over `upMs` */
export function press(el: El, downMs = 80, upMs = 160, scale = 0.9): Promise<void> {
  if (!el) return Promise.resolve()
  return new Promise(res => {
    gsap.timeline({ onComplete: res })
      .to(el, { scale, duration: downMs / 1000, ease: EASE.OUT })
      .to(el, { scale: 1, duration: upMs / 1000, ease: EASE.OUT })
  })
}
/** draw an SVG stroke from nothing (stroke-dashoffset), speed about 600 px/s, capped */
export function drawPath(el: SVGGeometryElement, dur?: number, delay = 0): gsap.core.Tween {
  let len = 100
  try { len = el.getTotalLength() } catch { /* not rendered yet */ }
  el.style.strokeDasharray = `${len} ${len}`
  const t = dur ?? Math.min(DUR.REVEAL, Math.max(DUR.FAST, len / 600))
  return gsap.fromTo(el, { strokeDashoffset: len }, { strokeDashoffset: 0, duration: d(t), delay: d(delay), ease: 'power1.inOut' })
}
/** a number label that rises 16 px over 350 ms and disappears (+3 from a pickup) */
export function floatLabel(layer: HTMLElement, text: string, x: number, y: number, cls: string): void {
  const el = document.createElement('div')
  el.className = 'fx-plus ' + cls
  el.textContent = text
  layer.appendChild(el)
  const w = el.offsetWidth, h = el.offsetHeight
  gsap.set(el, { x: x - w / 2, y: y - h / 2, opacity: 1 })
  gsap.timeline({ onComplete: () => el.remove() })
    .to(el, { y: y - h / 2 - px(16), duration: 0.35, ease: 'power2.out' })
    .to(el, { opacity: 0, duration: 0.12, ease: EASE.IN }, 0.23)
}
export function kill(...els: El[]): void { for (const e of els) if (e) gsap.killTweensOf(e) }
export { gsap }
