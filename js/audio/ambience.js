// =====================================================================
// AMBIENCE - the quiet bed of each place: continuous layers (noise and slow oscillators) plus random
// events (birds, crickets, chimes, drips...) scheduled with a short lookahead from update(now).
// setScene crossfades the old place out and the new one in; retired layers are stopped and disconnected.
// =====================================================================
import { Reaper, FLOOR, gain, filter, panner, osc, noise, env, lfo, creak, gong, bamboo, pelog, rnd, BASE_HZ } from './sfx.js';

const LOOKAHEAD = 0.3;

/**
 * Each place: continuous beds [type, level] and random events [type, per second, level].
 * @type {Record<string, { beds: [string, number][], events: [string, number, number][], swell?: boolean }>}
 */
const SCENES = {
  ridge: { beds: [['wind', 0.55], ['fall', 0.3]], events: [['bird', 0.45, 0.02]] },
  c1: { beds: [['fall', 0.85], ['wind', 0.15]], events: [['bird', 0.55, 0.02]] },
  c2: { beds: [['forest', 0.5]], events: [['cricket', 1.3, 0.012], ['creak', 0.1, 0.03], ['deepBird', 0.22, 0.03]] },
  c3: { beds: [['wind', 0.85], ['air', 0.3]], events: [['raptor', 0.07, 0.02], ['bird', 0.12, 0.014]] },
  c4: { beds: [['gusts', 0.75]], events: [['chime', 0.7, 0.03]] },
  c5: { beds: [['hum', 0.6], ['air', 0.2]], events: [['cicada', 0.22, 0.012]] },
  c6: { beds: [['room', 0.5], ['echo', 1]], events: [['drip', 0.9, 0.03], ['frog', 0.45, 0.03]] },
  c7: { beds: [['river', 0.85], ['air', 0.12]], events: [['bird', 0.25, 0.016]] },
  c8: { beds: [['air', 0.3], ['wind', 0.25]], events: [['gong', 0.05, 0.05], ['bird', 1.1, 0.018]], swell: true },
  exit: { beds: [['air', 0.45], ['wind', 0.35]], events: [['bird', 0.9, 0.02]] },
};

// ---------------------------------------------------------------- continuous beds
// Each builds nodes from t that run until the scene retires them. Returns an optional input node
// (the echo bed returns its send for the drip events).
/** @type {Record<string, (S: import('./sfx.js').Synth, t: number, lvl: number) => (AudioNode|void)>} */
const BEDS = {
  wind(S, t, lvl) {
    const g = gain(S, 0.11 * lvl, S.out);
    const b = filter(S, 'bandpass', 520, 0.6, g);
    noise(S, 'pink', t, null, b);
    lfo(S, b.frequency, 0.07, 260, t);
    lfo(S, g.gain, 0.11, 0.04 * lvl, t);
  },
  fall(S, t, lvl) {
    const g = gain(S, 0.16 * lvl, S.out);
    noise(S, 'brown', t, null, filter(S, 'lowpass', 900, 0.6, g));
    const g2 = gain(S, 0.045 * lvl, S.out);
    noise(S, 'pink', t, null, filter(S, 'bandpass', 1800, 0.4, g2));
  },
  forest(S, t, lvl) {
    const g = gain(S, 0.05 * lvl, S.out);
    noise(S, 'pink', t, null, filter(S, 'lowpass', 1300, 0.6, g));
    lfo(S, g.gain, 0.09, 0.02 * lvl, t);
  },
  air(S, t, lvl) {
    const g = gain(S, 0.03 * lvl, S.out);
    noise(S, 'white', t, null, filter(S, 'highpass', 2600, 0.5, g));
  },
  gusts(S, t, lvl) {
    const g = gain(S, 0.1 * lvl, S.out);
    const b = filter(S, 'bandpass', 620, 0.8, g);
    noise(S, 'pink', t, null, b);
    lfo(S, b.frequency, 0.05, 420, t);
    lfo(S, g.gain, 0.08, 0.07 * lvl, t);
  },
  hum(S, t, lvl) {
    const g = gain(S, 0.022 * lvl, filter(S, 'lowpass', 650, 0.6, S.out));
    for (const f of [110, 110.7, 165.2, 220.4]) osc(S, 'sine', f, t, null, g);
    lfo(S, g.gain, 0.13, 0.008 * lvl, t);
  },
  room(S, t, lvl) {
    const g = gain(S, 0.13 * lvl, S.out);
    noise(S, 'brown', t, null, filter(S, 'lowpass', 260, 0.6, g));
  },
  river(S, t, lvl) {
    const g = gain(S, 0.13 * lvl, S.out);
    const b = filter(S, 'bandpass', 750, 0.5, g);
    noise(S, 'pink', t, null, b);
    lfo(S, b.frequency, 4.3, 160, t);
    lfo(S, g.gain, 0.13, 0.025 * lvl, t);
    const g2 = gain(S, 0.035 * lvl, S.out);
    noise(S, 'white', t, null, filter(S, 'bandpass', 2300, 0.9, g2));
  },
  echo(S, t, lvl) {
    // a feedback delay that the drip events are sent into (a stone vault)
    const send = gain(S, 1, S.out);
    const d = S.ctx.createDelay(1);
    d.delayTime.value = 0.23;
    S.keep(d);
    const fb = gain(S, 0.38 * Math.min(1, lvl), d);
    const lp = filter(S, 'lowpass', 2200, 0.5, fb);
    send.connect(d);
    d.connect(lp);
    const wet = gain(S, 0.6, S.out);
    d.connect(wet);
    return send;
  },
};

// ---------------------------------------------------------------- random events
/** @type {Record<string, (S: import('./sfx.js').Synth, t: number, amp: number) => void>} */
const EVENTS = {
  bird(S, t, amp) {
    const out = panner(S, rnd(-0.85, 0.85), S.out);
    if (Math.random() < 0.55) { // a short trill of chirps
      const n = 2 + ((Math.random() * 4) | 0), f0 = rnd(2600, 4300), up = rnd(1.15, 1.45);
      for (let i = 0; i < n; i++) {
        const at = t + i * rnd(0.07, 0.11);
        const g = gain(S, 0, out);
        env(g.gain, at, amp, 0.006, 0.05);
        const o = osc(S, 'sine', f0, at, at + 0.08, g);
        o.frequency.exponentialRampToValueAtTime(f0 * up, at + 0.045);
      }
    } else { // a two-note whistle
      const f0 = rnd(1800, 2900), f1 = f0 * (Math.random() < 0.5 ? 0.84 : 1.19);
      for (const [f, at, len] of [[f0, 0, 0.18], [f1, 0.24, 0.24]]) {
        const g = gain(S, 0, out);
        env(g.gain, t + at, amp * 0.8, 0.03, len);
        const o = osc(S, 'sine', f, t + at, t + at + len + 0.08, g);
        lfo(S, o.frequency, 22, f * 0.012, t + at, t + at + len + 0.08);
      }
    }
  },
  deepBird(S, t, amp) {
    const out = panner(S, rnd(-0.7, 0.7), S.out);
    const f = rnd(700, 1100), n = 2 + ((Math.random() * 2) | 0);
    for (let i = 0; i < n; i++) {
      const at = t + i * 0.42;
      const g = gain(S, 0, out);
      env(g.gain, at, amp, 0.05, 0.28);
      const o = osc(S, 'sine', f * (i === n - 1 ? 0.88 : 1), at, at + 0.4, g);
      o.frequency.linearRampToValueAtTime(f * 0.93, at + 0.3);
    }
  },
  cricket(S, t, amp) {
    const out = panner(S, rnd(-0.9, 0.9), S.out);
    const f = rnd(4300, 5200), n = 3 + ((Math.random() * 3) | 0);
    for (let i = 0; i < n; i++) {
      const at = t + i * 0.045;
      const g = gain(S, 0, out);
      env(g.gain, at, amp, 0.003, 0.018);
      osc(S, 'sine', f, at, at + 0.03, g);
    }
  },
  creak(S, t, amp) { creak(S, t, rnd(0.7, 1.3), amp, panner(S, rnd(-0.6, 0.6), S.out), rnd(80, 110)); },
  raptor(S, t, amp) {
    const out = filter(S, 'lowpass', 3500, 0.7, panner(S, rnd(-0.6, 0.6), S.out));
    const g = gain(S, 0, filter(S, 'bandpass', 2400, 3, out));
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(amp, t + 0.08);
    g.gain.exponentialRampToValueAtTime(FLOOR, t + 1.0);
    const o = osc(S, 'sawtooth', 2900, t, t + 1.05, g);
    o.frequency.exponentialRampToValueAtTime(1750, t + 0.95);
    lfo(S, o.frequency, 9, 60, t, t + 1.05);
  },
  chime(S, t, amp) {
    const n = 1 + ((Math.random() * 3) | 0);
    for (let i = 0; i < n; i++) {
      bamboo(S, pelog(5 + ((Math.random() * 5) | 0), BASE_HZ), t + i * rnd(0.08, 0.2), amp * rnd(0.6, 1), panner(S, rnd(-0.7, 0.7), S.out), 0.5);
    }
  },
  cicada(S, t, amp) {
    const len = rnd(2, 4);
    const g = gain(S, 0, panner(S, rnd(-0.7, 0.7), S.out));
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(amp, t + len * 0.4);
    g.gain.linearRampToValueAtTime(0, t + len);
    const am = gain(S, 0.5, filter(S, 'bandpass', rnd(4800, 6200), 3, g));
    noise(S, 'white', t, t + len + 0.05, am);
    lfo(S, am.gain, rnd(45, 70), 0.5, t, t + len + 0.05, 'square');
  },
  drip(S, t, amp) {
    // routed to the scene's echo send when present (see Ambience.event)
    const g = gain(S, 0, S.out);
    env(g.gain, t, amp, 0.001, 0.05);
    const f = rnd(900, 1600);
    const o = osc(S, 'sine', f, t, t + 0.08, g);
    o.frequency.exponentialRampToValueAtTime(f * 0.55, t + 0.04);
  },
  frog(S, t, amp) {
    const out = filter(S, 'lowpass', 650, 0.8, panner(S, rnd(-0.8, 0.8), S.out));
    const f = rnd(120, 175), n = 2 + ((Math.random() * 2) | 0);
    for (let i = 0; i < n; i++) {
      const at = t + i * rnd(0.3, 0.4);
      const g = gain(S, 0, out);
      env(g.gain, at, amp, 0.01, 0.18);
      const am = gain(S, 0.5, g);
      osc(S, 'square', f, at, at + 0.22, am);
      lfo(S, am.gain, 26, 0.5, at, at + 0.22, 'square');
    }
  },
  gong(S, t, amp) { gong(S, BASE_HZ / 4 * rnd(0.98, 1.02), t, amp, filter(S, 'lowpass', 900, 0.6, S.out), 5); },
};

export class Ambience {
  /**
   * @param {BaseAudioContext} ctx
   * @param {AudioNode} out
   * @param {import('./sfx.js').Noise} noise
   */
  constructor(ctx, out, noise) {
    this.ctx = ctx;
    this.out = out;
    this.noise = noise;
    this.reaper = new Reaper(48);
    /** @type {any} */
    this.current = null;
    /** @type {any[]} */
    this.retiring = [];
  }

  /** @param {string} id @param {number} fade @param {number} now */
  setScene(id, fade, now) {
    if (this.current && this.current.id === id) return;
    fade = Math.max(0.05, fade);
    if (this.current) this.retire(this.current, fade, now);
    this.current = this.build(id, fade, now);
  }

  /** @param {string} id @param {number} fade @param {number} now */
  build(id, fade, now) {
    const cfg = SCENES[id] || { beds: [], events: [] };
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, now);
    g.gain.linearRampToValueAtTime(1, now + fade);
    g.connect(this.out);
    const nodes = [g];
    const sources = [];
    /** @type {import('./sfx.js').Synth} */
    const S = {
      ctx: this.ctx, out: g, noise: this.noise, t: now, end: now,
      keep(n) { nodes.push(n); if (typeof n.stop === 'function') sources.push(n); return n; },
      until() { /* beds run until retired */ },
    };
    let send = null;
    for (const [type, lvl] of cfg.beds) {
      const r = BEDS[type] && BEDS[type](S, now, lvl);
      if (r) send = r;
    }
    const events = cfg.events.map(([type, rate, amp]) => ({ type, rate, amp, next: now + rnd(0.3, 2) / Math.max(rate, 0.05) * 0.5 }));
    return { id, gain: g, nodes, sources, send, events, start: now, swell: !!cfg.swell };
  }

  /** @param {any} sc @param {number} fade @param {number} now */
  retire(sc, fade, now) {
    const p = sc.gain.gain;
    p.cancelScheduledValues(now);
    p.setValueAtTime(p.value, now);
    p.linearRampToValueAtTime(0, now + fade);
    for (const s of sc.sources) { try { s.stop(now + fade + 0.05); } catch (e) { /* stopped */ } }
    sc.dead = now + fade + 0.2;
    this.retiring.push(sc);
  }

  /** Schedules events that start before `until`. @param {number} until */
  schedule(until) {
    const sc = this.current;
    if (!sc) return;
    const now = this.ctx.currentTime;
    for (const ev of sc.events) {
      if (ev.next < now) ev.next = now + 0.05;
      while (ev.next < until) {
        this.event(sc, ev, ev.next);
        const k = sc.swell ? Math.min(1.8, 0.4 + (ev.next - sc.start) / 25) : 1;
        ev.next += -Math.log(1 - Math.random() * 0.999) / Math.max(0.01, ev.rate * k);
      }
    }
  }

  /** @param {any} sc @param {any} ev @param {number} t */
  event(sc, ev, t) {
    const fn = EVENTS[ev.type];
    if (!fn) return;
    const dest = ev.type === 'drip' && sc.send ? sc.send : sc.gain;
    const S = this.reaper.open(this.ctx, this.noise, dest, t);
    fn(S, t, ev.amp);
  }

  /** @param {number} now */
  update(now) {
    this.schedule(now + LOOKAHEAD);
    if (this.retiring.length) {
      this.retiring = this.retiring.filter((sc) => {
        if (now < sc.dead) return true;
        for (const n of sc.nodes) { try { n.disconnect(); } catch (e) { /* already */ } }
        return false;
      });
    }
    this.reaper.update(now);
  }

  /** Stops everything immediately. @param {number} now */
  stop(now) {
    if (this.current) this.retire(this.current, 0.05, now);
    this.current = null;
    this.reaper.killAll(now);
  }
}

export const SCENE_IDS = Object.keys(SCENES);
