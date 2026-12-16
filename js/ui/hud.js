// =====================================================================
// HUD + MENUS - seals (progress), streak, pause / sound / replay, the pause sheet and the finale.
// During runs the HUD shows only progress, pause, sound and brief instructions (captions).
// =====================================================================
import { EMBLEMS } from '../content/emblems.js';
import { settings } from '../core/settings.js';
import { tween, kill } from './motion.js';

const $ = (id) => document.getElementById(id);
const NS = 'http://www.w3.org/2000/svg';

export class Hud {
  constructor(handlers) {
    this.h = handlers;
    this.el = $('hud'); this.sealsEl = $('seals'); this.streakEl = $('streak');
    this.btnReplay = $('btn-replay'); this.btnSound = $('btn-sound'); this.btnPause = $('btn-pause');
    this.skip = $('btn-skip'); this.flashEl = $('flash'); this.pauseEl = $('pause'); this.finaleEl = $('finale');
    this.announcer = $('announcer');
    this.badgeN = $('badge-n'); this.gemN = $('gem-n'); this.badgeTally = $('tally-badge'); this.gemTally = $('tally-gem');
    this.pop = $('badge-pop'); this.badges = 0; this.gems = 0;
    this.seals = EMBLEMS.map((d, i) => {
      const li = document.createElement('li');
      const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
      const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); svg.appendChild(p); li.appendChild(svg);
      const sr = document.createElement('span'); sr.className = 'sr-only'; sr.textContent = window.T('sealName.' + i); li.appendChild(sr);
      this.sealsEl.appendChild(li); return li;
    });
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
  setSkip(on) { this.skip.hidden = !on; if (on) tween(this.skip, { opacity: 1 }, { from: { opacity: 0 }, duration: 0.3, ui: true }); }

  setProgress(earned, current) {
    this.seals.forEach((li, i) => { li.classList.toggle('is-earned', i < earned); li.classList.toggle('is-current', i === current && i >= earned); });
    this.sealsEl.setAttribute('aria-label', window.T('progressLabel', { n: earned }));
  }
  earn(i, reduced) {
    const li = this.seals[i]; li.classList.add('is-earned'); li.classList.remove('is-current');
    if (!reduced) tween(li, { scale: 1 }, { from: { scale: 1.45 }, duration: 0.5, ease: 'back.out(2)' });
    this.say(window.T('sealEarned', { name: window.T('sealName.' + i) }));
  }

  // ---------------------------------------------------------- tally: badges (gates) and gems (runs)
  setBadges(n) { this.badges = n; this.badgeN.textContent = String(n); this.badgeTally.setAttribute('aria-label', window.T('badgesLabel', { n })); }
  setGems(n) { this.gems = n; this.gemN.textContent = String(n); this.gemTally.setAttribute('aria-label', window.T('gemsLabel', { n })); }
  addGems(k, reduced) {
    this.setGems(this.gems + k);
    if (!reduced) { kill(this.gemTally); tween(this.gemTally, { scale: 1 }, { from: { scale: 1.18 }, duration: 0.3, ease: 'back.out(3)' }); }
  }
  /** gate k opened: its badge pops in the centre, holds, then flies into the badge tally. onLand fires on arrival. */
  awardBadge(k, reduced, onLand) {
    const pop = this.pop, n = this.badges + 1;
    $('badge-pop-emblem').setAttribute('d', EMBLEMS[k]);
    $('badge-pop-title').textContent = window.T('badgeEarned');
    $('badge-pop-name').textContent = window.T('sealName.' + k);
    const land = () => { this.setBadges(n); if (!reduced) tween(this.badgeTally, { scale: 1 }, { from: { scale: 1.3 }, duration: 0.4, ease: 'back.out(3)' }); if (onLand) onLand(); };
    if (reduced) { land(); return; }
    kill(pop); pop.hidden = false; pop.style.opacity = '1';
    const medal = pop.firstElementChild, words = [...pop.children].slice(1);
    tween(medal, { scale: 1, rotation: 0, opacity: 1 }, { from: { scale: 0.2, rotation: -40, opacity: 0 }, duration: 0.55, ease: 'back.out(1.8)' });
    words.forEach((w, i) => tween(w, { y: 0, opacity: 1 }, { from: { y: 12, opacity: 0 }, duration: 0.35, delay: 0.25 + i * 0.1, ease: 'power3.out' }));
    // hold (on the game clock, so pause holds it too), then fly to the tally: transform and opacity only
    tween({ v: 0 }, { v: 1 }, { duration: 1.5, onComplete: () => {
      const m = medal.getBoundingClientRect(), b = this.badgeTally.querySelector('.tally__icon').getBoundingClientRect();
      const mx = m.left + m.width / 2, my = m.top + m.height / 2;
      pop.style.transformOrigin = `${mx.toFixed(1)}px ${my.toFixed(1)}px`;
      words.forEach((w) => tween(w, { opacity: 0 }, { duration: 0.2, ease: 'power2.in' }));
      tween(pop, { x: b.left + b.width / 2 - mx, y: b.top + b.height / 2 - my, scale: Math.max(0.1, b.width / m.width) }, { from: { x: 0, y: 0, scale: 1 }, duration: 0.6, ease: 'power3.in', onComplete: () => {
        pop.hidden = true; pop.style.transform = ''; [pop, medal, ...words].forEach((e) => { e.style.opacity = ''; }); land();
      } });
    } });
  }

  setStreak(n) {
    this.streak = n;
    this.streakEl.textContent = n >= 2 ? window.T('streak', { n }) : '';
    if (n >= 2) tween(this.streakEl, { scale: 1, opacity: 1 }, { from: { scale: 1.25, opacity: 0.6 }, duration: 0.25 });
  }
  streakReset() {
    this.streak = 0;
    this.streakEl.textContent = window.T('streakReset');
    tween(this.streakEl, { opacity: 0 }, { from: { opacity: 1 }, delay: 0.9, duration: 0.4, onComplete: () => { if (!this.streak) this.streakEl.textContent = ''; this.streakEl.style.opacity = ''; } });
  }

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

  /** the completion card over the collected gem: title, the eight badges (earned ones lit), the gems, Play again.
   *  recap: { badges: [gate indices earned], gems: n }. Enters on the game clock (transform / opacity only). */
  showFinale(reduced, recap = {}) {
    const el = this.finaleEl, earned = new Set(recap.badges || []), gems = recap.gems || 0;
    const row = $('finale-badges'); row.textContent = '';
    const medals = EMBLEMS.map((d, i) => {
      const m = document.createElement('span'); m.className = 'finale__badge' + (earned.has(i) ? ' is-earned' : '');
      const img = document.createElement('img'); img.src = 'assets/images/ui/badge.webp'; img.alt = ''; img.width = img.height = 64; img.decoding = 'async';
      const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
      const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); svg.appendChild(p);
      m.append(img, svg); row.appendChild(m); return m;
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
