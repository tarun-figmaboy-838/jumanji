// Narration by key. Captions are always shown (the displayed wording, T(key)). Sound comes from, in order:
// a recorded clip (assets/VO/<lang>/<key>.m4a, through Web Audio, ducking the music), the device's own speech
// engine (local voices only, so nothing goes online; the spoken wording T(key + 'Say') when it differs), or a
// silent timer sized to the words. Every line is bounded: nothing ever waits for a callback that may not come.
// Timers count unpaused time only (update(dt) is called by the game loop), so a pause freezes the line too.
// Starting a line cancels the previous one and its listeners.
// Word sync: the clips carry each word's start time (tools/vo_words.json via locales/voice.js). As the line plays,
// onWord(i, n) fires when spoken word i of n begins, so the words on screen light up with the voice and animations
// can start on the word that names them (timeOf). Without a clip the words are spread evenly over the line.
import type { AudioSys } from './audio.ts'
import { d, enter, exit, gsap, Motion, show } from '../ui/motion.ts'

const wordsOf = (s: string) => s.split(/\s+/).filter(Boolean).length

/** fill el with one span per word; words from index `from` on start dim (from < 0: none dim). Returns the dim ones. */
export function wordSpans(el: HTMLElement, text: string, from: number): HTMLElement[] {
  el.textContent = ''
  const out: HTMLElement[] = []
  text.split(/(\s+)/).forEach(part => {
    if (!part) return
    if (/^\s+$/.test(part)) { el.appendChild(document.createTextNode(part)); return }
    const s = document.createElement('span')
    s.className = 'vw'
    s.textContent = part
    el.appendChild(s)
    out.push(s)
  })
  const dim = from < 0 ? [] : out.slice(from)
  for (const s of dim) s.classList.add('is-dim')
  return dim
}
/** spoken word i of n has begun: light the share of the shown words up to the same point */
export function lightWords(words: HTMLElement[], i: number, n: number): void {
  const upto = Math.min(words.length, Math.ceil(((i + 1) / Math.max(1, n)) * words.length))
  for (let k = 0; k < upto; k++) words[k].classList.remove('is-dim')
}
/** a calm reading pace for the silent fallback */
export const readSeconds = (text: string): number => Math.max(1.6, 0.6 + wordsOf(text) * 0.36)

export type OnWord = (i: number, n: number) => void
interface Current {
  gen: number; key: string; elapsed: number; bound: number
  res: (ok: boolean) => void
  src: AudioBufferSourceNode | null
  utter: SpeechSynthesisUtterance | null
  /** word start times (s from the line's start), the next word to report, when the sound began, the listener */
  starts: number[]; wi: number; t0: number; onWord: OnWord | null
}
export type VoiceSource = 'clip' | 'speech' | 'timer'
/** how the device's own voice reads a line when there is no recording (a character's pitch, pace and loudness), and who
 *  speaks it in the opening story (the caption becomes that speaker's bar at the top: portrait, name, key words) */
export interface VoiceStyle { pitch?: number; rate?: number; volume?: number; speaker?: 'pip' | 'gate' }

export class Voice {
  enabled = true
  private gen = 0
  private current: Current | null = null
  private clips = new Map<string, Promise<AudioBuffer | null>>()
  private caption = document.getElementById('caption')!
  private captionText = document.getElementById('caption-text')!
  private captionName = document.getElementById('caption-name')!
  private face = document.getElementById('caption-face')!
  private fx = {
    sweep: this.caption.querySelector('.cap-sweep'), tab: this.caption.querySelector('.cap-tab'),
    prog: this.caption.querySelector('.cap-prog'), ring: this.caption.querySelector('.cap-ring'),
  }
  private talk: gsap.core.Timeline | null = null
  /** the speaker bar on screen (its speaker), or null once it has gone */
  private bar: 'pip' | 'gate' | null = null
  private barIn: gsap.core.Timeline | null = null
  private captionLeft = -1
  private capWords: HTMLElement[] = []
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
  say(key: string, captionHold = 0.4, caption = true, onWord: OnWord | null = null, style: VoiceStyle | null = null): Promise<boolean> {
    this.cancel()
    const gen = ++this.gen
    this.last = key
    const text = T(key)
    const spoken = I18n.has(key + 'Say') ? T(key + 'Say') : text
    if (caption) this.showCaption(text, true, style?.speaker, key)
    else this.clearCaption()
    // the caption lights up with the voice too
    const cap = caption ? this.lightCaption.bind(this) : null
    const listen: OnWord | null = onWord || cap ? (i, n) => { onWord?.(i, n); cap?.(i, n) } : null
    return new Promise<boolean>(res => {
      const n = Math.max(1, wordsOf(spoken))
      const even = (sec: number) => Array.from({ length: n }, (_, i) => (i / n) * sec * 0.92)
      const cur: Current = { gen, key, elapsed: 0, bound: readSeconds(spoken), res, src: null, utter: null, starts: even(readSeconds(spoken)), wi: 0, t0: 0, onWord: listen }
      this.current = cur
      const onEnd = () => this.end(gen, true, captionHold)
      const live = this.enabled && !this.audio.muted
      const clipP = live ? this.clip(key) : null
      if (!clipP) { this.speakOrWait(cur, spoken, onEnd, true, style); return }
      cur.bound = (I18n.voiceClip(key)?.seconds || readSeconds(spoken)) + 2.5
      void clipP.then(buf => {
        if (this.current !== cur) return
        const ctx = this.audio.ctx, bus = this.audio.bus('voice')
        // a recorded line that will not play is shown in silence (timed): never handed to the system's own voice
        if (!buf || !ctx || !bus) { this.speakOrWait(cur, spoken, onEnd, false); return }
        const src = ctx.createBufferSource()
        src.buffer = buf
        src.connect(bus)
        src.onended = onEnd
        cur.src = src
        cur.bound = cur.elapsed + buf.duration + 1.5
        const w = I18n.voiceClip(key)?.words
        cur.starts = w && w.length ? w.map(x => x[1]) : even(buf.duration)
        cur.wi = 0
        cur.t0 = cur.elapsed
        this.lastSource = 'clip'
        this.audio.duck(true)
        src.start()
      })
    })
  }

  /** a line with no recording in this language: the device's own voice reads it if allowed, else it is timed */
  private speakOrWait(cur: Current, spoken: string, onEnd: () => void, speech = true, style: VoiceStyle | null = null): void {
    const v = speech && this.enabled && !this.audio.muted ? this.speechVoice() : null
    if (v) {
      try {
        const u = new SpeechSynthesisUtterance(spoken)
        u.voice = v
        u.lang = v.lang
        u.rate = style?.rate ?? 0.98
        if (style?.pitch !== undefined) u.pitch = style.pitch
        if (style?.volume !== undefined) u.volume = style.volume
        u.onend = onEnd
        u.onerror = onEnd
        cur.utter = u
        cur.bound = cur.elapsed + (readSeconds(spoken) * 1.6) / Math.min(1, u.rate) + 2
        cur.t0 = cur.elapsed
        this.lastSource = 'speech'
        this.audio.duck(true)
        speechSynthesis.cancel()
        speechSynthesis.speak(u)
        return
      } catch { /* fall through to the timer */ }
    }
    this.lastSource = 'timer'
    cur.bound = cur.elapsed + readSeconds(spoken)
    cur.t0 = cur.elapsed
  }

  private end(gen: number, ok: boolean, hold: number): void {
    const cur = this.current
    if (!cur || cur.gen !== gen) return
    this.current = null
    if (cur.onWord && cur.wi < cur.starts.length) cur.onWord(cur.starts.length - 1, cur.starts.length) // every word lit
    if (cur.src) { cur.src.onended = null; try { cur.src.stop() } catch { /* ended */ } cur.src.disconnect() }
    if (cur.utter) { cur.utter.onend = null; cur.utter.onerror = null; if (!ok) try { speechSynthesis.cancel() } catch { /* none */ } }
    this.audio.duck(false)
    this.stopTalk()
    this.captionLeft = Math.max(0, hold)
    if (hold <= 0) this.tickCaption(0)
    cur.res(ok)
  }

  cancel(): void { if (this.current) this.end(this.current.gen, false, 0) }
  /** a line is being spoken (or timed) right now */
  get busy(): boolean { return this.current !== null }

  /** count unpaused time; report words as they are reached; finish lines that ran past their bound */
  update(dt: number): void {
    const c = this.current
    if (c) {
      c.elapsed += dt
      if (c.onWord) {
        const t = c.elapsed - c.t0
        while (c.wi < c.starts.length && t >= c.starts[c.wi]) c.onWord(c.wi++, c.starts.length)
      }
      if (c.elapsed >= c.bound) this.end(c.gen, true, 0.4)
    }
    else this.tickCaption(dt)
  }

  /** when (s from the start of its clip) the nth occurrence of a word is spoken in line `key`, or null. Words match
   *  without case or punctuation; a number matches its digits. */
  timeOf(key: string, word: string, nth = 1): number | null {
    const w = I18n.voiceClip(key)?.words
    if (!w) return null
    const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
    const want = norm(word)
    let seen = 0
    for (const x of w) if (norm(x[0]) === want && ++seen === nth) return x[1]
    return null
  }
  pause(): void { try { if (this.current?.utter) speechSynthesis.pause() } catch { /* none */ } }
  resume(): void { try { if (this.current?.utter) speechSynthesis.resume() } catch { /* none */ } }

  // ---------- captions (always on) ----------
  /** show a caption; `sync`: its words start dim and light up as they are spoken. With a speaker (the opening story) it
   *  is that speaker's bar at the top: the portrait talking while the line plays, the name, the key words (the line's
   *  '<key>Key' text, phrases split by '|') in gold */
  showCaption(text: string, sync = false, speaker?: 'pip' | 'gate', key?: string): void {
    this.captionLeft = -1
    const words = wordSpans(this.captionText, text, 0)
    const c = this.caption.classList
    c.toggle('is-narr', !!speaker); c.toggle('is-pip', speaker === 'pip'); c.toggle('is-gate', speaker === 'gate')
    this.captionName.textContent = speaker ? T(speaker === 'pip' ? 'speakerPip' : 'speakerGate') : ''
    if (speaker && key && I18n.has(key + 'Key')) {
      const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
      const w = words.map(s => norm(s.textContent || ''))
      for (const phrase of T(key + 'Key').split('|')) {
        const p = phrase.split(/\s+/).map(norm).filter(Boolean)
        for (let i = 0; i + p.length <= w.length; i++) if (p.every((x, j) => w[i + j] === x)) for (let j = 0; j < p.length; j++) words[i + j].classList.add('is-key')
      }
    }
    if (!sync) for (const s of words) s.classList.remove('is-dim')
    this.capWords = sync ? words : []
    this.stopTalk()
    if (speaker) this.barEnter(speaker, sync)
    else { this.bar = null; enter(this.caption, { y: 6 }) }
    if (speaker && !Motion.reduced) {
      // the portrait talks while the line plays: the gate system's level bars bounce, Pip's iris pulses; the tab on
      // top breathes with it
      const tl = gsap.timeline({ repeat: -1 })
      if (speaker === 'gate') this.face.querySelectorAll('.cap-bars i').forEach((b, i) => tl.to(b, { scaleY: 1, duration: 0.16 + i * 0.03, ease: 'sine.inOut', yoyo: true, repeat: 1 }, i * 0.05))
      else tl.to(this.face.querySelector('.cap-eye'), { scale: 1.06, duration: 0.18, ease: 'sine.inOut', yoyo: true, repeat: 1 })
      tl.to(this.fx.tab, { scaleX: 0.72, opacity: 0.55, duration: 0.3, ease: 'sine.inOut', yoyo: true, repeat: 1 }, 0)
      this.talk = tl
    }
  }
  /** the speaker bar comes in for a line. Fresh (nothing on screen): it drops in and opens out, a light sweeps across,
   *  the portrait pops in with a ring, the name slides in. The other speaker taking over: the portrait flips round to
   *  the new face, the name slides in again. The same speaker going on: only the sweep and the ring. The words rise
   *  out of their ghosts as they are spoken (CSS) and the progress line follows the voice. Reduced motion: a fade. */
  private barEnter(speaker: 'pip' | 'gate', sync: boolean): void {
    const was = this.bar, f = this.fx, cap = this.caption
    this.bar = speaker
    this.barIn?.kill()
    gsap.killTweensOf([f.prog, f.sweep, f.ring, this.face, this.captionName, this.captionText])
    gsap.set(f.prog, { scaleX: sync ? 0 : 1 })
    if (Motion.reduced) {
      gsap.set([this.face, this.captionName, this.captionText], { clearProps: 'transform,opacity' })
      if (!was) enter(cap)
      else show(cap)
      return
    }
    const tl = gsap.timeline()
    if (!was) {
      gsap.killTweensOf(cap)
      tl.fromTo(cap, { opacity: 0, y: -18, scaleX: 0.94, scaleY: 1 }, { opacity: 1, y: 0, scaleX: 1, duration: 0.38, ease: 'power3.out' }, 0)
        .fromTo(this.face, { opacity: 0, scale: 0.3, rotation: -30 }, { opacity: 1, scale: 1, rotation: 0, duration: 0.5, ease: 'back.out(1.8)' }, 0.08)
        .fromTo(this.captionName, { opacity: 0, x: -14 }, { opacity: 1, x: 0, duration: 0.32, ease: 'power3.out' }, 0.14)
        .fromTo(this.captionText, { opacity: 0, x: -8 }, { opacity: 1, x: 0, duration: 0.32, ease: 'power3.out' }, 0.18)
    } else {
      // the bar is already up: a small nudge, and the text settles in from the left
      show(cap)
      tl.fromTo(cap, { y: -4 }, { y: 0, duration: 0.3, ease: 'power3.out' }, 0)
        .fromTo(this.captionText, { opacity: 0, x: -8 }, { opacity: 1, x: 0, duration: 0.28, ease: 'power3.out' }, 0.04)
      if (was !== speaker) {
        tl.fromTo(this.face, { rotationY: -90, scale: 0.9, transformPerspective: 240 }, { rotationY: 0, scale: 1, duration: 0.42, ease: 'back.out(1.6)' }, 0)
          .fromTo(this.captionName, { opacity: 0, x: -14 }, { opacity: 1, x: 0, duration: 0.3, ease: 'power3.out' }, 0.06)
      } else gsap.set([this.face, this.captionName], { opacity: 1, x: 0, scale: 1, rotation: 0, rotationY: 0 })
    }
    tl.fromTo(f.sweep, { x: 0, xPercent: -130, skewX: -18, opacity: 1 }, { xPercent: 360, duration: 0.75, ease: 'power2.inOut' }, was ? 0 : 0.1)
      .to(f.sweep, { opacity: 0, duration: 0.2, ease: 'power2.in' }, '>-0.2')
      .fromTo(f.ring, { scale: 1, opacity: 0.85 }, { scale: 1.45, opacity: 0, duration: 0.6, ease: 'power2.out' }, was ? 0.04 : 0.24)
    this.barIn = tl
  }
  private stopTalk(): void {
    if (!this.talk) return
    this.talk.kill()
    this.talk = null
    gsap.set(this.face.querySelectorAll('.cap-bars i'), { scaleY: 0.35 })
    gsap.set(this.face.querySelector('.cap-eye'), { scale: 1 })
    gsap.to(this.fx.tab, { scaleX: 1, opacity: 1, duration: d(0.2), ease: 'power2.out' })
  }
  private lightCaption(i: number, n: number): void {
    const before = this.capWords.filter(w => !w.classList.contains('is-dim')).length
    lightWords(this.capWords, i, n)
    if (!this.bar) return
    gsap.to(this.fx.prog, { scaleX: (i + 1) / Math.max(1, n), duration: d(0.25), ease: 'power2.out', overwrite: true })
    // a key word lighting up: the portrait's ring answers it
    if (!Motion.reduced && this.capWords.slice(before).some(w => !w.classList.contains('is-dim') && w.classList.contains('is-key')))
      gsap.fromTo(this.fx.ring, { scale: 1, opacity: 0.7 }, { scale: 1.35, opacity: 0, duration: 0.5, ease: 'power2.out', overwrite: true })
  }
  private tickCaption(dt: number): void {
    if (this.captionLeft < 0) return
    this.captionLeft -= dt
    if (this.captionLeft > 0) return
    this.captionLeft = -1
    this.hideCaption()
  }
  /** the caption goes (the speaker bar lifts away upward) */
  private hideCaption(): void {
    const narr = this.bar !== null
    this.bar = null
    this.barIn?.kill(); this.barIn = null
    if (narr && !Motion.reduced) {
      gsap.killTweensOf(this.caption)
      gsap.to(this.caption, { opacity: 0, y: -14, scaleX: 0.97, duration: 0.24, ease: 'power2.in' })
    } else void exit(this.caption)
  }
  clearCaption(): void { this.captionLeft = -1; this.stopTalk(); this.hideCaption() }
}
