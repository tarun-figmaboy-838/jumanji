// Saved state in localStorage: preferences and the best distance, validated on read (anything unexpected is
// ignored). Progress is never saved: a reload starts the game from the beginning.

const KEY = 'prismBreak.v1'

/** comfort: a level camera (the chambers turn round it instead of the drone rolling) */
export interface Prefs { sound: boolean; voice: boolean; reducedMotion: boolean | null; comfort: boolean }
interface Saved { prefs: Prefs; best: number }

function read(): Saved {
  const base: Saved = { prefs: { sound: true, voice: true, reducedMotion: null, comfort: false }, best: 0 }
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return base
    const d = JSON.parse(raw) as Partial<Saved>
    if (d.prefs && typeof d.prefs === 'object') {
      base.prefs.sound = d.prefs.sound !== false
      base.prefs.voice = d.prefs.voice !== false
      base.prefs.reducedMotion = typeof d.prefs.reducedMotion === 'boolean' ? d.prefs.reducedMotion : null
      base.prefs.comfort = d.prefs.comfort === true
    }
    if (typeof d.best === 'number' && Number.isFinite(d.best) && d.best >= 0) base.best = d.best
  } catch { /* private mode or bad JSON: defaults */ }
  return base
}

export class Store {
  private data: Saved = read()
  /** rewrite at once, so a save from an older build (with saved progress in it) is gone */
  constructor() { this.write() }
  get prefs(): Prefs { return this.data.prefs }
  get best(): number { return this.data.best }
  setPref<K extends keyof Prefs>(k: K, v: Prefs[K]): void { this.data.prefs[k] = v; this.write() }
  /** keep the farthest point reached (metres); returns the best */
  reach(m: number): number {
    const r = Math.floor(m)
    if (r > this.data.best) { this.data.best = r; this.write() }
    return this.data.best
  }
  private write(): void { try { localStorage.setItem(KEY, JSON.stringify(this.data)) } catch { /* storage full or blocked */ } }
}
