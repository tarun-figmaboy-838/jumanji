// Confetti, as the studio's other games throw it: small paper pieces in the game's colours. A burst fans out of a
// point (a right answer leaves its switch), a rain falls over the whole screen (the finale). Pieces are plain DOM
// squares on one fixed layer that animate only transform and opacity; each is removed when it lands. Nothing is
// thrown when the player asks for reduced motion.
import { gsap, Motion } from './motion.ts'

const COLOURS = ['#FFD166', '#22B26B', '#1E8FE0', '#F59A23', '#FFFFFF', '#7FE3F5']
let layer: HTMLElement | null = null
const live = new Set<gsap.core.Timeline>()

function host(): HTMLElement {
  if (layer && layer.isConnected) return layer
  layer = document.createElement('div')
  layer.className = 'confetti'
  layer.setAttribute('aria-hidden', 'true')
  document.body.appendChild(layer)
  return layer
}
function piece(i: number): HTMLElement {
  const p = document.createElement('i')
  const w = 7 + Math.random() * 7
  p.style.width = w + 'px'
  p.style.height = w * (1.3 + Math.random() * 0.7) + 'px'
  p.style.background = COLOURS[i % COLOURS.length]
  if (Math.random() < 0.3) p.style.borderRadius = '50%'
  host().appendChild(p)
  return p
}
function track(tl: gsap.core.Timeline, el: HTMLElement): void {
  live.add(tl)
  tl.eventCallback('onComplete', () => { el.remove(); live.delete(tl) })
}

/** n pieces fan up and out of (x, y) in page px, then fall and fade (about 1.4 s) */
export function confettiBurst(x: number, y: number, n = 30): void {
  if (Motion.reduced) return
  for (let i = 0; i < n; i++) {
    const p = piece(i)
    const a = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.3
    const v = 140 + Math.random() * 220
    const dx = Math.cos(a) * v, dy = Math.sin(a) * v
    const tl = gsap.timeline()
    tl.set(p, { x, y, rotation: Math.random() * 360, opacity: 1, scale: 0.6 })
    tl.to(p, { x: x + dx, y: y + dy, scale: 1, rotation: '+=' + (Math.random() - 0.5) * 540, duration: 0.45, ease: 'power3.out' })
    tl.to(p, { y: y + dy + 160 + Math.random() * 120, x: x + dx * 1.15, rotation: '+=' + (Math.random() - 0.5) * 360, duration: 0.95, ease: 'power1.in' })
    tl.to(p, { opacity: 0, duration: 0.35, ease: 'power1.in' }, '-=0.35')
    track(tl, p)
  }
}

/** n pieces fall across the whole screen, starting over `spread` s (each falls 2.6-4.4 s) */
export function confettiRain(n = 90, spread = 1.6): void {
  if (Motion.reduced) return
  const W = window.innerWidth, H = window.innerHeight
  for (let i = 0; i < n; i++) {
    const p = piece(i)
    const x0 = Math.random() * W, fall = 2.6 + Math.random() * 1.8
    const tl = gsap.timeline({ delay: Math.random() * spread })
    tl.set(p, { x: x0, y: -30, rotation: Math.random() * 360, opacity: 1 })
    tl.to(p, { y: H + 30, x: x0 + (Math.random() - 0.5) * 160, rotation: '+=' + (Math.random() - 0.5) * 720, duration: fall, ease: 'none' })
    track(tl, p)
  }
}

/** stop and remove every piece (a new game, leaving the finale) */
export function confettiClear(): void {
  for (const tl of live) tl.kill()
  live.clear()
  if (layer) layer.textContent = ''
}
