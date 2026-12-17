// Narration by key. Captions are always shown (the displayed wording, T(key)). Sound comes from, in order:
// a recorded clip (assets/VO/<lang>/<key>.m4a, through Web Audio, ducking the music), the device's own speech
// engine (local voices only, so nothing goes online; the spoken wording T(key + 'Say') when it differs), or a
// silent timer sized to the words. Every line is bounded: nothing ever waits for a callback that may not come.
// Timers count unpaused time only (update(dt) is called by the game loop), so a pause freezes the line too.
// Starting a line cancels the previous one and its listeners.
import type { AudioSys } from './audio.ts'
import { enter, exit } from '../ui/motion.ts'

const wordsOf = (s: string) => s.split(/\s+/).filter(Boolean).length
/** a calm reading pace for the silent fallback */
export const readSeconds = (text: string): number => Math.max(1.6, 0.6 + wordsOf(text) * 0.36)

interface Current {
  gen: number; key: string; elapsed: number; bound: number
  res: (ok: boolean) => void
  src: AudioBufferSourceNode | null
  utter: SpeechSynthesisUtterance | null
}
export type VoiceSource = 'clip' | 'speech' | 'timer'

export class Voice {
  enabled = true
  private gen = 0
  private current: Current | null = null
  private clips = new Map<string, Promise<AudioBuffer | null>>()
  private caption = document.getElementById('caption')!
  private captionText = document.getElementById('caption-text')!
  private captionLeft = -1
  private localVoice: SpeechSynthesisVoice | null | undefined
  last = ''
  /** what the last line used (for QA) */
  lastSource: VoiceSource = 'timer'

  constructor(private audio: AudioSys) {
    if ('speechSynthesis' in window) speechSynthesis.addEventListener?.('voiceschanged', () => { this.localVoice = undefined })
  }

  private speechVoice(): SpeechSynthesisVoice | null {
    if (this.localVoice !== undefined) return this.localVoice
    if (!('speechSynthesis' in window)) return (this.localVoice = null)
    const all = speechSynthesis.getVoices().filter(v => v.localService)
    if (!all.length) return null // maybe not loaded yet: ask again next time
    const same = all.filter(v => v.lang.toLowerCase().startsWith(I18n.lang))
    return (this.localVoice = same.find(v => /samantha|karen|daniel|serena|moira|zira|aria|jenny/i.test(v.name)) || same[0] || null)
  }

  /** the clip, fetched and decoded once */
  private clip(key: string): Promise<AudioBuffer | null> | null {
    const info = I18n.voiceClip(key)
    const ctx = this.audio.ctx
    if (!info || !ctx) return null
    let p = this.clips.get(key)
    if (!p) {
      p = fetch(info.url).then(r => (r.ok ? r.arrayBuffer() : null)).then(ab => (ab ? ctx.decodeAudioData(ab) : null)).catch(() => null)
      this.clips.set(key, p)
    }
    return p
  }
  /** decode ahead of time (the next question) */
  preload(...keys: string[]): void { for (const k of keys) void this.clip(k) }

  /** say a line; resolves true when it finished, false if it was cancelled. caption: false when the same words are
   *  already on screen (the gate panel), so they are never shown twice */
  say(key: string, captionHold = 0.4, caption = true): Promise<boolean> {
    this.cancel()
    const gen = ++this.gen
    this.last = key
    const text = T(key)
    const spoken = I18n.has(key + 'Say') ? T(key + 'Say') : text
    if (caption) this.showCaption(text)
    else this.clearCaption()
    return new Promise<boolean>(res => {
      const cur: Current = { gen, key, elapsed: 0, bound: readSeconds(spoken), res, src: null, utter: null }
      this.current = cur
      const onEnd = () => this.end(gen, true, captionHold)
      const live = this.enabled && !this.audio.muted
      const clipP = live ? this.clip(key) : null
      if (!clipP) { this.speakOrWait(cur, spoken, onEnd); return }
      cur.bound = (I18n.voiceClip(key)?.seconds || readSeconds(spoken)) + 2.5
      void clipP.then(buf => {
        if (this.current !== cur) return
        const ctx = this.audio.ctx, bus = this.audio.bus('voice')
        if (!buf || !ctx || !bus) { this.speakOrWait(cur, spoken, onEnd); return }
        const src = ctx.createBufferSource()
        src.buffer = buf
        src.connect(bus)
        src.onended = onEnd
        cur.src = src
        cur.bound = cur.elapsed + buf.duration + 1.5
        this.lastSource = 'clip'
        this.audio.duck(true)
        src.start()
      })
    })
  }

  private speakOrWait(cur: Current, spoken: string, onEnd: () => void): void {
    const v = this.enabled && !this.audio.muted ? this.speechVoice() : null
    if (v) {
      try {
        const u = new SpeechSynthesisUtterance(spoken)
        u.voice = v
        u.lang = v.lang
        u.rate = 0.98
        u.onend = onEnd
        u.onerror = onEnd
        cur.utter = u
        cur.bound = cur.elapsed + readSeconds(spoken) * 1.6 + 2
        this.lastSource = 'speech'
        this.audio.duck(true)
        speechSynthesis.cancel()
        speechSynthesis.speak(u)
        return
      } catch { /* fall through to the timer */ }
    }
    this.lastSource = 'timer'
    cur.bound = cur.elapsed + readSeconds(spoken)
  }

  private end(gen: number, ok: boolean, hold: number): void {
    const cur = this.current
    if (!cur || cur.gen !== gen) return
    this.current = null
    if (cur.src) { cur.src.onended = null; try { cur.src.stop() } catch { /* ended */ } cur.src.disconnect() }
    if (cur.utter) { cur.utter.onend = null; cur.utter.onerror = null; if (!ok) try { speechSynthesis.cancel() } catch { /* none */ } }
    this.audio.duck(false)
    this.captionLeft = Math.max(0, hold)
    if (hold <= 0) this.tickCaption(0)
    cur.res(ok)
  }

  cancel(): void { if (this.current) this.end(this.current.gen, false, 0) }
  get speaking(): boolean { return !!this.current }

  /** count unpaused time; finish lines that ran past their bound */
  update(dt: number): void {
    const c = this.current
    if (c) { c.elapsed += dt; if (c.elapsed >= c.bound) this.end(c.gen, true, 0.4) }
    else this.tickCaption(dt)
  }
  pause(): void { try { if (this.current?.utter) speechSynthesis.pause() } catch { /* none */ } }
  resume(): void { try { if (this.current?.utter) speechSynthesis.resume() } catch { /* none */ } }

  // ---------- captions (always on) ----------
  showCaption(text: string): void {
    this.captionLeft = -1
    this.captionText.textContent = text
    enter(this.caption, { y: 6 })
  }
  private tickCaption(dt: number): void {
    if (this.captionLeft < 0) return
    this.captionLeft -= dt
    if (this.captionLeft > 0) return
    this.captionLeft = -1
    void exit(this.caption)
  }
  clearCaption(): void { this.captionLeft = -1; void exit(this.caption) }
}
