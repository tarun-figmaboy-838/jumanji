// =====================================================================
// MUSIC - a restrained bamboo percussion bed (tingklik-like mallets, kendang-like drum, soft gongs),
// sequenced in 16th-note steps with a short lookahead. No timers: the owner calls update(now) every frame
// (or schedule(until) once, for offline rendering).
//
// Modes set the intensity:  off | title | run | gate | finale
// setTint(semitones) shifts the palette per chamber at the next bar.
// =====================================================================
import { Reaper, bamboo, drum, gong, metal, pelog, BASE_HZ } from './sfx.js';

const TEMPO = 88;                    // beats per minute
const STEP = 60 / TEMPO / 4;         // one 16th note, seconds
const LOOKAHEAD = 0.25;

/** Level of the bed per mode (before the owner's music bus). */
const MODE_LEVEL = { off: 0, title: 0.9, run: 1, gate: 0.8, finale: 1 };

// Four-bar phrases of root degrees; the melody walks around each root.
const PHRASES = [
  [0, 2, 1, 3],
  [4, 3, 2, 0],
  [2, 4, 5, 3],
  [1, 0, 2, -1],
];
// Interlocking figures (offsets from the bar's root) for the two bamboo parts.
const POLOS = [0, 1, 2, 1, 0, 2, 1, 0];
const SANGSIH = [2, 3, 4, 3, 2, 4, 3, 2];

/** Small deterministic generator so phrases vary but stay musical. */
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export class Music {
  /**
   * @param {BaseAudioContext} ctx
   * @param {AudioNode} out
   * @param {import('./sfx.js').Noise} noise
   */
  constructor(ctx, out, noise) {
    this.ctx = ctx;
    this.noise = noise;
    this.level = ctx.createGain();
    this.level.gain.value = 0;
    this.level.connect(out);
    this.reaper = new Reaper(160);
    this.mode = 'off';
    this.pending = 'off';
    this.running = false;
    this.stopAt = 0;
    this.nextTime = 0;
    this.step = 0;              // 0..15 within the bar
    this.bar = 0;
    this.tint = 0;
    this.pendingTint = 0;
    this.rand = rng(7);
  }

  /** @param {string} mode @param {number} now */
  setMode(mode, now) {
    if (!(mode in MODE_LEVEL)) mode = 'off';
    const g = this.level.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(MODE_LEVEL[mode], now + (mode === 'off' ? 1.5 : 1.2));
    this.pending = mode;
    if (mode === 'off') {
      this.stopAt = now + 1.6;
    } else {
      this.stopAt = 0;
      if (!this.running) {
        this.running = true;
        this.mode = mode;
        this.step = 0;
        this.bar = 0;
        this.nextTime = now + 0.08;
      }
    }
  }

  /** Palette shift in semitones, applied at the next bar. @param {number} semis */
  setTint(semis) { this.pendingTint = semis; }

  /** Schedules every step that starts before `until`. @param {number} until */
  schedule(until) {
    if (!this.running) return;
    const now = this.ctx.currentTime;
    if (this.nextTime < now) this.nextTime = now + 0.02; // fell behind (tab hidden, long frame): skip ahead, never burst
    while (this.nextTime < until) {
      if (this.stopAt && this.nextTime >= this.stopAt) { this.running = false; this.mode = 'off'; return; }
      if (this.step === 0) {
        if (this.pending !== 'off') this.mode = this.pending;
        this.tint = this.pendingTint;
      }
      this.playStep(this.nextTime);
      this.nextTime += STEP;
      this.step = (this.step + 1) % 16;
      if (this.step === 0) this.bar++;
    }
  }

  /** @param {number} now */
  update(now) {
    this.schedule(now + LOOKAHEAD);
    this.reaper.update(now);
  }

  /** @param {number} t */
  playStep(t) {
    const mode = this.mode;
    if (mode === 'off') return;
    const st = this.step, bar = this.bar;
    const base = BASE_HZ * Math.pow(2, this.tint / 12);
    const phrase = PHRASES[Math.floor(bar / 4) % PHRASES.length];
    const root = phrase[bar % 4];
    const r = this.rand;
    /** @type {import('./sfx.js').Synth|null} */
    let voice = null;
    const S = () => (voice || (voice = this.reaper.open(this.ctx, this.noise, this.level, t)));
    const o = () => S().out;

    if (mode === 'title') {
      if (st === 0 || st === 6 || st === 12) bamboo(S(), pelog(root + (st === 6 ? 2 : st === 12 ? 1 : 0), base / 2), t, 0.07, o(), 0.4);
      if (st === 0 && bar % 4 === 0) gong(S(), base / 4, t, 0.06, o(), 5);
      if (st === 8 && bar % 2 === 1) drum(S(), t, 0.06, o(), 'dug', 76);
      if (st === 10 && r() < 0.35) bamboo(S(), pelog(root + 4, base), t, 0.035, o(), 0.3);
    } else if (mode === 'run') {
      if (st === 0 || st === 7 || st === 10) drum(S(), t, st === 0 ? 0.1 : 0.075, o(), 'dug', 80);
      if (st === 4 || st === 12) drum(S(), t, 0.06, o(), 'tak');
      if (st === 14 && r() < 0.5) drum(S(), t, 0.025, o(), 'tak');
      const pol = [0, 2, 6, 8, 10, 14].indexOf(st);
      if (pol >= 0) bamboo(S(), pelog(root + POLOS[pol % POLOS.length], base), t, 0.045, o(), 0.2);
      const san = [3, 5, 11, 13].indexOf(st);
      if (san >= 0) bamboo(S(), pelog(root + SANGSIH[san], base), t, 0.035, o(), 0.18);
      if (st === 0 || st === 8) bamboo(S(), pelog(root, base / 2), t, 0.06, o(), 0.35);
      if (st === 0 && bar % 4 === 0) gong(S(), base / 4, t, 0.055, o(), 4);
      if (st === 0 && bar % 4 === 2) gong(S(), base / 2, t, 0.03, o(), 2.5);
    } else if (mode === 'gate') {
      if (st === 0) metal(S(), pelog(root, base / 2), t, 2.4, 0.045, o(), { bright: 0.7, strike: 0.1 });
      if (st === 8 && bar % 2 === 1) metal(S(), pelog(root + 2, base / 2), t, 2.0, 0.03, o(), { bright: 0.7, strike: 0.1 });
      if (st === 12 && r() < 0.4) bamboo(S(), pelog(root + 4, base), t, 0.025, o(), 0.3);
      if (st === 0 && bar % 4 === 0) gong(S(), base / 4, t, 0.04, o(), 5);
    } else if (mode === 'finale') {
      if (st % 4 === 0) metal(S(), pelog(root + [0, 2, 4, 2][st / 4], base), t, 1.3, 0.04, o(), { bright: 0.95 });
      const pol = [0, 2, 6, 8, 10, 14].indexOf(st);
      if (pol >= 0) bamboo(S(), pelog(root + POLOS[pol], base * 2), t, 0.03, o(), 0.18);
      if (st === 0 || st === 10) drum(S(), t, 0.08, o(), 'dug', 80);
      if (st === 4 || st === 12) drum(S(), t, 0.05, o(), 'tak');
      if (st === 0 && bar % 2 === 0) gong(S(), base / 4, t, 0.06, o(), 4.5);
    }
  }

  /** Stops everything immediately (used on teardown). @param {number} now */
  stop(now) {
    this.running = false;
    this.mode = this.pending = 'off';
    this.reaper.killAll(now);
  }
}

export const MUSIC_MODES = Object.keys(MODE_LEVEL);
