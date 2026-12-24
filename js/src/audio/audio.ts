// Web Audio: one context, created on the first gesture (Play). Four buses (music, voice, physical sound, UI) into
// one master; physical sound also feeds a short open-air echo. Music ducks about 7 dB under speech. The kit's WAVs
// are fetched from the game folder and decoded once. Glass alternates glass-1..3 without immediate repeats, and
// overlapping tails are limited per sound.
import { synth, type SynthName } from './synth.ts'
export type SfxName = 'throw' | 'bump' | 'refill' | 'prism' | 'slide' | 'glass-1' | 'glass-2' | 'glass-3'
const NAMES: SfxName[] = ['throw', 'bump', 'refill', 'prism', 'slide', 'glass-1', 'glass-2', 'glass-3']
const MAX_VOICES: Partial<Record<SfxName, number>> = { throw: 4, 'glass-1': 2, 'glass-2': 2, 'glass-3': 2, refill: 3, bump: 2 }
export type Bus = 'music' | 'voice' | 'sfx' | 'ui'
const DUCK = Math.pow(10, -7 / 20), FX_DUCK = Math.pow(10, -6 / 20)

export interface PlayOpts { gain?: number; pan?: number; rate?: number; bus?: Bus; when?: number; echo?: number }

export class AudioSys {
  ctx: AudioContext | null = null
  private master!: GainNode
  private buses = {} as Record<Bus, GainNode>
  private echoIn!: GainNode
  private buffers = new Map<string, AudioBuffer>()
  private raw = new Map<string, Promise<ArrayBuffer | null>>()
  private live = new Map<string, AudioBufferSourceNode[]>()
  private lastGlass = -1
  private ducked = false
  muted = false
  ready: Promise<void> | null = null

  /** start fetching the files (no context, no sound) */
  prefetch(): void {
    for (const n of NAMES) if (!this.raw.has(n)) this.raw.set(n, fetch('assets/audio/' + n + '.m4a').then(r => (r.ok ? r.arrayBuffer() : null)).catch(() => null))
  }
  /** call from a user gesture: create/resume the context and decode everything */
  unlock(): Promise<void> {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext
      if (!AC) { this.ready = Promise.resolve(); return this.ready }
      try { this.ctx = new AC({ latencyHint: 'interactive' }) } catch { this.ready = Promise.resolve(); return this.ready }
      this.build()
      this.prefetch()
      const ctx = this.ctx
      this.ready = Promise.all(NAMES.map(async n => {
        const ab = await this.raw.get(n)
        if (!ab) return
        try { this.buffers.set(n, await ctx.decodeAudioData(ab.slice(0))) } catch { /* undecodable: silent */ }
      })).then(() => undefined)
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => undefined)
    return this.ready ?? Promise.resolve()
  }
  private build(): void {
    const ctx = this.ctx!
    this.master = ctx.createGain()
    this.master.gain.value = this.muted ? 0 : 0.9
    const comp = ctx.createDynamicsCompressor()
    comp.threshold.value = -10; comp.knee.value = 8; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.2
    this.master.connect(comp).connect(ctx.destination)
    const lv: Record<Bus, number> = { music: 0.5, voice: 1.0, sfx: 0.8, ui: 0.7 }
    for (const b of Object.keys(lv) as Bus[]) { const g = ctx.createGain(); g.gain.value = lv[b]; g.connect(this.master); this.buses[b] = g }
    // short open-air echo: a sparse, quickly decaying stereo impulse (no cavern)
    const conv = ctx.createConvolver()
    conv.buffer = this.impulse(0.42)
    this.echoIn = ctx.createGain()
    this.echoIn.gain.value = 1
    const wet = ctx.createGain()
    wet.gain.value = 0.55
    const hp = ctx.createBiquadFilter()
    hp.type = 'highpass'; hp.frequency.value = 380
    this.echoIn.connect(hp).connect(conv).connect(wet).connect(this.buses.sfx)
  }
  private impulse(sec: number): AudioBuffer {
    const ctx = this.ctx!
    const n = Math.floor(ctx.sampleRate * sec)
    const b = ctx.createBuffer(2, n, ctx.sampleRate)
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch)
      // a couple of distinct early reflections, then a thin tail
      for (const [t, a] of [[0.045 + ch * 0.012, 0.5], [0.11 + ch * 0.02, 0.32], [0.19 - ch * 0.01, 0.18]]) {
        const i = Math.floor(t * ctx.sampleRate)
        for (let k = 0; k < 90; k++) d[i + k] += (Math.random() * 2 - 1) * a * (1 - k / 90)
      }
      for (let i = 0; i < n; i++) d[i] += (Math.random() * 2 - 1) * 0.08 * Math.pow(1 - i / n, 4)
    }
    return b
  }

  get now(): number { return this.ctx ? this.ctx.currentTime : 0 }
  bus(b: Bus): AudioNode | null { return this.ctx ? this.buses[b] : null }
  echoSend(): AudioNode | null { return this.ctx ? this.echoIn : null }

  play(name: SfxName, o: PlayOpts = {}): AudioBufferSourceNode | null {
    const ctx = this.ctx, buf = this.buffers.get(name)
    if (!ctx || !buf || this.muted || ctx.state !== 'running') return null
    const list = this.live.get(name) ?? []
    const max = MAX_VOICES[name] ?? 3
    while (list.length >= max) { const old = list.shift()!; try { old.stop() } catch { /* already stopped */ } }
    const src = ctx.createBufferSource()
    src.buffer = buf
    src.playbackRate.value = o.rate ?? 1
    const g = ctx.createGain()
    g.gain.value = o.gain ?? 1
    let node: AudioNode = src.connect(g)
    if (o.pan) { const p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, o.pan)); node = node.connect(p) }
    node.connect(this.buses[o.bus ?? 'sfx'])
    if (o.echo) { const e = ctx.createGain(); e.gain.value = o.echo; node.connect(e).connect(this.echoIn) }
    src.start(o.when ?? 0)
    list.push(src)
    this.live.set(name, list)
    src.onended = () => { const l = this.live.get(name); if (l) { const i = l.indexOf(src); if (i >= 0) l.splice(i, 1) } src.disconnect(); g.disconnect() }
    return src
  }
  /** a synthesized UI sound (tap, wrong, right, gem, badge) on the UI bus; k climbs the gem chime */
  synth(name: SynthName, o: { gain?: number; when?: number; k?: number } = {}): void {
    const ctx = this.ctx
    if (!ctx || this.muted || ctx.state !== 'running') return
    const g = ctx.createGain()
    g.gain.value = o.gain ?? 1
    g.connect(this.buses.ui)
    synth(ctx, g, name, Math.max(ctx.currentTime, o.when ?? 0), o.k ?? 0)
    setTimeout(() => g.disconnect(), 2500)
  }
  /** one of the three glass breaks, never the same twice in a row */
  glass(pan: number, gain = 0.85): void {
    let i = Math.floor(Math.random() * 3)
    if (i === this.lastGlass) i = (i + 1 + Math.floor(Math.random() * 2)) % 3
    this.lastGlass = i
    this.play(('glass-' + (i + 1)) as SfxName, { pan, gain, rate: 0.96 + Math.random() * 0.08, echo: 0.35 })
  }
  /** the opening story also ducks its ambience and effects under speech (about 6 dB) */
  duckFx = false
  /** music 7 dB down while a line is spoken (and, in the opening story, the effects 6 dB) */
  duck(on: boolean): void {
    if (!this.ctx || on === this.ducked) return
    this.ducked = on
    const t = this.ctx.currentTime
    const g = this.buses.music.gain
    g.cancelScheduledValues(t)
    g.setTargetAtTime(on ? 0.5 * DUCK : 0.5, t, on ? 0.06 : 0.25)
    const f = this.buses.sfx.gain
    f.cancelScheduledValues(t)
    f.setTargetAtTime(on && this.duckFx ? 0.8 * FX_DUCK : 0.8, t, on ? 0.08 : 0.3)
  }
  setMuted(m: boolean): void {
    this.muted = m
    if (!this.ctx) return
    const g = this.master.gain
    g.cancelScheduledValues(this.ctx.currentTime)
    g.setTargetAtTime(m ? 0 : 0.9, this.ctx.currentTime, 0.03)
  }
  suspend(): void { if (this.ctx && this.ctx.state === 'running') this.ctx.suspend().catch(() => undefined) }
  resume(): void { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => undefined) }
  /** stop every one-shot (replay, start over) */
  stopAll(): void {
    for (const l of this.live.values()) for (const s of l.splice(0)) { try { s.stop() } catch { /* done */ } }
  }
}
