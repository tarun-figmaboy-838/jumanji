// =====================================================================
// GAME - the state machine and the one loop's update. Data-driven by js/content/levels.js.
//
//   title -> intro -> landing -> practice -> demo -> gate(0) -> opening -> run -> gate(1) ... -> finale
//
// Time: `dt` is game time (0 while paused). All timers, motion, narration and audio pause together.
// =====================================================================
import * as THREE from '../vendor/three/three.module.min.js';
import { LEVELS, RUN_RULES } from '../content/levels.js';
import { TABLET, UI_RECT } from '../world/gate.js';
import { checkCollision } from '../world/obstacles.js';
import { EYE, GATE1_S, STAIR_LEN, LANDING_Y } from '../world/route.js';
import { runDist } from '../world/chambers.js';
import { audio } from '../audio/audio.js';
import { settings } from '../core/settings.js';
import { Timers, clamp, lerp, smooth, smoother, easeInOut, easeOut, damp } from '../core/util.js';
import { Narrator } from '../ui/narrator.js';
import { GateUI } from '../ui/gateui.js';
import { Hud } from '../ui/hud.js';
import { TitleScreen } from '../ui/title.js';
import { tween, pauseMotion } from '../ui/motion.js';
import { ROPE } from '../world/trap.js';
import { HandHint } from '../ui/handhint.js';
import { Tour } from '../ui/tour.js';

export const PRESET = ['ridge', 'c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'exit']; // light + ambience per area (js/ui/devjump.js reads it too)
const A = RUN_RULES.accel;
const v3 = () => new THREE.Vector3();
const _a = v3(), _b = v3(), _c = v3(), _d = v3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), _e = new THREE.Euler(0, 0, 0, 'YXZ');
const UP = new THREE.Vector3(0, 1, 0);
const _cp = v3(), _cl = v3();   // craneCam's own temps
const DRONE_T = 6.1, DRONE_BEATS = [0.9, 2.7, 4.5]; // the arrival shot: hold on the door, in to the god (by his first word), close, out (js/world/gate.js ASK)
const HERO_T = 4.3;   // the hero's introduction before the intro fly-over (seconds)
const CRANE_T0 = 3.7; // from here one continuous orbit-and-crane move carries the camera round and up behind him

/** position along a run of distance D at cruise v (smooth start and stop, each over A seconds) */
function runPos(t, v, D) {
  const T = D / v + A;
  if (t >= T) return D;
  if (t <= A) return runDist(t, v);
  if (t < T - A) return v * A * 0.5 + v * (t - A);
  const y = (T - t) / A; return D - v * A * (y * y * y - 0.5 * y * y * y * y);
}

export class Game {
  constructor(w3d, world) {
    this.w3d = w3d; this.world = world; this.route = world.route;
    this.cam = w3d.camera;
    this.timers = new Timers();
    this.narr = new Narrator();
    this.hud = new Hud({
      toggleSound: () => this.toggleSound(), pause: () => this.setPaused(true), resume: () => this.setPaused(false),
      replay: () => this.narr.replay(), skip: () => this.skipAny(), restart: () => location.reload(), again: () => this.playAgain(),
    });
    this.ui = new GateUI(document.getElementById('gate-ui'), (i, via) => this.throwAtDisc(i, via));
    this.btnPlay = document.getElementById('btn-play');
    this.btnPlay.addEventListener('click', (e) => { e.preventDefault(); this.play(); });
    this.title = new TitleScreen(this.btnPlay);
    this.ray = new THREE.Raycaster();
    this.state = 'boot'; this.t = 0; this.st = 0;
    this.s = -66; this.gateIdx = 0; this.earned = 0; this.streak = 0; this.wrong = 0;
    this.queued = null; this.lastTap = 0;
    this.camPos = v3(); this.camQuat = new THREE.Quaternion(); this.lens = 0; this.lensTarget = 0;
    this.areaId = -1; this.bobT = 0; this.speed = 0; this.eyeN = v3(); this.slideT = 0; this.sliding = false;
    this.reduced = settings.reducedMotion;
    settings.onChange((k) => {
      if (k === 'reducedMotion') this.reduced = settings.reducedMotion;
      if (k === 'captions') this.narr.refreshCaption();
      if (k === 'muted') this.hud.syncSound();
    });
    this.bindInput();
    this.hand = new HandHint(this); this.tour = new Tour(this); // the hint hand and the paused UI tour (js/ui/handhint.js, js/ui/tour.js)
    this.w3d.onResize = () => { if (this.state === 'gate' || this.state === 'demo') this.reframe(); };
    window.__pbGame = this;
  }

  // ------------------------------------------------------------------ setup
  start() {
    this.world.ensure(0); this.world.build(1);
    this.stele = this.world.area(0).stele;
    this.world.explorer.setVisible(true);
    this.world.explorer.pose(this.route, 0, (n) => this.plant(n), 0.016, {});
    this.world.arm.setVisible(false);
    this.setState('title');
    this.titleCam();
    this.cam.position.copy(this.camPos); this.cam.quaternion.copy(this.camQuat);
    this.world.compile();
    this.title.enter(this.world.gate(0), this.reduced); // mounted on gate 1's door
  }

  setState(s) { this.state = s; this.st = 0; document.body.dataset.state = s; if (s !== 'trap') this.tryBanner(false); }

  // ------------------------------------------------------------------ input
  bindInput() {
    const cv = this.w3d.renderer.domElement;
    cv.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      const now = performance.now();
      if (now - this.lastTap < 70) return; // one tap, one throw (dedupe touch + pointer bursts)
      this.lastTap = now; this.keyboardUser = false;
      this.tap(e.clientX, e.clientY);
    });
    cv.addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('keydown', (e) => this.key(e));
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.canPause()) this.setPaused(true); });
    addEventListener('blur', () => { if (this.canPause()) this.setPaused(true); });
  }

  canPause() { return !['boot', 'title', 'finale'].includes(this.state) && !this.paused; }

  key(e) {
    if (e.repeat) return;
    const k = e.key;
    if (k === ' ' || k === 'Enter' || k === 'Tab') this.keyboardUser = true;
    if (this.paused) { if (k === 'Escape' || k === 'p' || k === 'P') { e.preventDefault(); this.setPaused(false); } return; }
    if (k === 'm' || k === 'M') { this.toggleSound(); return; }
    if ((k === 'p' || k === 'P' || k === 'Escape') && this.canPause()) { e.preventDefault(); this.setPaused(true); return; }
    if ((k === 'r' || k === 'R') && this.narr.last) { this.narr.replay(); return; }
    if ((k === 's' || k === 'S') && !this.hud.skip.hidden) { this.skipAny(); return; }
    if (this.state === 'title' && (k === 'Enter' || k === ' ')) { if (document.activeElement === this.btnPlay) return; e.preventDefault(); this.play(); return; }
    if (this.state === 'trap') { if ((k === ' ' || k === 'Enter') && this._tb && !this._tb.hidden) { e.preventDefault(); this.tryAgain(); } return; }
    if ((this.state === 'gate' || this.state === 'demo') && this.arriving()) { if (k === ' ' || k === 'Enter') { e.preventDefault(); this.skipArrive(); } return; }
    if (this.state === 'gate') {
      const idx = { 1: 0, 2: 1, 3: 2, a: 0, b: 1, c: 2, A: 0, B: 1, C: 2 }[k];
      if (idx != null) { e.preventDefault(); this.throwAtDisc(idx, 'key'); return; }
      if (k === 'ArrowLeft' || k === 'ArrowRight') {
        const bs = this.ui.buttons, i = bs.indexOf(document.activeElement);
        const n = i < 0 ? (k === 'ArrowLeft' ? 2 : 0) : (i + (k === 'ArrowLeft' ? 2 : 1)) % 3;
        bs[n].focus({ preventScroll: true }); e.preventDefault(); return;
      }
      if ((k === ' ' || k === 'Enter') && !this.ui.buttons.includes(document.activeElement)) { e.preventDefault(); this.ui.focusFirst(); return; }
      return;
    }
    if (k === ' ' || k === 'Enter') {
      if (document.activeElement && document.activeElement.tagName === 'BUTTON' && document.activeElement.id !== 'btn-play') return;
      e.preventDefault();
      const tgt = this.autoTarget();
      if (tgt) this.throwAt(tgt); else this.throwAt({ point: this.cam.getWorldDirection(_a).multiplyScalar(12).add(this.cam.position).clone() });
    }
  }

  toggleSound() {
    const m = !settings.muted; settings.set('muted', m); audio.setMuted(m); this.narr.setMuted(m); this.hud.syncSound();
  }

  /** quiet: pause without the pause sheet (the UI tour holds the game this way) */
  setPaused(on, quiet = false) {
    if (on === !!this.paused) return;
    if (on && !this.canPause()) return;
    this.paused = on;
    if (on) { this.narr.pause(); audio.suspend(); pauseMotion(true); if (!quiet) this.hud.openPause(); }
    else { if (!quiet) this.hud.closePause(); pauseMotion(false); audio.resume(); this.narr.resume(); }
  }

  /** pointer tap at client coords: aim the camera ray */
  tap(x, y) {
    if (this.paused) return;
    const W = this.w3d.width, H = this.w3d.height;
    const ndc = new THREE.Vector2((x / W) * 2 - 1, -(y / H) * 2 + 1);
    this.ray.setFromCamera(ndc, this.cam);
    if (this.state === 'title') { // a tap on the door itself plays too (a big target for small hands)
      const g = this.world.gate(0), hit = g && this.ray.intersectObject(g.surfaceProxy, false)[0];
      if (hit) this.play();
      return;
    }
    if ((this.state === 'gate' || this.state === 'demo') && this.arriving()) { this.skipArrive(); return; }   // a tap skips the arrival
    if (!this.canThrow()) return;
    const targets = this.targets();
    const hit = this.ray.intersectObjects(targets, false)[0];
    if (hit) {
      const local = hit.object.worldToLocal(hit.point.clone());
      this.throwAt({ obj: hit.object, local, kind: hit.object.userData.kind });
    } else {
      this.throwAt({ point: this.ray.ray.at(14, v3()) });
    }
  }

  canThrow() { return ['practice', 'run', 'gate', 'landing', 'opening', 'demo'].includes(this.state) && this.world.arm.root.visible; }

  /** every raycast target that can take a hit right now */
  targets() {
    const out = [];
    for (const a of this.world.areas) {
      if (!a) continue;
      if (a.practice) out.push(...a.practice.targets());
      for (const ob of a.obstacles) out.push(...ob.targets());
    }
    const g = this.curGate();
    if (g && this.state === 'gate') out.push(...g.targets());
    return out;
  }

  /** keyboard throw: the nearest intact glass ahead */
  autoTarget() {
    let best = null, bd = 1e9;
    for (const p of this.targets()) {
      if (p.userData.kind !== 'glass') continue;
      p.getWorldPosition(_a); this.cam.worldToLocal(_b.copy(_a));
      if (_b.z > -0.5 || _b.z < -26) continue;
      const d = -_b.z + Math.abs(_b.x) * 0.5;
      if (d < bd) { bd = d; best = p; }
    }
    return best ? { obj: best, local: v3(), kind: 'glass' } : null;
  }

  throwAtDisc(i, via) {
    if (this.state !== 'gate') return;
    const g = this.curGate(); if (!g) return;
    this.throwAt({ obj: g.discs[i].proxy, local: new THREE.Vector3(0, 0, 0.16), kind: 'disc', via });
  }

  throwAt(target) {
    if (!this.canThrow()) return;
    const boom = this.world.boom, arm = this.world.arm;
    if (boom.busy || arm.state === 'throw') { this.queued = target; return; } // buffer one throw while in flight
    arm.throwStart();
    this.pendingThrow = { target, t: 0 };
  }

  launch(target) {
    const boom = this.world.boom, arm = this.world.arm;
    arm.release();
    audio.sfx('throw');
    const hand = arm.handWorld(v3());
    const right = _c.set(1, 0, 0).applyQuaternion(this.cam.quaternion).clone();
    boom.start(hand, target, {
      impact: (p) => this.impact(target, p),
      caught: () => { arm.catchIt(); audio.sfx('catch'); if (this.queued) { const q = this.queued; this.queued = null; this.throwAt(q); } },
    }, right, 1);
    this.returnSfx = true;
  }

  impact(target, p) {
    const o = target.obj, kind = target.kind;
    if (kind === 'glass') {
      const part = o.userData.part;
      if (part && !part.broken) { this.breakPart(part, target.local, false); this.streak++; this.hud.setStreak(this.streak); }
      return;
    }
    if (kind === 'disc') {
      const g = o.userData.gate, i = o.userData.index;
      if (this.state === 'demo') { g.demoPress(i); audio.sfx('disc'); this.demoHit = true; return; }
      g.press(i, 1); audio.sfx('disc');
      if (this.state === 'gate' && this.ui.enabled && !this.solved) this.answer(i);
      return;
    }
    if (kind === 'surface') { audio.sfx('clink'); return; }
    void p;
  }

  breakPart(part, local, collided) {
    part.broken = true;
    part.group.updateMatrixWorld(true);
    // contact in pane space (the proxy shares the pane's frame)
    const cx = clamp(local ? local.x : 0, -part.w / 2, part.w / 2), cy = clamp(local ? local.y : 0, -part.h / 2, part.h / 2);
    part.group.getWorldPosition(_a); this.route.frame(this.s, this._f || (this._f = {}));
    const side = Math.sign(_d.copy(_a).sub(this.cam.position).dot(this._f.right)) || 1;
    this.world.shards.spawn(part.pane.matrixWorld, part.w, part.h, [cx, cy], -1, side * 0.8, collided ? 0.7 : 1, part.outline, part.tint);
    part.group.visible = false;
    const pan = clamp(this.cam.worldToLocal(_b.copy(_a)).x / 4, -1, 1);
    audio.sfx('crack', { size: clamp(part.w * part.h / 6, 0.3, 1), pan });
    if (!collided) this.gemFromObstacle(_a); // a clean hit: a gem pops out and flies to the tally
  }

  /** a gem pops out where the obstacle broke and flies into the gem tally; it counts when it lands */
  gemFromObstacle(world) {
    if (this.reduced) { this.gotGems(1); return; }
    const r = this.w3d.renderer.domElement.getBoundingClientRect(), v = _b.copy(world).project(this.cam);
    if (v.z > 1) { this.gotGems(1); return; } // behind the camera: just count it
    const sx = r.left + (v.x + 1) / 2 * r.width, sy = r.top + (1 - v.y) / 2 * r.height;
    const icon = this.hud.gemTally.querySelector('img'), t = icon ? icon.getBoundingClientRect() : { left: 40, top: 20, width: 0, height: 0 };
    const tx = t.left + t.width / 2, ty = t.top + t.height / 2;
    const el = document.createElement('div'); el.className = 'gem-fly'; el.setAttribute('aria-hidden', 'true');
    el.innerHTML = '<img src="assets/images/ui/gem.webp" alt="" width="64" height="64">';
    document.body.appendChild(el);
    tween(el, { x: sx, y: sy - 26, scale: 1.25, opacity: 1 }, { from: { x: sx, y: sy, scale: 0.2, opacity: 0 }, duration: 0.24, ease: 'back.out(2.2)',
      onComplete: () => tween(el, { x: tx, y: ty, scale: 0.5, opacity: 0.9 }, { duration: 0.55, delay: 0.08, ease: 'power2.in',
        onComplete: () => { el.remove(); this.gotGems(1); } }) });
  }

  // ------------------------------------------------------------------ flow
  play() {
    if (this.state !== 'title') return;
    audio.init(); audio.setMuted(settings.muted); audio.setScene('ridge', 0.5); audio.music('title');
    audio.sfx('ui');
    { const pp = this.practicePane(); if (pp) pp.group.visible = true; } // titleCam hid it
    this.title.leave(this.reduced);
    this.hud.show(true);
    this.introFrom = { pos: this.camPos.clone(), quat: this.camQuat.clone() }; this._anc = null;
    this.setState('intro');
    if (!this.reduced) this.veilTo(1, 0.3, () => this.veilTo(0, 0.55));   // a soft dip to dark, out of the title, into the hero shot
    this.hud.setSkip(true);
    this.timers.after(0.9, () => { if (this.state === 'intro') { this.narr.say('voIntro'); this.heroSay('heroHello', () => this.state === 'intro'); } }); // then the hero, wonder and goal
    audio.music('run');
    if (this.reduced) this.skipIntro(true);
  }

  skipIntro(auto) {
    if (this.state !== 'intro') return;
    this.hud.setSkip(false);
    this.narr.stop(false);
    this.world.explorer.setVisible(false);
    const practiceFirst = !settings.playedOnce || auto;
    if (practiceFirst) { this.beginLanding(this.practiceStopS() - 0.01, true); }
    else { this.beginGate(0, true); }
  }

  practicePane() { const a = this.world.area(1); return a && a.practice; }
  practiceStopS() { const p = this.practicePane(); return (p ? p.s : 10) - 5.2; }

  /** first-person arrival on the landing; slows to the practice stop */
  beginLanding(fromS, snap) {
    this.hud.setSkip(false);
    this.world.explorer.setVisible(false);
    this.world.arm.setVisible(true);
    this.s = fromS;
    this.move = { from: fromS, to: this.practiceStopS(), t: 0, v: 1.9, kind: 'arrive' };
    this.move.D = Math.max(0.01, this.move.to - this.move.from);
    this.move.T = snap ? 0 : this.move.D / (this.move.v * 0.5);
    this.setState('landing');
    if (snap) { this.s = this.move.to; this.toPractice(); }
  }

  toPractice() {
    this.setState('practice');
    this.s = this.practiceStopS();
    this.narr.say(this.keyboardUser ? 'voKeyboardPractice' : 'voPractice');
    this.hud.setReplay(true);
  }

  /** start moving from the current stop to the stop of gate k */
  beginRun(k, v, onArrive) {
    const target = this.stopS(k), D = target - this.s;
    this.move = { from: this.s, to: target, D, v, t: 0, T: D / v + A, kind: 'run', onArrive, k };
    this.hud.setReplay(false);
    // place this run's obstacles by their contact times from the real start
    const area = this.world.area(k + 1);
    const lv = LEVELS[k];
    if (area && lv.run && lv.run.obstacles) {
      const at = [];
      area.obstacles.forEach((ob, i) => {
        const spec = lv.run.obstacles[i]; const s = this.s + runDist(spec.t, v); at.push(s);
        this.route.place(ob.group, s, 0, 0); ob.group.updateMatrixWorld(true); ob.setTime(0);
        ob.parts.forEach((p) => { p.prevZ = null; });
      });
      if (area.gems) area.gems.layout(0, -1); // no gems on the runway: each smashed obstacle gives its own (breakPart)
    }
    this.runT = 0;
    this.setState('run');
  }

  /** camera distance from the tablet front that frames lock, question, diagram and targets */
  frameDistance() {
    const vf = this.cam.fov * Math.PI / 180, hf = 2 * Math.atan(Math.tan(vf / 2) * this.cam.aspect);
    const hudPx = 64, capPx = 0; // keep the top strip for the HUD
    const H = this.w3d.height, usable = Math.max(0.6, (H - hudPx - capPx) / H);
    const dv = ((UI_RECT.y1 - UI_RECT.y0) / 2) * 1.06 / (Math.tan(vf / 2) * usable);
    const dh = ((UI_RECT.x1 - UI_RECT.x0) / 2) * 1.08 / Math.tan(hf / 2);
    return Math.max(dv, dh, 2.6);
  }
  stopS(k) { return this.route.gates[k] - TABLET.front - this.frameDistance(); }
  /** lens shift that centres the frame rect below the HUD strip */
  gateLens() {
    const d = this.frameDistance(), vf = this.cam.fov * Math.PI / 180, p11 = 1 / Math.tan(vf / 2);
    const yc = (UI_RECT.y0 + UI_RECT.y1) / 2, H = this.w3d.height;
    const shiftHud = (64 / H); // move the frame down by half the HUD strip (ndc units = 2 / H per px)
    return p11 * (yc - EYE) / d + shiftHud;
  }

  reframe() {
    if (this.state !== 'gate' && this.state !== 'demo') return;
    const k = this.gateIdx, to = this.stopS(k);
    this.s = to; this.lensTarget = this.gateLens();
  }

  curGate() { return this.world.gate(this.gateIdx); }

  /** arrive at gate k: show the question, narrate it once, then enable the targets */
  beginGate(k, snap) {
    this.gateIdx = k; this.solved = false; this.wrong = 0;
    this.world.ensure(k + 1);
    const g = this.curGate();
    if (snap) { this.s = this.stopS(k); this.lens = this.lensTarget = this.gateLens(); }
    this.world.explorer.setVisible(false); this.world.arm.setVisible(true);
    if (k === 0 && this.state !== 'demo' && this.needDemo) { this.needDemo = false; this.beginDemo(); return; }
    // arriving at gate 1 without the practice (intro skipped on a replay, Play Again): clear the practice crystal,
    // whose plinth stands where the gate-1 camera stops
    if (k === 0) { const pp = this.practicePane(); if (pp) pp.parts.forEach((part) => { part.broken = true; part.group.visible = false; }); }
    this.setState('gate');
    this.lensTarget = this.gateLens();
    this.ui.mount(g);
    this.ui.layout(this.cam, this.w3d.width, this.w3d.height);
    audio.duck(true); audio.music('gate');
    this.hud.setReplay(true);
    this.arrive(g, k);
    // build the next stretch while the player reads
    this.timers.after(0.6, () => { this.world.ensure(k + 1); this.world.build(k + 2); this.world.compile(); });
  }

  /** the arrival at gate k: the door stands plain; a drone shot pulls back and up to show the whole door, then
   *  glides back in; the god comes down in a shaft of light and asks the question (his mouth moves with it); the
   *  question banner, the board and the answers appear one by one; then the answers can be hit. A tap, Space or
   *  Skip jumps to the end. After the gate-1 demo the god is already there: straight to the question.
   *  onDone: called when everything is shown (the demo uses it) */
  arrive(g, k, onDone) {
    const ask = () => {
      if ((this.state !== 'gate' && this.state !== 'demo') || this.gateIdx !== k) return;
      const q = () => { if (this.state === 'gate' && this.gateIdx === k && !this.solved) { this.narr.say(LEVELS[k].question, { caption: false }); this.hud.say(window.T(LEVELS[k].question)); } };
      // the first arrival at this gate: the god introduces himself, then asks (a retry or a repeat: just the question;
      // in the gate-1 demo just the greeting). An arrival skipped before he speaks skips the greeting too
      const met = this.godsMet || (this.godsMet = new Set()), skipped = g.presentT != null && !!g.askTL && g.presentT > g.askTL.ask + 1;
      if (!met.has(k)) { met.add(k); if (!skipped) { this.narr.say(this.godLine(k, 'Hi'), { replayable: false, onEnd: q }); return; } }
      q();
    };
    if (this.presentedGate === k && g.presented) { if (!g.asking) { this.timers.after(0.25, () => this.ui.show(this.reduced)); ask(); } return; }
    this.presentedGate = k;
    this.drone = this.reduced ? null : { t: 0, T: DRONE_T, k: 0 };
    if (!this.reduced) { audio.sfx('whoosh'); this.hud.setSkip(true, 'btnSkip'); }
    g.present({ quick: this.reduced, onCue: (n, i) => {
      if ((this.state !== 'gate' && this.state !== 'demo') || this.gateIdx !== k) return;
      if (n === 'god') audio.sfx('seal', { index: k });
      else if (n === 'ask') ask();
      else if (n === 'banner') this.ui.showItem('question', this.reduced);
      else if (n === 'board') this.ui.showItem('diagram', this.reduced);
      else if (n === 'option') { this.ui.showItem('choice' + i, this.reduced); audio.sfx('gem', { k: 3 + i * 2 }); }
      else if (n === 'done') { this.ui.visible = true; this.hud.setSkip(false); if (onDone) onDone(); }
    } });
  }
  arriving() { const g = this.curGate(); return !!(g && g.asking); }
  skipArrive() { const g = this.curGate(); if (this.drone) this.drone.t = this.drone.T; if (g) g.finishPresent(); this.hud.setSkip(false); }
  skipAny() { if (this.state === 'intro') this.skipIntro(); else if (this.arriving()) this.skipArrive(); }

  // ------------------------------------------------------------------ the hero's and the gods' voices
  /** gate k's god line by part: 'Hi' (greeting), 'Yes' (praise), 'No1' / 'No2' (a wrong answer): god1Hi .. god8No2 */
  godLine(k, part) { return 'god' + (k + 1) + part; }
  /** is `key` spoken by gate k's god (greeting, question, praise or wrong-answer line)? His mouth moves with it */
  godSays(key, k) {
    if (!key || !LEVELS[k]) return false;
    if (key === LEVELS[k].question) return true;
    const p = 'god' + (k + 1);
    return key.startsWith(p) && ['Hi', 'Yes', 'No1', 'No2'].includes(key.slice(p.length));
  }
  /** a line that must not cut another: after the line now playing (one voice at a time), else at once. ok(): checked
   *  as it starts (a moment that has passed is dropped). A line cut short drops what waits on it; the flow never
   *  waits on a line (input and the next steps wait only for quiet), so nothing blocks */
  sayNext(key, opts = {}, ok = null) {
    const go = () => { if (!ok || ok()) this.narr.say(key, opts); };
    const n = this.narr.cur;
    if (!n) { go(); return; }
    const prev = n.onEnd;
    n.onEnd = () => { if (prev) prev(); if (this.narr.busy) this.sayNext(key, opts, ok); else go(); };
  }
  /** the explorer speaks (after any line playing); captions follow the setting; R / Replay keep the last instruction */
  heroSay(key, ok = null) { this.sayNext(key, { replayable: false }, ok); }

  /** the arrival shot, one calm move: it holds on the whole door while the god comes down in his shaft of light,
   *  glides IN to his face as he speaks (eased in and out), drifts a little closer while he talks, then glides back
   *  OUT to the door and comes to rest before the banner, the board and the answers appear (js/world/gate.js ASK).
   *  The gate's lens shift eases out and back with it */
  droneCam(dt) {
    const D = this.drone; D.t += dt;
    if (D.t >= D.T) { this.drone = null; return; }
    if (!D.F) this.droneKeys(D);
    const t = D.t, io = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2), cl = (x) => Math.min(1, Math.max(0, x));
    const [a0, a1, a2] = DRONE_BEATS, P = _cp, L = _cl;
    if (t < a0) { P.copy(D.F); L.copy(D.L0); }                                                     // the door, at rest
    else if (t < a1) { const u = io(cl((t - a0) / (a1 - a0))); P.lerpVectors(D.F, D.C1, u); L.lerpVectors(D.L0, D.LG, u); }   // in
    else if (t < a2) { const u = io(cl((t - a1) / (a2 - a1))); P.lerpVectors(D.C1, D.C2, u); L.copy(D.LG); }                  // close: a slow drift
    else { const u = io(cl((t - a2) / (D.T - a2))); P.lerpVectors(D.C2, D.F, u); L.lerpVectors(D.LG, D.L0, u); }              // out, to rest
    this.camPos.copy(P);
    _m.lookAt(P, L, UP); this.camQuat.setFromRotationMatrix(_m);
    D.k = Math.min(1, P.distanceTo(D.F) / 1.2);
  }
  /** the shot's points: F the player's view of the door (start and end), C1 / C2 close on the god's face */
  droneKeys(D) {
    const R = this.route, gs = R.gates[this.gateIdx], g = this.curGate(), gy = g && g.godY != null ? g.godY : 4.9;
    D.F = this.camPos.clone(); D.L0 = D.F.clone().add(_b.set(0, 0, -10).applyQuaternion(this.camQuat));
    D.C1 = R.at(gs - 5.3, 0, gy - 0.5); D.C2 = R.at(gs - 4.8, 0, gy - 0.55); D.LG = R.at(gs, 0, gy - 0.45);
  }

  /** after the practice hit: walk to gate 1, the god arrives, then the hint hand shows a tap on the centre answer */
  beginDemo() {
    this.setState('demo');
    this.lensTarget = this.gateLens();
    this.demoHit = false;
    const g0 = this.curGate();
    this.arrive(g0, 0, () => {
      if (this.state !== 'demo') return;
      this.sayNext('voDemo', {}, () => this.state === 'demo'); // after the god's greeting if he is still speaking
      // the ghost demo: the hint hand taps the centre answer (no throw, nothing selected); when it has gone, on to the
      // question exactly as after a demo hit (update: demoHit -> beginGate(0)). A player's own hit still counts too.
      this.hand.demo(() => { if (this.state === 'demo') this.demoHit = true; });
    });
  }

  answer(i) {
    const k = this.gateIdx, lv = LEVELS[k], g = this.curGate();
    if (!g || g.discs[i].broken || this.trapping) return; // a shattered stone is gone
    if (i === lv.answer) {
      this.solved = true; this.ui.setEnabled(false);
      g.correct(i); audio.sfx('right'); audio.sfx('seal', { index: k });
      // stone break: the engraved block cracks and bursts toward the player
      this.timers.after(this.reduced ? 0 : 0.16, () => {
        const d = g.discs[i]; d.grp.updateMatrixWorld(true);
        d.disc.updateMatrixWorld(true);
        if (!this.reduced) { this.world.shards.spawn(d.disc.matrixWorld, d.bw * 0.9, d.bh * 0.9, [0, 0], 1, 0, 0.75, null, g.theme ? g.theme.gem : 0x2bb3ad); this.world.stoneBreak.puff(d.grp.matrixWorld, d.bw, d.bh); }
        g.breakBlock(i); this.ui.breakChoice(i, this.reduced);
        audio.sfx('crack', { size: 1 }); audio.sfx('heavy', { seconds: 0.5, weight: 0.3 });
      });
      this.ui.clearHighlight();
      // once the shatter is seen, the question, the board and the other answers clear away: only the god remains
      this.timers.after(this.reduced ? 0 : 0.55, () => { if (this.state === 'gate' && this.gateIdx === k) { g.clearAsk(this.reduced); this.ui.hide(this.reduced); } });
      this.earned = Math.max(this.earned, k + 1); this.hud.earn(k);
      this.hud.say(window.T('a11yCorrect'));
      this.narr.say(this.godLine(k, 'Yes'), { replayable: false }); // the god's praise (in his dialogue box); the gate opens once he is done
      this.hud.flash('ivory', this.reduced);
      this.solvedAt = this.t; // no on-screen text: the shatter and the badge carry the moment
      this.quietSince = null;
    } else {
      this.wrong++;
      g.wrong(i); audio.sfx('wrong');
      this.narr.say(this.godLine(k, this.wrong > 1 ? 'No2' : 'No1'), { replayable: false }); // gentle, in his dialogue box: never a hint
      this.hud.say(window.T('a11yWrong'));
      const hint = lv.hints[Math.min(1, this.wrong - 1)];
      this.hud.say(window.T(hint)); // screen readers only: no hint text on screen (visual cues: trap, highlight on retry)
      // the wrong stone shatters, then the floor gives way: a fall into the river, and back to this gate
      this.ui.setEnabled(false); this.trapping = true;
      this.timers.after(this.reduced ? 0 : 0.14, () => {
        const d = g.discs[i]; d.grp.updateMatrixWorld(true); d.disc.updateMatrixWorld(true);
        if (!this.reduced) { this.world.shards.spawn(d.disc.matrixWorld, d.bw * 0.9, d.bh * 0.9, [0, 0], 1, 0, 0.75, null, g.theme ? g.theme.gem : 0x2bb3ad); this.world.stoneBreak.puff(d.grp.matrixWorld, d.bw, d.bh); }
        g.breakBlock(i, false); this.ui.fadeChoice(i, this.reduced);
        audio.sfx('crack', { size: 1 });
      });
      this.timers.after(this.reduced ? 0.1 : 0.55, () => this.beginTrap());
    }
  }

  // ------------------------------------------------------------------ the trap (wrong answer)
  /** the hatch under the explorer opens: drop through the shaft into the river cave */
  beginTrap() {
    if (this.state !== 'gate') return;
    this.setState('trap');
    this.heroSay(this.falls ? 'heroFall2' : 'heroFall1', () => this.state === 'trap'); this.falls = (this.falls || 0) + 1; // after the god's line
    this.world.boom.end(); this.queued = null; this.pendingThrow = null;
    this.ui.hide(this.reduced);
    this.world.trap.place(this.s);
    this.trapFx = { splashed: false, fade1: false, cave: false, fade2: false };
    this.hud.say(window.T('a11yTrap'));
    if (this.reduced) { this.veilTo(1, 0.25, () => { if (this.state === 'trap') this.tryBanner(true); }); return; }
    audio.sfx('heavy', { seconds: 0.9, weight: 0.6 });
  }

  /** the fall, the splash, a drift along the current; then back to the gate */
  trapCam(t, dt) {
    const T = this.world.trap, F = this.trapFx, R = this.route;
    if (this.reduced) return;
    T.setOpen(smooth((t - 0.08) / 0.42));
    if (t < 1.15) {
      const f = R.frame(this.s, this._f || (this._f = {}));
      const drop = t > 0.42 ? 3.9 * (t - 0.42) * (t - 0.42) : 0, shake = t < 0.5 ? Math.sin(t * 70) * 0.014 * (1 - t / 0.5) : 0;
      this.camPos.copy(f.pos); this.camPos.y += EYE - drop + shake;
      _e.set(-1.25 * smooth(t / 0.42), -f.heading, 0); this.camQuat.setFromEuler(_e);
      if (t > 0.78 && !F.fade1) { F.fade1 = true; this.veilTo(1, 0.28); }
      return;
    }
    // in the cave: fall the last metres into the water, splash, surface and drift toward the rope shaft;
    // a rope drops, the explorer grabs it and is hauled back up to the gate
    if (!F.cave) { F.cave = true; this.veilTo(0, 0.22); audio.sfx('heavy', { seconds: 0.4, weight: 0.2 }); }
    const u = t - 1.15, RZ = ROPE.z + 0.75;
    let x = 0, y, z = 0, pitch, roll = 0, yaw = 0;
    if (u < 0.6) { y = 4.4 - 4.7 * (u / 0.6) * (u / 0.6); pitch = -1.0 + 0.6 * smooth(u / 0.6); T.setRope(14); }
    else {
      if (!F.splashed) { F.splashed = true; T.splash(); audio.sfx('splash'); this.waterFlash(); }
      const w = u - 0.6;
      // afloat: the Try again button; nothing more happens until the player taps it
      if (w > 0.45 && !F.banner) { F.banner = true; this.tryBanner(true); }
      // surface and drift with the current, slowing beside the rope shaft (then bob there, waiting)
      y = -0.3 + 0.75 * smooth(w / 0.7) + Math.sin(w * 2.6) * 0.06 * smooth(w / 0.8);
      z = RZ * smooth(w / 2.1); pitch = -0.35 + 0.35 * smooth(w / 1.0); roll = Math.sin(w * 1.9) * 0.05;
      // after the tap (rope clock rw): the rope comes down the shaft ahead and swings to a stop
      const rw = F.go ? 0.8 + (t - F.goT) : 0;
      const r = smooth((rw - 0.8) / 0.55), sw = rw > 1.35 ? Math.sin((rw - 1.35) * 7) * 0.05 * Math.max(0, 1 - (rw - 1.35) / 1.2) : 0;
      if (F.go && !F.rope) { F.rope = true; audio.sfx('whoosh'); }
      let ropeY = 14 - (14 - 0.3) * r;
      // look up at it, reach and grab, then the pull: up out of the water and up the shaft
      const look = smooth((rw - 1.15) / 0.6);
      pitch += look * 0.55; yaw = -look * 0.12;
      const g = smooth((rw - 1.75) / 0.3); x = lerp(x, ROPE.x * 0.15, g); z = lerp(z, ROPE.z + 0.62, g); // reach it: the rope stays at arm's length
      if (rw > 1.95 && !F.grab) { F.grab = true; audio.sfx('catch'); }
      if (rw > 2.05) {
        const p = rw - 2.05, lift = p * p * 7.5;
        if (!F.lift) { F.lift = true; T.splash(x, z, 0.5); audio.sfx('splash', { soft: true }); audio.sfx('throw'); }
        y += lift; ropeY += lift; pitch = Math.min(1.1, pitch + p * 0.9); roll *= Math.max(0, 1 - p * 2);
        if (p > 0.55 && !F.fade2) { F.fade2 = true; this.tryBanner(false); this.veilTo(1, 0.3, () => this.retryGate()); }
      }
      T.setRope(ropeY, sw);
    }
    T.caveAt(x, y, z, this.camPos);
    _e.set(pitch, yaw, roll); this.camQuat.setFromEuler(_e).premultiply(T.caveQuat(_q));
  }

  /** back at the same gate: stones whole, the question again (wrong count and hint highlight kept) */
  retryGate() {
    const k = this.gateIdx, g = this.curGate();
    this.world.trap.reset();
    g.resetBlocks(true); // whole again, except the wrong stones already shattered
    this.trapping = false; this.solved = false;
    this.s = this.stopS(k); this.lens = this.lensTarget = this.gateLens();
    this.fpCam(this.s, 0);
    this.cam.position.copy(this.camPos); this.cam.quaternion.copy(this.camQuat); this.cam.updateMatrixWorld(true);
    this.ui.unmount(); this.ui.mount(g); this.ui.layout(this.cam, this.w3d.width, this.w3d.height); this.ui.show(this.reduced);
    if (this.wrong >= 2) this.ui.highlight(LEVELS[k].highlight, this.reduced);
    this.setState('gate');
    this.veilTo(0, this.reduced ? 0.2 : 0.45);
    this.timers.after(0.5, () => this.sayNext(LEVELS[k].question, { caption: false }, () => this.state === 'gate' && !this.solved && this.gateIdx === k)); // after the hero's line
  }

  /** a full-screen fade (black) used by the trap; game-clock tween, opacity only */
  veilTo(v, duration, onComplete) {
    if (!this.veil) { this.veil = document.createElement('div'); this.veil.className = 'veil'; this.veil.setAttribute('aria-hidden', 'true'); document.body.appendChild(this.veil); }
    tween(this.veil, { opacity: v }, { duration, ease: v ? 'power2.in' : 'power2.out', onComplete });
  }
  /** "Try again!" over the river cave: pops in (back.out), the retry arrow turns once; leaves with ease-in */
  tryBanner(on) {
    let el = this._tb;
    if (!el) {
      el = this._tb = document.getElementById('try-banner');
      if (!el) return;
      el.querySelector('button').addEventListener('click', () => this.tryAgain());
    }
    const icon = el.querySelector('.try-banner__icon');
    if (on) {
      el.hidden = false;
      el.querySelector('button').focus({ preventScroll: true });
      if (this.reduced) { tween(el, { opacity: 1, scale: 1, y: 0 }, { duration: 0.2, ease: 'power1.out', from: { opacity: 0, scale: 1, y: 0 } }); return; }
      tween(el, { opacity: 1, scale: 1, y: 0 }, { duration: 0.45, ease: 'back.out(1.8)', from: { opacity: 0, scale: 0.6, y: -18 } });
      tween(icon, { rotation: -360 }, { duration: 0.7, delay: 0.12, ease: 'power2.out', from: { rotation: 0 } });
    } else if (!el.hidden) {
      tween(el, { opacity: 0, scale: this.reduced ? 1 : 0.92 }, { duration: 0.2, ease: 'power2.in', onComplete: () => { el.hidden = true; } });
    }
  }
  /** the Try again tap in the river cave: the rope comes down and hauls the explorer back to the gate */
  tryAgain() {
    const F = this.trapFx;
    if (this.state !== 'trap' || !F || F.go) return;
    F.go = true; F.goT = this.st;
    audio.sfx('ui');
    this.tryBanner(false);
    this.retries = (this.retries || 0) + 1; this.heroSay(this.retries % 2 ? 'heroRetry1' : 'heroRetry2');
    if (this.reduced) this.retryGate();
  }
  /** the underwater flash as the explorer goes under */
  waterFlash() {
    if (!this.wveil) { this.wveil = document.createElement('div'); this.wveil.className = 'veil veil-water'; this.wveil.setAttribute('aria-hidden', 'true'); document.body.appendChild(this.wveil); }
    tween(this.wveil, { opacity: 0.85 }, { duration: 0.12, ease: 'power2.out', onComplete: () => tween(this.wveil, { opacity: 0 }, { duration: 0.6, ease: 'power2.in' }) });
  }

  openGate() {
    if (this.state !== 'gate') return;
    const k = this.gateIdx, g = this.curGate();
    this.setState('opening');
    audio.duck(false); audio.music('run');
    // the gate's badge: pops in the centre and flies into the tally (once per gate)
    this.badged = this.badged || new Set();
    if (!this.badged.has(k)) { this.badged.add(k); this.hud.awardBadge(k, this.reduced, () => audio.sfx('badge')); }
    this.ui.hide(this.reduced, () => this.ui.unmount());
    this.hud.setReplay(false);
    this.heroSay('heroOpen' + (k % 4 + 1)); // the explorer cheers (four lines in turn)
    g.unlock((name, opts) => {
      if (name === 'opening') { audio.sfx('opening', { index: k }); audio.sfx('heavy', { seconds: 2.2, weight: 0.8 }); if (!this.reduced) { g.group.updateMatrixWorld(true); this.world.debris.burst(g.group.matrixWorld); } }
      else audio.sfx(name, opts);
    });
    if (this.reduced) g.finishOpen();
  }

  afterOpen() {
    const k = this.gateIdx;
    if (k >= 7) { this.beginFinale(); return; }
    const lv = LEVELS[k + 1];
    if (lv.run.instruction) this.sayNext(lv.run.instruction); // after the explorer's cheer (runs whose obstacles are new have none: js/ui/tour.js describes each new kind as it comes)
    this.beginRun(k + 1, lv.run.speed, () => this.beginGate(k + 1));
  }

  /** the ending (js/world/vault.js): walk into the vault, the camera leaves the eyes for the shoulder, the golden gem
   *  is lifted from the lotus into the explorer's hands, a hold on the gem, then the completion card.
   *  Reduced motion: a cut straight to the hold. Timeline in seconds from the gate opening (finaleCam). */
  beginFinale() {
    this.setState('finale');
    settings.set('playedOnce', true);
    this.world.ensure(9);
    const a = this.world.area(9), V = a && a.vault, S = this.route.gates[7];
    const s0 = this.s, s1 = S - (V ? V.layout.stopZ : -8), v = 2.0, D = Math.max(0.5, s1 - s0), walkT = D / v + A;
    const F = this.fin = {
      V, S, s0, D, v, walkT, step: 0.7,
      sep0: 2.2, sep1: 4.0,                 // first person -> over the shoulder
      reach: walkT + 0.2, lift: walkT + 0.5, fly: 1.8, hold: 2.0,
      cut: this.reduced || !V, cutAt: 0.3,
      shown: false, entered: false, room: false, card: false, lifted: false, landed: false,
      P: v3(), look: v3(), lookSet: false, t: [v3(), v3(), v3(), v3(), v3(), v3(), v3()],
    };
    // the vault's beats (js/world/vault.js plan): the light wave, the eight crystals, the awakening, lift and landing
    const plan = V ? V.plan(walkT) : null;
    if (plan) { F.plan = plan; F.lift = plan.lift; F.fly = plan.fly; F.hold = plan.hold; F.cues = new Set(); }
    F.land = F.lift + F.fly; F.cardAt = F.cut ? F.cutAt + 1.8 : F.land + F.hold;
    this.move = null; this.speed = 0;
    audio.music('finale');
  }

  playAgain() {
    this.hud.hideFinale();
    this.timers.clear(); this.narr.stop(false); this.ui.unmount();
    this.world.boom.end(); this.queued = null; this.pendingThrow = null;
    this.world.disposeAll();
    this.world.ensure(1);
    this.earned = 0; this.streak = 0; this.hud.setStreak(0);
    this.gems = 0; this.hud.setGems(0); this.hud.setBadges(0); this.badged = new Set();
    this.hud.show(true);
    this.lens = 0;
    // leave the ending: the vault (area 9) is disposed above (its light, overlay and gem with it)
    this.fin = null; this.speed = 0;
    const ex = this.world.explorer; ex.setVisible(false); if (ex.sprite) ex.sprite.setClip('walk');
    audio.music('run'); audio.setScene('c1', 0.5);
    this.beginGate(0, true);
    this.areaId = this.route.chamberAt(this.s + 2); this.w3d.setPreset(PRESET[this.areaId], true);
  }

  // ------------------------------------------------------------------ camera poses
  /** the title: gate 1's door, square on and level (vertical lines stay vertical), the logo and the Play button
   *  mounted on it (js/ui/title.js); a slow idle drift (none with reduced motion). The door stands plain: its god
   *  only comes at the arrival (js/world/gate.js present). */
  titleCam() {
    const g = this.world.gate(0); if (!g) return; // gate 1 not built (yet): keep the last pose
    g.group.updateMatrixWorld(true);
    const pane = this.practicePane(); if (pane) pane.group.visible = false; // it stands in the shot: hidden while the title holds (play() shows it)
    const H = this.w3d.height, tv = Math.tan(this.cam.fov * Math.PI / 360), th = tv * this.cam.aspect;
    const hud = Math.min(64, 0.1 * H) / H; // the top strip kept clear for the HUD (fraction of the height)
    // the door (panel, gold rim and the nagas' crown: y -0.1 .. 5.75 m) fills 60-82% of the height below that strip
    // (short screens 75-86%, so the logo and the button stay big); within that, back far enough to bring in the
    // guardian statues at its sides (out to x +-6.3 m, about 2.4 m in front of the door face)
    const Y0 = -0.1, Y1 = 5.75, fit = (f) => (Y1 - Y0) / (f * 2 * tv * (1 - hud)), short = H < 600;
    const d = clamp(5.9 / th + 2.35, fit(short ? 0.86 : 0.82), fit(short ? 0.75 : 0.6));
    const y = (Y0 + Y1) / 2 + hud * d * tv; // level camera, raised so the door centres in the space below the HUD
    const k = this.reduced ? 0 : 1, t = this.t;
    const dx = k * Math.sin(t * 0.21) * 0.35, dy = k * Math.sin(t * 0.17 + 1.3) * 0.07, dz = -k * (0.5 + 0.5 * Math.sin(t * 0.13)) * 0.22;
    const p = g.group.localToWorld(_b.set(dx, y + dy, TABLET.front + d + dz));
    const c = g.group.localToWorld(_a.set(dx * 0.25, y + dy, TABLET.front));
    this.camPos.copy(p);
    _m.lookAt(p, c, UP); this.camQuat.setFromRotationMatrix(_m);
  }

  /** first-person camera at path position s */
  fpCam(s, dt) {
    const f = this.route.frame(s, this._f || (this._f = {}));
    const moving = this.speed > 0.2 && !this.reduced;
    this.bobT += dt * this.speed * 1.9;
    // the water slide: seated lower, tipped down the slope, swaying and banking with the flume
    const slide = this.state === 'run' ? this.route.slideAmt(s) : 0;
    const bob = moving ? Math.sin(this.bobT * Math.PI) * 0.025 * clamp(this.speed / 4, 0, 1) * (1 - slide) : 0;
    this.camPos.copy(f.pos); this.camPos.y += EYE + bob;
    this.eyeN.copy(this.camPos); // obstacle contact is judged at the standing eye, exactly as on foot
    let pitch = 0, roll = moving ? Math.sin(this.bobT * Math.PI * 0.5) * 0.004 * (1 - slide) : 0;
    if (slide > 0) {
      const R = this.route, slope = (R.y(s + 0.6) - R.y(s - 0.6)) / 1.2;
      this.camPos.y -= 0.42 * slide;
      pitch = Math.atan(slope) * 0.8 * slide;
      if (!this.reduced) {
        this.slideT += dt;
        const g = this._g || (this._g = {}), turn = (R.frame(s + 1, g).heading - R.frame(s - 1, g).heading) / 2;
        roll += (Math.sin(this.slideT * 1.6) * 0.028 + Math.sin(this.slideT * 4.1) * 0.006 - turn * 2.2) * slide;
        this.camPos.addScaledVector(f.right, Math.sin(this.slideT * 1.6) * 0.14 * slide);
        this.camPos.y += Math.sin(this.slideT * 7.3) * 0.008 * slide;
      }
    }
    _e.set(pitch, -f.heading, roll);
    this.camQuat.setFromEuler(_e);
    this.world.arm.bob = bob * 0.4;
  }

  /** the intro camera: fly over the falls and canopy, descend behind the explorer, follow the climb, into the eyes */
  introCam(t, dt) {
    if (t < HERO_T) { this.heroCam(t, dt); this._heroEnd = false; return; }
    if (!this._heroEnd) {
      this._heroEnd = true; this.introFrom = { pos: this.camPos.clone(), quat: this.camQuat.clone() };
      const sp = this.world.explorer.sprite; if (sp) { sp.setClip('walk'); sp.mesh.scale.setScalar(1); }
      // where the hero shot left the camera, in his frame: the drone starts from exactly there
      const r = this.world.explorer.root.position, hf = this.route.frame(this.sOf(r), {}), d = this.camPos.clone().sub(r);
      this._heroRel = { b: -d.dot(hf.fwd), r: d.dot(hf.right), h: d.y };
    }
    t -= HERO_T;
    const ex = this.world.explorer, R = this.route;
    // explorer: gait position (step index) over time, plants generated along the route
    const gait = t < 1.5 ? 0 : t < 5.73 ? (t - 1.5) * 2.6 : t < 9.85 ? 11 + (t - 5.73) * 3.4 : 25 + (t - 9.85) * 2.4;
    ex.ready = smooth((t - 9.0) / 1.2); ex.gaze = smooth((t - 9.4) / 1.0);
    ex.pose(R, gait, (n) => this.plant(n), dt, { climb: gait > 10.5 && gait < 25.5 });
    const head = ex.eye(_d);
    this.introAnchor(dt);
    const A = this._anc, AH = this._ahd;
    const f = R.frame(this.sOf(A), this._f || (this._f = {}));
    // spline over the falls and canopy (route-space keys)
    const st = this.stele; st.updateMatrixWorld(true);
    const K = [
      [0.0, this.introFrom.pos.clone()],
      // from the hero: the drone rises over the path (clear of the trees) and pulls back high, the stairs and the
      // temple ahead, then swoops in behind him; without the hero (never now) the old fly-over from the title
      ...(this._heroEnd ? [[1.3, R.at(-28.5, 0, 6.0)], [3.0, R.at(-37, -2.5, 14.5)]] : [[1.5, R.at(-57.5, 0.4, 25.8)], [3.0, R.at(-45, -4.5, 21.5)]]),
      [4.6, R.at(-30, -1.2, 9.0)],
      [6.0, ex.root.position.clone().addScaledVector(f.fwd, -3.4).add(_a.set(0, 2.3, 0))],
    ];
    const pos = catmull(K, Math.min(t, 6));
    // the follow camera rides a smoothed anchor on him, so it glides instead of pulsing with his footsteps
    const follow = A.clone().addScaledVector(f.fwd, -2.9).add(_a.set(0, 2.05, 0));
    let P, look;
    if (t < 6 && this._heroEnd) { this.craneCam(t + HERO_T); return this.introLanding(t, head); }
    else if (t < 6) {
      const w = smooth((t - 5.0) / 1.0);
      P = pos.lerp(follow, w);
      const lookFly = this._heroEnd ? R.at(lerp(-8, -14, smooth(t / 5)), 0, lerp(4, 3.2, smooth(t / 5))) : R.at(lerp(-40, -16, smooth(t / 5)), 0, lerp(8, 3.5, smooth(t / 5)));
      look = lookFly.lerp(head.clone().addScaledVector(f.fwd, 3), smooth((t - 3.6) / 2.2));
    } else if (t < 9.8) {
      P = follow; look = AH.clone().addScaledVector(f.fwd, 3).add(_a.set(0, -0.2, 0));
    } else {
      const u = smoother(clamp((t - 9.8) / 1.5, 0, 1));
      const sh = head.clone().addScaledVector(f.right, 0.32).addScaledVector(f.fwd, -0.45).add(_a.set(0, 0.06, 0));
      P = bez(follow, sh, head, u);
      look = head.clone().addScaledVector(f.fwd, 6).lerp(AH.clone().addScaledVector(f.fwd, 3).add(_a.set(0, -0.2, 0)), 1 - u);
      if (P.distanceTo(head) < 0.5 && ex.root.visible) { ex.setVisible(false); this.world.arm.setVisible(true); this.world.arm.lower = 1; this.world.arm.lowerTarget = 0; }
    }
    this.camPos.copy(P);
    _m.lookAt(P, look, UP); this.camQuat.setFromRotationMatrix(_m);
    if (t < 1.4 && !this._heroEnd) this.camQuat.slerpQuaternions(this.introFrom.quat, this.camQuat.clone(), smoother(t / 1.4));
    this.introLanding(t, head);
  }
  introLanding(t, head) { if (t >= 11.3) this.beginLanding(this.sOf(head), false); }
  /** a smoothed copy of the hero's root and eye (two exponential stages, 6/s each); reset at each Play */
  introAnchor(dt) {
    const ex = this.world.explorer;
    if (!this._anc) { this._anc = ex.root.position.clone(); this._anc1 = this._anc.clone(); this._ahd = ex.eye(new THREE.Vector3()); this._ahd1 = this._ahd.clone(); return; }
    const k = 1 - Math.exp(-6 * dt), eye = ex.eye(this._eyeTmp || (this._eyeTmp = new THREE.Vector3()));   // two stages: the steps fade out
    this._anc1.lerp(ex.root.position, k); this._anc.lerp(this._anc1, k); this._ahd1.lerp(eye, k); this._ahd.lerp(this._ahd1, k);
  }
  /** one continuous move (T = seconds since Play, CRANE_T0 .. HERO_T + 6): from his front the camera swings round him
   *  (a small orbit, done by about half way) while it cranes up and back over the path (the stairs and the temple ahead),
   *  and settles exactly into the follow pose behind him. Eased in and out; relative to the smoothed anchor */
  craneCam(T) {
    const A = this._anc, AH = this._ahd, f = this.route.frame(this.sOf(A), this._f || (this._f = {}));
    const u = clamp((T - CRANE_T0) / (HERO_T + 6 - CRANE_T0), 0, 1), s = smoother(u), bump = Math.sin(Math.PI * s);
    const a = lerp(0.2, Math.PI, smoother(u / 0.6)), rr = lerp(2.6, 2.9, s);
    const P = _cp.copy(A).addScaledVector(f.fwd, Math.cos(a) * rr - 6.0 * bump).addScaledVector(f.right, Math.sin(a) * rr); P.y = A.y + lerp(1.3, 2.05, s) + 5.0 * bump;
    const look = _cl.copy(A); look.y += 1.05;
    look.lerp(_b.copy(AH).addScaledVector(f.fwd, 3).add(_a.set(0, -0.2, 0)), s).addScaledVector(f.fwd, 7 * bump); look.y += 0.4 * bump;
    this.camPos.copy(P); _m.lookAt(P, look, UP); this.camQuat.setFromRotationMatrix(_m);
  }

  /** the hero's introduction, before the fly-over: out of a dip to dark the camera glides down from a wide view of the
   *  valley to his front; he grins and punches the air; then craneCam swings round him and lifts away behind him */
  heroCam(t, dt) {
    const ex = this.world.explorer, R = this.route;
    ex.ready = 0; ex.gaze = 0;
    ex.pose(R, 0, (n) => this.plant(n), dt, {});
    this.introAnchor(dt);
    if (ex.sprite) ex.sprite.setClip(t > 2.7 && t < 3.9 ? 'frontCheer' : 'idle');
    // the cheer: a small pop as the fist goes up (scale only)
    if (ex.sprite) { const k = clamp((t - 2.7) / 0.5, 0, 1); ex.sprite.mesh.scale.setScalar(t > 2.7 && t < 3.2 ? 1 + 0.05 * Math.sin(Math.PI * k) : 1); }
    if (t >= CRANE_T0) { this.craneCam(t); return; }
    if (t < 0.3 && !this.reduced) { this.camPos.copy(this.introFrom.pos); this.camQuat.copy(this.introFrom.quat); return; }   // the veil is closing
    const c = ex.root.position, f = R.frame(this.sOf(c), this._f || (this._f = {}));
    const dist = lerp(3.1, 2.6, smooth((t - 1.8) / (CRANE_T0 - 1.8)));
    const shot = _c.copy(c).addScaledVector(f.fwd, Math.cos(0.2) * dist).addScaledVector(f.right, Math.sin(0.2) * dist); shot.y = c.y + 1.3;
    const look = _d.copy(c); look.y += 1.05;
    const u = smoother((t - 0.3) / 2.3);
    if (u < 1) {
      const wide = _a.copy(c).addScaledVector(f.fwd, 10).addScaledVector(f.right, 4); wide.y = c.y + 6.5;
      const mid = _b.copy(wide).lerp(shot, 0.55); mid.y += 1.2;
      this.camPos.copy(bez(wide, mid, shot, u));
    } else this.camPos.copy(shot);
    _m.lookAt(this.camPos, look, UP); this.camQuat.setFromRotationMatrix(_m);
  }

  /** foot plant n for the intro walk + climb */
  plant(n) {
    if (n <= 10) { const s = -24.3 + Math.max(0, n) * 0.75; return [s, this.route.y(s)]; }
    if (n <= 25) { const i = (n - 11) * 2 + 1, s = -STAIR_LEN + 0.55 * (i + 0.5); return [s, Math.min(LANDING_Y, 0.18 * (i + 1))]; }
    const s = 0.45 + (n - 26) * 0.8; return [s, this.route.y(s)];
  }
  /** route distance of a world point (near the first straight: s from z) */
  sOf(p) { const s0 = this.route.at(0, 0, 0, _c); return s0.z - p.z; }

  // ------------------------------------------------------------------ update
  update(dt, dtReal) {
    if (this.paused) dt = 0;
    this.t += dt; this.st += dt;
    this.timers.update(dt);
    this.narr.update(dt);
    const W = this.world;
    // movement
    switch (this.state) {
      case 'title': this.titleCam(); break; // its slow drift is part of titleCam
      case 'intro': this.introCam(this.st, dt); break;
      case 'landing': {
        const m = this.move; m.t += dt;
        const u = clamp(m.t / Math.max(0.01, m.T), 0, 1), e = 1 - (1 - u) * (1 - u);
        const prev = this.s; this.s = m.from + m.D * e; this.speed = dt > 0 ? (this.s - prev) / dt : 0;
        this.fpCam(this.s, dt);
        if (u >= 1) this.toPractice();
        break;
      }
      case 'practice': case 'gate': case 'demo': case 'opening': case 'landing-wait': {
        if (this.state === 'gate' || this.state === 'demo') { const to = this.stopS(this.gateIdx); this.s = damp(this.s, to, 6, dt); }
        this.speed = 0; this.fpCam(this.s, dt);
        if (this.drone && (this.state === 'gate' || this.state === 'demo')) this.droneCam(dt);
        if (this.state === 'practice') { const p = this.practicePane(); if (p && !p.intact && this.st > 0.1) this.afterPractice(); }
        const quiet = !this.narr.busy;
        if (this.state === 'gate' && !this.solved && !this.trapping && !this.ui.enabled && quiet && this.st > 0.6 && !this.arriving() && !this.tour.holds()) { this.ui.setEnabled(true); if (this.keyboardUser) this.ui.focusFirst(); }
        if (this.state === 'gate' && this.solved) { if (quiet) { if (this.quietSince == null) this.quietSince = this.t; if (this.t - this.quietSince >= 0.5 && this.t - (this.solvedAt ?? 0) >= 1.4) this.openGate(); } else this.quietSince = null; }
        if (this.state === 'demo' && this.demoHit && quiet && this.st > 2.2) { this.demoHit = false; this.timers.after(0.5, () => { if (this.state === 'demo') this.beginGate(0); }); }
        if (this.state === 'opening') { const g = this.curGate(); if (g.clear && !this.leaving) { this.leaving = true; this.timers.after(0.1, () => { this.leaving = false; this.afterOpen(); }); } }
        break;
      }
      case 'run': {
        const m = this.move; if (!m) break;
        m.t += dt; this.runT = m.t;
        const prev = this.s;
        this.s = m.from + runPos(m.t, m.v, m.D);
        this.speed = dt > 0 ? (this.s - prev) / dt : this.speed;
        this.fpCam(this.s, dt);
        if (this.state === 'run') this.slideFx(dt);
        if (this.state === 'run') {
          const area = W.area(m.k + 1);
          if (area) for (const ob of area.obstacles) ob.setTime(this.runT);
          this.collide();
          if (area && area.gems) { const n = area.gems.collect(this.s); if (n) this.gotGems(n); }
          if (m.t >= m.T) { this.s = m.to; const cb = m.onArrive; this.move = null; this.speed = 0; if (cb) cb(); }
        }
        break;
      }
      case 'trap': this.speed = 0; this.trapCam(this.st, dt); break;
      case 'finale': this.finaleCam(this.st, dt); break;
      default: break;
    }
    // lens shift eases toward the gate framing when stopped there, else 0
    const atGate = this.state === 'gate' || this.state === 'demo';
    let want = 0;
    if (atGate) want = this.gateLens() * (this.drone ? 1 - this.drone.k : 1);
    else if (this.state === 'run' && this.move) want = this.gateLens() * smooth(1 - (this.move.T - this.move.t) / 1.4);
    else if (this.state === 'opening') { const g = this.curGate(); want = g && g.openT > 0 ? 0 : this.gateLens(); }
    this.lens = this.drone ? want : damp(this.lens, want, atGate ? 5 : 2.5, dt || dtReal);
    this.w3d.setLensShift(this.state === 'title' || this.state === 'intro' ? 0 : this.lens);
    this.cam.position.copy(this.camPos); this.cam.quaternion.copy(this.camQuat);
    this.cam.updateMatrixWorld(true);
    this.placePlayButton(); // the title's logo + Play button ride gate 1's door (a no-op once the title is gone)
    // throw timing: release ~0.12 s into the throw animation
    const arm = W.arm;
    if (this.pendingThrow) { this.pendingThrow.t += dt; if (this.pendingThrow.t >= 0.12) { const t = this.pendingThrow.target; this.pendingThrow = null; this.launch(t); } }
    if (arm.root.visible) { const busy = W.boom.busy || arm.state !== 'ready' || this.pendingThrow; arm.lowerTarget = (this.state === 'gate' || this.state === 'demo') && !busy ? 1 : this.state === 'run' && this.speed > 5 ? 0.15 : 0; arm.pose(dt); }
    W.boom.update(dt, arm.handWorld(_a));
    if (W.boom.busy && W.boom.phase === 'back' && this.returnSfx) { this.returnSfx = false; audio.sfx('return'); }
    // gates
    const ask = this.narr.busy && this.godSays(this.narr.cur.key, this.gateIdx); // his greeting, question, praise or wrong-answer line
    for (let k = 0; k < 8; k++) { const g = W.gate(k); if (g) { g.talking = ask && k === this.gateIdx; g.update(dt, this.t); } }
    // scenes: light + ambience per area
    const id = this.state === 'title' || this.state === 'intro' ? 0 : this.route.chamberAt(this.s + 2);
    if (id !== this.areaId) { this.areaId = id; this.w3d.setPreset(PRESET[id]); audio.setScene(PRESET[id]); }
    W.update(this.t, dt);
    audio.update(dt, { speed: this.speed, footsteps: (this.state === 'run' && !this.sliding) || this.state === 'landing' || this.state === 'finale' });
    if (this.ui.gate) this.ui.layout(this.cam, this.w3d.width, this.w3d.height);
    this.hand.update(dt); this.tour.update(dtReal);
  }


  afterPractice() {
    if (this.state !== 'practice') return;
    this.setState('landing-wait');
    this.narr.say('voPracticeDone'); this.heroSay('heroHit'); // then the explorer, pleased
    this.timers.after(0.9, () => {
      this.needDemo = true;
      this.beginRun(0, 2.6, () => { this.gateIdx = 0; this.beginGate(0); });
    });
  }

  /** water slide: splash in, rushing water for the ride, splash out; spray beside the explorer */
  slideFx(dt) {
    const R = this.route, amt = R.slideAmt(this.s);
    if (amt > 0.05 && !this.sliding) {
      this.sliding = true;
      audio.sfx('splash');
      audio.sfx('slide', { seconds: (R.slide.s1 + 2.4 - this.s) / Math.max(1, this.speed) });
    } else if (amt <= 0.05 && this.sliding) { this.sliding = false; audio.sfx('splash', { soft: true }); }
    if (!this.reduced && (amt > 0 || dt > 0)) {
      const f = R.frame(this.s, this._sf || (this._sf = {}));
      this.world.spray.update(dt, R.at(this.s, 0, 0.05, _c), f.fwd, f.right, amt, this.speed);
    }
  }

  /** gems ridden through: a rising chime for a quick chain, the tally ticks up */
  gotGems(n) {
    this.gemChain = this.t - (this.lastGemT ?? -9) < 0.9 ? (this.gemChain || 0) + n : n;
    this.lastGemT = this.t;
    audio.sfx('gem', { k: this.gemChain - 1 });
    this.gems = (this.gems || 0) + n;
    this.hud.addGems(n, this.reduced);
  }

  collide() {
    const W = this.world, eye = this.state === 'run' ? this.eyeN : this.cam.position;
    for (const a of W.areas) {
      if (!a) continue;
      for (const ob of a.obstacles) {
        const p = checkCollision(ob, eye);
        if (p) {
          this.breakPart(p, null, true);
          audio.sfx('collide');
          this.hud.flash('amber', this.reduced);
          if (this.streak > 0) this.hud.streakReset();
          this.streak = 0;
        }
      }
    }
  }

  /** the ending, t seconds after gate 8 opened (see beginFinale) */
  finaleCam(t, dt) {
    const F = this.fin, R = this.route, ex = this.world.explorer, arm = this.world.arm;
    if (!F) return;
    const V = F.V;
    if (!V) { this.fpCam(this.s, dt); if (!F.card && t >= F.cardAt) { F.card = true; this.hud.show(false); this.hud.showFinale(this.reduced, { badges: [...(this.badged || [])], gems: this.gems || 0 }); } return; }
    // reduced motion: hold the gate view for a beat, then cut to the collected gem
    if (F.cut && t < F.cutAt) { this.speed = 0; this.fpCam(this.s, dt); return; }
    const cut = F.cut, L = V.layout, [eye, head, ots, hold, look, hand, tmp] = F.t;
    // the explorer walks the vault's centre line to the plinth (smooth start and stop)
    const sE = F.s0 + runPos(cut ? F.walkT : Math.min(t, F.walkT), F.v, F.D);
    this.speed = cut || dt <= 0 ? 0 : (sE - (F.sE ?? sE)) / dt; F.sE = sE;
    const lift = (s) => (s > F.S + 1.7 ? L.floorY : 0), p0 = F.s0 - 0.06;
    ex.pose(R, (sE - F.s0) / F.step, (n) => { const s = p0 + Math.max(0, n) * F.step; return [s, R.y(s) + lift(s)]; }, dt, {});
    if (ex.sprite) ex.sprite.setClip(cut || t >= F.reach ? 'backReach' : t >= F.walkT ? 'idle' : 'walk');
    // camera: first person -> out of the eyes to behind the right shoulder -> settle on the hold, a slow push-in
    const f = R.frame(sE, this._f || (this._f = {})), up = lift(sE);
    R.at(sE, 0, EYE + up, eye); R.at(sE, 0, 1.62 + up, head);
    R.at(sE - 2.0, 0.85, 1.86 + up, ots);
    // the hero framing for the awakening, the flight and the landing: straight behind the explorer, the golden gem
    // raised into the middle of the golden sun portal; a slow push-in through the hold
    const push = cut ? 0 : smooth((t - F.land + 0.6) / (F.hold + 1.6)) * 0.42;
    V.local(0.06, 1.78, L.stopZ + 2.9 - push, hold);
    const u = cut ? 1 : smoother((t - F.sep0) / (F.sep1 - F.sep0));
    const k = cut ? 1 : smoother((t - F.walkT + 0.8) / 2.0);
    const P = F.P;
    if (u <= 0) P.copy(eye).y += Math.sin(t * this.speed * 1.9 * Math.PI) * 0.02 * clamp(this.speed / 2, 0, 1);
    else if (u < 1) P.copy(bez(eye, tmp.copy(head).addScaledVector(f.right, 0.32).addScaledVector(f.fwd, -0.45).add(_a.set(0, 0.06, 0)), ots, u));
    else P.copy(ots);
    P.lerp(hold, k);
    // look: ahead (a little up, toward the glow) -> the gem over the lotus -> the gem on its way to the hands
    V.handPoint(P, hand);
    const gp = cut ? 1 : clamp((t - F.lift) / F.fly, 0, 1);
    V.gemTo(gp, hand);
    V.gem.getWorldPosition(tmp);
    look.copy(eye).addScaledVector(f.fwd, 6).add(_a.set(0, 0.8 * smooth(t / 1.8), 0));   // up a little: the hall lighting up
    const lookOts = _b.copy(head).addScaledVector(f.fwd, 3).lerp(tmp, smooth((t - F.sep0) / 3.5));
    look.lerp(lookOts, u);
    const lookHold = V.local(0.06, 2.05, L.stopZ - 2.4, _c).lerp(tmp, 0.25);   // aimed so the gem and hands sit above the end card
    look.lerp(lookHold, k);
    if (!F.lookSet || cut) { F.look.copy(look); F.lookSet = true; } else F.look.lerp(look, 1 - Math.exp(-7 * dt));
    this.camPos.copy(P);
    _m.lookAt(P, F.look, UP); this.camQuat.setFromRotationMatrix(_m);
    // the explorer appears once the camera has left the eyes; the HUD steps aside for the cinematic
    if (!F.shown && (cut || P.distanceTo(head) > 0.55)) { F.shown = true; ex.setVisible(true); arm.setVisible(false); this.hud.show(false); }
    // inside: the vault's warm light, its room echo; scene light and area follow the camera
    this.s = Math.max(F.s0, sE - 2.0 * u);
    if (!F.entered && (cut || sE > F.S + 0.6)) { F.entered = true; V.enter(this.world.scene); if (cut) { this.s = F.S + 6; this.lens = 0; this.w3d.setPreset('exit', true); } }   // a clean cut: no lens ease either
    if (!F.room && this.areaId === 9) { F.room = true; audio.setScene('c6', 2.5); }
    // the sealed vault hides the last chamber completely once the camera is inside: stop drawing it
    if (!F.hid8 && V.group.worldToLocal(_a.copy(P)).z < L.zf - 0.8) { F.hid8 = true; const a8 = this.world.area(8); if (a8) a8.group.visible = false; }
    // the gem's light runs over the hands and scarf as it lands; a flare at the touch
    const band = cut ? 2 : lerp(-0.3, 1.5, clamp((t - F.land + 0.3) / 1.4, 0, 1));
    const glow = cut ? 0.55 : 0.55 * smooth((t - F.land + 0.6) / 0.7);
    const boost = cut ? 0.06 : Math.exp(-Math.pow((t - F.land) / 0.32, 2)) + 0.06 * smooth((t - F.land) / 0.6);
    V.light(band, glow, boost);
    // the vault's beats: the room wakes, the eight crystals light with a rising chime each, the gem awakens
    V.stage(t, cut);
    const pl = F.plan, cue = (id, at, fn) => { if (!cut && pl && t >= at && !F.cues.has(id)) { F.cues.add(id); fn(); } };
    if (pl) {
      cue('wave', pl.wave, () => audio.sfx('whoosh'));
      for (let i = 0; i < 8; i++) cue('c' + i, pl.c0 + i * pl.dc, () => audio.sfx('gem', { k: i }));
      cue('awake', pl.awake, () => audio.sfx('badge'));
    }
    if (!cut && !F.lifted && t >= F.lift) { F.lifted = true; audio.sfx('gem', { k: 8 }); }
    if (!cut && !F.landed && t >= F.land) { F.landed = true; audio.sfx('gem', { k: 9 }); audio.sfx('seal', { index: 7 }); }
    // the explorer: as the gem awakens, then with it in his hands (reduced motion: at the cut); not on a jump past them
    if (!F.saw && pl && !cut && t >= pl.awake) { F.saw = true; if (t < F.land) this.heroSay('heroVault', () => this.state === 'finale'); }
    if (!F.won && t >= (cut ? F.cutAt : F.land)) { F.won = true; if (t < F.cardAt - 0.5) this.heroSay('heroGem', () => this.state === 'finale'); }
    // hold on the collected gem, then the card (title, the badges and gems earned, Play again)
    if (!F.card && t >= F.cardAt) {
      F.card = true;
      audio.sfx('finale');
      this.sayNext('finaleTitle', { replayable: false, caption: false }); // the card shows the title: no caption on top of it (after the explorer)
      this.hud.say(window.T('finaleTitle'));
      this.hud.show(false);
      this.hud.showFinale(this.reduced, { badges: [...(this.badged || [])], gems: this.gems || 0 });
    }
  }

  /** seat the title logo and Play button on gate 1's door (js/ui/title.js) */
  placePlayButton() { this.title.layout(this.cam, this.w3d.width, this.w3d.height); }
}

// ------------------------------------------------------------------ curves
function catmull(K, t) {
  let i = 0; while (i < K.length - 2 && t > K[i + 1][0]) i++;
  const p0 = K[Math.max(0, i - 1)][1], p1 = K[i][1], p2 = K[i + 1][1], p3 = K[Math.min(K.length - 1, i + 2)][1];
  const u = clamp((t - K[i][0]) / (K[i + 1][0] - K[i][0]), 0, 1), u2 = u * u, u3 = u2 * u;
  const out = new THREE.Vector3();
  for (const ax of ['x', 'y', 'z']) out[ax] = 0.5 * ((2 * p1[ax]) + (-p0[ax] + p2[ax]) * u + (2 * p0[ax] - 5 * p1[ax] + 4 * p2[ax] - p3[ax]) * u2 + (-p0[ax] + 3 * p1[ax] - 3 * p2[ax] + p3[ax]) * u3);
  return out;
}
function bez(a, b, c, u) { const v = 1 - u; return new THREE.Vector3().addScaledVector(a, v * v).addScaledVector(b, 2 * v * u).addScaledVector(c, u * u); }
void easeInOut; void easeOut; void GATE1_S; void tween;
