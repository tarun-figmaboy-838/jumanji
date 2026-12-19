// ?dev=1 only: a small jump menu for testing (title, any gate, any run, the finale, out of balls). It is never built
// in normal play. All labels by key.
import type { Game, DevTarget } from '../game/game.ts'

export function mountDev(game: Game): void {
  const box = document.createElement('div')
  box.className = 'dev'
  const list = document.createElement('div')
  list.className = 'dev__list'
  list.hidden = true
  const toggle = document.createElement('button')
  toggle.type = 'button'
  toggle.className = 'dev__toggle'
  toggle.textContent = T('devMenu')
  toggle.addEventListener('click', () => { list.hidden = !list.hidden })
  const add = (label: string, to: DevTarget) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'dev__btn'
    b.textContent = label
    b.addEventListener('click', () => { list.hidden = true; game.devJump(to) })
    list.appendChild(b)
  }
  add(T('devTitle'), { kind: 'title' })
  for (let k = 0; k < 8; k++) add(T('devGate', { n: k + 1 }), { kind: 'gate', k })
  for (let k = 0; k < 7; k++) add(T('devRun', { n: k + 1 }), { kind: 'run', k })
  add(T('devFinale'), { kind: 'finale' })
  add(T('devFail'), { kind: 'fail', k: 0 })
  box.append(toggle, list)
  document.body.appendChild(box)
}
