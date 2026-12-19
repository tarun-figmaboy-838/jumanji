// The seven runs between the question gates are long journeys, composed fresh for every play. What each run holds
// is fixed (which obstacle families, how many, which door puzzles), so the difficulty climbs run by run exactly as
// planned; the order they come in, the side a pane stands on, the way a shutter starts, which sweep, swing and machine
// build each wears, the spacing (a little jitter, never tighter than planned) and where the crystals and the boost sit
// are drawn at random. Run 1 teaches, so its order stays as written. The spacing is generous on purpose: more to
// see, not harder to survive. tools/build_runs.mjs writes one composition (seed 1) into levels.json as the default.
import type { Levels, RunData, ObstacleData, ExtraData, CrystalData, BoostData, BoostKind } from './data.ts'
import { mulberry32 } from '../game/fracture.ts'

/** codes: p pane (0 middle, - left, + right), s shutter (+/- start direction), r rotating wheel, d door (style),
 *  w sweeper, u pendulum */
interface RunPlan { gap: number; seq: string[]; boost?: BoostKind }
export const PLAN: RunPlan[] = [
  // R01 glass and the first sliding door
  { gap: 2.6, seq: ['p0', 'p-', 'd0', 'p+', 'p0', 'p-', 'd0', 'p+'] },
  // R02 the sweeping bar joins
  { gap: 2.5, seq: ['p0', 'w', 'p-', 'p+', 'd0', 'w', 'p0', 'p-', 'w', 'p+'] },
  // R03 shutters, the rising door, the pendulum
  { gap: 2.4, seq: ['d1', 's+', 'u', 'p0', 's-', 'd1', 'u', 'p-', 's+', 'p+', 'w'], boost: 'focus' },
  // R04 swinging leaves, shutters in pairs
  { gap: 2.3, seq: ['d3', 's+', 'w', 'p0', 's-', 'u', 'd3', 's+', 'p-', 'w', 's-', 'p+', 'd0'] },
  // R05 the rotating wheels
  { gap: 2.25, seq: ['d4', 'r', 'w', 'p0', 'u', 's+', 'r', 'd1', 'w', 'p-', 'u', 'r', 'd4', 'p+'], boost: 'burst' },
  // R06 drawbridges and everything mixed
  { gap: 2.2, seq: ['d5', 'p0', 's+', 'r', 'u', 'd3', 'w', 's-', 'r', 'p-', 'd5', 'u', 'p+', 'w', 'r', 'd1'], boost: 'flow' },
  // R07 the four-corner door, the fastest run
  { gap: 2.15, seq: ['w', 'd2', 'p0', 's+', 'r', 'd4', 'u', 's-', 'r', 'w', 'd5', 'p-', 'r', 'u', 'd0', 'p+', 's+'] },
]
const FIRST = 2.0, TAIL = 1.9
/** extra room either side of a door or a wheel (s) */
const WIDE: Record<string, number> = { d: 0.6, r: 0.5 }
const SWEEPS = 4, SWINGS = 3, LOOKS = 3

function shuffle<T>(a: T[], rnd: () => number): T[] {
  const out = a.slice()
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [out[i], out[j]] = [out[j], out[i]] }
  return out
}
/** a fair order: no wheel first, never two doors or two wheels in a row, never three of one family in a row */
function fair(seq: string[]): boolean {
  if (seq[0][0] === 'r') return false
  for (let i = 1; i < seq.length; i++) {
    const a = seq[i - 1][0], b = seq[i][0]
    if (a === b && (a === 'd' || a === 'r')) return false
    if (i > 1 && a === b && seq[i - 2][0] === a) return false
  }
  return true
}

/** one run, composed. rnd null: exactly as planned (no jitter, planned order and variants) */
export function composeRun(k: number, base: RunData, rnd: (() => number) | null): RunData {
  const plan = PLAN[k]
  let seq = plan.seq.slice()
  if (rnd && k > 0) {
    for (let n = 0; n < 80; n++) { const s = shuffle(plan.seq, rnd); if (fair(s)) { seq = s; break } }
  }
  const pick = (n: number, fixed: number) => (rnd ? Math.floor(rnd() * n) : fixed)
  // spacing: the planned gap, a little more at random (never less), extra round doors and wheels
  const want = seq.slice(1).map((c, i) => plan.gap * (rnd ? 1 + rnd() * 0.12 : 1) + (WIDE[seq[i][0]] ?? 0) / 2 + (WIDE[c[0]] ?? 0) / 2)
  const times: number[] = []
  let t = FIRST
  seq.forEach((_, i) => { times.push(Math.round(t * 100) / 100); if (i < want.length) t += want[i] })
  const T = Math.ceil((t + TAIL) * 2) / 2
  const obstacles: ObstacleData[] = [], extras: ExtraData[] = []
  let sweeps = 0, swings = 0
  seq.forEach((code, i) => {
    const c = code[0], arg = code.slice(1), at = times[i], look = pick(LOOKS, i % LOOKS)
    if (c === 'p') {
      const side = rnd && k > 0 ? (['0', '-', '+'] as const)[pick(3, 0)] : arg
      obstacles.push({ kind: 'pane', crossingSec: at, centerXM: side === '-' ? -1.1 : side === '+' ? 1.1 : 0 })
    } else if (c === 's') {
      const dir = rnd ? (rnd() < 0.5 ? -1 : 1) : arg === '-' ? -1 : 1
      obstacles.push({ kind: 'shutter', crossingSec: at, startDirection: dir, amplitudeM: 1.12, periodSec: 3.8, look })
    } else if (c === 'r') {
      obstacles.push({ kind: 'rotor', crossingSec: at, arms: 2, hubXM: -2.45, hubYM: 2.3, periodSec: 4.4, look })
    } else if (c === 'd') {
      extras.push({ kind: 'door', crossingSec: at, style: Number(arg) })
    } else if (c === 'w') {
      extras.push({ kind: 'sweeper', crossingSec: at, variant: pick(SWEEPS, sweeps++ % SWEEPS), look })
    } else if (c === 'u') {
      extras.push({ kind: 'pendulum', crossingSec: at, variant: pick(SWINGS, swings++ % SWINGS), look })
    }
  })
  // crystals: a pair on one side in most gaps, sides taking turns; the boost in a gap near the middle
  const mids = times.slice(1).map((b, i) => Math.round(((times[i] + b) / 2) * 100) / 100)
  const bAt = plan.boost ? Math.floor(mids.length / 2) + (rnd ? pick(3, 1) - 1 : 0) : -1
  const crystals: CrystalData[] = []
  let boost: BoostData | undefined
  let side = rnd && rnd() < 0.5 ? 1 : -1, n = 0
  mids.forEach((m, i) => {
    if (i === bAt && plan.boost) { boost = { kind: plan.boost, crossingSec: m, xM: 1.05 * side, yM: 2.4 }; return }
    if (rnd ? rnd() < 0.22 : i % 4 === 3) return // now and then a gap with nothing to take
    n++
    const second = k >= 4 && n % 7 === 0 ? 'star' : n % 3 === 0 ? 'twin' : 'kite'
    ;[[-0.24, 2.48, 1.35], [0.24, 2.84, 1.78]].forEach(([dt, x, y], j) => {
      crystals.push({ id: `${base.id}C${crystals.length + 1}`, kind: j ? second : 'kite', crossingSec: Math.round((m + dt) * 100) / 100, xM: Math.round(side * x * 100) / 100, yM: y })
    })
    side = -side
  })
  const run: RunData = {
    ...base, durationSec: T, rangeSec: [T - 2, T + 2], cleanHits: obstacles.reduce((h, o) => h + (o.arms ?? 1), 0),
    obstacles, crystals, extras,
  }
  delete run.boost
  if (boost) run.boost = boost
  return run
}

/** every run composed with this seed (null: as planned) */
export function composeRuns(levels: Levels, seed: number | null): Levels {
  const rnd = seed === null ? null : mulberry32(seed)
  return { ...levels, runs: levels.runs.map((r, k) => composeRun(k, r, rnd)) }
}
