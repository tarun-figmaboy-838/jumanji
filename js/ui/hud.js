// =====================================================================
// HUD + MENUS - the coin and gem tallies, pause / sound / replay, the pause sheet and the finale.
// During runs the HUD shows only progress, pause, sound and brief instructions (captions).
// =====================================================================
import { EMBLEMS, EMBLEM_GEMS } from '../content/emblems.js';
import { settings } from '../core/settings.js';
import { tween, kill, clear } from './motion.js';
import { makeCoin, makeSpark } from './coin.js';

const $ = (id) => document.getElementById(id);

export class Hud {
  constructor(handlers) {
    this.h = handlers;
    this.el = $('hud');
    this.btnReplay = $('btn-replay'); this.btnSound = $('btn-sound'); this.btnPause = $('btn-pause');
    this.skip = $('btn-skip'); this.flashEl = $('flash'); this.pauseEl = $('pause'); this.finaleEl = $('finale');
    this.announcer = $('announcer');
    this.badgeN = $('badge-n'); this.gemN = $('gem-n'); this.badgeTally = $('tally-badge'); this.gemTally = $('tally-gem');
    this.pop = $('badge-pop'); this.badges = 0; this.gems = 0; this.coinQueue = [];
    this.btnSound.addEventListener('click', () => this.h.toggleSound());
    this.btnPause.addEventListener('click', () => this.h.pause());
    this.btnReplay.addEventListener('click', () => this.h.replay());
    this.skip.addEventListener('click', () => this.h.skip());
    $('btn-resume').addEventListener('click', () => this.h.resume());
    $('btn-restart').addEventListener('click', () => this.h.restart());
    $('btn-again').addEventListener('click', () => this.h.again());
    this.toggles = { captions: $('tg-captions'), reducedMotion: $('tg-motion'), deviceVoice: $('tg-voice') };
    for (const k in this.toggles) this.toggles[k].addEventListener('click', () => { settings.set(k, !this.toggleValue(k)); this.syncToggles(); });
    if (!('speechSynthesis' in window)) this.toggles.deviceVoice.hidden = true;
    this.syncToggles(); this.syncSound();
    this.streak = 0;
  }

  toggleValue(k) { return k === 'reducedMotion' ? settings.reducedMotion : settings[k]; }
  syncToggles() { for (const k in this.toggles) this.toggles[k].setAttribute('aria-checked', String(!!this.toggleValue(k))); }
  syncSound() {
    const on = !settings.muted;
    this.btnSound.setAttribute('aria-pressed', String(on));
    const key = on ? 'soundOn' : 'soundOff';
    this.btnSound.setAttribute('aria-label', window.T(key)); this.btnSound.title = window.T(key);
  }

  show(on) { this.el.hidden = !on; }
  setReplay(on) { this.btnReplay.hidden = !on; }
  /** key: the label's locale key ('btnSkipIntro' for the intro, 'btnSkip' for a gate arrival) */
  setSkip(on, key = 'btnSkipIntro') {
    this.skip.hidden = !on;
    if (on) { const sp = this.skip.querySelector('[data-i18n]'); if (sp && sp.dataset.i18n !== key) { sp.dataset.i18n = key; sp.textContent = window.T(key); } tween(this.skip, { opacity: 1 }, { from: { opacity: 0 }, duration: 0.3, ui: true }); }
  }

  /** gate i opened: announced to screen readers (the coin pop is the visual) */
  earn(i) { this.say(window.T('sealEarned', { name: window.T('sealName.' + i) })); }

  // ---------------------------------------------------------- tally: symbol coins (gates; ids and names say badge) and gems (runs)
  setBadges(n) { this.badges = n; this.badgeN.textContent = String(n); this.badgeTally.setAttribute('aria-label', window.T('badgesLabel', { n })); }
  setGems(n) { this.gems = n; this.gemN.textContent = String(n); this.gemTally.setAttribute('aria-label', window.T('gemsLabel', { n })); }
  addGems(k, reduced) {
    this.setGems(this.gems + k);
    if (!reduced) { kill(this.gemTally); tween(this.gemTally, { scale: 1 }, { from: { scale: 1.18 }, duration: 0.3, ease: 'back.out(3)' }); }
  }
  /** gate k opened: its symbol coin spins in at the centre (a fake 3D spin: scale on X), gleams, holds, then flies
   *  into the coin tally leaving a short trail of sparkles; the tally bumps and onLand fires on arrival.
   *  An award that comes while one is showing waits its turn. Reduced motion: the pop only fades in and out. */
  awardBadge(k, reduced, onLand) {
    if (this.pop.hidden) this.coinQueue = []; // nothing showing (or a dev jump hid it): start clean
    else { this.coinQueue.push([k, reduced, onLand]); return; }
    this.playCoin(k, reduced, onLand);
  }
  playCoin(k, reduced, onLand) {
    const pop = this.pop, stage = $('badge-pop-stage'), holder = $('badge-pop-coin');
    const rays = stage.querySelector('.badge-pop__rays'), glow = stage.querySelector('.badge-pop__glow');
    const words = [$('badge-pop-title'), $('badge-pop-name')], n = this.badges + 1;
    this.clearCoinPop();
    const coin = makeCoin(k, { shade: true, gleam: true }); holder.appendChild(coin);
    const shade = coin.querySelector('.coin__shade'), band = coin.querySelector('.coin__gleam i');
    pop.style.setProperty('--gem', EMBLEM_GEMS[k]);
    words[0].textContent = window.T('badgeEarned');
    words[1].textContent = window.T('sealName.' + k);
    const land = () => {
      this.setBadges(n);
      if (!reduced) { kill(this.badgeTally); tween(this.badgeTally, { scale: 1 }, { from: { scale: 1.3 }, duration: 0.4, ease: 'back.out(3)' }); this.tallySparkle(); }
      if (onLand) onLand();
      const next = this.coinQueue.shift(); if (next) this.playCoin(...next);
    };
    const done = () => { pop.hidden = true; this.clearCoinPop(); land(); };
    pop.hidden = false;
    if (reduced) { // fade only: the coin face-on, nothing moves
      glow.style.opacity = '1'; rays.style.opacity = '0.7';
      tween(pop, { opacity: 1 }, { from: { opacity: 0 }, duration: 0.3, ease: 'power1.out' });
      tween(pop, { opacity: 0 }, { delay: 1.8, duration: 0.35, ease: 'power1.in', onComplete: done });
      return;
    }
    // in: the coin pops up spinning; the gem-coloured glow and the rays open behind it; the words rise
    tween(holder, { scale: 1, y: 0, opacity: 1 }, { from: { scale: 0.3, y: 34, opacity: 0 }, duration: 0.5, ease: 'back.out(1.7)' });
    tween(glow, { scale: 1, opacity: 1 }, { from: { scale: 0.5, opacity: 0 }, duration: 0.6, delay: 0.1, ease: 'power2.out' });
    tween(rays, { opacity: 1 }, { from: { opacity: 0 }, duration: 0.5, delay: 0.3, ease: 'power1.out' });
    tween(rays, { rotation: 45 }, { from: { rotation: 0 }, duration: 2.4, ease: 'none' });
    words.forEach((w, i) => tween(w, { y: 0, opacity: 1 }, { from: { y: 12, opacity: 0 }, duration: 0.35, delay: 0.5 + i * 0.1, ease: 'power3.out' }));
    // the spin: two and a half turns slowing to face-on; the back is plain gold and the face darkens edge-on
    const spin = this.coinSpin = { a: Math.PI * 5 };
    const turn = () => {
      const c = Math.cos(spin.a), w = Math.abs(c);
      coin.style.transform = `scaleX(${Math.max(0.06, w).toFixed(3)})`;
      coin.classList.toggle('is-back', c < 0);
      shade.style.opacity = (1 - w).toFixed(3);
    };
    turn();
    tween(spin, { a: 0 }, { duration: 1.1, ease: 'power3.out', onUpdate: turn, onComplete: turn });
    // as it settles: the gleam sweeps the face and sparkles pop round the rim
    tween(band, { xPercent: 190, opacity: 1 }, { from: { xPercent: -110, opacity: 1 }, delay: 0.85, duration: 0.6, ease: 'power2.inOut' });
    const R = stage.offsetWidth / 2;
    for (let i = 0; i < 6; i++) {
      const a = -1.2 + i * (Math.PI / 3), r = R * (i % 2 ? 1.12 : 0.98), x = Math.cos(a) * r, y = Math.sin(a) * r;
      const s = makeSpark(stage, Math.round(R * (i % 2 ? 0.2 : 0.28)));
      tween(s, { x, y, scale: 1, opacity: 1, rotation: 45 }, { from: { x, y, scale: 0, opacity: 0, rotation: 0 }, delay: 0.82 + i * 0.05, duration: 0.18, ease: 'back.out(3)' });
      tween(s, { scale: 0, opacity: 0 }, { delay: 1.05 + i * 0.05, duration: 0.35, ease: 'power2.in' });
    }
    // hold (on the game clock, so pause holds it too), then fly to the tally: transform and opacity only
    tween({ v: 0 }, { v: 1 }, { duration: 1.6, onComplete: () => {
      const m = stage.getBoundingClientRect(), b = this.badgeTally.querySelector('.tally__icon').getBoundingClientRect();
      const mx = m.left + m.width / 2, my = m.top + m.height / 2, bx = b.left + b.width / 2, by = b.top + b.height / 2;
      const s1 = Math.max(0.1, b.width / m.width), D = 0.6;
      pop.style.transformOrigin = `${mx.toFixed(1)}px ${my.toFixed(1)}px`;
      words.forEach((w) => tween(w, { opacity: 0 }, { duration: 0.2, ease: 'power2.in' }));
      tween(rays, { opacity: 0 }, { duration: 0.25, ease: 'power2.in' });
      tween(glow, { opacity: 0 }, { duration: 0.3, ease: 'power2.in' });
      tween(pop, { x: bx - mx, y: by - my, scale: s1 }, { from: { x: 0, y: 0, scale: 1 }, duration: D, ease: 'power3.in', onComplete: done });
      // the trail: sparkles evenly along the path, each lit as the coin passes (power3.in covers fraction f at D * cbrt(f))
      for (let i = 1; i <= 7; i++) {
        const f = i / 8, t = D * Math.cbrt(f), size = Math.round(Math.min(28, Math.max(12, m.width * (1 + (s1 - 1) * f) * 0.22)));
        const x = mx + (bx - mx) * f + Math.sin(i * 2.3) * size * 0.5, y = my + (by - my) * f + Math.cos(i * 1.7) * size * 0.5;
        const s = makeSpark(document.body, size);
        tween(s, { x, y, scale: 1, opacity: 1, rotation: 45 }, { from: { x, y, scale: 0.2, opacity: 0, rotation: 0 }, delay: t, duration: 0.14, ease: 'back.out(3)' });
        tween(s, { scale: 0, opacity: 0 }, { delay: t + 0.16, duration: 0.38, ease: 'power2.in', onComplete: () => s.remove() });
      }
    } });
  }
  /** a little burst of sparkles round the coin tally as a coin lands */
  tallySparkle() {
    const b = this.badgeTally.querySelector('.tally__icon').getBoundingClientRect();
    const cx = b.left + b.width / 2, cy = b.top + b.height / 2, r = b.width * 0.85;
    for (let i = 0; i < 4; i++) {
      const a = -0.6 + i * (Math.PI / 2), x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
      const s = makeSpark(document.body, 12);
      tween(s, { x, y, scale: 1, opacity: 1, rotation: 45 }, { from: { x: cx, y: cy, scale: 0.2, opacity: 0, rotation: 0 }, delay: i * 0.03, duration: 0.2, ease: 'power2.out' });
      tween(s, { scale: 0, opacity: 0 }, { delay: 0.24 + i * 0.03, duration: 0.3, ease: 'power2.in', onComplete: () => s.remove() });
    }
  }
  /** the award pop back to its resting state: no coin, no sparkles, no inline transform / opacity */
  clearCoinPop() {
    const pop = this.pop, stage = $('badge-pop-stage');
    if (this.coinSpin) { kill(this.coinSpin); this.coinSpin = null; }
    stage.querySelectorAll('.coin-spark').forEach((s) => { kill(s); s.remove(); });
    clear([pop, ...stage.children, ...pop.children]);
    $('badge-pop-coin').textContent = '';
    pop.style.transformOrigin = '';
  }

  /** run streaks are counted (game.streak) but not shown: no text during play */
  setStreak(n) { this.streak = n; }
  streakReset() { this.streak = 0; }


  /** brief full-screen tint: 'amber' (collision) or 'ivory' (seal) */
  flash(kind = 'amber', reduced = false) {
    const f = this.flashEl; kill(f);
    f.dataset.kind = kind;
    tween(f, { opacity: 0 }, { from: { opacity: reduced ? 0.25 : 0.5 }, duration: 0.45, ease: 'power2.out' });
  }

  say(text) { this.announcer.textContent = ''; requestAnimationFrame(() => { this.announcer.textContent = text; }); }

  openPause() {
    this.syncToggles();
    this.pauseEl.hidden = false;
    tween(this.pauseEl, { opacity: 1 }, { from: { opacity: 0 }, duration: 0.2, ui: true });
    const card = this.pauseEl.querySelector('.sheet__card');
    tween(card, { y: 0, opacity: 1 }, { from: { y: 14, opacity: 0 }, duration: 0.28, ui: true });
    $('btn-resume').focus({ preventScroll: true });
  }
  closePause() { this.pauseEl.hidden = true; this.btnPause.focus({ preventScroll: true }); }
  get paused() { return !this.pauseEl.hidden; }

  /** the completion card over the collected gem: title, the eight symbol coins (earned ones lit), the gems, Play again.
   *  recap: { badges: [gate indices earned], gems: n }. Enters on the game clock (transform / opacity only). */
  showFinale(reduced, recap = {}) {
    const el = this.finaleEl, earned = new Set(recap.badges || []), gems = recap.gems || 0;
    const row = $('finale-badges'); row.textContent = '';
    // the eight symbol coins: earned ones lit gold (and gleam once they are in), the rest dim bronze
    const medals = EMBLEMS.map((_, i) => {
      const won = earned.has(i), m = makeCoin(i, { cls: 'finale__badge' + (won ? ' is-earned' : ''), gleam: won });
      row.appendChild(m); return m;
    });
    row.setAttribute('aria-label', window.T('badgesLabel', { n: earned.size }));
    $('finale-gem-n').textContent = String(gems);
    $('finale-gems').setAttribute('aria-label', window.T('gemsLabel', { n: gems }));
    el.hidden = false;
    const plate = el.querySelector('.finale__plate'), title = $('finale-title'), gemChip = $('finale-gems'), btn = $('btn-again');
    const d = (x) => (reduced ? 0 : x), dur = (x) => (reduced ? 0.01 : x);
    [el, plate, title, gemChip, btn, ...medals].forEach((e) => kill(e));
    tween(el, { opacity: 1 }, { from: { opacity: 0 }, duration: dur(0.5), ease: 'power2.out' });
    tween(plate, { y: 0, opacity: 1 }, { from: { y: reduced ? 0 : 26, opacity: 0 }, duration: dur(0.6), delay: d(0.1), ease: 'power3.out' });
    tween(title, { y: 0, opacity: 1 }, { from: { y: reduced ? 0 : 12, opacity: 0 }, duration: dur(0.5), delay: d(0.25), ease: 'power3.out' });
    medals.forEach((m, i) => tween(m, { scale: 1, opacity: 1 }, { from: { scale: reduced ? 1 : 0.4, opacity: 0 }, duration: dur(0.4), delay: d(0.45 + i * 0.07), ease: 'back.out(2.2)' }));
    if (!reduced) medals.forEach((m, i) => { const band = m.querySelector('.coin__gleam i'); if (band) tween(band, { xPercent: 190, opacity: 1 }, { from: { xPercent: -110, opacity: 1 }, delay: 1.0 + i * 0.08, duration: 0.55, ease: 'power2.inOut' }); });
    tween(gemChip, { scale: 1, opacity: 1 }, { from: { scale: reduced ? 1 : 0.6, opacity: 0 }, duration: dur(0.4), delay: d(1.05), ease: 'back.out(2)' });
    tween(btn, { y: 0, opacity: 1 }, { from: { y: reduced ? 0 : 10, opacity: 0 }, duration: dur(0.45), delay: d(1.25), ease: 'power3.out' });
    setTimeout(() => { if (!el.hidden) btn.focus({ preventScroll: true }); }, reduced ? 50 : 1300);
  }
  hideFinale() {
    const el = this.finaleEl;
    [el, ...el.querySelectorAll('.finale__plate, .finale__title, .finale__badge, .finale__gems, #btn-again')].forEach((e) => { kill(e); e.style.transform = ''; e.style.opacity = ''; });
    el.hidden = true;
  }
}
