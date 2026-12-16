// =====================================================================
// NARRATOR - one voice, never overlapping. Caption-first:
//   1. a recorded clip for the key (assets/VO/<lang>/, via I18n.voiceClip) when present,
//   2. else the device voice (speechSynthesis, local voices only) when the player turned it on,
//   3. else silent timing from the text length (readSeconds).
// Captions show the same line, timed to the speech. Time is game time (pauses with the game).
// =====================================================================
import { readSeconds } from '../core/util.js';
import { settings } from '../core/settings.js';
import { audio } from '../audio/audio.js';

export class Narrator {
  constructor() {
    this.box = document.getElementById('caption');
    this.text = document.getElementById('caption-text');
    this.cur = null;      // { key, vars, t, dur, onEnd, clip, utter }
    this.last = null;     // last narrated line (for Replay)
    this.paused = false;
    this.voices = [];
    if ('speechSynthesis' in window) {
      const load = () => { this.voices = speechSynthesis.getVoices().filter((v) => v.localService && /^en/i.test(v.lang)); };
      load(); speechSynthesis.addEventListener && speechSynthesis.addEventListener('voiceschanged', load);
    }
  }

  get busy() { return !!this.cur; }

  /** speak a line by key. opts: { vars, onEnd, caption (default true), replayable (default true), minHold } */
  say(key, opts = {}) {
    this.stop(false);
    const vars = opts.vars || null;
    const line = window.T(key, vars || undefined);
    const clip = window.I18n.voiceClip && window.I18n.voiceClip(key);
    const n = { key, vars, line, t: 0, dur: readSeconds(line), onEnd: opts.onEnd || null, clip: null, utter: null, done: false, minHold: opts.minHold || 0, force: !!opts.force };
    if (opts.replayable !== false) this.last = { key, vars, force: !!opts.force, minHold: opts.minHold || 0 };
    if (!settings.muted && clip && clip.url) {
      try {
        const a = new Audio(clip.url); n.clip = a; if (clip.seconds) n.dur = clip.seconds + 0.25;
        a.addEventListener('ended', () => { n.dur = Math.min(n.dur, n.t + 0.2); });
        a.addEventListener('error', () => { n.clip = null; });
        const p = a.play(); if (p && p.catch) p.catch(() => { n.clip = null; });
      } catch (e) { n.clip = null; }
    } else if (!settings.muted && settings.deviceVoice && 'speechSynthesis' in window) {
      try {
        const u = new SpeechSynthesisUtterance(line);
        if (this.voices[0]) u.voice = this.voices[0];
        u.rate = 0.98; u.lang = (this.voices[0] && this.voices[0].lang) || 'en';
        u.onend = () => { n.dur = Math.min(n.dur, n.t + 0.2); };
        n.dur = Math.max(n.dur, readSeconds(line) * 1.15);
        speechSynthesis.cancel(); speechSynthesis.speak(u); n.utter = u;
      } catch (e) { n.utter = null; }
    }
    this.cur = n;
    audio.duckVoice(true);
    if (opts.caption !== false) this.show(line, n.force); else this.show('');
    return n;
  }

  /** force: gameplay feedback (hints, explanations) shows even with captions off - there is no voice-over */
  show(line, force = false) {
    const on = (settings.captions || force) && !!line;
    this.text.textContent = on ? line : '';
    this.box.hidden = !on;
  }

  replay() { if (this.last) this.say(this.last.key, { vars: this.last.vars, force: this.last.force, minHold: this.last.minHold }); }

  /** stop the current line; fire its onEnd when `finish` is true */
  stop(finish = false) {
    const n = this.cur; if (!n) return;
    this.cur = null;
    if (n.clip) { try { n.clip.pause(); } catch (e) { /* gone */ } }
    if (n.utter && 'speechSynthesis' in window) speechSynthesis.cancel();
    audio.duckVoice(false);
    this.show('');
    if (finish && n.onEnd) n.onEnd();
  }

  pause() {
    this.paused = true;
    const n = this.cur; if (!n) return;
    if (n.clip) n.clip.pause();
    if (n.utter && 'speechSynthesis' in window) speechSynthesis.pause();
  }
  resume() {
    this.paused = false;
    const n = this.cur; if (!n) return;
    if (n.clip && !settings.muted) { const p = n.clip.play(); if (p && p.catch) p.catch(() => {}); }
    if (n.utter && 'speechSynthesis' in window) speechSynthesis.resume();
  }
  setMuted(m) {
    const n = this.cur; if (!n) return;
    if (n.clip) n.clip.muted = m;
    if (m && n.utter && 'speechSynthesis' in window) speechSynthesis.cancel();
  }

  /** advance game time */
  update(dt) {
    const n = this.cur; if (!n || this.paused) return;
    n.t += dt;
    if (n.t >= Math.max(n.dur, n.minHold)) this.stop(true);
  }

  refreshCaption() { if (this.cur) this.show(this.cur.line, this.cur.force); }
}
