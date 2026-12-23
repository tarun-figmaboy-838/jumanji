// The one input dispatcher. Pointer (touch, mouse, pen) on the canvas: one pointer-down is one tap, never a click
// (no duplicates); extra fingers during a gesture, pointercancel and lost focus never throw. Keyboard: arrows aim a
// reticle, Space throws, 1/2/3 answer, B uses the banked boost, P or Escape pauses. Keys pressed on a focused button
// belong to that button.
export interface InputTarget {
  tap(x: number, y: number): void
  release(): void
  answer(i: number): void
  useBoost(): void
  togglePause(): void
  keyboardAimAllowed(): boolean
}

export class Input {
  x = 0
  y = 0
  held = false
  private pointers = new Set<number>()
  private keys = new Set<string>()
  private kb = { x: 0, y: 0, on: false }
  private reticle = document.getElementById('reticle')!

  private game: InputTarget
  constructor(canvas: HTMLCanvasElement, game: InputTarget) {
    this.game = game
    canvas.addEventListener('pointerdown', e => {
      if (e.button > 0) return
      e.preventDefault()
      try { canvas.setPointerCapture(e.pointerId) } catch { /* old browsers */ }
      // a second finger while one is down is part of the same gesture: it never throws again
      const extra = this.pointers.size > 0
      this.pointers.add(e.pointerId)
      if (extra) return
      this.held = true
      this.x = e.clientX; this.y = e.clientY
      this.kb.on = false
      this.reticle.hidden = true
      this.game.tap(e.clientX, e.clientY)
    })
    canvas.addEventListener('pointermove', e => { if (this.pointers.has(e.pointerId) || e.pointerType === 'mouse') { this.x = e.clientX; this.y = e.clientY } })
    const up = (e: PointerEvent) => {
      this.pointers.delete(e.pointerId)
      if (!this.pointers.size && this.held) { this.held = false; this.game.release() }
    }
    canvas.addEventListener('pointerup', up)
    canvas.addEventListener('pointercancel', up)
    canvas.addEventListener('contextmenu', e => e.preventDefault())
    window.addEventListener('keydown', e => this.key(e, true))
    window.addEventListener('keyup', e => this.key(e, false))
    // focus or the tab lost: drop every held key and pointer (nothing fires when it comes back)
    window.addEventListener('blur', () => this.drop())
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.drop() })
  }
  /** drop every held key and pointer: the focus or the tab lost, or a bonus wall standing up (nothing fires after) */
  drop(): void { this.keys.clear(); this.pointers.clear(); if (this.held) { this.held = false; this.game.release() } }

  private key(e: KeyboardEvent, down: boolean): void {
    const t = e.target as HTMLElement | null
    const onButton = !!t && (t.tagName === 'BUTTON' || t.tagName === 'INPUT')
    const k = e.key
    if (!down) {
      this.keys.delete(k)
      if (k === ' ' && this.held && !this.pointers.size) { this.held = false; this.game.release() }
      return
    }
    // a held key pauses once (auto-repeat never toggles it back and forth)
    if (k === 'p' || k === 'P' || k === 'Escape') { e.preventDefault(); if (!e.repeat) this.game.togglePause(); return }
    if (onButton && (k === ' ' || k === 'Enter')) return
    if (k === '1' || k === '2' || k === '3') { if (!e.repeat) this.game.answer(+k - 1); return } // a held key answers once
    if (k === 'b' || k === 'B') { if (!e.repeat) this.game.useBoost(); return }
    if (k.startsWith('Arrow')) {
      if (!this.game.keyboardAimAllowed()) return
      e.preventDefault()
      if (!this.kb.on) { this.kb = { x: window.innerWidth / 2, y: window.innerHeight * 0.45, on: true } }
      this.keys.add(k)
      this.reticle.hidden = false
      return
    }
    if (k === ' ') {
      e.preventDefault()
      if (e.repeat || !this.game.keyboardAimAllowed()) return
      if (!this.kb.on) this.kb = { x: window.innerWidth / 2, y: window.innerHeight * 0.45, on: true }
      this.reticle.hidden = false
      this.x = this.kb.x; this.y = this.kb.y
      this.held = true
      this.game.tap(this.kb.x, this.kb.y)
    }
  }

  /** move the keyboard reticle (called every frame) */
  update(dt: number): void {
    if (!this.kb.on) return
    if (!this.game.keyboardAimAllowed()) { this.reticle.hidden = true; return }
    // back after a gate, a pause or a cut: the keyboard player's reticle returns where it was
    if (this.reticle.hidden) this.reticle.hidden = false
    const v = 520 * dt
    if (this.keys.has('ArrowLeft')) this.kb.x -= v
    if (this.keys.has('ArrowRight')) this.kb.x += v
    if (this.keys.has('ArrowUp')) this.kb.y -= v
    if (this.keys.has('ArrowDown')) this.kb.y += v
    this.kb.x = Math.max(20, Math.min(window.innerWidth - 20, this.kb.x))
    this.kb.y = Math.max(60, Math.min(window.innerHeight - 20, this.kb.y))
    if (this.held && !this.pointers.size) { this.x = this.kb.x; this.y = this.kb.y }
    this.reticle.style.transform = `translate(${this.kb.x}px, ${this.kb.y}px)`
  }
}
