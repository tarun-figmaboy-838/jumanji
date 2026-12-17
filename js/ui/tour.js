// =====================================================================
// UI TOUR - "how to play": the game pauses and each part of the screen is shown one at a time. Everything dims;
// the current part is lit through a rounded cut-out with a soft gold ring that glides from part to part; one
// short caption bubble sits beside it, and the narrator says the same line (assets/VO/en/<key>.m4a).
//   Parts (only those on screen now): the question banner, the diagram board, the three answer crystals (3D
//   meshes: their screen rects are their bounding boxes projected through the camera), then the HUD controls:
//   replay, then sound and pause together. The coin and gem counters are not described (they explain themselves).
//   Next: a tap or click anywhere, Enter, Space or Right arrow, or by itself when the line has ended and held a
//   moment. Skip (button), Escape or S ends it. After the last part the game resumes where it was.
// One-off descriptions (the same overlay, one part, one line, the hand tapping where to hit), never repeated
// for a kind already shown (settings.seen, kept like tourDone):
//   options    a gate whose answer options are a new kind (angle triangles, words, numbers) has its options
//              described once; the hand taps each of the three in turn (never only the right one)
//   obstacles  a new kind of obstacle on a run (hanging, slider, shutter, spinning arms; the glass pane is taught
//              in practice) is described once as it comes into reach; the hand taps the crystal to hit. A tap on
//              the lit crystal closes the line and throws at it
// When: the first time gate 1's question is fully up (the arrival done, the god has asked) and before the answers
// take input (Game.update asks holds()); once per player (settings.tourDone). Again any time from the pause
// sheet's How to play button (#btn-tour).
// Pause: the game's own pause (Game.setPaused(on, true): the clock, narration, sound and game tweens stop) without
// the pause sheet. The tour's own tweens are UI tweens (they run while paused). Words: locales.json (tour* keys).
// Motion: js/ui/motion.js, transform and opacity only; reduced motion: no glide, fades only.
// =====================================================================
import * as THREE from '../vendor/three/three.module.min.js';
import { tween, kill } from './motion.js';
import { settings } from '../core/settings.js';
import { readSeconds } from '../core/util.js';
import { LEVELS } from '../content/levels.js';
import { HAND_SVG } from './handhint.js';

const C = new THREE.Vector3(), V = new THREE.Vector3(), L = new THREE.Vector3();
const HOLD = 1.3;   // seconds a line stays after the voice ends, then the next part
const GLIDE = 0.55; // seconds the ring takes from one part to the next
const T = (k) => window.T(k);

/** the parts, in screen order (top of the door down, then the HUD left to right) */
const STEPS = [
  { id: 'question', key: 'tourQuestion', objs: (gt) => [gt.banner] },
  { id: 'board', key: 'tourBoard', objs: (gt) => (gt.boardGrp ? [gt.boardGrp] : []) },
  { id: 'answers', key: 'tourAnswers', objs: (gt) => gt.discs.filter((d) => !d.broken && d.pivot.visible).map((d) => d.proxy), prefer: ['above', 'below', 'left', 'right'],
    points: (g) => { const gt = g.curGate(); return gt ? gt.discs.map((d, i) => (!d.broken && d.pivot.visible ? gt.discWorld(i, new THREE.Vector3()) : null)).filter(Boolean) : []; } },
  { id: 'replay', key: 'tourReplay', el: 'btn-replay' },
  { id: 'pause', key: 'tourPause', el: ['btn-sound', 'btn-pause'] },   // sound and pause together: one stop
];
const ANSWERS = STEPS.find((s) => s.id === 'answers');

/** answer options by kind: a new kind is described once (gate 1's is the tour's own answers line) */
const OPT_KEY = { tri: 'tourAnswers', angles: 'optAngles', words: 'optWords', value: 'optNumbers' };
/** obstacles by kind: a new kind is described once (the glass pane is taught in practice) */
const OBS_KEY = { hanging: 'obsHanging', slider: 'obsSlider', shutter: 'obsShutter', arms: 'obsArms' };
const OBS_NEAR = 11, OBS_FAR = 4.5; // metres ahead of the camera: a new obstacle is described inside this band
const HAND_MIN = 3.4;               // seconds a line with the hand stays at least (so the taps are seen)
function optKind(lv) { const c = lv && lv.choices && lv.choices[0]; return !c ? null : c.tri ? 'tri' : c.angles ? 'angles' : c.key ? 'words' : 'value'; }

const NS = 'http://www.w3.org/2000/svg';
function h(tag, cls, kids = []) {
  const e = tag === 'svg' || tag === 'path' ? document.createElementNS(NS, tag) : document.createElement(tag);
  if (cls) e.setAttribute('class', cls);
  kids.forEach((k) => e.appendChild(k));
  return e;
}
function icon(d) { const s = h('svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); d.forEach((p) => { const e = h('path'); e.setAttribute('d', p); s.appendChild(e); }); return s; }

export class Tour {
  constructor(game) {
    this.g = game;
    this.active = false; this.seen = false; this.steps = []; this.i = -1;
    this.R = { x: 0, y: 0, w: 0, h: 0 }; this.gliding = false;
    this.build();
    // keys first (capture), so the paused game never sees them while the tour is up
    addEventListener('keydown', (e) => this.key(e), true);
    document.addEventListener('visibilitychange', () => { if (this.audio) { if (document.hidden) this.audio.pause(); else if (this.active && !settings.muted) this.audio.play().catch(() => {}); } });
    const how = document.getElementById('btn-tour');
    if (how) how.addEventListener('click', () => this.replay());
  }

  build() {
    const root = this.root = h('div', 'tour');
    root.id = 'tour'; root.hidden = true; root.tabIndex = -1;
    root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', T('btnHowToPlay'));
    const dim = h('div', 'tour__dim'), ring = this.ring = h('div', 'tour__ring');
    dim.setAttribute('aria-hidden', 'true'); ring.setAttribute('aria-hidden', 'true');
    this.P = {}; this.F = {}; this.RC = {}; this.RE = {};
    for (const s of ['t', 'b', 'l', 'r']) dim.appendChild(this.P[s] = h('i', 'tour__p'));
    for (const c of ['tl', 'tr', 'bl', 'br']) dim.appendChild(this.F[c] = h('i', 'tour__f tour__f--' + c));
    for (const c of ['tl', 'tr', 'bl', 'br']) ring.appendChild(this.RC[c] = h('i', 'tour__rc tour__rc--' + c));
    for (const s of ['t', 'b', 'l', 'r']) ring.appendChild(this.RE[s] = h('i', 'tour__re tour__re--' + s));
    this.text = h('p', 'tour__text'); this.text.id = 'tour-text'; this.text.setAttribute('aria-live', 'polite');
    this.arrow = h('i', 'tour__arrow'); this.arrow.setAttribute('aria-hidden', 'true');
    const next = h('span', 'tour__next', [icon(['M9 6l6 6-6 6'])]); next.setAttribute('aria-hidden', 'true');
    this.card = h('div', 'tour__card', [this.arrow, this.text, next]);
    this.bubble = h('div', 'tour__bubble', [this.card]);
    const skipLabel = h('span'); skipLabel.dataset.i18n = 'btnSkip'; skipLabel.textContent = T('btnSkip');
    this.skipBtn = h('button', 'skip tour__skip', [skipLabel, icon(['M6 6l6 6-6 6M13 6l6 6-6 6'])]); this.skipBtn.type = 'button';
    // the hand that taps where to hit (the same single drawn path as the hint hand) and its ripple
    this.ripEl = h('i', 'tour__rip'); this.ripEl.setAttribute('aria-hidden', 'true');
    this.handEl = h('div', 'tour__hand'); this.handEl.setAttribute('aria-hidden', 'true');
    this.pressEl = h('div', 'tour__press'); this.pressEl.innerHTML = HAND_SVG; this.handEl.appendChild(this.pressEl);
    this.hk = { a: 0, b: 0, t: 1, ox: 0, oy: 0, s: 1, o: 0, r: 0 }; this.hw = { v: 0 }; this.hid = 0; this.hpts = null;
    root.append(dim, ring, this.ripEl, this.handEl, this.bubble, this.skipBtn);
    document.body.appendChild(root);
    this.skipBtn.addEventListener('click', (e) => { e.stopPropagation(); this.end(); });
    root.addEventListener('click', (e) => {
      if (this.skipBtn.contains(e.target)) return;
      // a tap on the lit obstacle: the line closes and the throw goes where the player tapped
      const st = this.steps[this.i], R = this.R;
      if (st && st.id === 'obs' && e.clientX >= R.x && e.clientX <= R.x + R.w && e.clientY >= R.y && e.clientY <= R.y + R.h) { this.end(); this.g.tap(e.clientX, e.clientY); return; }
      this.next();
    });
  }

  // ------------------------------------------------------------------ when
  /** the game holds the answers' input while this is true (Game.update) */
  holds() { return this.active || this.wants(); }
  /** a gate's question has something to describe first: gate 1's tour, or answer options of a new kind */
  wants() { return !!this.gatePlan(); }
  gatePlan() {
    const g = this.g;
    if (g.state !== 'gate' || g.solved || g.trapping) return null;
    const kind = optKind(LEVELS[g.gateIdx]), mark = 'opt:' + kind;
    if (g.gateIdx === 0 && !settings.tourDone && !this.seen) return { steps: STEPS, marks: kind ? [mark] : [], full: true };
    if (kind && OPT_KEY[kind] && !settings.seen.includes(mark)) return { steps: [{ ...ANSWERS, key: OPT_KEY[kind] }], marks: [mark] };
    return null;
  }
  /** on a run: the first obstacle of a kind not yet described, once it is near and on screen */
  obsPlan() {
    const g = this.g, a = g.move && g.world.area(g.move.k + 1);
    if (!a || !a.obstacles) return null;
    const seen = settings.seen, cam = g.cam;
    for (const ob of a.obstacles) {
      const kind = ob.spec && ob.spec.type;
      if (!OBS_KEY[kind] || seen.includes('obs:' + kind) || !ob.intact) continue;
      ob.group.getWorldPosition(V); cam.worldToLocal(L.copy(V));
      if (L.z < -OBS_NEAR || L.z > -OBS_FAR) continue;
      const step = this.obsStep(ob, kind);
      this.sizes(); if (!this.rectOf(step)) continue;
      return { steps: [step], marks: ['obs:' + kind] };
    }
    return null;
  }
  /** one obstacle's step: its whole crystals lit, the hand tapping each one on screen in turn */
  obsStep(ob, kind) {
    const whole = () => ob.parts.filter((p) => !p.broken);
    return { id: 'obs', key: OBS_KEY[kind], world: () => whole().map((p) => p.group),
      points: () => whole().map((p) => p.group.getWorldPosition(new THREE.Vector3())).filter((w) => this.onScreen(w.clone())) };
  }

  /** per frame (real seconds: the game is paused while the tour runs) */
  update(dtReal) {
    const g = this.g;
    if (!this.active) {
      if (g.paused) return;
      // the moment the answers would take input: the arrival done, the god quiet, the question up
      const plan = this.gatePlan();
      if (plan && !g.narr.busy && g.st > 0.6 && !g.arriving() && g.ui.gate && g.ui.visible && !g.ui.enabled && !g.hud.el.hidden) { this.start(false, plan); return; }
      if (g.state === 'run') { const ob = this.obsPlan(); if (ob) this.start(false, ob); }
      return;
    }
    // left by other means (a developer jump unpaused or moved the game): close without touching the game
    if (!g.paused || g.state !== this.state0) { this.end(true); return; }
    this.sizes();
    const step = this.steps[this.i];
    if (step && !this.gliding) {
      const r = this.rectOf(step);
      if (r && (Math.abs(r.x - this.R.x) + Math.abs(r.y - this.R.y) + Math.abs(r.w - this.R.w) + Math.abs(r.h - this.R.h) > 1)) { Object.assign(this.R, r); this.apply(); this.place(r); }
    }
    this.handDraw();
    if (this.lineDur != null && !document.hidden) {
      this.lineT += dtReal;
      if (this.lineT >= Math.max(this.lineDur, this.lineMin || 0) + HOLD) { this.lineDur = null; this.next(); }
    }
  }

  // ------------------------------------------------------------------ flow
  /** from the pause sheet: the game is paused with the sheet open */
  replay() {
    if (this.active || !this.g.paused) return;
    this.start(true);
  }

  /** plan: { steps, marks (kinds now described), full (the whole tour) }; none = the whole tour (How to play) */
  start(fromMenu, plan = null) {
    const g = this.g;
    if (fromMenu) g.hud.closePause();             // the sheet goes; the game stays paused
    else { g.setPaused(true, true); if (!g.paused) return; }
    this.sizes(true);
    this.plan = plan || { steps: STEPS, marks: [], full: true };
    this.steps = this.plan.steps.filter((s) => this.rectOf(s));
    if (!this.steps.length) { this.mark(); this.finish(); return; }
    this.active = true; this.state0 = g.state; this.i = -1; this.lineDur = null; this.lastNext = 0;
    const W = this.W, H = this.H;
    Object.assign(this.R, { x: -60, y: -60, w: W + 120, h: H + 120 });  // the dim closes in onto the first part
    this.root.hidden = false; kill(this.root); kill(this.card);
    this.card.style.opacity = '0';
    tween(this.root, { opacity: 1 }, { from: { opacity: 0 }, duration: this.reduced ? 0.2 : 0.35, ease: 'power2.out', ui: true });
    if (!this.reduced) tween(this.ring, { opacity: 0.62 }, { from: { opacity: 1 }, duration: 0.9, ease: 'sine.inOut', repeat: -1, yoyo: true, ui: true }); // the ring breathes
    this.apply();
    this.root.focus({ preventScroll: true });
    this.go(0);
  }

  next() {
    if (!this.active) return;
    const now = performance.now(); if (now - this.lastNext < 250) return; // one tap, one step
    this.lastNext = now;
    if (this.i + 1 < this.steps.length) this.go(this.i + 1); else this.end();
  }

  /** to part i: the bubble steps out, the ring glides over, then the bubble pops in beside it and the line is said */
  go(i) {
    this.i = i; this.stopVoice(); this.lineDur = null; this.handStop();
    const step = this.steps[i], r = this.rectOf(step);
    if (!r) { if (i + 1 < this.steps.length) this.go(i + 1); else this.end(); return; }
    kill(this.card); kill(this.R);
    if (parseFloat(this.card.style.opacity || '0') > 0.01) tween(this.card, { opacity: 0 }, { duration: 0.12, ease: 'power2.in', ui: true });
    const land = () => { this.gliding = false; Object.assign(this.R, this.rectOf(step) || r); this.apply(); this.show(step); };
    if (this.reduced) { this.gliding = false; Object.assign(this.R, r); this.apply(); this.show(step); return; }
    this.gliding = true;
    tween(this.R, { x: r.x, y: r.y, w: r.w, h: r.h, onUpdate: () => this.apply() }, { duration: i === 0 ? 0.7 : GLIDE, ease: 'power3.out', ui: true, onComplete: land });
  }

  show(step) {
    this.text.textContent = T(step.key);
    this.place(this.R, step);
    kill(this.card);
    if (this.reduced) tween(this.card, { opacity: 1 }, { from: { opacity: 0 }, duration: 0.2, ease: 'power1.out', ui: true });
    else {
      const dy = this.side === 'above' ? -8 : this.side === 'below' ? 8 : 0, dx = this.side === 'right' ? 8 : this.side === 'left' ? -8 : 0;
      tween(this.card, { opacity: 1, x: 0, y: 0, scale: 1 }, { from: { opacity: 0, x: dx, y: dy, scale: 0.94 }, duration: 0.32, ease: 'back.out(1.6)', ui: true });
    }
    this.speak(step.key);
    this.lineMin = step.points ? HAND_MIN : 0;
    if (step.points) this.handStart(step);
  }

  /** close: done (or skipped) = remembered and the game resumes; aborted = the game was already moved on */
  end(aborted = false) {
    if (!this.active) return;
    this.active = false; this.stopVoice(); this.lineDur = null; this.handStop(true);
    kill(this.R); kill(this.card); kill(this.ring); this.gliding = false;
    this.mark();
    const root = this.root;
    const close = () => { root.hidden = true; root.style.opacity = '0'; this.ring.style.opacity = ''; this.card.style.opacity = '0'; };
    if (aborted) { kill(root); close(); return; }
    if (root.contains(document.activeElement)) root.blur();
    tween(root, { opacity: 0 }, { duration: this.reduced ? 0.15 : 0.28, ease: 'power2.in', ui: true, onComplete: close });
    this.finish();
  }
  finish() { if (this.g.paused) this.g.setPaused(false, true); }
  /** remember what was shown: the whole tour, and each kind now described (never described again) */
  mark() {
    const P = this.plan; if (!P) return;
    if (P.full) { this.seen = true; settings.set('tourDone', true); }
    if (P.marks && P.marks.length) settings.set('seen', [...new Set([...settings.seen, ...P.marks])]);
  }

  // ------------------------------------------------------------------ the hand (UI clock: it moves while the game is paused)
  /** glide in, then tap each point in turn (press, ripple, lift, move on), round and round until the step ends */
  handStart(step) {
    const g = this.g, pts = () => step.points(g);
    if (!pts().length) return;
    this.handStop(true);
    const id = this.hid, k = this.hk, f = this.hf();
    this.hpts = pts; this.hover = { ox: 16 * f, oy: 22 * f };
    this.handEl.style.willChange = 'transform, opacity';
    Object.assign(k, { a: 0, b: 0, t: 1, r: 0 });
    if (this.reduced) { Object.assign(k, { ox: 0, oy: 0, s: 1, o: 0 }); tween(k, { o: 1 }, { duration: 0.2, ease: 'power1.out', ui: true, onComplete: () => this.hPulse(id) }); return; }
    Object.assign(k, { ox: 120 * f, oy: 150 * f, s: 1.1, o: 0 });
    tween(k, { o: 1 }, { duration: 0.25, delay: 0.15, ease: 'power2.out', ui: true });
    tween(k, { ox: this.hover.ox, oy: this.hover.oy, s: 1.06 }, { duration: 0.5, delay: 0.15, ease: 'power3.out', ui: true, onComplete: () => this.hTap(id) });
  }
  hTap(id) {
    if (id !== this.hid) return;
    const k = this.hk, H = this.hover;
    tween(k, { ox: 0, oy: 0, s: 0.86 }, { duration: 0.16, ease: 'power2.in', ui: true, onComplete: () => {
      if (id !== this.hid) return;
      k.r = 0; tween(k, { r: 1 }, { duration: 0.6, ease: 'power2.out', ui: true });
      tween(k, { ox: H.ox, oy: H.oy, s: 1.06 }, { duration: 0.3, delay: 0.08, ease: 'power2.out', ui: true, onComplete: () => {
        if (id !== this.hid) return;
        const n = this.hpts().length, nb = n > 1 ? (k.b + 1) % n : 0;
        if (n <= 1) { this.hWait(id, 0.55, () => this.hTap(id)); return; }
        k.a = Math.min(k.b, n - 1); k.b = nb; k.t = 0;
        tween(k, { t: 1 }, { duration: 0.45, delay: 0.2, ease: 'power2.inOut', ui: true, onComplete: () => this.hTap(id) });
      } });
    } });
  }
  /** reduced motion: the hand rests on each point in turn and breathes (opacity only) */
  hPulse(id) {
    if (id !== this.hid) return;
    const k = this.hk;
    tween(k, { o: 0.35 }, { duration: 0.5, ease: 'sine.inOut', ui: true, onComplete: () => {
      if (id !== this.hid) return;
      const n = this.hpts().length; if (n > 1) { k.b = (k.b + 1) % n; k.a = k.b; }
      tween(k, { o: 1 }, { duration: 0.5, ease: 'sine.inOut', ui: true, onComplete: () => this.hPulse(id) });
    } });
  }
  hWait(id, s, then) { tween(this.hw, { v: 1 }, { from: { v: 0 }, duration: s, ease: 'none', ui: true, onComplete: () => { if (id === this.hid) then(); } }); }
  /** stop the choreography; the hand fades out (ease-in), or goes at once */
  handStop(now = false) {
    this.hid++; kill(this.hk); kill(this.hw);
    const k = this.hk;
    if (now || this.reduced || k.o <= 0.01) { k.o = 0; k.r = 1; this.handDraw(); this.handEl.style.willChange = ''; return; }
    k.r = 1; tween(k, { o: 0 }, { duration: 0.15, ease: 'power2.in', ui: true, onUpdate: () => this.handDraw(), onComplete: () => { this.handEl.style.willChange = ''; } });
  }
  hf() { return (parseFloat(getComputedStyle(this.root).getPropertyValue('--hw')) || 72) / 72; }
  /** a world point to the screen (null when behind the camera or off screen) */
  onScreen(w) {
    const g = this.g; w.project(g.cam);
    if (w.z > 1 || Math.abs(w.x) > 1.05 || Math.abs(w.y) > 1.05) return null;
    return { x: (w.x + 1) / 2 * g.w3d.width, y: (1 - w.y) / 2 * g.w3d.height };
  }
  /** place the hand between its two points and the ripple on the point it tapped (transform / opacity only) */
  handDraw() {
    const k = this.hk;
    if (!this.hpts || k.o <= 0.001) { if (this.handOn) { this.handOn = false; this.handEl.style.opacity = '0'; this.ripEl.style.opacity = '0'; } return; }
    const pts = this.hpts(); if (!pts.length) return;
    const A = this.onScreen(pts[Math.min(k.a, pts.length - 1)].clone()), B = this.onScreen(pts[Math.min(k.b, pts.length - 1)].clone());
    if (!A || !B) return;
    const x = A.x + (B.x - A.x) * k.t, y = A.y + (B.y - A.y) * k.t;
    this.handOn = true;
    this.handEl.style.transform = `translate3d(${(x + k.ox).toFixed(1)}px, ${(y + k.oy).toFixed(1)}px, 0)`;
    this.pressEl.style.transform = `scale(${k.s.toFixed(3)})`;
    this.handEl.style.opacity = k.o.toFixed(3);
    const on = k.r > 0 && k.r < 1;
    this.ripEl.style.opacity = on ? (0.95 * (1 - k.r)).toFixed(3) : '0';
    if (on) this.ripEl.style.transform = `translate3d(${B.x.toFixed(1)}px, ${B.y.toFixed(1)}px, 0) scale(${(0.35 + 1.25 * k.r).toFixed(3)})`;
  }

  key(e) {
    if (!this.active) return;
    if (e.target && e.target.closest && e.target.closest('#devjump')) return; // the developer panel keeps its keys
    const k = e.key;
    if (k === 'Tab') return;                                                   // focus may move to Skip
    e.stopImmediatePropagation();
    if (e.repeat) { e.preventDefault(); return; }
    if (k === 'Escape' || k === 's' || k === 'S') { e.preventDefault(); this.end(); return; }
    if (k === 'Enter' || k === ' ') { if (e.target === this.skipBtn) return; e.preventDefault(); this.next(); return; }
    if (k === 'ArrowRight') { e.preventDefault(); this.next(); }
  }

  // ------------------------------------------------------------------ voice (the narrator's voice, on its own: the game's narrator is paused)
  speak(key) {
    const line = T(key), clip = window.I18n && window.I18n.voiceClip ? window.I18n.voiceClip(key) : null;
    let dur = readSeconds(line);
    this.lineT = 0;
    if (!settings.muted && clip && clip.url) {
      try {
        const a = new Audio(clip.url); this.audio = a; if (clip.seconds) dur = clip.seconds + 0.1;
        a.addEventListener('ended', () => { if (this.audio === a && this.lineDur != null) this.lineDur = Math.min(this.lineDur, this.lineT); });
        const p = a.play(); if (p && p.catch) p.catch(() => {});
      } catch (err) { this.audio = null; }
    } else if (!settings.muted && settings.deviceVoice && 'speechSynthesis' in window) {
      try { const u = new SpeechSynthesisUtterance(line); u.rate = 0.98; speechSynthesis.cancel(); speechSynthesis.speak(u); this.utter = u; dur *= 1.15; } catch (err) { this.utter = null; }
    }
    this.lineDur = dur;
  }
  stopVoice() {
    if (this.audio) { try { this.audio.pause(); } catch (err) { /* gone */ } this.audio = null; }
    if (this.utter && 'speechSynthesis' in window) { speechSynthesis.cancel(); this.utter = null; }
  }

  // ------------------------------------------------------------------ geometry
  get reduced() { return !!this.g.reduced; }
  /** viewport size and the hole's corner radius / glow width (css/tour.css --R / --G) */
  sizes(force) {
    const W = this.root.clientWidth || innerWidth, H = this.root.clientHeight || innerHeight;
    if (!force && W === this.W && H === this.H) return;
    this.W = W; this.H = H;
    const cs = getComputedStyle(this.root);
    this.rad = parseFloat(cs.getPropertyValue('--R')) || 18; this.glow = parseFloat(cs.getPropertyValue('--G')) || 12;
  }

  /** the part's screen rect (padded), or null when it is not on screen now */
  rectOf(step) {
    const g = this.g;
    let r = null, pad = 8;
    if (step.el) {   // HUD elements (one or several: their union)
      if (g.hud.el.hidden) return null;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const id of [].concat(step.el)) {
        const e = document.getElementById(id); if (!e || e.hidden) continue;
        const b = e.getBoundingClientRect(); if (b.width < 4 || b.height < 4) continue;
        x0 = Math.min(x0, b.left); y0 = Math.min(y0, b.top); x1 = Math.max(x1, b.right); y1 = Math.max(y1, b.bottom);
      }
      if (!isFinite(x0)) return null;
      r = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    } else if (step.world) {   // an obstacle on a run: its whole crystals (not their larger invisible touch targets)
      if (g.state !== 'run') return null;
      const objs = step.world().filter((o) => o && o.visible);
      if (!objs.length) return null;
      r = this.project(objs, true); pad = 12;
      if (!r) return null;
    } else {
      const gt = g.curGate();
      if (g.state !== 'gate' || !gt || !g.ui.gate || !g.ui.visible) return null;
      const objs = step.objs(gt).filter((o) => o && o.visible);
      if (!objs.length) return null;
      r = this.project(objs); pad = 6;
      if (!r) return null;
    }
    const W = this.W || innerWidth, H = this.H || innerHeight, m = 3;
    let x0 = Math.max(m, r.x - pad), y0 = Math.max(m, r.y - pad), x1 = Math.min(W - m, r.x + r.w + pad), y1 = Math.min(H - m, r.y + r.h + pad);
    const min = this.rad * 2 + 4;   // never smaller than the ring's corners
    if (x1 - x0 < min) { const c = (x0 + x1) / 2; x0 = c - min / 2; x1 = c + min / 2; }
    if (y1 - y0 < min) { const c = (y0 + y1) / 2; y0 = c - min / 2; y1 = c + min / 2; }
    if (x1 <= x0 || y1 <= y0) return null;
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
  /** screen bounds of meshes: each mesh's own box (its geometry's, in its frame) through the camera */
  project(objs, solid = false) {
    const g = this.g, cam = g.cam, W = g.w3d.width, H = g.w3d.height;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const o of objs) {
      o.updateWorldMatrix(true, true);
      o.traverse((m) => {
        if (!m.isMesh || !m.geometry || !m.visible || (solid && m.material && m.material.visible === false)) return;
        if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
        const b = m.geometry.boundingBox; if (!b || b.isEmpty()) return;
        for (let i = 0; i < 8; i++) {
          C.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).applyMatrix4(m.matrixWorld).project(cam);
          if (C.z > 1) continue;
          const sx = (C.x + 1) / 2 * W, sy = (1 - C.y) / 2 * H;
          if (sx < x0) x0 = sx; if (sx > x1) x1 = sx; if (sy < y0) y0 = sy; if (sy > y1) y1 = sy;
        }
      });
    }
    return isFinite(x0) ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
  }

  /** set every piece of the dim and the ring around the hole this.R (transform only) */
  apply() {
    const { x, y, w, h } = this.R, r = this.rad, G = this.glow, W = this.W, H = this.H, S = r + G;
    const t = (e, tx, ty, sx, sy) => { e.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0)` + (sx != null ? ` scale(${sx.toFixed(4)}, ${sy.toFixed(4)})` : ''); };
    const P = this.P, F = this.F, RC = this.RC, RE = this.RE, iw = Math.max(0, w - 2 * r), ih = Math.max(0, h - 2 * r);
    t(P.t, 0, y - H); t(P.b, 0, y + h);
    t(P.l, x - W, y - 1, 1, (h + 2) / H); t(P.r, x + w, y - 1, 1, (h + 2) / H);
    t(F.tl, x, y); t(F.tr, x + w - r, y); t(F.bl, x, y + h - r); t(F.br, x + w - r, y + h - r);
    t(RC.tl, x + r - S, y + r - S); t(RC.tr, x + w - r, y + r - S); t(RC.bl, x + r - S, y + h - r); t(RC.br, x + w - r, y + h - r);
    t(RE.t, x + r, y - G, iw / 100, 1); t(RE.b, x + r, y + h - G, iw / 100, 1);
    t(RE.l, x - G, y + r, 1, ih / 100); t(RE.r, x + w - G, y + r, 1, ih / 100);
  }

  /** the bubble beside rect: below / above / right / left as it fits (the step's preference first), else inside */
  place(rect, step = this.steps[this.i]) {
    const W = this.W, H = this.H, m = 12, gap = 16;
    const bw = this.bubble.offsetWidth, bh = this.bubble.offsetHeight;
    const cx = rect.x + rect.w / 2, cy = rect.y + rect.h / 2, cl = (v, a, b) => Math.max(a, Math.min(b, v));
    const order = (step && step.prefer) || ['below', 'above', 'right', 'left'];
    let side = 'inside', x = cl(cx - bw / 2, m, W - m - bw), y = cl(rect.y + rect.h - bh - m, m, H - m - bh);
    for (const s of order) {
      if (s === 'below' && rect.y + rect.h + gap + bh <= H - m) { side = s; y = rect.y + rect.h + gap; x = cl(cx - bw / 2, m, W - m - bw); break; }
      if (s === 'above' && rect.y - gap - bh >= m) { side = s; y = rect.y - gap - bh; x = cl(cx - bw / 2, m, W - m - bw); break; }
      if (s === 'right' && rect.x + rect.w + gap + bw <= W - m) { side = s; x = rect.x + rect.w + gap; y = cl(cy - bh / 2, m, H - m - bh); break; }
      if (s === 'left' && rect.x - gap - bw >= m) { side = s; x = rect.x - gap - bw; y = cl(cy - bh / 2, m, H - m - bh); break; }
    }
    this.side = side; this.card.dataset.side = side;
    this.bubble.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
    if (side === 'below' || side === 'above') this.arrow.style.transform = `translateX(${cl(cx - x, 24, bw - 24).toFixed(1)}px) rotate(45deg)`;
    else if (side === 'left' || side === 'right') this.arrow.style.transform = `translateY(${cl(cy - y, 20, bh - 20).toFixed(1)}px) rotate(45deg)`;
  }
}
