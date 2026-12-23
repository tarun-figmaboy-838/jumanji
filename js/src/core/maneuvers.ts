// The drone's authored flight in each run: one hazard-free chamber per run, inserted between two obstacle groups (the
// course is extended by its length, so no crossing time shifts relative to its neighbours). Inside it the drone, which
// already floats on the tunnel's centre line (the chamber tube's axis), turns about its own axis:
//   R01 float   a long, gentle climb and descent with a 4 degree bank each way
//   R02 sway    an S through the chamber, banking 8 degrees into each half
//   R03 tilt    a 45 degree turn into an angled corridor (gravity turns with it), held, recovered
//   R04 side    a 90 degree turn onto the right wall (gravity turns with it), held, recovered
//   R05 invert  a 180 degree inversion onto the roof (gravity turns with it), held, recovered
//   R06 rings   alternating banks under independently turning rings (the camera only)
//   R07 roll    one full 360 degree barrel roll through a large ring (the camera only: gravity stays down)
// The roll is an explicit angle (never a shortest-path rotation), so a full turn really turns. Gravity keeps its
// magnitude while it turns: it is rotated, never interpolated through zero. Pure maths: the Node tests use it too.

export type ManeuverKind = 'float' | 'sway' | 'tilt' | 'side' | 'invert' | 'rings' | 'roll'
export interface Maneuver {
  kind: ManeuverKind
  /** run seconds (in levels.json's timing) where the chamber is inserted: between two obstacle crossings */
  at: number
  /** the turn (rad, positive = rolls to the right: the right wall comes down) */
  angle: number
  /** seconds: turning in, holding, turning back (a roll and the banks use only tin) */
  tin: number
  hold: number
  tout: number
  /** level, hazard-free flight before and after the motion (s) */
  pad: number
  /** does gravity turn with the drone (a gravity chamber) or only the camera? */
  gravity: boolean
  /** a gentle rise and fall over the chamber (m): the open-tunnel floats only; in a tube the drone stays on its axis */
  lift: number
  /** an S across the tunnel (m either side) */
  sway: number
}

const M = (kind: ManeuverKind, at: number, angle: number, tin: number, hold: number, tout: number, gravity: boolean, lift: number, sway = 0): Maneuver =>
  ({ kind, at, angle, tin, hold, tout, pad: 0.7, gravity, lift, sway })

/** one per run, R01..R07: each in an empty gap (no crystals) near the middle of its run, splitting it in two */
export const MANEUVERS: Maneuver[] = [
  M('float', 21.5, 0.07, 4.2, 0, 0, false, 0.4),
  M('sway', 20.75, 0.14, 5.0, 0, 0, false, 0.3, 0.75),
  M('tilt', 20.0, Math.PI / 4, 1.8, 1.2, 1.8, true, 0),
  M('side', 28.45, Math.PI / 2, 2.6, 1.6, 2.6, true, 0),
  M('invert', 30.63, Math.PI, 3.6, 1.4, 3.6, true, 0),
  M('rings', 39.1, 0.17, 6.0, 0, 0, false, 0),
  M('roll', 28.73, Math.PI * 2, 5.6, 0, 0, false, 0),
]

/** the motion's own length (s) */
export const motionSec = (m: Maneuver): number => m.tin + m.hold + m.tout
/** the chamber's length in run time (s): the motion with its level padding */
export const chamberSec = (m: Maneuver): number => motionSec(m) + 2 * m.pad

/** smootherstep: zero velocity and acceleration at both ends (angular acceleration rises and falls smoothly) */
export const smoother = (x: number): number => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * x * (x * (x * 6 - 15) + 10))
const bump = (x: number): number => (x <= 0 || x >= 1 ? 0 : Math.sin(Math.PI * x) ** 2)

export interface FlightPose {
  /** the drone's roll (rad, explicit: a full turn reaches 2 pi) */
  roll: number
  /** the angle gravity has turned through (rad; 0 = down) */
  grav: number
  /** height above the centre line (m) and sideways offset (m) */
  lift: number
  x: number
  /** 0..1: how far into a major rotation (aim and hazards wait for it) */
  turning: number
}
const _pose: FlightPose = { roll: 0, grav: 0, lift: 0, x: 0, turning: 0 }

/** the drone's pose u seconds into the chamber (0 .. chamberSec): one shared object, read it at once */
export function poseAt(m: Maneuver, u: number): FlightPose {
  const p = _pose
  p.roll = 0; p.grav = 0; p.lift = 0; p.x = 0; p.turning = 0
  const C = chamberSec(m)
  if (u <= 0 || u >= C) return p
  // the rise over the first pad and the opening of the motion, down again at the end
  const up = Math.min(m.pad + m.tin * 0.5, C / 2)
  p.lift = m.lift * (smoother(u / up) - smoother((u - (C - up)) / up))
  const w = u - m.pad
  const T = motionSec(m)
  // a full roll ends a full turn round (2 pi, the same attitude as level), never wound back
  if (w >= T && m.kind === 'roll') { p.roll = m.angle; return p }
  if (w <= 0 || w >= T) return p
  switch (m.kind) {
    case 'float': p.roll = m.angle * Math.sin((2 * Math.PI * w) / T) * bump(w / T) ** 0.25; break
    case 'sway': {
      // an S: right then left; the bank leans into each half's curvature
      p.x = m.sway * Math.sin((2 * Math.PI * w) / T) * Math.min(1, bump(w / T) * 2.2)
      p.roll = m.angle * Math.sin((2 * Math.PI * w) / T) * bump(w / T) ** 0.5
      break
    }
    case 'rings': p.roll = m.angle * Math.sin((3 * Math.PI * w) / T) * bump(w / T) ** 0.5; break
    case 'roll': p.roll = m.angle * smoother(w / T); p.turning = bump(w / T); break
    default: {
      const k = smoother(w / m.tin) - smoother((w - m.tin - m.hold) / m.tout)
      p.roll = m.angle * k
      p.turning = Math.min(1, k * 1.5)
    }
  }
  if (m.gravity) p.grav = p.roll
  return p
}

/** gravity's direction for a turn of `a` rad (the drone's "down" as it rolls right): (sin a, -cos a), unit length */
export function gravityDir(a: number, out: { x: number; y: number; z: number }): typeof out {
  out.x = Math.sin(a); out.y = -Math.cos(a); out.z = 0
  return out
}
