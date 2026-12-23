// The course along one straight line: distance s (metres) runs along -Z (world z = -s), the eye at 1.70 m. One
// enclosed tunnel from the entrance in the facility hall to the bright exit after Gate 8: no open sky, no gaps. The
// drone floats on the tunnel's centre line: the shell's floor lies TUNNEL_H / 2 under the eye and its roof as far
// over it, while everything the player meets (the glass, the gate walls, crystals, the aim) keeps its height about the
// eye.
// Pure maths with no engine imports, so the Node tests use the same numbers as the game.
//
// Run timing: t = 0 as the camera crosses the gate plane at cruising speed v. An obstacle or crystal listed at
// crossingSec stands at v x crossingSec past that plane. The next gate's wall is at v x (T - 0.4) + 4.85 m: speed eases
// v -> 0 with a symmetric smoothstep over the last 0.8 s (covering 0.4 v), leaving the camera 4.85 m before the wall.
import type { Levels, RunData, ObstacleData, CrystalData, BoostData } from './data.ts'
import { MANEUVERS, chamberSec, type Maneuver } from './maneuvers.ts'

export const EYE = 1.7
export const GATE_STOP = 4.85
export const BRAKE_SEC = 0.8
export const ACCEL_SEC = 0.5
export const PLAYER_R = 0.24
/** how much bigger the tunnel stands than its first design (7.6 m by 5.2 m): every wall-to-wall and floor-to-roof
 *  part grows by it, while what the player meets keeps its human size (eye height, the gate wall, the glass and the
 *  lanes the hazards cross), so the tunnel towers round the player */
export const TUNNEL_K = 1.5
/** the tunnel's inside: 11.4 m wide (x +-5.7), 7.8 m to the roof */
export const TUNNEL_HALF_W = 3.8 * TUNNEL_K
export const TUNNEL_H = 5.2 * TUNNEL_K
/** the shell's floor and roof (y): the eye rides at the section's centre, floating (3.9 m clear above and below) */
export const FLOOR_Y = EYE - TUNNEL_H / 2
export const ROOF_Y = EYE + TUNNEL_H / 2
/** where the walls meet the roof the shell is chamfered at 45 degrees (world/tunnel.ts CHAMFER): every point inside
 *  keeps |x| + y <= SHELL_DIAG. The bays between the ribs are recessed, so a mount on a wall meets the wall's frame:
 *  its skirt over the floor and its top band, which ends where the chamfer starts (WALL_TOP_Y) */
export const SHELL_CHAMFER = 0.7 * TUNNEL_K
export const SHELL_DIAG = TUNNEL_HALF_W + ROOF_Y - SHELL_CHAMFER
export const WALL_TOP_Y = ROOF_Y - SHELL_CHAMFER
/** the shell's ribs stand every RIB_EVERY m from the entrance (world/tunnel.ts MODULE). A rib within RIB_CLEAR of a
 *  machine is left out and the machine closes the shell's seam there itself, so no rib ever cuts through a machine */
export const ENTRANCE_S = 4, RIB_EVERY = 7, RIB_CLEAR = 1.1
/** the rib a machine standing at s replaces, if one stands within RIB_CLEAR of it */
export function ribNear(s: number): number | undefined {
  const r = ENTRANCE_S + Math.max(1, Math.round((s - ENTRANCE_S) / RIB_EVERY)) * RIB_EVERY
  return Math.abs(r - s) < RIB_CLEAR ? r : undefined
}
/** the gate wall: a crystal wall 6.6 m wide and 5.0 m tall (y 0 to 5) in a bulkhead (jambs, a header and a sill
 *  fill the rest of the tunnel's section round it) */
export const WALL_HALF_W = 3.3
export const WALL_H = 5.0
export const G = 9.8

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

export interface PlacedObstacle extends ObstacleData {
  id: string; s: number; run: number; unitIds: string[]
  /** the rib this machine replaces (ribNear): the tunnel leaves it out and the machine closes the seam */
  ribS?: number
}
export interface PlacedCrystal extends CrystalData { s: number; run: number }
export interface PlacedBoost extends BoostData { id: string; s: number; run: number }
/** a run's hazard-free chamber (see maneuvers.ts): run seconds t0..t1, course metres s0..s1 */
export interface Chamber { m: Maneuver; t0: number; t1: number; s0: number; s1: number }
export interface RunLayout {
  index: number; data: RunData; gateS: number; v: number; T: number; stopS: number; nextGateS: number
  obstacles: PlacedObstacle[]; crystals: PlacedCrystal[]; boost: PlacedBoost | null
  chamber: Chamber | null
}
export interface RouteLayout {
  /** the entrance wall in the facility hall (opens free; no target, no cost) */
  entranceS: number
  practicePaneS: number; practiceStopS: number
  demoGateS: number
  /** the warm-up after the demo gate: four free targets suspended in the tunnel before Gate 1 */
  warmS: number[]
  gateS: number[]
  runs: RunLayout[]
  finalRestS: number; prismS: number; prismY: number
  /** the enclosed tunnel: entrance to the bright exit */
  tunnelStartS: number; tunnelEndS: number
  /** the bright exit chamber behind Gate 8 */
  exitS: number
  /** floor under the whole course (one piece) */
  segments: [number, number][]
  finalV: number
}

// ---------------------------------------------------------------- moving families (tau = run time - crossingSec)
/** a smoothed triangle wave in -1..1 that rests at both limits (velocity 0 there) and crosses 0 at tau = 0 */
function dwell(tau: number, period: number): number {
  const tri = (2 / Math.PI) * Math.asin(Math.sin((2 * Math.PI * tau) / period))
  const c = Math.max(-1, Math.min(1, tri * 1.25))
  return (3 * c - c * c * c) / 2
}
/** shutter plate centre x: 1.12 m either side, 3.8 s period, smooth reverse, a short rest at each limit */
export function shutterX(o: ObstacleData, t: number): number {
  return (o.startDirection ?? 1) * (o.amplitudeM ?? 1.12) * dwell(t - o.crossingSec, o.periodSec ?? 3.8)
}
/** sweeper wedge centre height: through eye height at the crossing, 1.25 m either way */
export const SWEEP_Y = EYE, SWEEP_A = 1.25
export function sweeperY(o: ObstacleData, t: number): number {
  return SWEEP_Y + (o.startDirection ?? 1) * SWEEP_A * dwell(t - o.crossingSec, o.periodSec ?? 3.4)
}
/** pendulum: pivot under the roof, rod L, a real (non-linear) swing, tabulated once by RK4 */
export const PEND = { pivotY: 4.95, L: 2.9, amp: 0.66 }
let pendTable: Float32Array | null = null
let pendPeriod = 0
const PEND_DT = 1 / 480
function buildPend(): void {
  const k = G / PEND.L
  const f = (th: number) => -k * Math.sin(th)
  // start at the bottom moving with the energy of the full amplitude
  let th = 0, w = Math.sqrt(2 * k * (1 - Math.cos(PEND.amp)))
  const out: number[] = [0]
  let crossings = 0, prevTh = 0
  for (let i = 0; i < 480 * 8; i++) {
    const k1t = w, k1w = f(th)
    const k2t = w + 0.5 * PEND_DT * k1w, k2w = f(th + 0.5 * PEND_DT * k1t)
    const k3t = w + 0.5 * PEND_DT * k2w, k3w = f(th + 0.5 * PEND_DT * k2t)
    const k4t = w + PEND_DT * k3w, k4w = f(th + PEND_DT * k3t)
    th += (PEND_DT / 6) * (k1t + 2 * k2t + 2 * k3t + k4t)
    w += (PEND_DT / 6) * (k1w + 2 * k2w + 2 * k3w + k4w)
    if (prevTh < 0 && th >= 0) { crossings++; if (crossings === 1) { pendPeriod = (i + 1 - th / (th - prevTh)) * PEND_DT; break } }
    out.push(th)
    prevTh = th
  }
  pendTable = new Float32Array(out)
}
export function pendulumPeriod(): number { if (!pendTable) buildPend(); return pendPeriod }
/** swing angle (rad; positive swings the mass toward +x) */
export function pendulumTheta(o: ObstacleData, t: number): number {
  if (!pendTable) buildPend()
  const P = pendPeriod
  let u = (t - o.crossingSec) % P
  if (u < 0) u += P
  const f = u / PEND_DT, i = Math.min(pendTable!.length - 2, Math.floor(f))
  const th = pendTable![i] + (pendTable![i + 1] - pendTable![i]) * (f - i)
  return (o.startDirection ?? 1) * th
}
/** drop carriage: latched up high, warns 0.6 s, falls 1.2 m in 0.495 s, brakes in 0.1 s, holds in the lane; the
 *  recovery motor lifts a missed weight back later. Released 1.2 s (a readable window) before the drone arrives */
export const DROP = { laneY: 1.75, fall: 1.2, fallSec: Math.sqrt((2 * 1.2) / G), brakeSec: 0.1, warnSec: 0.6, window: 1.2, liftSec: 2.2, liftAt: 1.6 }
export const DROP_TOTAL = DROP.fall + (G * DROP.fallSec * DROP.brakeSec) / 2
export const DROP_UP_Y = DROP.laneY + DROP_TOTAL
export function dropRelease(o: ObstacleData): number { return o.crossingSec - DROP.window - DROP.fallSec - DROP.brakeSec }
export function dropY(o: ObstacleData, t: number): number {
  const r = dropRelease(o), u = t - r
  if (u <= 0) return DROP_UP_Y
  if (u < DROP.fallSec) return DROP_UP_Y - 0.5 * G * u * u
  const v = G * DROP.fallSec, b = u - DROP.fallSec
  if (b < DROP.brakeSec) return DROP_UP_Y - DROP.fall - (v * b - (0.5 * v * b * b) / DROP.brakeSec)
  const l = t - (o.crossingSec + DROP.liftAt)
  if (l <= 0) return DROP.laneY
  return DROP.laneY + DROP_TOTAL * smooth(l / DROP.liftSec)
}
/** the warning light before the release: 0 off, 1 lit (blinks 4 times in 0.6 s) */
export function dropWarn(o: ObstacleData, t: number): number {
  const u = t - (dropRelease(o) - DROP.warnSec)
  if (u < 0 || u > DROP.warnSec) return 0
  return Math.floor(u / (DROP.warnSec / 8)) % 2 ? 0.25 : 1
}
/** hub: two opposed vanes on a fixed side hub, one turn every 4.4 s; vane 0 sweeps the lane centre at the crossing.
 *  Each vane runs from r0 to r0 + len (3.57 m) from the hub's centre, which stands at eye height on the tunnel's centre
 *  line: the vanes clear the floor, the roof and the wall's ribs as they turn */
export const HUB = { x: 1.85, y: EYE, r0: 0.42, len: 3.15 }
export function hubAngle(o: ObstacleData, t: number, k: number): number {
  const side = o.side ?? -1, hx = side * HUB.x
  const a0 = Math.atan2(EYE - HUB.y, -hx)
  const spin = side < 0 ? -1 : 1 // the left hub turns clockwise as the player sees it, the right one the other way
  return a0 + (spin * 2 * Math.PI * (t - o.crossingSec)) / (o.periodSec ?? 4.4) + k * Math.PI
}

export function buildRoute(levels: Levels): RouteLayout {
  const gateS: number[] = [82] // a warm-up stretch after the demo gate (28 m) before Gate 1
  const runs: RunLayout[] = []
  levels.runs.forEach((data, i) => {
    // the run's chamber is inserted at m.at: everything after it moves on by the chamber's length
    const m = MANEUVERS[i] ?? null
    const C = m ? chamberSec(m) : 0
    const shift = (sec: number) => (m && sec > m.at ? sec + C : sec)
    const g = gateS[i], v = data.speedMps, T = data.durationSec + C
    const at = (sec: number) => g + v * sec
    const count: Record<string, number> = {}
    const obstacles = data.obstacles.map((o): PlacedObstacle => {
      count[o.code] = (count[o.code] ?? 0) + 1
      const id = data.id + o.code + count[o.code]
      const unitIds = o.kind === 'hub' ? [id + 'a', id + 'b'] : [id]
      const sec = shift(o.crossingSec), s = at(sec), ribS = ribNear(s)
      return { ...o, crossingSec: sec, id, s, run: i, unitIds, ...(ribS === undefined ? {} : { ribS }) }
    })
    const crystals = data.crystals.map((c): PlacedCrystal => { const sec = shift(c.crossingSec); return { ...c, crossingSec: sec, s: at(sec), run: i } })
    const boost = data.boost ? { ...data.boost, crossingSec: shift(data.boost.crossingSec), id: data.id + 'B', s: at(shift(data.boost.crossingSec)), run: i } : null
    const chamber = m ? { m, t0: m.at, t1: m.at + C, s0: at(m.at), s1: at(m.at + C) } : null
    const nextGateS = g + v * (T - 0.4) + GATE_STOP
    runs.push({ index: i, data, gateS: g, v, T, stopS: g + runDistance(T, v, T), nextGateS, obstacles, crystals, boost, chamber })
    gateS.push(nextGateS)
  })
  const g8 = gateS[7]
  const finalV = GATE_STOP / (1.2 - ACCEL_SEC * 0.5) // cross the threshold about 1.2 s after the wall clears
  const finalRestS = g8 + finalV * 1.6 + 0.5 * finalV * 1.0
  const prismS = finalRestS + 8.8
  const entranceS = ENTRANCE_S
  return {
    entranceS, practicePaneS: 15, practiceStopS: 8, demoGateS: 28, warmS: [40, 50, 60, 70],
    gateS: gateS.slice(0, 8), runs, finalRestS, prismS, prismY: 2.6,
    tunnelStartS: entranceS, tunnelEndS: prismS + 16, exitS: g8 + 2,
    segments: [[-400, prismS + 16]], finalV,
  }
}

/** every rib a machine replaces (the run machines, the practice pane and the warm-up targets): the tunnel leaves
 *  these out */
export function machineRibs(R: RouteLayout): number[] {
  const out = R.runs.flatMap(r => r.obstacles.flatMap(o => (o.ribS === undefined ? [] : [o.ribS])))
  for (const s of [R.practicePaneS, ...R.warmS]) { const r = ribNear(s); if (r !== undefined) out.push(r) }
  return out
}

/** distance covered while braking from v to 0 with a smoothstep over `dur` s, tau seconds in */
export function brakeDistance(tau: number, v: number, dur: number): number {
  const x = Math.max(0, Math.min(1, tau / dur))
  return v * dur * (x - smoothInt(x))
}
