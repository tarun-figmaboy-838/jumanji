// =====================================================================
// SFX - every one-shot sound, synthesized with the Web Audio API (no samples, no files, no network).
//
// A sound is a function (S, opts) that schedules nodes from S.t onward into S.out. The same functions
// run in a live AudioContext (js/audio/audio.js) and in an OfflineAudioContext (tools/tests/audio_test.py
// renders each one to check its peak level and length).
//
// Also exported: the synth primitives (metallophone, bamboo, drum, gong, noise...), the pelog-like scale
// and the Reaper that disconnects finished voices: music.js and ambience.js build on them.
// =====================================================================

/** @typedef {{ white: AudioBuffer, pink: AudioBuffer, brown: AudioBuffer }} Noise */

/**
 * The scheduling context handed to every sound.
 * @typedef {Object} Synth
 * @property {BaseAudioContext} ctx
 * @property {AudioNode} out           destination of this voice
 * @property {Noise} noise
 * @property {number} t                start time (ctx seconds)
 * @property {number} end              latest stop time scheduled so far (grows as nodes are added)
 * @property {(n: AudioNode) => AudioNode} keep   registers a node for disconnection when the voice ends
 * @property {(t: number) => void} until          extends S.end
 */

export const FLOOR = 0.0001;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[(Math.random() * arr.length) | 0];

// ---------------------------------------------------------------- scale
/** Pelog-like five-note scale in cents (selisir flavour). */
export const PELOG = [0, 120, 270, 540, 670];
export const BASE_HZ = 293.66; // D4

/**
 * Frequency of a scale degree; degrees beyond 0..4 wrap into other octaves.
 * @param {number} deg
 * @param {number} [base]
 */
export function pelog(deg, base = BASE_HZ) {
  const n = PELOG.length;
  const oct = Math.floor(deg / n);
  const i = ((deg % n) + n) % n;
  return base * Math.pow(2, oct + PELOG[i] / 1200);
}

// ---------------------------------------------------------------- noise buffers (made once per context)
/**
 * White, pink and brown noise buffers, 2.5 s each, normalised.
 * @param {BaseAudioContext} ctx
 * @returns {Noise}
 */
export function makeNoise(ctx) {
  const len = Math.floor(ctx.sampleRate * 2.5);
  const make = (fill) => {
    const b = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = b.getChannelData(0);
    fill(d);
    let peak = 0;
    for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(d[i]));
    const k = peak > 0 ? 0.9 / peak : 1;
    for (let i = 0; i < len; i++) d[i] *= k;
    return b;
  };
  const white = make((d) => { for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; });
  const pink = make((d) => {
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < d.length; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.969 * b2 + w * 0.153852; b3 = 0.8665 * b3 + w * 0.3104856;
      b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
      d[i] = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362; b6 = w * 0.115926;
    }
  });
  const brown = make((d) => {
    let last = 0;
    for (let i = 0; i < d.length; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = last; }
  });
  // loop seam: fade the last 20 ms into the first so looping beds do not click
  for (const b of [white, pink, brown]) {
    const d = b.getChannelData(0), n = Math.floor(ctx.sampleRate * 0.02);
    for (let i = 0; i < n; i++) { const k = i / n; d[len - n + i] = d[len - n + i] * (1 - k) + d[i] * k; }
  }
  return { white, pink, brown };
}

// ---------------------------------------------------------------- voices and their clean-up
/**
 * Tracks voices (groups of nodes) and disconnects them once their last scheduled sound has ended.
 * A cap drops the oldest voice (quick fade) so a burst of sounds never piles up nodes.
 */
export class Reaper {
  /** @param {number} [cap] */
  constructor(cap = 24) {
    this.cap = cap;
    /** @type {{ nodes: AudioNode[], sources: AudioScheduledSourceNode[], gain: GainNode, end: number }[]} */
    this.voices = [];
  }

  /**
   * Opens a voice: a gain node into dest, plus a Synth to schedule sounds into it.
   * @param {BaseAudioContext} ctx @param {Noise} noise @param {AudioNode} dest @param {number} t
   * @returns {Synth}
   */
  open(ctx, noise, dest, t) {
    if (this.voices.length >= this.cap) this.drop(ctx.currentTime);
    const gain = ctx.createGain();
    gain.connect(dest);
    const v = { nodes: [gain], sources: [], gain, end: t };
    this.voices.push(v);
    /** @type {Synth} */
    const S = {
      ctx, out: gain, noise, t, end: t,
      keep(n) { v.nodes.push(n); if (typeof n.stop === 'function') v.sources.push(/** @type {any} */ (n)); return n; },
      until(x) { if (Number.isFinite(x) && x > S.end) { S.end = x; v.end = x; } },
    };
    return S;
  }

  /** Fades out and stops the oldest voice. @param {number} now */
  drop(now) {
    const v = this.voices.shift();
    if (!v) return;
    try {
      v.gain.gain.cancelScheduledValues(now);
      v.gain.gain.setValueAtTime(v.gain.gain.value, now);
      v.gain.gain.linearRampToValueAtTime(0, now + 0.03);
      for (const s of v.sources) { try { s.stop(now + 0.05); } catch (e) { /* already stopped */ } }
    } catch (e) { /* context closed */ }
    // disconnect a moment later (on the next reap after its fade)
    v.end = now + 0.06;
    this.dead = this.dead || [];
    this.dead.push(v);
  }

  /** Disconnects voices whose sounds have all ended. @param {number} now */
  update(now) {
    const done = (v) => {
      for (const n of v.nodes) { try { n.disconnect(); } catch (e) { /* already */ } }
    };
    if (this.voices.length) {
      const keep = [];
      for (const v of this.voices) { if (v.end < now - 0.1) done(v); else keep.push(v); }
      this.voices = keep;
    }
    if (this.dead && this.dead.length) {
      this.dead = this.dead.filter((v) => { if (v.end < now - 0.05) { done(v); return false; } return true; });
    }
  }

  /** Stops and disconnects everything at once. @param {number} now */
  killAll(now) {
    while (this.voices.length) this.drop(now);
  }

  get count() { return this.voices.length + (this.dead ? this.dead.length : 0); }
}

// ---------------------------------------------------------------- primitives
/** @param {Synth} S @param {number} v @param {AudioNode} dest */
export function gain(S, v, dest) {
  const g = S.ctx.createGain();
  g.gain.value = v;
  g.connect(dest);
  S.keep(g);
  return g;
}

/** @param {Synth} S @param {BiquadFilterType} type @param {number} f @param {number} q @param {AudioNode} dest */
export function filter(S, type, f, q, dest) {
  const b = S.ctx.createBiquadFilter();
  b.type = type;
  b.frequency.value = clamp(f, 10, S.ctx.sampleRate / 2 - 100);
  b.Q.value = q;
  b.connect(dest);
  S.keep(b);
  return b;
}

/** @param {Synth} S @param {number} p @param {AudioNode} dest */
export function panner(S, p, dest) {
  if (!S.ctx.createStereoPanner) return dest;
  const n = S.ctx.createStereoPanner();
  n.pan.value = clamp(p, -1, 1);
  n.connect(dest);
  S.keep(n);
  return n;
}

/**
 * Oscillator from t0 to t1 (t1 null = runs until stopped by its owner).
 * @param {Synth} S @param {OscillatorType} type @param {number} f @param {number} t0 @param {number|null} t1 @param {AudioNode|AudioParam} dest
 */
export function osc(S, type, f, t0, t1, dest) {
  const o = S.ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f, t0);
  o.connect(/** @type {any} */ (dest));
  o.start(t0);
  if (t1 != null) { o.stop(t1); S.until(t1); }
  S.keep(o);
  return o;
}

/**
 * Looping noise source from t0 to t1 (t1 null = until stopped by its owner).
 * @param {Synth} S @param {'white'|'pink'|'brown'} kind @param {number} t0 @param {number|null} t1 @param {AudioNode} dest @param {number} [rate]
 */
export function noise(S, kind, t0, t1, dest, rate = 1) {
  const src = S.ctx.createBufferSource();
  src.buffer = S.noise[kind];
  src.loop = true;
  src.playbackRate.value = rate;
  src.connect(dest);
  src.start(t0, Math.random() * 2);
  if (t1 != null) { src.stop(t1); S.until(t1); }
  S.keep(src);
  return src;
}

/**
 * Attack/decay envelope on a gain param: silent -> peak (linear, a s) -> near silent (exponential, d s).
 * @param {AudioParam} p @param {number} t @param {number} peak @param {number} a @param {number} d
 */
export function env(p, t, peak, a, d) {
  p.setValueAtTime(FLOOR, t);
  p.linearRampToValueAtTime(Math.max(peak, FLOOR * 2), t + a);
  p.exponentialRampToValueAtTime(FLOOR, t + a + d);
}

/**
 * Hold envelope: fade in over a, hold, fade out over r, ending at t + len.
 * @param {AudioParam} p @param {number} t @param {number} peak @param {number} a @param {number} len @param {number} r
 */
export function swell(p, t, peak, a, len, r) {
  p.setValueAtTime(0, t);
  p.linearRampToValueAtTime(peak, t + a);
  p.setValueAtTime(peak, t + Math.max(a, len - r));
  p.linearRampToValueAtTime(0, t + len);
}

/** An LFO wired into an AudioParam: sine at rate Hz, +/- depth. @param {Synth} S */
export function lfo(S, param, rate, depth, t0, t1 = null, type = 'sine') {
  const g = gain(S, depth, param);
  return osc(S, /** @type {OscillatorType} */ (type), rate, t0, t1, g);
}

// ---------------------------------------------------------------- instruments
const METAL_PARTIALS = [1, 2.76, 5.4, 8.9];
const METAL_WEIGHTS = [1, 0.42, 0.2, 0.09];

/**
 * Gamelan-like metallophone: inharmonic partials, paired detune (ombak) beating on the lower partials,
 * and a soft mallet strike.
 * @param {Synth} S @param {number} f @param {number} t @param {number} dur decay of the fundamental
 * @param {number} amp @param {AudioNode} dest @param {{ ombak?: number, bright?: number, strike?: number }} [o]
 */
export function metal(S, f, t, dur, amp, dest, o = {}) {
  const ombak = o.ombak ?? 6;
  const bright = o.bright ?? 1;
  for (let i = 0; i < METAL_PARTIALS.length; i++) {
    const fp = f * METAL_PARTIALS[i];
    if (fp > S.ctx.sampleRate * 0.45) break;
    const a = amp * METAL_WEIGHTS[i] * Math.pow(bright, i);
    if (a < 0.0004) continue;
    const d = dur / (1 + i * 1.7);
    const paired = i < 2 && ombak > 0;
    const g = gain(S, 0, dest);
    env(g.gain, t, paired ? a * 0.55 : a, 0.003, d); // a pair sums to ~2x at the crest of its beat
    const stop = t + d + 0.08;
    if (paired) {
      osc(S, 'sine', fp, t, stop, g);
      osc(S, 'sine', fp + ombak * (i === 0 ? 1 : 1.6), t, stop, g);
    } else {
      osc(S, 'sine', fp, t, stop, g);
    }
  }
  const strike = o.strike ?? 0.22;
  if (strike > 0) {
    const sg = gain(S, 0, dest);
    env(sg.gain, t, amp * strike, 0.001, 0.025);
    noise(S, 'white', t, t + 0.05, filter(S, 'bandpass', Math.min(f * 4, 9000), 1.4, sg));
  }
}

/**
 * Bamboo mallet tone (tingklik-like): woody fundamental with a tiny pitch drop, short upper partial and click.
 * @param {Synth} S @param {number} f @param {number} t @param {number} amp @param {AudioNode} dest @param {number} [decay]
 */
export function bamboo(S, f, t, amp, dest, decay = 0.22) {
  const g = gain(S, 0, dest);
  env(g.gain, t, amp, 0.002, decay);
  const o = osc(S, 'sine', f * 1.035, t, t + decay + 0.06, g);
  o.frequency.exponentialRampToValueAtTime(f, t + 0.014);
  const g2 = gain(S, 0, dest);
  env(g2.gain, t, amp * 0.28, 0.001, decay * 0.22);
  osc(S, 'sine', f * 3.02, t, t + decay * 0.3 + 0.06, g2);
  const g3 = gain(S, 0, dest);
  env(g3.gain, t, amp * 0.3, 0.0005, 0.012);
  noise(S, 'white', t, t + 0.03, filter(S, 'bandpass', 2600, 1.1, g3));
}

/**
 * Kendang-like hand drum: 'dug' (low open) or 'tak' (high slap).
 * @param {Synth} S @param {number} t @param {number} amp @param {AudioNode} dest @param {'dug'|'tak'} [stroke] @param {number} [f]
 */
export function drum(S, t, amp, dest, stroke = 'dug', f = 82) {
  if (stroke === 'dug') {
    const g = gain(S, 0, dest);
    env(g.gain, t, amp, 0.003, 0.34);
    const o = osc(S, 'sine', f * 1.8, t, t + 0.42, g);
    o.frequency.exponentialRampToValueAtTime(f, t + 0.07);
    const n = gain(S, 0, dest);
    env(n.gain, t, amp * 0.35, 0.001, 0.05);
    noise(S, 'pink', t, t + 0.08, filter(S, 'lowpass', 420, 0.7, n));
  } else {
    const g = gain(S, 0, dest);
    env(g.gain, t, amp * 0.7, 0.001, 0.055);
    noise(S, 'white', t, t + 0.08, filter(S, 'bandpass', 1700, 1.4, g));
    const g2 = gain(S, 0, dest);
    env(g2.gain, t, amp * 0.4, 0.001, 0.06);
    osc(S, 'sine', 265, t, t + 0.09, g2);
  }
}

/**
 * Soft gong: low fundamental with slow beating and a few upper partials, long decay.
 * @param {Synth} S @param {number} f @param {number} t @param {number} amp @param {AudioNode} dest @param {number} [dur]
 */
export function gong(S, f, t, amp, dest, dur = 4.5) {
  const parts = [[1, 1], [2.04, 0.34], [2.93, 0.16], [4.13, 0.07], [0.5, 0.22]];
  parts.forEach(([p, w], i) => {
    const g = gain(S, 0, dest);
    const d = dur / (1 + i * 0.55);
    env(g.gain, t, amp * w, 0.025 + (i === 4 ? 0.08 : 0), d);
    osc(S, 'sine', f * p, t, t + d + 0.1, g);
    if (i < 2) osc(S, 'sine', f * p + 2.1, t, t + d + 0.1, g);
  });
  const sg = gain(S, 0, dest);
  env(sg.gain, t, amp * 0.12, 0.004, 0.08);
  noise(S, 'pink', t, t + 0.12, filter(S, 'lowpass', 700, 0.8, sg));
}

/** Filtered noise burst with an attack/decay envelope. @param {Synth} S */
export function burst(S, kind, t, amp, a, d, dest, type = 'bandpass', f = 1000, q = 1) {
  const g = gain(S, 0, dest);
  env(g.gain, t, amp, a, d);
  noise(S, kind, t, t + a + d + 0.05, filter(S, type, f, q, g));
  return g;
}

/** Noise swept through a band-pass from f0 to f1, enveloped as a swell. @param {Synth} S */
export function sweep(S, kind, t, len, amp, f0, f1, q, dest, attack = 0.4) {
  const g = gain(S, 0, dest);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(amp, t + len * attack);
  g.gain.exponentialRampToValueAtTime(FLOOR, t + len);
  const b = filter(S, 'bandpass', f0, q, g);
  b.frequency.setValueAtTime(f0, t);
  b.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + len);
  noise(S, kind, t, t + len + 0.05, b);
  return { g, b };
}

/** A single sine "ping" (glass/metal resonance). @param {Synth} S */
export function ping(S, f, t, amp, d, dest, type = 'sine') {
  const g = gain(S, 0, dest);
  env(g.gain, t, amp, 0.0008, d);
  osc(S, /** @type {OscillatorType} */ (type), f, t, t + d + 0.03, g);
}

/** Low thump: a sine with a downward pitch glide. @param {Synth} S */
export function thump(S, t, amp, f0, f1, d, dest) {
  const g = gain(S, 0, dest);
  env(g.gain, t, amp, 0.003, d);
  const o = osc(S, 'sine', f0, t, t + d + 0.05, g);
  o.frequency.exponentialRampToValueAtTime(f1, t + d * 0.6);
}

/** Wood creak: buzzy saw through a narrow band with a gliding pitch and uneven amplitude. @param {Synth} S */
export function creak(S, t, len, amp, dest, f = 95) {
  const g = gain(S, 0, dest);
  g.gain.setValueAtTime(0, t);
  const steps = 7;
  for (let i = 1; i <= steps; i++) g.gain.linearRampToValueAtTime(amp * rnd(0.25, 1), t + (len * i) / (steps + 1));
  g.gain.linearRampToValueAtTime(0, t + len);
  const b = filter(S, 'bandpass', 700, 7, g);
  b.frequency.setValueAtTime(rnd(550, 750), t);
  b.frequency.linearRampToValueAtTime(rnd(900, 1300), t + len);
  const o = osc(S, 'sawtooth', f, t, t + len + 0.05, b);
  o.frequency.linearRampToValueAtTime(f * rnd(1.2, 1.6), t + len);
}

/** Chain rattle: a fast irregular train of small metal ticks. @param {Synth} S */
export function chain(S, t, len, amp, dest, rate = 16) {
  let x = t;
  while (x < t + len) {
    const k = 1 - (x - t) / len * 0.4;
    const f = rnd(2200, 4200);
    ping(S, f, x, amp * rnd(0.4, 1) * k, rnd(0.02, 0.05), dest, 'triangle');
    ping(S, f * 1.48, x, amp * 0.3 * k, 0.02, dest);
    x += (1 / rate) * rnd(0.6, 1.4);
  }
}

/** Grinding stone rumble with grit, held for len seconds. @param {Synth} S */
export function grind(S, t, len, amp, dest, weight = 0.6) {
  const a = Math.min(0.35, len * 0.25), r = Math.min(0.6, len * 0.35);
  const body = gain(S, 0, dest);
  swell(body.gain, t, amp, a, len, r);
  noise(S, 'brown', t, t + len + 0.05, filter(S, 'lowpass', 150 + weight * 120, 0.7, body));
  const grit = gain(S, 0, dest);
  swell(grit.gain, t, amp * 0.32, a, len, r);
  const gb = filter(S, 'bandpass', 950, 2.2, grit);
  const gm = gain(S, 1, gb);
  noise(S, 'white', t, t + len + 0.05, gm);
  lfo(S, gm.gain, 11 + Math.random() * 5, 0.6, t, t + len + 0.05, 'square');
  const sub = gain(S, 0, dest);
  swell(sub.gain, t, amp * 0.45 * weight, a, len, r);
  const so = osc(S, 'sine', 44, t, t + len + 0.05, sub);
  lfo(S, so.frequency, 0.7, 3, t, t + len + 0.05);
}

// ---------------------------------------------------------------- seal motifs (eight distinct cues)
// Each motif: [degree, start (s), decay (s), amplitude, pan], played on paired metallophones.
const SEAL_MOTIFS = [
  // 0 Split Stone: three equal rising steps, then the top note (equal sides)
  { base: BASE_HZ, notes: [[0, 0, 1.1, 1, -0.3], [2, 0.18, 1.1, 1, 0], [4, 0.36, 1.1, 1, 0.3], [5, 0.62, 1.4, 1.1, 0]] },
  // 1 Root Court: low winding figure with a drum under it
  { base: BASE_HZ / 2, drum: [0, 0.5], notes: [[0, 0, 1.2, 1.1, 0], [-1, 0.22, 1, 0.9, -0.2], [1, 0.44, 1, 0.9, 0.2], [0, 0.7, 1.5, 1.2, 0]] },
  // 2 Sky Bridge: an arch, up and back down
  { base: BASE_HZ, notes: [[1, 0, 0.9, 0.9, -0.4], [3, 0.16, 0.9, 0.9, -0.15], [5, 0.32, 1.1, 1, 0.15], [3, 0.5, 0.9, 0.85, 0.4], [1, 0.68, 1.3, 0.9, 0]] },
  // 3 Wind Gallery: mirrored pair, left and right, fast
  { base: BASE_HZ * 2, notes: [[4, 0, 0.7, 0.8, -0.7], [2, 0.1, 0.7, 0.8, 0.7], [4, 0.2, 0.7, 0.8, -0.7], [2, 0.3, 0.7, 0.8, 0.7], [3, 0.48, 1.4, 1, 0]] },
  // 4 Sun Wheel: a circling triplet that speeds up, closed by a soft gong
  { base: BASE_HZ, gong: [0.72, BASE_HZ / 4], notes: [[0, 0, 0.6, 0.8, -0.3], [1, 0.14, 0.6, 0.8, 0], [2, 0.27, 0.6, 0.8, 0.3], [0, 0.38, 0.6, 0.85, -0.3], [1, 0.48, 0.6, 0.85, 0], [2, 0.57, 0.6, 0.9, 0.3], [0, 0.72, 1.4, 1, 0]] },
  // 5 Lotus Vault: high shimmering trill that opens out
  { base: BASE_HZ * 2, bright: 1.2, notes: [[5, 0, 1.4, 0.6, -0.2], [6, 0.07, 1.4, 0.55, 0.2], [5, 0.14, 1.4, 0.55, -0.2], [6, 0.21, 1.4, 0.55, 0.2], [7, 0.3, 1.6, 0.7, 0], [9, 0.5, 1.6, 0.75, 0]] },
  // 6 River Steps: stepping down like water over terraces
  { base: BASE_HZ, notes: [[9, 0, 0.7, 0.75, 0.5], [8, 0.12, 0.7, 0.75, 0.3], [7, 0.24, 0.7, 0.75, 0.1], [6, 0.36, 0.7, 0.75, -0.1], [5, 0.48, 0.8, 0.8, -0.3], [3, 0.66, 1.4, 1, 0]] },
  // 7 Dawn Sanctuary: three rings stacked into a rising chord
  { base: BASE_HZ / 2, gong: [0, BASE_HZ / 4], notes: [[0, 0, 1.6, 0.9, 0], [2, 0.12, 1.6, 0.8, -0.3], [4, 0.24, 1.6, 0.8, 0.3], [5, 0.4, 1.6, 0.8, 0], [7, 0.52, 1.6, 0.8, -0.2], [9, 0.64, 1.8, 0.85, 0.2]] },
];

/** @param {Synth} S @param {number} index @param {AudioNode} dest @param {number} t @param {number} amp */
function sealMotif(S, index, dest, t, amp) {
  const m = SEAL_MOTIFS[clamp(index | 0, 0, 7)];
  for (const [deg, at, d, a, p] of m.notes) {
    metal(S, pelog(deg, m.base), t + at, d, amp * a, panner(S, p, dest), { bright: m.bright ?? 0.9, ombak: 5.5 + (index % 3) * 0.6 });
  }
  if (m.drum) for (const at of m.drum) drum(S, t + at, amp * 1.4, dest, 'dug', 70);
  if (m.gong) gong(S, m.gong[1], t + m.gong[0], amp * 1.1, dest, 3);
}

// ---------------------------------------------------------------- the sounds
/** @type {Record<string, (S: Synth, o: any) => void>} */
export const SFX = {
  throw(S) {
    const t = S.t, out = S.out;
    sweep(S, 'white', t, 0.38, 0.5, 500, 2600, 1.1, out, 0.35);
    // wooden whirr of the spin
    const w = gain(S, 0, out);
    swell(w.gain, t, 0.32, 0.06, 0.36, 0.22);
    const wm = gain(S, 0.55, filter(S, 'bandpass', 1250, 2.5, w));
    noise(S, 'pink', t, t + 0.4, wm);
    lfo(S, wm.gain, 23, 0.45, t, t + 0.4);
    burst(S, 'pink', t, 0.08, 0.002, 0.04, out, 'lowpass', 900, 0.7);
  },

  return(S) {
    const t = S.t, out = S.out;
    sweep(S, 'white', t, 0.42, 0.28, 2200, 650, 1.2, out, 0.55);
    const w = gain(S, 0, out);
    swell(w.gain, t, 0.2, 0.1, 0.4, 0.2);
    const wm = gain(S, 0.55, filter(S, 'bandpass', 1050, 2.5, w));
    noise(S, 'pink', t, t + 0.42, wm);
    lfo(S, wm.gain, 18, 0.45, t, t + 0.42);
  },

  catch(S) {
    const t = S.t, out = S.out;
    thump(S, t, 0.28, 190, 105, 0.1, out);
    burst(S, 'pink', t, 0.18, 0.001, 0.03, out, 'lowpass', 1600, 0.7);
    ping(S, 420, t, 0.04, 0.06, out, 'triangle');
  },

  crack(S, o = {}) {
    const size = clamp(o.size ?? 0.6, 0, 1);
    const out = panner(S, o.pan ?? 0, S.out);
    const t = S.t;
    // sharp transient and crack body
    burst(S, 'white', t, 0.32, 0.0005, 0.008, out, 'highpass', 3200, 0.7);
    burst(S, 'white', t + 0.002, 0.16, 0.001, 0.045, out, 'bandpass', 2600, 0.9);
    if (size > 0.3) burst(S, 'pink', t, 0.12 * size, 0.002, 0.09, out, 'lowpass', 900, 0.7);
    // glass resonances
    const pings = 6 + Math.round(size * 4);
    for (let i = 0; i < pings; i++) {
      ping(S, rnd(2600, 8200), t + rnd(0, 0.03), rnd(0.018, 0.04), rnd(0.12, 0.38), out);
    }
    // scattered tinkles as shards land and touch
    const tinkles = 8 + Math.round(size * 7);
    for (let i = 0; i < tinkles; i++) {
      const at = t + 0.05 + Math.pow(Math.random(), 1.4) * 0.5;
      const p = panner(S, clamp((o.pan ?? 0) + rnd(-0.35, 0.35), -1, 1), S.out);
      ping(S, rnd(3200, 9200), at, rnd(0.008, 0.022), rnd(0.03, 0.08), p, Math.random() < 0.3 ? 'triangle' : 'sine');
    }
  },

  // the water slide: rushing water under the explorer for the length of the ride, with a low churn
  /** a collected gem: bright pentatonic ping that climbs with a quick chain (o.k = chain index) */
  gem(S, o = {}) {
    const t = S.t, out = S.out, k = Math.min(o.k || 0, 9);
    const f = pelog(10 + k);
    ping(S, f, t, 0.13, 0.22, out, 'sine');
    ping(S, f * 2.01, t + 0.015, 0.05, 0.14, out, 'triangle');
    burst(S, 'white', t, 0.03, 0.001, 0.03, out, 'highpass', 6000, 0.7);
  },

  /** a badge lands in the tally: a bright three-note metallophone flourish */
  badge(S) {
    const t = S.t, out = S.out;
    [7, 9, 12].forEach((d, i) => metal(S, pelog(d), t + i * 0.09, 1.1, 0.16, out));
    ping(S, pelog(17), t + 0.27, 0.06, 0.6, out, 'sine');
  },

  slide(S, o = {}) {
    const t = S.t, len = clamp(o.seconds ?? 7, 1, 16);
    const env2 = (g, a) => { g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(a, t + 0.45); g.gain.setValueAtTime(a, t + Math.max(0.5, len - 1.1)); g.gain.linearRampToValueAtTime(0, t + len); };
    const hiss = gain(S, 0, S.out); env2(hiss, 0.3);
    const bp = filter(S, 'bandpass', 1500, 0.55, hiss);
    noise(S, 'pink', t, t + len + 0.05, bp);
    lfo(S, bp.frequency, 0.8, 420, t, t + len + 0.05);
    const churn = gain(S, 0, S.out); env2(churn, 0.34);
    const lp = filter(S, 'lowpass', 260, 0.7, churn);
    noise(S, 'brown', t, t + len + 0.05, lp);
    lfo(S, churn.gain, 2.3, 0.08, t, t + len + 0.05);
  },

  splash(S, o = {}) {
    const t = S.t, a = o.soft ? 0.55 : 1;
    burst(S, 'white', t, 0.28 * a, 0.004, 0.38, S.out, 'bandpass', 1900, 0.7);
    burst(S, 'pink', t + 0.02, 0.32 * a, 0.01, 0.55, S.out, 'lowpass', 650, 0.7);
    thump(S, t, 0.16 * a, 130, 60, 0.14, S.out);
    for (let i = 0; i < 5; i++) burst(S, 'white', t + 0.08 + Math.random() * 0.4, 0.05 * a, 0.002, 0.05, S.out, 'bandpass', rnd(2500, 5000), 2);
  },

  collide(S) {
    const t = S.t, out = S.out;
    burst(S, 'white', t, 0.2, 0.002, 0.22, out, 'lowpass', 2600, 0.6);
    burst(S, 'white', t, 0.12, 0.001, 0.02, out, 'highpass', 2500, 0.7);
    thump(S, t, 0.32, 95, 52, 0.22, out);
    for (let i = 0; i < 6; i++) ping(S, rnd(1500, 4200), t + rnd(0, 0.05), rnd(0.015, 0.03), rnd(0.08, 0.25), out);
    for (let i = 0; i < 7; i++) ping(S, rnd(2500, 7000), t + 0.08 + Math.random() * 0.45, rnd(0.006, 0.015), rnd(0.03, 0.07), out);
  },

  disc(S) {
    const t = S.t, out = S.out;
    thump(S, t, 0.26, 150, 88, 0.12, out);
    metal(S, 410, t, 0.45, 0.075, out, { ombak: 4, bright: 0.85, strike: 0.6 });
    burst(S, 'white', t, 0.1, 0.0005, 0.012, out, 'highpass', 2000, 0.7);
  },

  clink(S) {
    const t = S.t, out = S.out;
    burst(S, 'white', t, 0.08, 0.0005, 0.008, out, 'highpass', 3000, 0.7);
    ping(S, 2250, t, 0.05, 0.12, out, 'triangle');
    ping(S, 3120, t, 0.035, 0.09, out);
    ping(S, 5750, t, 0.02, 0.06, out);
    burst(S, 'pink', t, 0.06, 0.001, 0.03, out, 'bandpass', 700, 1);
  },

  wrong(S) {
    const t = S.t, out = S.out;
    const g = gain(S, 0, filter(S, 'lowpass', 900, 0.7, out));
    env(g.gain, t, 0.2, 0.02, 0.3);
    const o = osc(S, 'triangle', 220, t, t + 0.36, g);
    o.frequency.linearRampToValueAtTime(196, t + 0.25);
    bamboo(S, 147, t, 0.1, out, 0.2);
  },

  right(S) {
    const t = S.t, out = S.out;
    metal(S, pelog(7), t, 0.8, 0.13, panner(S, -0.15, out), { bright: 1.05 });
    metal(S, pelog(9), t + 0.11, 0.95, 0.13, panner(S, 0.15, out), { bright: 1.05 });
  },

  latch(S) {
    const t = S.t, out = S.out;
    for (const at of [0, 0.09]) {
      burst(S, 'white', t + at, 0.16, 0.0005, 0.007, out, 'highpass', 3500, 0.7);
      ping(S, 2400, t + at, 0.05, 0.03, out, 'triangle');
    }
    thump(S, t + 0.22, 0.3, 105, 58, 0.2, out);
    burst(S, 'pink', t + 0.22, 0.14, 0.002, 0.1, out, 'lowpass', 650, 0.8);
    metal(S, 300, t + 0.22, 0.35, 0.05, out, { ombak: 0, bright: 0.7, strike: 0.3 });
  },

  heavy(S, o = {}) {
    const len = clamp(o.seconds ?? 2, 0.4, 12);
    grind(S, S.t, len, 0.36, S.out, clamp(o.weight ?? 0.6, 0, 1));
  },

  step(S) {
    const t = S.t, out = S.out;
    burst(S, 'pink', t, rnd(0.12, 0.16), 0.002, 0.045, out, 'lowpass', rnd(750, 1000), 0.8);
    thump(S, t, 0.12, rnd(95, 110), 70, 0.04, out);
    burst(S, 'white', t + 0.005, 0.02, 0.001, 0.02, out, 'bandpass', 3000, 1.5);
  },

  ui(S) {
    const t = S.t, out = S.out;
    bamboo(S, 1380, t, 0.14, out, 0.06);
  },

  seal(S, o = {}) {
    sealMotif(S, o.index ?? 0, S.out, S.t, 0.11);
  },

  opening(S, o = {}) {
    const i = clamp(o.index | 0, 0, 7);
    const t = S.t, out = S.out;
    switch (i) {
      case 0: { // Split Stone: two slabs grind apart to either side, then settle
        for (const side of [-1, 1]) {
          const p = S.ctx.createStereoPanner ? S.ctx.createStereoPanner() : null;
          let dest = out;
          if (p) { p.pan.setValueAtTime(side * 0.15, t); p.pan.linearRampToValueAtTime(side * 0.85, t + 1.9); p.connect(out); S.keep(p); dest = p; }
          sweep(S, 'white', t + 0.05, 1.9, 0.07, 1300, 420, 1.6, dest, 0.25);
        }
        thump(S, t + 2.0, 0.3, 80, 45, 0.3, out);
        burst(S, 'pink', t + 2.0, 0.12, 0.003, 0.25, out, 'lowpass', 500, 0.8);
        break;
      }
      case 1: { // Root Court: root creaks, counterweight chain, door thud
        creak(S, t, 0.9, 0.06, panner(S, -0.4, out), 88);
        creak(S, t + 0.45, 0.8, 0.05, panner(S, 0.4, out), 104);
        chain(S, t + 0.9, 1.4, 0.035, panner(S, 0.55, out), 14);
        thump(S, t + 2.4, 0.26, 90, 50, 0.25, out);
        break;
      }
      case 2: { // Sky Bridge: brace pivot, chain run-out, bridge lands with a deep thud
        metal(S, 260, t, 0.4, 0.05, out, { ombak: 0, bright: 0.6 });
        chain(S, t + 0.2, 1.5, 0.035, out, 18);
        thump(S, t + 1.85, 0.36, 70, 38, 0.45, out);
        burst(S, 'pink', t + 1.85, 0.18, 0.003, 0.35, out, 'lowpass', 400, 0.7);
        creak(S, t + 2.0, 0.5, 0.03, out, 120);
        break;
      }
      case 3: { // Wind Gallery: mirrored swishes of two wings, airy tail
        for (const side of [-1, 1]) {
          const p = S.ctx.createStereoPanner ? S.ctx.createStereoPanner() : null;
          let dest = out;
          if (p) { p.pan.setValueAtTime(side * 0.1, t); p.pan.linearRampToValueAtTime(side * 0.9, t + 1.3); p.connect(out); S.keep(p); dest = p; }
          sweep(S, 'pink', t + 0.1, 1.3, 0.3, 400, 1800, 0.8, dest, 0.5);
        }
        sweep(S, 'white', t + 0.6, 1.4, 0.09, 3000, 6000, 0.7, out, 0.3);
        metal(S, pelog(8), t + 1.2, 1.2, 0.06, out, { bright: 1.1 });
        break;
      }
      case 4: { // Sun Wheel: three rim sections engage, the wheel rolls aside
        for (const at of [0, 0.22, 0.44]) {
          burst(S, 'white', t + at, 0.14, 0.0005, 0.008, out, 'highpass', 3000, 0.7);
          metal(S, 520 + at * 200, t + at, 0.25, 0.04, out, { ombak: 0, bright: 0.6, strike: 0.4 });
        }
        const roll = gain(S, 0, out);
        swell(roll.gain, t + 0.6, 0.34, 0.3, 2.0, 0.6);
        const rm = gain(S, 0.6, filter(S, 'lowpass', 260, 0.8, roll));
        noise(S, 'brown', t + 0.6, t + 2.7, rm);
        const lf = lfo(S, rm.gain, 3.2, 0.4, t + 0.6, t + 2.7);
        lf.frequency.linearRampToValueAtTime(1.4, t + 2.6);
        break;
      }
      case 5: { // Lotus Vault: hub turns, petals retract with a high shimmer
        metal(S, 330, t, 0.5, 0.09, out, { ombak: 0, bright: 0.6 });
        for (let k = 0; k < 9; k++) {
          metal(S, pelog(6 + (k % 4)), t + 0.35 + k * 0.08, 0.7, 0.05, panner(S, Math.sin(k * 1.7) * 0.6, out), { bright: 1.15, strike: 0.1 });
        }
        sweep(S, 'white', t + 0.3, 1.6, 0.1, 2500, 7000, 0.6, out, 0.4);
        break;
      }
      case 6: { // River Steps: steps withdraw (three clunks), then the water curtain rushes and parts
        for (const at of [0, 0.3, 0.6]) thump(S, t + at, 0.18, 120, 70, 0.12, out);
        const w = gain(S, 0, out);
        swell(w.gain, t + 0.6, 0.2, 0.5, 2.0, 0.9);
        const b = filter(S, 'bandpass', 600, 0.5, w);
        b.frequency.setValueAtTime(600, t + 0.6);
        b.frequency.linearRampToValueAtTime(1800, t + 1.5);
        b.frequency.linearRampToValueAtTime(900, t + 2.6);
        noise(S, 'pink', t + 0.6, t + 2.7, b);
        sweep(S, 'white', t + 1.0, 1.4, 0.05, 2000, 5000, 0.6, out, 0.3);
        break;
      }
      default: { // Dawn Sanctuary: eight rising bells, then a low gong as the gate sinks
        for (let k = 0; k < 8; k++) {
          metal(S, pelog(k, BASE_HZ), t + k * 0.18, 1.1, 0.05, panner(S, -0.7 + k * 0.2, out), { bright: 1 });
        }
        gong(S, BASE_HZ / 4, t + 1.6, 0.12, out, 3.5);
        break;
      }
    }
  },

  finale(S) {
    const t = S.t, out = S.out;
    gong(S, BASE_HZ / 4, t, 0.12, out, 4);
    // fragments of the seal motifs, then a rich rolled chord
    const frag = [[0, 0.2], [2, 0.42], [4, 0.6], [5, 0.8], [7, 0.98], [9, 1.14]];
    frag.forEach(([d, at], k) => metal(S, pelog(d), t + at, 1.2, 0.045, panner(S, -0.5 + k * 0.2, out), { bright: 0.95 }));
    const chord = [0, 2, 4, 5, 7];
    chord.forEach((d, k) => metal(S, pelog(d, BASE_HZ / 2), t + 1.5 + k * 0.06, 2.2, 0.05, panner(S, -0.4 + k * 0.2, out), { bright: 0.9 }));
    for (let k = 0; k < 8; k++) bamboo(S, pelog(5 + (k % 5)), t + 1.5 + k * 0.09, 0.05, out, 0.25);
    drum(S, t + 1.5, 0.18, out, 'dug', 70);
    metal(S, pelog(10), t + 2.4, 1.4, 0.04, out, { bright: 1 });
  },

  whoosh(S) {
    const t = S.t, len = 3;
    let dest = S.out;
    if (S.ctx.createStereoPanner) {
      const p = S.ctx.createStereoPanner();
      p.pan.setValueAtTime(-0.6, t);
      p.pan.linearRampToValueAtTime(0.6, t + len);
      p.connect(S.out);
      S.keep(p);
      dest = p;
    }
    const g = gain(S, 0, dest);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.55, t + 1.1);
    g.gain.linearRampToValueAtTime(0.38, t + 2.0);
    g.gain.linearRampToValueAtTime(0, t + len);
    const b = filter(S, 'bandpass', 300, 0.6, g);
    b.frequency.setValueAtTime(300, t);
    b.frequency.exponentialRampToValueAtTime(1200, t + 1.2);
    b.frequency.exponentialRampToValueAtTime(420, t + len);
    noise(S, 'pink', t, t + len + 0.05, b);
  },
};

export const SFX_NAMES = Object.keys(SFX);
export { pick, rnd, clamp };
