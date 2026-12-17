// Saved state in localStorage: preferences, the best distance, and one versioned checkpoint written once per
// correct gate. Everything is validated on read; anything unexpected is ignored (a fresh game).
import type { BoostKind, Reserve } from '../game/reserve.mjs'

const KEY = 'prismBreak.v1'
export const CHECKPOINT_VERSION = 2

export interface Prefs { sound: boolean; voice: boolean; reducedMotion: boolean | null }
export interface Checkpoint {
  v: number
  /** the run that starts after the solved gate (0..6) */
  nextRun: number
  /** bit i = gate i solved */
  solved: number
  /** the stock as it was when the gate was solved: the next run's entry snapshot */
  reserve: Reserve
}
interface Saved { prefs: Prefs; best: number; checkpoint: Checkpoint | null }

const BOOSTS: (BoostKind | null)[] = ['focus', 'burst', 'flow', null]

function read(): Saved {
  const base: Saved = { prefs: { sound: true, voice: true, reducedMotion: null }, best: 0, checkpoint: null }
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return base
    const d = JSON.parse(raw) as Partial<Saved>
    if (d.prefs && typeof d.prefs === 'object') {
      base.prefs.sound = d.prefs.sound !== false
      base.prefs.voice = d.prefs.voice !== false
      base.prefs.reducedMotion = typeof d.prefs.reducedMotion === 'boolean' ? d.prefs.reducedMotion : null
    }
    if (typeof d.best === 'number' && Number.isFinite(d.best) && d.best >= 0) base.best = d.best
    base.checkpoint = validCheckpoint(d.checkpoint)
  } catch { /* private mode or bad JSON: defaults */ }
  return base
}

export function validCheckpoint(c: unknown): Checkpoint | null {
  if (!c || typeof c !== 'object') return null
  const k = c as Checkpoint
  const r = k.reserve
  const int = (n: unknown, lo: number, hi: number) => typeof n === 'number' && Number.isInteger(n) && n >= lo && n <= hi
  if (k.v !== CHECKPOINT_VERSION || !int(k.nextRun, 0, 6) || !int(k.solved, 1, 255)) return null
  // the gates before the next run must all be solved, and nothing after it
  if (k.solved !== (1 << (k.nextRun + 1)) - 1) return null
  if (!r || !int(r.balls, 0, 9999) || !int(r.streak, 0, 9999)) return null
  if (!BOOSTS.includes(r.bank) || !BOOSTS.includes(r.active)) return null
  const remaining = r.active && typeof r.remaining === 'number' && r.remaining > 0 && r.remaining <= 5 ? r.remaining : 0
  return { v: k.v, nextRun: k.nextRun, solved: k.solved, reserve: { balls: r.balls, streak: r.streak, bank: r.bank, active: remaining > 0 ? r.active : null, remaining } }
}

export class Store {
  private data: Saved = read()
  get prefs(): Prefs { return this.data.prefs }
  get best(): number { return this.data.best }
  get checkpoint(): Checkpoint | null { return this.data.checkpoint }
  setPref<K extends keyof Prefs>(k: K, v: Prefs[K]): void { this.data.prefs[k] = v; this.write() }
  /** keep the farthest point reached (metres); returns the best */
  reach(m: number): number {
    const r = Math.floor(m)
    if (r > this.data.best) { this.data.best = r; this.write() }
    return this.data.best
  }
  saveCheckpoint(c: Omit<Checkpoint, 'v'>): void {
    const r = c.reserve
    this.data.checkpoint = { v: CHECKPOINT_VERSION, nextRun: c.nextRun, solved: c.solved, reserve: { balls: r.balls, streak: r.streak, bank: r.bank, active: r.remaining > 0 ? r.active : null, remaining: r.remaining > 0 ? r.remaining : 0 } }
    this.write()
  }
  clearCheckpoint(): void { this.data.checkpoint = null; this.write() }
  private write(): void { try { localStorage.setItem(KEY, JSON.stringify(this.data)) } catch { /* storage full or blocked */ } }
}
