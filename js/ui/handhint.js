// =====================================================================
// HAND HINT - a simple drawn hand (one flat vector path: warm ivory, one dark outline) that shows WHERE to tap,
// with no words:
//   practice   before the first throw it glides in onto the practice crystal, taps (press + ripple), lifts,
//              pauses and taps again; it leaves as soon as the player throws
//   demo       the gate-1 "ghost" demo (Game.beginDemo calls demo(onDone)): after the god's arrival it glides onto
//              the centre answer crystal and taps it twice (press, ripple, a soft glow on the crystal); nothing is
//              thrown, selected or broken. When it has faded out, onDone() lets the game go on to the question
//   obstacle   on the first run with glass (to gate 2): if the first pane is still whole after a moment in
//              reach, the hand taps it once
// The hand tracks its 3D target every frame (projected to the screen). It never takes input (pointer-events:
// none): mouse, touch and keyboard play on as before. Hidden while the game is paused.
// Motion: js/ui/motion.js on the game clock (it pauses with the game); transform and opacity only.
// Reduced motion: the hand appears on the target and pulses its opacity; no glide, press or ripple.
// =====================================================================
import * as THREE from '../vendor/three/three.module.min.js';
import { tween, kill } from './motion.js';

const V = new THREE.Vector3(), L = new THREE.Vector3();
const REACH_T = 1.4;    // seconds the first run's first pane must be in reach (and whole) before the hand shows
const PRACTICE_T = 0.8; // seconds into the practice stop before the hand comes in
const DEMO_MAX = 8;     // seconds: the demo hands over to the game by then whatever happens (nothing waits forever)

// the hand: ONE flat path (index finger up, the others curled, the thumb out): warm ivory fill, one dark outline.
// Fingertip at (40, 5) of the 100 x 120 box (css/handhint.css puts that point on the target)
export const HAND_SVG = '<svg class="handhint__svg" viewBox="0 0 100 120" aria-hidden="true" focusable="false">'
  + '<path fill="#fff4dc" stroke="#3a2a14" stroke-width="5" stroke-linejoin="round" d="M29 62V16a11 11 0 0 1 22 0v27a7.2 7.2 0 0 1 13.5 1.5a6.8 6.8 0 0 1 12.5 4a6.2 6.2 0 0 1 10.5 7c2 3.5 3 8 3 13.5v17c0 14-10 24-25 24h-12c-11 0-18.5-6-22.5-14.5l-16-20c-4.5-6-1.5-13.5 5.5-13.5c4 0 7.5 2.5 9.5 6z"/></svg>';

export class HandHint {
  constructor(game) {
    this.g = game;
    const root = this.root = document.createElement('div');
    root.className = 'handhint'; root.setAttribute('aria-hidden', 'true');
    root.innerHTML = '<div class="handhint__ripple"></div><div class="handhint__ripple"></div>'
      + '<div class="handhint__hand"><div class="handhint__press">' + HAND_SVG + '</div></div>';
    document.body.appendChild(root);
    this.hand = root.querySelector('.handhint__hand');
    this.press = root.querySelector('.handhint__press');
    this.rip = [...root.querySelectorAll('.handhint__ripple')];
    this.k = { ox: 0, oy: 0, s: 1, o: 0, r0: 0, r1: 0 }; // offset from the target (px), press scale, opacity, ripple progress
    this.wait = { v: 0 };                                  // a game-clock timer for the pauses between taps
    this.mode = null; this.target = null; this.run = 0; this.lastState = null;
    this.practiceDone = false; this.obDone = false; this.reach = 0;
    this.demoCb = null; this.demoT = 0;
  }

  /** the player has thrown: a throw is winding up, released or in flight */
  thrown() { const W = this.g.world; return !!(this.g.pendingThrow || W.boom.busy || W.arm.state === 'throw'); }

  // ------------------------------------------------------------------ targets (world points)
  practicePart() { const p = this.g.practicePane(); return p ? p.parts.find((q) => !q.broken) || null : null; }
  obstaclePart() {
    const a = this.g.world.area(2), ob = a && a.obstacles && a.obstacles[0];
    return ob ? ob.parts.find((q) => !q.broken) || null : null;
  }
  /** a pane is in reach: ahead of the camera, within throwing range and on screen */
  inReach(part) {
    const cam = this.g.cam; part.group.getWorldPosition(V);
    cam.worldToLocal(L.copy(V));
    if (L.z > -2.5 || L.z < -24) return false;
    V.project(cam); return Math.abs(V.x) < 0.85 && Math.abs(V.y) < 0.85;
  }

  // ------------------------------------------------------------------ the gate-1 ghost demo
  /** show a tap on the centre answer crystal; onDone() once the hand has gone (or after DEMO_MAX at the latest) */
  demo(onDone) {
    this.demoCb = onDone || null; this.demoT = 0;
    this.begin('demo', () => { const c = this.g.curGate(), d = c && c.discs[1]; return d && !d.broken ? c.discWorld(1, V) : null; }, 0.3);
  }
  demoDone() { const cb = this.demoCb; this.demoCb = null; if (cb) cb(); }
  /** the tapped crystal answers with a soft light (no press, no selection) */
  glowCrystal() {
    const c = this.g.curGate(), d = c && c.discs[1];
    if (d && !d.broken && d.glowC) { d.glow = Math.max(d.glow || 0, 0.45); d.glowC.set(0xfff0d0); }
  }

  // ------------------------------------------------------------------ per frame
  update(dt) {
    const g = this.g, st = g.state;
    if (st !== this.lastState) { // a fresh visit to a screen (also after a developer jump)
      if (st === 'practice') this.practiceDone = false;
      if (st === 'run') this.reach = 0;
      this.lastState = st;
    }
    // practice: tap, tap, ... until the first throw
    if (st === 'practice') {
      if (!this.practiceDone && this.thrown()) { this.practiceDone = true; if (this.mode === 'practice') this.leave(); }
      else if (!this.practiceDone && !this.mode && g.st > PRACTICE_T && this.practicePart()) this.begin('practice', () => { const p = this.practicePart(); return p ? p.group.getWorldPosition(V) : null; });
    } else if (this.mode === 'practice') this.leave();
    // the demo: a throw of the player's own ends it early; leaving the demo cancels it
    if (this.demoCb) {
      this.demoT += dt;
      if (st !== 'demo') { this.demoCb = null; if (this.mode === 'demo') this.leave(); }
      else if (this.mode === 'demo' && this.thrown()) this.leave();
      else if (this.demoT > DEMO_MAX) { if (this.mode === 'demo') this.leave(); this.demoDone(); }
    } else if (this.mode === 'demo' && st !== 'demo') this.leave();
    // the first run with glass: one tap on the first pane if it is still whole after a moment in reach
    if (st === 'run' && g.move && g.move.k === 1 && !this.obDone) {
      const part = this.obstaclePart();
      if (!part) { this.obDone = true; }
      else if (!this.mode) {
        if (this.inReach(part)) this.reach += dt;
        if (this.reach >= REACH_T) { this.obDone = true; this.obPart = part; this.begin('obstacle', () => (this.obPart && !this.obPart.broken ? this.obPart.group.getWorldPosition(V) : null)); }
      }
    }
    if (this.mode === 'obstacle' && (st !== 'run' || !this.obPart || this.obPart.broken)) this.leave();
    this.draw();
  }

  /** place the hand and the ripples on the target's screen point (transform / opacity only) */
  draw() {
    const g = this.g;
    this.root.classList.toggle('is-held', !!g.paused);
    if (!this.mode && this.k.o <= 0.001) { if (this.shown) { this.shown = false; this.hand.style.opacity = '0'; this.hand.style.willChange = ''; this.rip.forEach((r) => { r.style.opacity = '0'; }); } return; }
    const p = this.target && this.target();
    let x = this.lx, y = this.ly, vis = false;
    if (p) {
      p.project(g.cam);
      if (p.z < 1 && Math.abs(p.x) < 1.2 && Math.abs(p.y) < 1.2) { x = (p.x + 1) / 2 * g.w3d.width; y = (1 - p.y) / 2 * g.w3d.height; vis = true; }
    }
    if (x == null) return;
    this.lx = x; this.ly = y; this.shown = true;
    const k = this.k;
    this.hand.style.transform = `translate3d(${(x + k.ox).toFixed(1)}px, ${(y + k.oy).toFixed(1)}px, 0)`;
    this.press.style.transform = `scale(${k.s.toFixed(3)})`;
    this.hand.style.opacity = String(vis ? k.o : 0);
    [k.r0, k.r1].forEach((r, i) => {
      const e = this.rip[i], on = vis && r > 0 && r < 1;
      e.style.opacity = on ? String((0.95 * (1 - r)).toFixed(3)) : '0';
      if (on) e.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) scale(${(0.35 + 1.25 * r).toFixed(3)})`;
    });
  }

  // ------------------------------------------------------------------ choreography
  get reduced() { return !!this.g.reduced; }
  /** hand size factor (the hand is smaller on short screens: css/handhint.css --hw) */
  get f() { return (parseFloat(getComputedStyle(this.root).getPropertyValue('--hw')) || 72) / 72; }

  begin(mode, target, delay = 0) {
    this.stop();
    this.mode = mode; this.target = target; this.lx = this.ly = null;
    this.hand.style.willChange = 'transform, opacity'; // only while the hand is out
    const f = this.f, k = this.k, id = ++this.run;
    this.hover = { ox: 16 * f, oy: 22 * f, s: 1.06 };
    if (this.reduced) {
      Object.assign(k, { ox: 0, oy: 0, s: 1, r0: 0, r1: 0, o: 0 });
      tween(k, { o: 1 }, { duration: 0.2, delay, ease: 'power1.out', onComplete: () => this.next(id, () => this.afterIn(id)) });
      return;
    }
    // glide in from the lower right, eased out onto the hover point
    Object.assign(k, { ox: 170 * f, oy: 210 * f, s: 1.1, o: 0, r0: 0, r1: 0 });
    tween(k, { o: 1 }, { duration: 0.25, delay, ease: 'power2.out' });
    tween(k, { ox: this.hover.ox, oy: this.hover.oy, s: this.hover.s }, { duration: mode === 'obstacle' ? 0.45 : 0.6, delay, ease: 'power3.out', onComplete: () => this.next(id, () => this.afterIn(id)) });
  }
  /** what follows the entrance, per mode */
  afterIn(id) {
    const out = () => this.leave();
    if (this.mode === 'practice') this.loop(id);
    else if (this.mode === 'obstacle') this.reduced ? this.pulse(id, 2, out) : this.tap(id, () => this.pause(id, 0.3, out));
    else if (this.mode === 'demo') this.reduced ? this.pulse(id, 2, out) : this.tap(id, () => this.pause(id, 0.45, () => this.tap(id, () => this.pause(id, 0.3, out))));
  }
  loop(id) {
    if (this.reduced) { this.pulse(id, 99, null); return; }
    this.tap(id, () => this.pause(id, 0.9, () => this.loop(id)));
  }
  /** press in (ease-in), the ripple rings out from the fingertip, lift back to the hover point (ease-out) */
  tap(id, then) {
    const k = this.k;
    tween(k, { ox: 0, oy: 0, s: 0.86 }, { duration: 0.16, ease: 'power2.in', onComplete: () => this.next(id, () => {
      k.r0 = 0; k.r1 = 0;
      if (this.mode === 'demo') this.glowCrystal();
      tween(k, { r0: 1 }, { duration: 0.6, ease: 'power2.out' });
      tween(k, { r1: 1 }, { duration: 0.6, delay: 0.12, ease: 'power2.out' });
      tween(k, { s: 0.86 }, { duration: 0.08, onComplete: () => this.next(id, () => {
        tween(k, { ox: this.hover.ox, oy: this.hover.oy, s: this.hover.s }, { duration: 0.3, ease: 'power2.out', onComplete: () => this.next(id, then) });
      }) });
    }) });
  }
  /** reduced motion: the hand stays on the target and breathes (opacity only), n times */
  pulse(id, n, then) {
    if (n <= 0) { if (then) then(); return; }
    if (this.mode === 'demo') this.glowCrystal();
    tween(this.k, { o: 0.45 }, { duration: 0.5, ease: 'sine.inOut', onComplete: () => this.next(id, () => tween(this.k, { o: 1 }, { duration: 0.5, ease: 'sine.inOut', onComplete: () => this.next(id, () => this.pulse(id, n - 1, then)) })) });
  }
  pause(id, s, then) { this.wait.v = 0; tween(this.wait, { v: 1 }, { duration: s, ease: 'none', onComplete: () => this.next(id, then) }); }
  /** run `fn` only if this choreography is still the current one */
  next(id, fn) { if (id === this.run && this.mode && fn) fn(); }

  /** out: fade and drift back toward the lower right (ease-in); a demo hands over to the game once gone */
  leave() {
    if (!this.mode || this.mode === 'leaving') return;
    const k = this.k, f = this.f, wasDemo = this.mode === 'demo';
    this.stop(); this.mode = 'leaving';
    const id = this.run;
    const gone = () => { if (id === this.run) this.mode = null; if (wasDemo) this.demoDone(); };
    if (this.reduced) tween(k, { o: 0 }, { duration: 0.25, ease: 'power2.in', onComplete: gone });
    else tween(k, { o: 0, ox: k.ox + 40 * f, oy: k.oy + 50 * f, s: 1.08 }, { duration: 0.28, ease: 'power2.in', onComplete: gone });
  }
  /** cancel the current choreography (tweens killed, no callbacks) */
  stop() { this.run++; kill(this.k); kill(this.wait); }
}
