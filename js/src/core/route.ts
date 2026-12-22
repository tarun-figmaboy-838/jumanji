// The course along one straight line: distance s (metres) runs along -Z (world z = -s), the eye at 1.70 m.
// Pure maths with no engine imports, so the Node tests use the same numbers as the game.
//
// Run timing (from the brief): t = 0 as the camera crosses the gate plane at cruising speed v. An obstacle or
// crystal listed at crossingSec stands at v x crossingSec past that plane. The next gate's centre is at
// v x (T - 0.4) + 4.85 m: speed eases v -> 0 with a symmetric smoothstep over the last 0.8 s (covering 0.4 v),
// leaving the camera 4.85 m before the gate.
import type { Levels, RunData, ObstacleData, CrystalData, BoostData, ExtraData } from './data.ts'

export const EYE = 1.7
export const GATE_STOP = 4.85
export const BRAKE_SEC = 0.8
export const ACCEL_SEC = 0.5
export const PLAYER_R = 0.24

export const smooth = (x: number): number => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x))
/** integral of smooth() from 0 to x (x in 0..1) */
const smoothInt = (x: number): number => (x <= 0 ? 0 : x >= 1 ? 0.5 + (x - 1) : x * x * x - (x * x * x * x) / 2)

/** distance travelled t seconds into a run of length T at speed v (braking over the last 0.8 s) */
export function runDistance(t: number, v: number, T: number): number {
  const b = T - BRAKE_SEC
  if (t <= b) return v * Math.max(0, t)
  const tau = Math.min(t - b, BRAKE_SEC)
  return v * b + v * (tau - BRAKE_SEC * smoothInt(tau / BRAKE_SEC))
}
export function runSpeed(t: number, v: number, T: number): number {
  const b = T - BRAKE_SEC
  if (t <= b) return v
  return v * (1 - smooth((t - b) / BRAKE_SEC))
}

/** Rest-to-rest move: smoothstep speed-up over `accel` s, cruise at v, smoothstep stop over `brake` s. */
export class Glide {
  readonly s0: number; readonly s1: number; readonly v: number; readonly accel: number; readonly brake: number
  readonly cruise: number; readonly duration: number
  constructor(s0: number, s1: number, vMax: number, accel = ACCEL_SEC, brake = BRAKE_SEC) {
    const D = Math.abs(s1 - s0)
    let v = vMax
    if (D < 0.5 * v * (accel + brake)) v = D / (0.5 * (accel + brake))
    this.s0 = s0; this.s1 = s1; this.v = v; this.accel = accel; this.brake = brake
    this.cruise = v > 0 ? (D - 0.5 * v * (accel + brake)) / v : 0
    this.duration = v > 0 ? accel + this.cruise + brake : 0
  }
  at(t: number): { s: number; v: number } {
    const dir = Math.sign(this.s1 - this.s0) || 1
    const { v, accel, brake, cruise } = this
    if (v <= 0 || t >= this.duration) return { s: this.s1, v: 0 }
    if (t <= 0) return { s: this.s0, v: 0 }
    let d: number, sp: number
    if (t < accel) { d = v * accel * smoothInt(t / accel); sp = v * smooth(t / accel) }
    else if (t < accel + cruise) { d = 0.5 * v * accel + v * (t - accel); sp = v }
    else { const tau = t - accel - cruise; d = 0.5 * v * accel + v * cruise + v * (tau - brake * smoothInt(tau / brake)); sp = v * (1 - smooth(tau / brake)) }
    return { s: this.s0 + dir * d, v: sp }
  }
}

/** From rest: smoothstep up to v over `accel` s, then cruise (the pass through an opened gate). */
export function launchDistance(t: number, v: number, accel = ACCEL_SEC): number {
  if (t <= 0) return 0
  if (t < accel) return v * accel * smoothInt(t / accel)
  return 0.5 * v * accel + v * (t - accel)
}
/** seconds from rest at the gate stop to the gate plane: 4.85 / v + 0.25 */
export const passSeconds = (v: number, accel = ACCEL_SEC): number => accel + (GATE_STOP - 0.5 * v * accel) / v

export interface PlacedObstacle extends ObstacleData { id: string; s: number; run: number; armIds?: [string, string] }
export interface PlacedExtra extends ExtraData { id: string; s: number; run: number }
export interface PlacedCrystal extends CrystalData { s: number; run: number }
export interface PlacedBoost extends BoostData { id: string; s: number; run: number }
export interface RunLayout {
  index: number; data: RunData; gateS: number; v: number; T: number; stopS: number; nextGateS: number
  obstacles: PlacedObstacle[]; crystals: PlacedCrystal[]; boost: PlacedBoost | null; extras: PlacedExtra[]
}
export interface RouteLayout {
  titleS: number; playS: number; missionS: number
  /** the free entrance on the opening approach (no target, no cost) */
  entranceS: number
  practicePaneS: number; practiceStopS: number
  demoGateS: number
  /** the warm-up after the demo gate: standing prisms on the open deck before Gate 1, smashed on the move */
  warmS: number[]
  gateS: number[]
  runs: RunLayout[]
  finalRestS: number; prismS: number; prismY: number
  trackStartS: number; trackEndS: number; tipEndS: number
  segments: [number, number][]
  /** open sky: stretches with no room and no deck, entered and left through a glowing portal wall */
  open: [number, number][]
  finalV: number
}

export const ROTOR_ANGLE_AT_CROSSING = (-14 * Math.PI) / 180
/** shutter centre x at run time t */
export function shutterX(o: ObstacleData, t: number): number {
  return (o.startDirection ?? 1) * (o.amplitudeM ?? 1.12) * Math.sin((2 * Math.PI * t) / (o.periodSec ?? 3.8))
}
/** angle (radians, counter-clockwise as the player sees it) of rotor arm k (0 = the approaching arm) at run time t */
export function rotorAngle(o: ObstacleData, t: number, k: number): number {
  return ROTOR_ANGLE_AT_CROSSING - (2 * Math.PI * (t - o.crossingSec)) / (o.periodSec ?? 4.4) + k * Math.PI
}

export function buildRoute(levels: Levels): RouteLayout {
  const gateS: number[] = [82] // 54 m of warm-up deck after the demo gate (28 m)
  const runs: RunLayout[] = []
  levels.runs.forEach((data, i) => {
    const g = gateS[i], v = data.speedMps, T = data.durationSec
    const at = (sec: number) => g + v * sec
    let pn = 0, sn = 0, rn = 0
    const obstacles = data.obstacles.map((o): PlacedObstacle => {
      const tag = o.kind === 'pane' ? 'P' + ++pn : o.kind === 'shutter' ? 'S' + ++sn : 'R' + ++rn
      const id = data.id + tag
      return { ...o, id, s: at(o.crossingSec), run: i, armIds: o.kind === 'rotor' ? [id + 'a', id + 'b'] : undefined }
    })
    const crystals = data.crystals.map((c): PlacedCrystal => ({ ...c, s: at(c.crossingSec), run: i }))
    const boost = data.boost ? { ...data.boost, id: data.id + 'B', s: at(data.boost.crossingSec), run: i } : null
    const extras = (data.extras ?? []).map((x, j): PlacedExtra => ({ ...x, id: data.id + 'X' + (j + 1), s: at(x.crossingSec), run: i }))
    const nextGateS = g + v * (T - 0.4) + GATE_STOP
    runs.push({ index: i, data, gateS: g, v, T, stopS: g + runDistance(T, v, T), nextGateS, obstacles, crystals, boost, extras })
    gateS.push(nextGateS)
  })
  const g8 = gateS[7]
  const finalV = GATE_STOP / (1.2 - ACCEL_SEC * 0.5) // cross the threshold about 1.2 s after the doors open
  const finalRestS = g8 + finalV * 1.6 + 0.5 * finalV * 1.0
  const prismS = finalRestS + 8.8
  // deck: one continuous strip with short open-air gaps under every rotor, and floating gaps in the later runs
  const gaps: [number, number][] = []
  for (const r of runs) {
    const keep: number[] = [r.gateS, r.nextGateS, ...r.obstacles.filter(o => o.kind !== 'rotor').map(o => o.s), ...r.extras.map(x => x.s)]
    for (const o of r.obstacles) if (o.kind === 'rotor') gaps.push([o.s - 0.6, o.s + 0.6])
    if (r.index >= 4) {
      for (let s = r.gateS + 9; s < r.nextGateS - 6; s += 13) {
        if (keep.every(k => Math.abs(k - s) > 2.2) && r.obstacles.every(o => o.kind !== 'rotor' || Math.abs(o.s - s) > 3)) gaps.push([s - 0.25, s + 0.25])
      }
    }
  }
  // open sky: from Run 2 on, one stretch of each run (about 46 m, well clear of both gates, as few machines as
  // possible) has no room and no deck. Glass and crystals there float in open air; a sweeper or pendulum stands on its
  // own floating island of deck. Its two ends are portal walls, so they keep 3 m clear of glass, crystals and the
  // boost ring (2.4 m in the densest runs, where no 3 m pair fits).
  const open: [number, number][] = []
  for (const r of runs) {
    if (r.index < 1) continue
    const busy = [...r.obstacles.map(o => o.s), ...r.crystals.map(c => c.s), ...(r.boost ? [r.boost.s] : [])]
    const lo = r.gateS + 11, hi = r.nextGateS - 11, mid = (r.gateS + r.nextGateS) / 2
    // its ends can stand only where nothing is that close; take the pair that holds the fewest machines, runs longest
    // (up to 46 m) and sits nearest the middle of the run
    const pick = (room: number, step: number) => {
      const ends: number[] = []
      for (let z = lo; z <= hi; z += step) if (busy.every(b => Math.abs(b - z) > room)) ends.push(z)
      let best: [number, number] | null = null, bestScore = Infinity
      for (let i = 0; i < ends.length; i++) for (let j = i + 1; j < ends.length; j++) {
        const a = ends[i], b = ends[j], len = b - a
        if (len < 16) continue
        if (len > 46) break
        const score = r.extras.filter(x => x.s > a - 1 && x.s < b + 1).length * 100 - len + Math.abs((a + b) / 2 - mid) * 0.05
        if (score < bestScore) { bestScore = score; best = [a, b] }
      }
      return best
    }
    const best = pick(3, 0.5) ?? pick(2.4, 0.1)
    if (!best) continue
    const [a, b] = best
    open.push([a, b])
    // no deck in the open, except an island under each machine
    let cur = a
    for (const x of r.extras.filter(x => x.s > a && x.s < b).sort((p, q) => p.s - q.s)) {
      if (x.s - 3.6 > cur) gaps.push([cur, x.s - 3.6])
      cur = x.s + 3.6
    }
    if (b > cur) gaps.push([cur, b])
  }
  open.sort((a, b) => a[0] - b[0])
  gaps.sort((a, b) => a[0] - b[0])
  const trackStartS = -10, trackEndS = prismS - 5.5, tipEndS = prismS + 0.4
  const segments: [number, number][] = []
  let cur = trackStartS
  for (const [a, b] of gaps) { if (a > cur) segments.push([cur, a]); cur = Math.max(cur, b) }
  segments.push([cur, trackEndS])
  return {
    titleS: 0, playS: 1.5, missionS: 4.5, entranceS: 5.2, practicePaneS: 15, practiceStopS: 8, demoGateS: 28, warmS: [40, 50, 60, 70],
    gateS: gateS.slice(0, 8), runs, finalRestS, prismS, prismY: 2.95, trackStartS, trackEndS, tipEndS, segments, open, finalV,
  }
}

/** distance covered while braking from v to 0 with a smoothstep over `dur` s, tau seconds in */
export function brakeDistance(tau: number, v: number, dur: number): number {
  const x = Math.max(0, Math.min(1, tau / dur))
  return v * dur * (x - smoothInt(x))
}
