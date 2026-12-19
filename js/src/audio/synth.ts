// Small synthesized UI sounds (Web Audio only: no files), ported from the studio's previous game: a soft woody tap for
// every button, a low falling "not yet" for a wrong answer, a two-note glass chime for a right one, a rising chime as
// each answer appears, and a three-note flourish when a reward lands; a rushing whoosh through each doorway between
// rooms, a soft bloop when a panel or button arrives, a bright tick for counting, a rising note per star and a pop for
// confetti. Each sound schedules its own nodes from `t` into `out` and lets them go when they end.
export type SynthName = 'tap' | 'wrong' | 'right' | 'gem' | 'badge' | 'whoosh' | 'bloop' | 'tick' | 'star' | 'pop'

const FLOOR = 0.0001
/** a five-note scale in cents above D4 (the chimes climb it) */
const SCALE = [0, 200, 400, 700, 900]
const note = (deg: number): number => 293.66 * Math.pow(2, Math.floor(deg / 5) + SCALE[((deg % 5) + 5) % 5] / 1200)

const noiseBufs = new WeakMap<BaseAudioContext, AudioBuffer>()
function whiteNoise(ctx: BaseAudioContext): AudioBuffer {
  let b = noiseBufs.get(ctx)
  if (!b) {
    b = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.3), ctx.sampleRate)
    const d = b.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
    noiseBufs.set(ctx, b)
  }
  return b
}

/** linear attack, exponential decay to silence */
function env(p: AudioParam, t: number, peak: number, a: number, d: number): void {
  p.setValueAtTime(FLOOR, t)
  p.linearRampToValueAtTime(Math.max(peak, FLOOR * 2), t + a)
  p.exponentialRampToValueAtTime(FLOOR, t + a + d)
}
function voice(ctx: BaseAudioContext, out: AudioNode, t: number, peak: number, a: number, d: number): GainNode {
  const g = ctx.createGain()
  env(g.gain, t, peak, a, d)
  g.connect(out)
  return g
}
function tone(ctx: BaseAudioContext, type: OscillatorType, f: number, t0: number, t1: number, dest: AudioNode): OscillatorNode {
  const o = ctx.createOscillator()
  o.type = type
  o.frequency.setValueAtTime(f, t0)
  o.connect(dest)
  o.start(t0); o.stop(t1)
  o.onended = () => o.disconnect()
  return o
}
function hiss(ctx: BaseAudioContext, t: number, len: number, type: BiquadFilterType, f: number, dest: AudioNode): void {
  const s = ctx.createBufferSource()
  s.buffer = whiteNoise(ctx)
  const fl = ctx.createBiquadFilter()
  fl.type = type; fl.frequency.value = f
  s.connect(fl).connect(dest)
  s.start(t); s.stop(t + len)
  s.onended = () => { s.disconnect(); fl.disconnect() }
}
function pan(ctx: BaseAudioContext, p: number, dest: AudioNode): AudioNode {
  const n = ctx.createStereoPanner()
  n.pan.value = p
  n.connect(dest)
  return n
}
/** a struck glass bar: inharmonic partials (1, 2.76, 5.4), a slow beat on the lowest pair, a soft strike */
function chime(ctx: BaseAudioContext, f: number, t: number, dur: number, amp: number, dest: AudioNode): void {
  ;[[1, 1], [2.76, 0.42], [5.4, 0.2]].forEach(([m, w], i) => {
    const d = dur / (1 + i * 1.7)
    const g = voice(ctx, dest, t, amp * w * (i === 0 ? 0.55 : 1), 0.003, d)
    tone(ctx, 'sine', f * m, t, t + d + 0.08, g)
    if (i === 0) tone(ctx, 'sine', f * m + 5, t, t + d + 0.08, g)
  })
  hiss(ctx, t, 0.04, 'bandpass', Math.min(f * 4, 9000), voice(ctx, dest, t, amp * 0.2, 0.001, 0.025))
}
/** a woody mallet: a short tone with a tiny pitch drop, an upper partial and a click */
function wood(ctx: BaseAudioContext, f: number, t: number, amp: number, dest: AudioNode, decay: number): void {
  const o = tone(ctx, 'sine', f * 1.035, t, t + decay + 0.06, voice(ctx, dest, t, amp, 0.002, decay))
  o.frequency.exponentialRampToValueAtTime(f, t + 0.014)
  tone(ctx, 'sine', f * 3.02, t, t + decay * 0.3 + 0.06, voice(ctx, dest, t, amp * 0.28, 0.001, decay * 0.22))
  hiss(ctx, t, 0.03, 'bandpass', 2600, voice(ctx, dest, t, amp * 0.3, 0.0005, 0.012))
}

/** play one sound at ctx time t into out; k: the step for 'gem' (0, 1, 2 ... climbs the scale) */
export function synth(ctx: BaseAudioContext, out: AudioNode, name: SynthName, t: number, k = 0): void {
  switch (name) {
    case 'tap': wood(ctx, 1380, t, 0.14, out, 0.06); break
    case 'wrong': {
      const lp = ctx.createBiquadFilter()
      lp.type = 'lowpass'; lp.frequency.value = 900; lp.Q.value = 0.7
      lp.connect(out)
      const o = tone(ctx, 'triangle', 220, t, t + 0.36, voice(ctx, lp, t, 0.2, 0.02, 0.3))
      o.frequency.linearRampToValueAtTime(196, t + 0.25)
      o.addEventListener('ended', () => lp.disconnect())
      wood(ctx, 147, t, 0.1, out, 0.2)
      break
    }
    case 'right': { // k: right first time in a row (0, 1, 2 ...): the chime climbs the scale with the streak
      const up = Math.min(k, 5)
      chime(ctx, note(7 + up), t, 0.8, 0.13, pan(ctx, -0.15, out))
      chime(ctx, note(9 + up), t + 0.11, 0.95, 0.13, pan(ctx, 0.15, out))
      break
    }
    case 'whoosh': { // air rushing past: band-passed noise sweeping up and away
      const src = ctx.createBufferSource()
      src.buffer = whiteNoise(ctx); src.loop = true
      const bp = ctx.createBiquadFilter()
      bp.type = 'bandpass'; bp.Q.value = 1.4
      bp.frequency.setValueAtTime(380, t)
      bp.frequency.exponentialRampToValueAtTime(2400, t + 0.42)
      const g = voice(ctx, out, t, 0.16, 0.16, 0.42)
      src.connect(bp).connect(g)
      src.start(t); src.stop(t + 0.7)
      src.onended = () => { src.disconnect(); bp.disconnect() }
      break
    }
    case 'bloop': {
      const o = tone(ctx, 'sine', 420, t, t + 0.18, voice(ctx, out, t, 0.11, 0.004, 0.12))
      o.frequency.exponentialRampToValueAtTime(760, t + 0.12)
      break
    }
    case 'tick': {
      const o = tone(ctx, 'triangle', 1320, t, t + 0.1, voice(ctx, out, t, 0.05, 0.002, 0.08))
      o.frequency.exponentialRampToValueAtTime(1760, t + 0.06)
      tone(ctx, 'sine', 1980, t, t + 0.16, voice(ctx, out, t, 0.03, 0.002, 0.14))
      break
    }
    case 'star': { // k: 0, 1, 2 rising
      const f = [784, 988, 1319][Math.min(k, 2)]
      tone(ctx, 'triangle', f, t, t + 0.4, voice(ctx, out, t, 0.12, 0.004, 0.35))
      chime(ctx, f * 2, t + 0.02, 0.5, 0.05, out)
      break
    }
    case 'pop':
      hiss(ctx, t, 0.06, 'bandpass', 1800, voice(ctx, out, t, 0.14, 0.001, 0.05))
      wood(ctx, 660, t, 0.06, out, 0.05)
      break
    case 'gem': {
      const f = note(10 + Math.min(k, 9))
      tone(ctx, 'sine', f, t, t + 0.3, voice(ctx, out, t, 0.13, 0.002, 0.22))
      tone(ctx, 'triangle', f * 2.01, t + 0.015, t + 0.2, voice(ctx, out, t + 0.015, 0.05, 0.002, 0.14))
      hiss(ctx, t, 0.03, 'highpass', 6000, voice(ctx, out, t, 0.03, 0.001, 0.03))
      break
    }
    case 'badge':
      ;[7, 9, 12].forEach((dg, i) => chime(ctx, note(dg), t + i * 0.09, 1.1, 0.16, out))
      tone(ctx, 'sine', note(17), t + 0.27, t + 0.95, voice(ctx, out, t + 0.27, 0.06, 0.002, 0.6))
      break
  }
}
