// An original 96 BPM instrumental bed, synthesised live: a muted off-beat pluck, a soft low note, filtered wind and
// a light tick. Percussion eases in during travel and out while thinking. Notes are scheduled a little ahead from
// the main loop (no timers). Incidental pulses can be quantised to the next beat; gameplay responses never wait.
// Also here: the short musical one-shots (title glass note, mission pulse, per-gate success figures, rotor swish,
// rail notes, shutter hum, the R7 pedal and the finale chord).
import type { AudioSys } from './audio.ts'

const BPM = 96
const BEAT = 60 / BPM
const STEP = BEAT / 4
const hz = (m: number) => 440 * Math.pow(2, (m - 69) / 12)
// four bars in D: Dmaj9, Bm7, Gmaj7, A6sus  (pluck tones, bass root)
const BARS = [
  { tones: [74, 78, 81, 85, 76], root: 38 },
  { tones: [71, 74, 78, 81, 73], root: 35 },
  { tones: [67, 71, 74, 78, 81], root: 43 },
  { tones: [69, 74, 76, 78, 81], root: 33 },
]
export type MusicMode = 'off' | 'title' | 'intro' | 'travel' | 'think' | 'hush' | 'finale'
type Layer = 'pluck' | 'bass' | 'tick' | 'wind' | 'pedal'
const LEVELS: Record<MusicMode, Record<Layer, number>> = {
  off: { pluck: 0, bass: 0, tick: 0, wind: 0, pedal: 0 },
  title: { pluck: 0.55, bass: 0, tick: 0, wind: 0.5, pedal: 0 },
  intro: { pluck: 0.7, bass: 0.45, tick: 0.25, wind: 0.5, pedal: 0 },
  travel: { pluck: 1, bass: 1, tick: 1, wind: 0.6, pedal: 0 },
  think: { pluck: 0.42, bass: 0.4, tick: 0, wind: 0.45, pedal: 0 },
  hush: { pluck: 0, bass: 0, tick: 0, wind: 0.3, pedal: 0 },
  finale: { pluck: 0, bass: 0, tick: 0, wind: 0.18, pedal: 0 },
}

export class Music {
  private ctx: AudioContext | null = null
  private out: GainNode | null = null
  private layers = {} as Record<Layer, GainNode>
  private noise: AudioBuffer | null = null
  private wind: AudioBufferSourceNode | null = null
  private windFilter: BiquadFilterNode | null = null
  private next = 0
  private step = 0
  mode: MusicMode = 'off'
  /** 0..6 during runs (density grows), -1 otherwise */
  run = -1
  private pedalOsc: OscillatorNode | null = null

  constructor(private audio: AudioSys) {}

  private init(): boolean {
    if (this.ctx) return true
    const ctx = this.audio.ctx, bus = this.audio.bus('music')
    if (!ctx || !bus) return false
    this.ctx = ctx
    this.out = ctx.createGain()
    this.out.gain.value = 1
    this.out.connect(bus)
    for (const l of ['pluck', 'bass', 'tick', 'wind', 'pedal'] as Layer[]) { const g = ctx.createGain(); g.gain.value = 0; g.connect(this.out); this.layers[l] = g }
    const n = ctx.sampleRate * 2
    this.noise = ctx.createBuffer(1, n, ctx.sampleRate)
    const d = this.noise.getChannelData(0)
    let b = 0
    for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1; b = 0.97 * b + 0.03 * w; d[i] = w * 0.35 + b * 2.2 }
    // the wind: looping noise through a slowly wandering band-pass
    this.wind = ctx.createBufferSource()
    this.wind.buffer = this.noise
    this.wind.loop = true
    this.windFilter = ctx.createBiquadFilter()
    this.windFilter.type = 'bandpass'
    this.windFilter.frequency.value = 520
    this.windFilter.Q.value = 0.8
    const wg = ctx.createGain()
    wg.gain.value = 0.22
    this.wind.connect(this.windFilter).connect(wg).connect(this.layers.wind)
    this.wind.start()
    this.next = ctx.currentTime + 0.12
    return true
  }

  setMode(mode: MusicMode, fade = 1.2): void {
    this.mode = mode
    if (!this.init()) return
    const ctx = this.ctx!, t = ctx.currentTime
    for (const l of Object.keys(this.layers) as Layer[]) {
      const g = this.layers[l].gain
      g.cancelScheduledValues(t)
      g.setValueAtTime(g.value, t)
      g.linearRampToValueAtTime(LEVELS[mode][l], t + Math.max(0.02, fade))
    }
    if (mode !== 'travel') this.pedal(false)
  }
  /** time of the next beat (for incidental pulses) */
  nextBeat(): number {
    if (!this.ctx) return 0
    const t = this.ctx.currentTime
    const sinceStep = this.step % 4
    let nb = this.next + (sinceStep === 0 ? 0 : (4 - sinceStep) * STEP)
    while (nb < t) nb += BEAT
    return nb
  }

  /** call every frame: schedules the bed about 0.2 s ahead */
  update(): void {
    if (!this.ctx || this.mode === 'off' || this.ctx.state !== 'running') return
    const now = this.ctx.currentTime
    if (this.next < now - 0.5) this.next = now + 0.05 // resumed after a pause: no burst of late notes
    while (this.next < now + 0.2) {
      this.schedule(this.step, this.next)
      this.next += STEP
      this.step++
    }
    if (this.windFilter) this.windFilter.frequency.setTargetAtTime(420 + 260 * Math.sin(now * 0.21) + 120 * Math.sin(now * 0.53), now, 0.5)
  }

  private schedule(step: number, t: number): void {
    const s = step % 16, bar = BARS[Math.floor(step / 16) % 4]
    const m = this.mode, r = this.run
    if (m === 'title') {
      if (s === 0 || s === 6 || s === 10) this.pluck(hz(bar.tones[(s / 2 + Math.floor(step / 16)) % 5] - (s === 0 ? 12 : 0)), t, 0.16, 0.5)
      return
    }
    if (m === 'hush' || m === 'finale') return
    // off-beat plucks (the "and" of each beat); fills appear from run 3
    if (s % 4 === 2) this.pluck(hz(bar.tones[(s / 2 + step) % 5]), t, 0.2, 0.32)
    if (r >= 3 && (s === 7 || s === 15) && m === 'travel') this.pluck(hz(bar.tones[(step >> 4) % 5] + 12), t, 0.1, 0.22)
    if (s === 0 && r !== 0) this.bass(hz(bar.root), t, BEAT * 2.6)
    if (s === 8 && r >= 4 && m === 'travel') this.bass(hz(bar.root + 7), t, BEAT * 1.6, 0.6)
    // light tick on the eighths, accented off-beats
    if (s % 2 === 0) this.tick(t, s % 4 === 2 ? 0.5 : 0.22)
  }

  // ---------- voices ----------
  private pluck(f: number, t: number, gain: number, decay: number, dest: AudioNode = this.layers.pluck): void {
    const ctx = this.ctx!
    const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = f
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.6
    lp.frequency.setValueAtTime(Math.min(4200, f * 4), t); lp.frequency.exponentialRampToValueAtTime(Math.max(300, f * 0.9), t + decay)
    const g = ctx.createGain()
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0008, t + decay)
    o.connect(lp).connect(g).connect(dest)
    o.start(t); o.stop(t + decay + 0.02)
    o.onended = () => { o.disconnect(); lp.disconnect(); g.disconnect() }
  }
  private bass(f: number, t: number, dur: number, gain = 1): void {
    const ctx = this.ctx!
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f
    const o2 = ctx.createOscillator(); o2.type = 'triangle'; o2.frequency.value = f * 2
    const g2 = ctx.createGain(); g2.gain.value = 0.12
    const g = ctx.createGain()
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.32 * gain, t + 0.07); g.gain.setTargetAtTime(0, t + dur * 0.6, dur * 0.25)
    o.connect(g); o2.connect(g2).connect(g); g.connect(this.layers.bass)
    o.start(t); o2.start(t); o.stop(t + dur + 0.6); o2.stop(t + dur + 0.6)
    o.onended = () => { o.disconnect(); o2.disconnect(); g.disconnect(); g2.disconnect() }
  }
  private tick(t: number, gain: number): void {
    const ctx = this.ctx!
    const src = ctx.createBufferSource(); src.buffer = this.noise!
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 7000
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.09 * gain, t); g.gain.exponentialRampToValueAtTime(0.0005, t + 0.03)
    src.connect(hp).connect(g).connect(this.layers.tick)
    src.start(t, Math.random() * 1.5, 0.05)
    src.onended = () => { src.disconnect(); hp.disconnect(); g.disconnect() }
  }
  /** a bell-like note on the UI bus (with the short echo) */
  private bell(m: number, t: number, gain: number, decay = 1.1): void {
    const ctx = this.ctx!, bus = this.audio.bus('ui')!, echo = this.audio.echoSend()
    const f = hz(m)
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f
    const o2 = ctx.createOscillator(); o2.type = 'sine'; o2.frequency.value = f * 2.76
    const g2 = ctx.createGain(); g2.gain.value = 0.18
    const g = ctx.createGain()
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0006, t + decay)
    o.connect(g); o2.connect(g2).connect(g)
    g.connect(bus)
    if (echo) { const e = ctx.createGain(); e.gain.value = 0.25; g.connect(e).connect(echo) }
    o.start(t); o2.start(t); o.stop(t + decay + 0.05); o2.stop(t + decay + 0.05)
    o.onended = () => { o.disconnect(); o2.disconnect(); g.disconnect(); g2.disconnect() }
  }
  private ok(): boolean { return this.init() && !this.audio.muted && this.ctx!.state === 'running' }

  /** S01: the short glass note on Play */
  glassNote(): void { if (!this.ok()) return; const t = this.ctx!.currentTime; this.bell(88, t, 0.22, 1.4); this.bell(95, t + 0.05, 0.1, 1.0) }
  /** the gate system's soft two-note pulse on the beat (before its line) */
  missionPulse(): void { if (!this.ok()) return; const t = Math.max(this.ctx!.currentTime, this.nextBeat()); this.bell(69, t, 0.16, 0.9); this.bell(74, t + BEAT, 0.16, 1.1) }
  /** R2: a soft bass note when the first double volley is earned */
  softBass(): void { if (!this.ok()) return; this.bass(hz(26), this.ctx!.currentTime + 0.01, 1.8, 1.3) }
  /** a light pulse quantised to the next beat (first refill, banked boost) */
  /** a door puzzle solved: four bells rising */
  solved(): void { if (!this.ok()) return; const t = this.ctx!.currentTime + 0.01; [81, 85, 88, 93].forEach((m, i) => this.bell(m, t + i * 0.085, 0.16, 0.9)) }
  /** a lone broken gem grows back: two falling bells */
  beatPing(m = 86): void { if (!this.ok()) return; this.bell(m, this.nextBeat(), 0.08, 0.5) }
  /** the success figure for gate g (0..7); never delayed to the beat */
  success(g: number): void {
    if (!this.ok()) return
    const t = this.ctx!.currentTime + 0.18
    const P = (m: number, dt: number, gain = 0.2, dec = 0.7) => this.bell(m, t + dt, gain, dec)
    switch (g) {
      case 0: P(81, 0); P(85, 0.12); P(88, 0.24); break // three light plucks as the glints meet
      case 1: P(81, 0, 0.18, 0.9); P(81, 0.32, 0.18, 0.9); P(86, 0.34, 0.1, 1.0); break // two answering chimes
      case 2: P(74, 0, 0.16, 1.6); P(86, 0.08, 0.1, 1.4); P(93, 0.16, 0.06, 1.2); break // a single rising harmonic
      case 3: P(78, 0, 0.18); P(78, 0.17, 0.18); break // a paired pluck
      case 4: P(76, 0, 0.14, 0.4); P(79, 0.2, 0.14, 0.4); P(83, 0.4, 0.16, 0.6); break // three soft taps
      case 5: P(74, 0, 0.12, 1.4); P(79, 0, 0.1, 1.4); P(81, 0, 0.1, 1.2); P(78, 0.45, 0.14, 1.6); break // suspended, resolving
      case 6: P(74, 0, 0.16, 0.6); P(78, 0.18, 0.16, 0.6); P(81, 0.36, 0.2, 1.0); break // three-tone rising figure
      default: P(86, 0, 0.16, 1.5); P(90, 0.1, 0.12, 1.5); P(93, 0.2, 0.1, 1.8) // facet eight lights
    }
  }
  /** the gate arrival cue */
  arrive(): void { if (!this.ok()) return; this.bell(69, this.ctx!.currentTime + 0.02, 0.1, 0.8) }
  /** rotor air swish, panned to the arm */
  swish(pan: number): void {
    if (!this.ok()) return
    const ctx = this.ctx!, t = ctx.currentTime
    const src = ctx.createBufferSource(); src.buffer = this.noise!
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.6
    bp.frequency.setValueAtTime(700, t); bp.frequency.exponentialRampToValueAtTime(2600, t + 0.16); bp.frequency.exponentialRampToValueAtTime(900, t + 0.32)
    const g = ctx.createGain()
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.5, t + 0.1); g.gain.exponentialRampToValueAtTime(0.001, t + 0.34)
    const p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan))
    src.connect(bp).connect(g).connect(p).connect(this.audio.bus('sfx')!)
    src.start(t, Math.random(), 0.4)
    src.onended = () => { src.disconnect(); bp.disconnect(); g.disconnect(); p.disconnect() }
  }
  /** R4: two quiet pitched rail sounds, alternating */
  railNote(k: number, pan: number): void {
    if (!this.ok()) return
    const ctx = this.ctx!, t = ctx.currentTime
    const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = k % 2 ? 196 : 147
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = k % 2 ? 1180 : 880; bp.Q.value = 6
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.06, t + 0.05); g.gain.exponentialRampToValueAtTime(0.001, t + 0.7)
    const p = ctx.createStereoPanner(); p.pan.value = pan
    o.connect(bp).connect(g).connect(p).connect(this.audio.bus('sfx')!)
    o.start(t); o.stop(t + 0.75)
    o.onended = () => { o.disconnect(); bp.disconnect(); g.disconnect(); p.disconnect() }
  }
  /** R3: a light bearing hum that follows the shutter (returns a controller) */
  hum(): { set(x: number, near: number): void; stop(): void } | null {
    if (!this.init()) return null
    const ctx = this.ctx!
    const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 62
    const o2 = ctx.createOscillator(); o2.type = 'sine'; o2.frequency.value = 124.5
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 260
    const g = ctx.createGain(); g.gain.value = 0
    const p = ctx.createStereoPanner()
    o.connect(lp); o2.connect(lp); lp.connect(g).connect(p).connect(this.audio.bus('sfx')!)
    o.start(); o2.start()
    let stopped = false
    return {
      set: (x: number, near: number) => {
        if (stopped) return
        const t = ctx.currentTime
        p.pan.setTargetAtTime(Math.max(-1, Math.min(1, x / 3)), t, 0.05)
        g.gain.setTargetAtTime(0.05 * near, t, 0.1)
        o.frequency.setTargetAtTime(60 + Math.abs(x) * 3, t, 0.1)
      },
      stop: () => {
        if (stopped) return
        stopped = true
        const t = ctx.currentTime
        g.gain.setTargetAtTime(0, t, 0.08)
        o.stop(t + 0.5); o2.stop(t + 0.5)
        o.onended = () => { o.disconnect(); o2.disconnect(); lp.disconnect(); g.disconnect(); p.disconnect() }
      },
    }
  }
  /** R7: a quiet high pedal note until the rotor clears */
  pedal(on: boolean): void {
    if (!this.init()) return
    const ctx = this.ctx!, t = ctx.currentTime, g = this.layers.pedal.gain
    g.cancelScheduledValues(t)
    g.setValueAtTime(g.value, t)
    if (on) {
      if (!this.pedalOsc) {
        const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = hz(81)
        const v = ctx.createOscillator(); v.frequency.value = 4.2
        const vg = ctx.createGain(); vg.gain.value = 2.2
        v.connect(vg).connect(o.frequency)
        const og = ctx.createGain(); og.gain.value = 0.05
        o.connect(og).connect(this.layers.pedal)
        o.start(); v.start()
        this.pedalOsc = o
        o.onended = () => { o.disconnect(); v.stop(); v.disconnect(); vg.disconnect(); og.disconnect() }
      }
      g.linearRampToValueAtTime(1, t + 1.5)
    } else {
      g.linearRampToValueAtTime(0, t + 1.6)
      const o = this.pedalOsc
      this.pedalOsc = null
      if (o) o.stop(t + 1.7)
    }
  }
  /** S20: wind softens into a warm sustained chord */
  finaleChord(): void {
    if (!this.ok()) return
    const ctx = this.ctx!, t = ctx.currentTime
    for (const [m, a] of [[50, 0.12], [57, 0.1], [66, 0.08], [69, 0.06], [76, 0.05]] as [number, number][]) {
      const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = hz(m)
      const o2 = ctx.createOscillator(); o2.type = 'sine'; o2.frequency.value = hz(m) * 1.003
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400
      const g = ctx.createGain()
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(a, t + 1.2); g.gain.setTargetAtTime(0, t + 3.6, 1.4)
      o.connect(lp); o2.connect(lp); lp.connect(g).connect(this.audio.bus('music')!)
      o.start(t); o2.start(t); o.stop(t + 9); o2.stop(t + 9)
      o.onended = () => { o.disconnect(); o2.disconnect(); lp.disconnect(); g.disconnect() }
    }
  }
  // ---------- propulsion, hall machinery, glass resonance (all synthesized here) ----------
  /** the drone's propulsion: two detuned low saws and a filtered noise whine; set(speed 0..1, pan) every frame */
  drone(pitch = 1): { set(speed: number, pan: number): void; stop(): void } | null {
    if (!this.init()) return null
    const ctx = this.ctx!, bus = this.audio.bus('sfx')!
    const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 74 * pitch
    const o2 = ctx.createOscillator(); o2.type = 'sawtooth'; o2.frequency.value = 74.6 * pitch
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 320; lp.Q.value = 0.7
    const n = ctx.createBufferSource(); n.buffer = this.noise!; n.loop = true
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1400; bp.Q.value = 2.5
    const ng = ctx.createGain(); ng.gain.value = 0.25
    const g = ctx.createGain(); g.gain.value = 0
    const p = ctx.createStereoPanner()
    o.connect(lp); o2.connect(lp); n.connect(bp).connect(ng).connect(lp)
    lp.connect(g).connect(p).connect(bus)
    o.start(); o2.start(); n.start()
    let stopped = false
    return {
      set: (speed: number, pan: number) => {
        if (stopped) return
        const t = ctx.currentTime, k = Math.max(0, Math.min(1, speed))
        g.gain.setTargetAtTime(0.035 + 0.05 * k, t, 0.2)
        o.frequency.setTargetAtTime((70 + 26 * k) * pitch, t, 0.3); o2.frequency.setTargetAtTime((70.7 + 26.4 * k) * pitch, t, 0.3)
        lp.frequency.setTargetAtTime((260 + 900 * k) * Math.sqrt(pitch), t, 0.3)
        bp.frequency.setTargetAtTime(1100 + 1400 * k, t, 0.3)
        p.pan.setTargetAtTime(Math.max(-0.6, Math.min(0.6, pan)), t, 0.3)
      },
      stop: () => {
        if (stopped) return
        stopped = true
        const t = ctx.currentTime
        g.gain.setTargetAtTime(0, t, 0.25)
        o.stop(t + 1.4); o2.stop(t + 1.4); n.stop(t + 1.4)
        o.onended = () => { o.disconnect(); o2.disconnect(); n.disconnect(); lp.disconnect(); bp.disconnect(); ng.disconnect(); g.disconnect(); p.disconnect() }
      },
    }
  }
  private hallNode: { g: GainNode; src: AudioBufferSourceNode; o: OscillatorNode } | null = null
  /** distant machinery in the hall: a low, slowly beating rumble (fades in and out) */
  machinery(on: boolean): void {
    if (!this.init()) return
    const ctx = this.ctx!, t = ctx.currentTime
    if (on && !this.hallNode) {
      const src = ctx.createBufferSource(); src.buffer = this.noise!; src.loop = true
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 140
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = 41
      const og = ctx.createGain(); og.gain.value = 0.18
      const lfo = ctx.createOscillator(); lfo.frequency.value = 0.31
      const lg = ctx.createGain(); lg.gain.value = 0.25
      const g = ctx.createGain(); g.gain.value = 0
      lfo.connect(lg).connect(g.gain)
      src.connect(lp).connect(g); o.connect(og).connect(g)
      g.connect(this.audio.bus('sfx')!)
      src.start(); o.start(); lfo.start()
      g.gain.setTargetAtTime(0.5, t, 0.8)
      this.hallNode = { g, src, o }
      o.onended = () => { src.disconnect(); lp.disconnect(); o.disconnect(); og.disconnect(); lfo.stop(); lfo.disconnect(); lg.disconnect(); g.disconnect() }
    } else if (!on && this.hallNode) {
      const h = this.hallNode
      this.hallNode = null
      h.g.gain.cancelScheduledValues(t)
      h.g.gain.setTargetAtTime(0, t, 0.5)
      h.src.stop(t + 2.5); h.o.stop(t + 2.5)
    }
  }
  /** glass resonance as the drone passes a monolith: two bell partials, panned */
  resonance(pan: number): void {
    if (!this.ok()) return
    const t = this.ctx!.currentTime
    this.bell(pan < 0 ? 83 : 86, t, 0.05, 2.2)
    this.bell(pan < 0 ? 90 : 93, t + 0.03, 0.03, 1.8)
  }

  // ---------- the chambers ----------
  /** gravity charging as a chamber turns: a low energy pulse swelling under a rising wash of air (dur s) */
  gravityCharge(dur: number, gain = 1): void {
    if (!this.ok()) return
    const ctx = this.ctx!, t = ctx.currentTime, bus = this.audio.bus('sfx')!
    const o = ctx.createOscillator(); o.type = 'sine'
    o.frequency.setValueAtTime(38, t); o.frequency.linearRampToValueAtTime(62, t + dur * 0.6); o.frequency.linearRampToValueAtTime(44, t + dur)
    const lfo = ctx.createOscillator(); lfo.frequency.value = 3.2
    const lg = ctx.createGain(); lg.gain.value = 0.08 * gain
    const og = ctx.createGain(); og.gain.setValueAtTime(0, t); og.gain.linearRampToValueAtTime(0.22 * gain, t + dur * 0.35); og.gain.linearRampToValueAtTime(0, t + dur)
    lfo.connect(lg).connect(og.gain)
    const n = ctx.createBufferSource(); n.buffer = this.noise!; n.loop = true
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.2
    bp.frequency.setValueAtTime(300, t); bp.frequency.exponentialRampToValueAtTime(1800, t + dur * 0.6); bp.frequency.exponentialRampToValueAtTime(500, t + dur)
    const ng = ctx.createGain(); ng.gain.setValueAtTime(0, t); ng.gain.linearRampToValueAtTime(0.09 * gain, t + dur * 0.4); ng.gain.linearRampToValueAtTime(0, t + dur)
    o.connect(og).connect(bus); n.connect(bp).connect(ng).connect(bus)
    o.start(t); lfo.start(t); n.start(t)
    o.stop(t + dur + 0.05); lfo.stop(t + dur + 0.05); n.stop(t + dur + 0.05)
    o.onended = () => { for (const x of [o, lfo, lg, og, n, bp, ng]) x.disconnect() }
  }
  /** the air past the drone as it rolls: a long swell of wind panned round the turn (dur s) */
  rollWind(dur: number, gain = 1): void {
    if (!this.ok()) return
    const ctx = this.ctx!, t = ctx.currentTime, bus = this.audio.bus('sfx')!
    const n = ctx.createBufferSource(); n.buffer = this.noise!; n.loop = true
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 0.9
    bp.frequency.setValueAtTime(500, t); bp.frequency.exponentialRampToValueAtTime(1500, t + dur * 0.5); bp.frequency.exponentialRampToValueAtTime(600, t + dur)
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.12 * gain, t + dur * 0.5); g.gain.linearRampToValueAtTime(0, t + dur)
    const p = ctx.createStereoPanner()
    p.pan.setValueAtTime(-0.6, t); p.pan.linearRampToValueAtTime(0.6, t + dur * 0.5); p.pan.linearRampToValueAtTime(-0.2, t + dur)
    n.connect(bp).connect(g).connect(p).connect(bus)
    n.start(t); n.stop(t + dur + 0.05)
    n.onended = () => { for (const x of [n, bp, g, p]) x.disconnect() }
  }

  // ---------- gate mechanics (each phase of a release has its own sound) ----------
  /** latch: a short metallic clack with a low knock; servo: the keys sinking; trace: the light running into the
   *  latches; shimmer: the crystal wall's tiles leaving (dur s, rising or falling); settle: the last tile gone */
  mech(kind: 'latch' | 'servo' | 'trace' | 'shimmer' | 'settle', dur = 1.3, up = true, gain = 1): void {
    if (!this.ok()) return
    const ctx = this.ctx!, t = ctx.currentTime, bus = this.audio.bus('sfx')!
    const done: AudioNode[] = []
    const end = (o: AudioScheduledSourceNode, stopAt: number) => { o.stop(stopAt); o.onended = () => { for (const n of done) n.disconnect() } }
    if (kind === 'latch' || kind === 'settle') {
      const src = ctx.createBufferSource(); src.buffer = this.noise!
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = kind === 'latch' ? 2400 : 900; bp.Q.value = 3
      const g = ctx.createGain(); g.gain.setValueAtTime(0.32 * gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + (kind === 'latch' ? 0.07 : 0.16))
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(kind === 'latch' ? 150 : 70, t); o.frequency.exponentialRampToValueAtTime(48, t + 0.12)
      const og = ctx.createGain(); og.gain.setValueAtTime(0.26 * gain, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.18)
      src.connect(bp).connect(g).connect(bus); o.connect(og).connect(bus)
      done.push(src, bp, g, o, og)
      src.start(t, Math.random(), 0.2); o.start(t); end(o, t + 0.22)
      return
    }
    if (kind === 'servo') {
      const o = ctx.createOscillator(); o.type = 'square'; o.frequency.setValueAtTime(420, t); o.frequency.exponentialRampToValueAtTime(190, t + 0.16)
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1200
      const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.04 * gain, t + 0.02); g.gain.exponentialRampToValueAtTime(0.001, t + 0.18)
      o.connect(lp).connect(g).connect(bus)
      done.push(o, lp, g)
      o.start(t); end(o, t + 0.2)
      return
    }
    if (kind === 'trace') {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(900, t); o.frequency.exponentialRampToValueAtTime(2600, t + 0.2)
      const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.05 * gain, t + 0.03); g.gain.exponentialRampToValueAtTime(0.001, t + 0.24)
      o.connect(g).connect(bus)
      done.push(o, g)
      o.start(t); end(o, t + 0.26)
      return
    }
    // the shimmer: the crystal tiles leaving, a bright wash of glass grain sweeping up (or down) over the move
    const n = ctx.createBufferSource(); n.buffer = this.noise!; n.loop = true
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 4
    const f0 = up ? 2600 : 5200, f1 = up ? 5200 : 2600
    bp.frequency.setValueAtTime(f0, t); bp.frequency.exponentialRampToValueAtTime(f1, t + dur)
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.07 * gain, t + 0.15); g.gain.setValueAtTime(0.07 * gain, t + dur * 0.7); g.gain.linearRampToValueAtTime(0, t + dur + 0.1)
    n.connect(bp).connect(g).connect(bus)
    done.push(n, bp, g)
    n.start(t)
    end(n, t + dur + 0.15)
  }

  // ---------- the opening story (js/src/game/intro.ts): all synthesized, all on the effects bus (ducked under speech)
  /** a held bed: a low hum, a rumble or a wind; set(level 0..1, tone 0..1) eases toward it; stop() fades it out */
  private bed(kind: 'hum' | 'pull' | 'wind'): { set(level: number, tone?: number): void; stop(): void } | null {
    if (!this.init()) return null
    const ctx = this.ctx!, bus = this.audio.bus('sfx')!
    const g = ctx.createGain(); g.gain.value = 0
    const nodes: AudioNode[] = [g]
    const srcs: AudioScheduledSourceNode[] = []
    let filt: BiquadFilterNode | null = null
    if (kind === 'hum') {
      // the drone's cabin: two soft sines a fifth apart, slowly beating, and a breath of filtered air
      for (const [f, a] of [[55, 0.5], [82.6, 0.25], [110.4, 0.12]] as [number, number][]) {
        const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f
        const og = ctx.createGain(); og.gain.value = a
        o.connect(og).connect(g); nodes.push(o, og); srcs.push(o)
      }
      const n = ctx.createBufferSource(); n.buffer = this.noise!; n.loop = true
      filt = ctx.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = 600
      const ng = ctx.createGain(); ng.gain.value = 0.12
      n.connect(filt).connect(ng).connect(g); nodes.push(n, filt, ng); srcs.push(n)
    } else if (kind === 'pull') {
      // the portal's pull: a sub rumble and a dark rolling noise
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = 34
      const lfo = ctx.createOscillator(); lfo.frequency.value = 0.7
      const lg = ctx.createGain(); lg.gain.value = 3
      lfo.connect(lg).connect(o.frequency)
      const og = ctx.createGain(); og.gain.value = 0.9
      o.connect(og).connect(g)
      const n = ctx.createBufferSource(); n.buffer = this.noise!; n.loop = true
      filt = ctx.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = 180; filt.Q.value = 1.2
      const ng = ctx.createGain(); ng.gain.value = 0.7
      n.connect(filt).connect(ng).connect(g)
      nodes.push(o, lfo, lg, og, n, filt, ng); srcs.push(o, lfo, n)
    } else {
      // open air: wind through a slowly wandering band
      const n = ctx.createBufferSource(); n.buffer = this.noise!; n.loop = true
      filt = ctx.createBiquadFilter(); filt.type = 'bandpass'; filt.frequency.value = 700; filt.Q.value = 0.7
      const ng = ctx.createGain(); ng.gain.value = 0.5
      n.connect(filt).connect(ng).connect(g); nodes.push(n, filt, ng); srcs.push(n)
    }
    g.connect(bus)
    for (const x of srcs) x.start()
    let stopped = false
    const peak = kind === 'hum' ? 0.09 : kind === 'pull' ? 0.22 : 0.08
    return {
      set: (level: number, tone = 0.5) => {
        if (stopped) return
        const t = ctx.currentTime
        g.gain.setTargetAtTime(peak * Math.max(0, Math.min(1, level)), t, 0.25)
        if (filt) filt.frequency.setTargetAtTime(kind === 'hum' ? 300 + 700 * tone : kind === 'pull' ? 90 + 260 * tone : 380 + 900 * tone, t, 0.4)
      },
      stop: () => {
        if (stopped) return
        stopped = true
        const t = ctx.currentTime
        g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(0, t, 0.3)
        for (const x of srcs) x.stop(t + 1.8)
        srcs[0].onended = () => { for (const nd of nodes) nd.disconnect() }
      },
    }
  }
  cabinHum(): ReturnType<Music['bed']> { return this.bed('hum') }
  pullBed(): ReturnType<Music['bed']> { return this.bed('pull') }
  windBed(): ReturnType<Music['bed']> { return this.bed('wind') }
  /** a short shaped noise: a band sweeping f0 -> f1 over dur, panned */
  private sweep(f0: number, f1: number, dur: number, gain: number, pan = 0, q = 1.4): void {
    if (!this.ok()) return
    const ctx = this.ctx!, t = ctx.currentTime, bus = this.audio.bus('sfx')!
    const n = ctx.createBufferSource(); n.buffer = this.noise!
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = q
    bp.frequency.setValueAtTime(f0, t); bp.frequency.exponentialRampToValueAtTime(f1, t + dur)
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + dur * 0.45); g.gain.exponentialRampToValueAtTime(0.0008, t + dur)
    const p = ctx.createStereoPanner(); p.pan.setValueAtTime(Math.max(-1, Math.min(1, pan)), t)
    n.connect(bp).connect(g).connect(p).connect(bus)
    n.start(t, Math.random(), dur + 0.1)
    n.onended = () => { for (const x of [n, bp, g, p]) x.disconnect() }
  }
  /** a small motor passing from one side to the other (Pip coming into frame) */
  motorPass(pan0: number, pan1: number, dur = 1.6): void {
    if (!this.ok()) return
    const ctx = this.ctx!, t = ctx.currentTime, bus = this.audio.bus('sfx')!
    const o = ctx.createOscillator(); o.type = 'sawtooth'
    o.frequency.setValueAtTime(150, t); o.frequency.linearRampToValueAtTime(128, t + dur)
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(500, t); lp.frequency.linearRampToValueAtTime(1400, t + dur * 0.5); lp.frequency.linearRampToValueAtTime(600, t + dur)
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.05, t + dur * 0.5); g.gain.linearRampToValueAtTime(0.0, t + dur)
    const p = ctx.createStereoPanner(); p.pan.setValueAtTime(pan0, t); p.pan.linearRampToValueAtTime(pan1, t + dur)
    o.connect(lp).connect(g).connect(p).connect(bus)
    o.start(t); o.stop(t + dur + 0.05)
    o.onended = () => { for (const x of [o, lp, g, p]) x.disconnect() }
    this.sweep(900, 2400, dur, 0.05, pan1)
  }
  /** tiny servo clicks (the gimbal turning) */
  servo(gain = 0.6): void { this.mech('servo', 0, true, gain) }
  /** a dry scanner blip (k: 0 the scan, 1 the focus click) */
  blip(k = 0): void {
    if (!this.ok()) return
    const ctx = this.ctx!, t = ctx.currentTime, bus = this.audio.bus('sfx')!
    const o = ctx.createOscillator(); o.type = k ? 'square' : 'sine'; o.frequency.setValueAtTime(k ? 2600 : 1760, t); o.frequency.exponentialRampToValueAtTime(k ? 1900 : 1500, t + 0.05)
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 4200
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(k ? 0.035 : 0.05, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0005, t + (k ? 0.03 : 0.07))
    o.connect(lp).connect(g).connect(bus)
    o.start(t); o.stop(t + 0.09)
    o.onended = () => { for (const x of [o, lp, g]) x.disconnect() }
  }
  /** a soft sweep of the scanning fan */
  scanSweep(dur = 1.2, pan = 0): void { this.sweep(1800, 4200, dur, 0.035, pan, 3) }
  /** a distant scan reply (the three points answer, rising) */
  reply(k: number): void {
    if (!this.ok()) return
    const t = this.ctx!.currentTime
    this.bell([86, 90, 93][k % 3], t, 0.07, 1.6)
    this.bell([98, 102, 105][k % 3], t + 0.02, 0.025, 0.9)
  }
  /** a delicate glass resonance (the last facet seating) */
  seat(): void { if (!this.ok()) return; const t = this.ctx!.currentTime; this.bell(81, t, 0.08, 3.2); this.bell(88, t + 0.04, 0.05, 2.8); this.bell(100, t + 0.08, 0.025, 2.2) }
  /** a near facet sweeping past the lens */
  whoosh(pan = 0): void { this.sweep(300, 2400, 0.5, 0.12, pan, 0.9) }
  /** a single glass shimmer in open air */
  shimmer(): void { if (!this.ok()) return; const t = this.ctx!.currentTime; [93, 97, 100, 105].forEach((m, i) => this.bell(m, t + i * 0.06, 0.035, 1.4)); this.sweep(4000, 8000, 1.0, 0.025, 0.3, 4) }
  /** the rock meets the shield: a small, clear tink and a soft energy wash running away over the dome */
  tink(pan = 0): void {
    if (!this.ok()) return
    const t = this.ctx!.currentTime
    this.bell(103, t, 0.11, 0.6); this.bell(110, t + 0.005, 0.04, 0.4)
    this.sweep(2600, 700, 2.6, 0.05, pan, 2)
  }
  /** one arch facet catching the light (k 0..7 rising) */
  facetTick(k: number): void { if (!this.ok()) return; this.bell(81 + [0, 2, 4, 7, 9, 12, 14, 16][k % 8], this.ctx!.currentTime, 0.045, 0.7) }
  /** the launcher clicking into place under the lens */
  launcherClick(): void { this.mech('servo', 0, true, 0.7); this.mech('latch', 0, true, 0.3) }

  stop(): void { this.setMode('off', 0.4); this.pedal(false); this.run = -1; this.machinery(false) }
}
