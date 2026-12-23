// The way out (S20): after Gate 8 the drone launches through the last threshold, picks up speed down the tunnel's last
// stretch toward the light, bursts out of the tunnel's mouth into the open air high over the crystal city, and glides
// to rest out there, rising a little and tipping its nose down so the city spreads below. The prize hangs in the open
// ahead of it. Pure maths with no engine imports (the Node tests use the same numbers); every place comes from the
// route (the last gate, the threshold speed) and the tunnel's mouth, so it follows any change to the course.
//
// Finale time t: t = 0 as the camera crosses Gate 8's plane at the threshold speed v0 (the launch before it is the
// route's own pass). From there: a smoothstep speed-up to EXIT_V over EXIT_ACCEL s, a cruise, the mouth, and a
// smoothstep brake to rest over EXIT_BRAKE s, OUT_M past the mouth.
import { EYE, smooth, brakeDistance, type RouteLayout } from './route.ts'

/** past the mouth: how far the drone glides on (m), how much it climbs (m) and how far its nose dips (rad) */
export const OUT_M = 18
export const RISE_M = 1.6
export const DIP = 0.105
/** the bank as it leaves the mouth (rad): a gentle lean that comes back level (none in comfort mode) */
export const EXIT_BANK = 0.045
/** the run to the light: top speed (m/s), the speed-up after the threshold and the brake outside (s) */
export const EXIT_V = 13
export const EXIT_ACCEL = 1.3
export const EXIT_BRAKE = 2.7
/** the prize: this far ahead of the resting drone along its settled line of sight (m), a touch above it (rad) */
export const PRIZE_D = 8.8
export const PRIZE_UP = 0.03
/** the light flooding in at the mouth: the exposure's lift at its peak (full motion, reduced motion), how long it
 *  builds before the mouth and how long the eye takes to settle after it (s) */
export const FLOOD = { peak: 0.55, reduced: 0.18, build: 0.9, settle: 1.7 }
/** the air opens over this many metres before the mouth (the fog thins, the light turns to the sky's) */
export const OPEN_M = 30

/** integral of smooth() from 0 to x (x in 0..1) */
const smoothInt = (x: number): number => (x <= 0 ? 0 : x >= 1 ? 0.5 + (x - 1) : x * x * x - (x * x * x * x) / 2)

export interface EndingPose { s: number; lift: number; pitch: number; roll: number }

export class Ending {
  /** Gate 8's plane, the speed the drone crosses it at, and the tunnel's mouth (where its last module ends) */
  readonly g8: number; readonly v0: number; readonly mouthS: number
  /** the cruise speed (EXIT_V, lower on a short stretch) and the cruise's length (s) */
  readonly v: number; readonly cruise: number
  /** where the drone comes to rest, and when; when it passes the mouth */
  readonly restS: number; readonly tRest: number; readonly tMouth: number
  /** the resting eye: height and pitch (nose down) */
  readonly restY: number; readonly restPitch: number
  /** the prize's centre (distance along the course, height) */
  readonly prizeS: number; readonly prizeY: number

  constructor(route: RouteLayout, mouthS: number) {
    this.g8 = route.gateS[7]
    this.v0 = route.finalV
    this.mouthS = mouthS
    this.restS = mouthS + OUT_M
    const D = this.restS - this.g8, a = EXIT_ACCEL, b = EXIT_BRAKE, v0 = this.v0
    // the speed-up covers v0 a + (v - v0) a / 2, the brake v b / 2: a short stretch lowers the top speed instead
    let v = EXIT_V
    if (v0 * a + (v - v0) * a * 0.5 + v * b * 0.5 > D) v = Math.max(v0, (D - v0 * a * 0.5) / (a * 0.5 + b * 0.5))
    this.v = v
    this.cruise = Math.max(0, (D - v0 * a - (v - v0) * a * 0.5 - v * b * 0.5) / v)
    this.tRest = a + this.cruise + b
    // when the mouth goes by (the distance only grows: a bisection)
    let lo = 0, hi = this.tRest
    for (let i = 0; i < 48; i++) { const m = (lo + hi) / 2; if (this.distance(m) < mouthS) lo = m; else hi = m }
    this.tMouth = (lo + hi) / 2
    this.restY = EYE + RISE_M
    this.restPitch = -DIP
    const look = this.restPitch + PRIZE_UP
    this.prizeS = this.restS + PRIZE_D * Math.cos(look)
    this.prizeY = this.restY + PRIZE_D * Math.sin(look)
  }

  /** the course distance t seconds after Gate 8's plane (t >= 0) */
  distance(t: number): number {
    const a = EXIT_ACCEL, b = EXIT_BRAKE, v0 = this.v0, v = this.v
    if (t <= 0) return this.g8 + v0 * t
    if (t < a) return this.g8 + v0 * t + (v - v0) * a * smoothInt(t / a)
    const sA = this.g8 + v0 * a + (v - v0) * a * 0.5
    if (t < a + this.cruise) return sA + v * (t - a)
    return Math.min(this.restS, sA + v * this.cruise + brakeDistance(t - a - this.cruise, v, b))
  }
  /** 0 inside, rising to 1 as the drone leaves the mouth and settles (the climb, the dip and the bank follow it) */
  outside(t: number): number { return smooth((t - this.tMouth + 0.35) / (this.tRest - this.tMouth + 0.35)) }
  /** the drone's pose t seconds after Gate 8's plane */
  pose(t: number, out: EndingPose = { s: 0, lift: 0, pitch: 0, roll: 0 }): EndingPose {
    const k = this.outside(t)
    out.s = this.distance(t)
    out.lift = RISE_M * k
    out.pitch = this.restPitch * k
    out.roll = EXIT_BANK * Math.sin(Math.PI * k)
    return out
  }
  /** the light flooding in: 0..1 (it builds toward the mouth and settles after it, like an eye adjusting) */
  flood(t: number): number {
    const u = t - this.tMouth
    return u < 0 ? smooth((u + FLOOD.build) / FLOOD.build) : 1 - smooth(u / FLOOD.settle)
  }
  /** how open the air is at distance s: 0 in the tunnel, 1 from the mouth on */
  open(s: number): number { return smooth((s - (this.mouthS - OPEN_M)) / OPEN_M) }
}
