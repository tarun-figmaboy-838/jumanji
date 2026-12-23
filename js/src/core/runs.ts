// The seven runs between the question gates. Each opens with the brief's fixed teaching order (its first letters,
// unchanged) and then runs on for a second stretch built only from machines already met, so the journey between two
// gates is long enough to enjoy (about 1.6 times the brief's counts). What each run holds, the
// order it comes in, its speed and its spacing never change between plays, so the difficulty climbs exactly as
// planned and every retry is the same run. The seed only varies cosmetic things (which side the first crystal pair
// takes, which build each machine wears: its outline, cut and mount details, and which jewel each family of machines
// wears). The game draws a fresh seed every load (core/data.ts), so every visit looks different.
// tools/build_runs.mjs writes the default composition into levels.json.
import type { Levels, RunData, ObstacleData, ObstacleKind, CrystalData, BoostData, BoostKind } from './data.ts'
import { mulberry32 } from '../game/fracture.ts'

/** C L R panes, S shutter, V sweeper, P pendulum, D drop, H hub */
interface RunPlan { count: number; speed: number; gap: number; order: string; boost?: BoostKind; boostAfter?: number }
export const PLAN: RunPlan[] = [
  { count: 14, speed: 6.2, gap: 2.6, order: 'CLSRCLSR' + 'LRSCLR' },
  { count: 16, speed: 6.7, gap: 2.5, order: 'LRVLRSVLRV' + 'SCVLRV' },
  { count: 18, speed: 7.2, gap: 2.4, order: 'SVPCSRPLSRV' + 'PLVSPCR', boost: 'focus' },
  { count: 20, speed: 7.7, gap: 2.3, order: 'SSDCPVSLPVSRP' + 'DLVSPDR' },
  // Burst arrives after the first hub has been seen (it is the tool for hubs)
  { count: 22, speed: 8.2, gap: 2.25, order: 'PHVCPSHRDLVHPR' + 'SDPVHLCP', boost: 'burst', boostAfter: 1 },
  { count: 24, speed: 8.7, gap: 2.2, order: 'CSHVPRDSHLVPRVHP' + 'SDLHVRPC', boost: 'flow' },
  { count: 26, speed: 9.2, gap: 2.15, order: 'VPCSHRPSHDPLVPHRS' + 'DVHLPCSRV' },
]
/** the first obstacle stands this long after the gate plane (s) */
export const FIRST = 2.0
/** after the final threat the drone has at least this long before the next wall (s) */
export const TAIL = 1.9
/** extra time either side of a hub (s): its vanes need room to be read */
export const HUB_ROOM = 0.5
/** how many builds a machine can draw from (its look; obstacles.ts derives each trait from it) */
const LOOKS = 4096
/** the six families, and the obstacle palette's six jewels, each in two cuts (obstacles.ts JEWEL_HUES: jewel j cut c
 *  is entry 2j + c) */
export const FAMILIES: ObstacleKind[] = ['pane', 'shutter', 'sweeper', 'pendulum', 'drop', 'hub']
export const JEWELS = 6

export const KIND: Record<string, ObstacleData['kind']> = { C: 'pane', L: 'pane', R: 'pane', S: 'shutter', V: 'sweeper', P: 'pendulum', D: 'drop', H: 'hub' }

/** one run, composed. rnd null: the default cosmetics; hues: the jewel each family wears (index into the palette) */
export function composeRun(k: number, base: RunData, rnd: (() => number) | null, hues: Record<string, number> = defaultHues()): RunData {
  const plan = PLAN[k]
  const seq = plan.order.split('')
  if (seq.length !== plan.count) throw new Error(`run ${k + 1}: ${seq.length} letters for ${plan.count} obstacles`)
  const times: number[] = []
  let t = FIRST
  seq.forEach((c, i) => {
    if (i) t += plan.gap + (seq[i - 1] === 'H' ? HUB_ROOM : 0) + (c === 'H' ? HUB_ROOM : 0)
    times.push(Math.round(t * 100) / 100)
  })
  const T = Math.ceil((t + TAIL) * 2) / 2
  const look = (i: number) => (rnd ? Math.floor(rnd() * LOOKS) : i % LOOKS)
  let shutters = 0, sweeps = 0, hubs = 0, swings = 0
  const obstacles: ObstacleData[] = seq.map((c, i): ObstacleData => {
    const at = times[i], kind = KIND[c]
    const o: ObstacleData = { kind, code: c, crossingSec: at, look: look(i), hue: hues[kind] ?? 0 }
    if (c === 'C' || c === 'L' || c === 'R') { o.side = c === 'C' ? 0 : c === 'L' ? -1 : 1; if (c === 'C' && k === 5) o.full = true }
    else if (c === 'S') { o.startDirection = shutters++ % 2 ? -1 : 1; o.amplitudeM = 1.12; o.periodSec = 3.8 }
    else if (c === 'V') { o.startDirection = sweeps++ % 2 ? -1 : 1; o.periodSec = 3.4 }
    else if (c === 'P') { o.startDirection = swings++ % 2 ? -1 : 1 }
    else if (c === 'H') { o.side = hubs++ % 2 ? 1 : -1; o.periodSec = 4.4; o.arms = 2 }
    return o
  })
  // crystals: a pair in most gaps, sides taking turns; every fourth gap left empty; the boost in its own gap
  const mids = times.slice(1).map((b, i) => Math.round(((times[i] + b) / 2) * 100) / 100)
  const bAt = plan.boost ? (plan.boostAfter ?? Math.floor(mids.length / 2)) : -1
  const crystals: CrystalData[] = []
  let boost: BoostData | undefined
  let side = rnd && rnd() < 0.5 ? 1 : -1, n = 0
  mids.forEach((m, i) => {
    if (i === bAt && plan.boost) { boost = { kind: plan.boost, crossingSec: m, xM: 1.05 * side, yM: 2.4 }; side = -side; return }
    if (i % 4 === 3) return
    n++
    const second = k >= 4 && n % 7 === 0 ? 'star' : n % 3 === 0 ? 'twin' : 'kite'
    ;[[-0.24, 2.3, 1.35], [0.24, 2.7, 1.8]].forEach(([dt, x, y], j) => {
      crystals.push({ id: `${base.id}C${crystals.length + 1}`, kind: j ? second : 'kite', crossingSec: Math.round((m + dt) * 100) / 100, xM: Math.round(side * x * 100) / 100, yM: y })
    })
    side = -side
  })
  const run: RunData = {
    ...base, speedMps: plan.speed, durationSec: T, rangeSec: [T - 2, T + 2], order: plan.order,
    cleanHits: obstacles.reduce((h, o) => h + (o.arms ?? 1), 0), obstacles, crystals,
  }
  delete run.boost
  delete (run as { extras?: unknown }).extras
  if (boost) run.boost = boost
  return run
}

const defaultHues = (): Record<string, number> => Object.fromEntries(FAMILIES.map((f, i) => [f, 2 * i]))
/** every run composed with this seed (null: the default cosmetics). The seed first deals each family its own jewel
 *  (a shuffle, so no two families share one) and that jewel's cut, then each machine its build */
export function composeRuns(levels: Levels, seed: number | null): Levels {
  const rnd = seed === null ? null : mulberry32(seed)
  const deck = Array.from({ length: JEWELS }, (_, i) => i)
  if (rnd) for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]] }
  const hues = Object.fromEntries(FAMILIES.map((f, i) => [f, 2 * deck[i] + (rnd && rnd() < 0.5 ? 1 : 0)]))
  return { ...levels, runs: levels.runs.map((r, k) => composeRun(k, r, rnd, hues)) }
}
