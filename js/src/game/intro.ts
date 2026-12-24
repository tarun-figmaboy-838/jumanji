// "The Only Way In": the opening story, from Play to the practice pane (about 53 s; Skip intro at any point).
//   Play    the title dips to black (0.45 s, on the game clock) and the story opens in deep space
//   1.6-12  deep space: the planet, the stars, a beat of quiet; Pip zooms in past the lens; tracked beside it at
//           lens height, the scan beam out of its lens reads a lopsided rock ("Scanning for Crystal World..." / "That's a rock.")
//   12-19   the scan crosses empty space, three far points answer; Pip brakes, overshoots, backs off; the points
//           join into the practice pane's triangle, three pink crystal edges fly in and lock into a frame round it,
//           a black hole opens inside (lensed stars, a photon ring, a tilted accretion disk and its far side arching over
//           the shadow), starlight bends in
//   19-25.4 the rock is pulled in first, spun down and swallowed by the shadow (a flash on the photon ring); Pip,
//           proud, then pulled too: thrusters swivelled back, a held beat, a slide ("I found the portal!" / "Oh. It
//           found me!"); followed across the rim and down into the shadow, which grows to fill the screen
//   25.4-28.6 the crossing: the dark parts in a ring of light down a wormhole to the way out, a pink triangle with the
//           light of the far side at its heart; its light swells to white, then recedes into the prism's facet
//   28.6-36 Crystal World: the title's pink prism hangs over the approach, the portal's swirl open in its facet; the rock
//           pops out of it, then Pip, whooshing past the lens; the camera swings round after it to the skyline and
//           the capital far off; Pip brakes, wobbles once and hovers ("Crystal World.", whispered)
//   36-42   the rock reaches the shield first (tink): a hexagonal ripple shows a dome over everything; Pip brakes
//           short; the rock bounces past ("Thanks, Rocky."); the ripple drains down to the dome's one opening
//   42-48   down to the real entrance: a cyan route lights, eight closed facets on the arch catch the light in turn
//           and stay locked ("Clear all eight tunnel gates to enter the city." / Pip, to the player: "I fly. You
//           aim."), the scanner folds away and the launcher clicks in
//   48-54   the real shutter opens; the camera tracks behind Pip, passes under it to just ahead of the lens and eases
//           onto the practice stop exactly as gameplay will hold it; the HUD settles in (progress, balls, pause)
// Everything runs on the game clock (fixed steps; a pause or a hidden tab freezes it, the lines and the sounds):
// one data timeline of shots (position, look and lens splines per world), Pip's acts, cues and lines. step() moves
// the clock and fires one-shot cues; render() is the only writer of the camera while the story runs. The entrance
// is never passed before it has opened (the clock holds; after 3 s it is opened outright). Reduced motion: five
// stable views (the scan, the portal, the blocked city, the tunnel, the practice pane) with short fades, each held
// until its lines are done.
import * as THREE from 'three'
import { Path, Point3, Track, aim, type V3 } from './cinematic.ts'
import { IntroSets, SPACE_AT, RIFT_AT, SUN_DIR, SHIELD_HIT } from '../world/introSets.ts'
import { Pip } from '../world/pip.ts'
import type { View } from '../world/view.ts'
import type { Facility } from '../world/facility.ts'
import type { GateWall } from '../world/gateWall.ts'
import type { Env } from '../world/env.ts'
import type { Music } from '../audio/music.ts'
import type { Voice, VoiceStyle } from '../audio/voice.ts'
import type { AudioSys } from '../audio/audio.ts'
import { gsap, EASE } from '../ui/motion.ts'

export type World = 'title' | 'space' | 'rift' | 'city'
/** the cuts (hidden by a crystal facet sweeping across the lens), the end; the story opens in space at START after
 *  the title's dip to black (DIP s of game time) */
export const CUT = { rift: 25.45, city: 28.6 }, END = 54, START = 1.6
const DIP = 0.45
/** the way out: the title prism, hung over the approach for the story, its facet (local +z, 4.52 out) turned to where
 *  Pip will hover; the rock and Pip come out of it along n */
const EXIT = (() => {
  const E = new THREE.Vector3(24.0, 47.6, 104.5), scale = 0.32
  const n = new THREE.Vector3(15.25, 44.3, 94.0).sub(E).normalize()
  return { E, n, scale, F: E.clone().addScaledVector(n, 4.52 * scale) }
})()
/** the changes of world: into the shadow, out through a ring of light; the light at the end swelling, then receding */
const INTO = [24.95, CUT.rift, 26.05], OUTOF = [28.15, CUT.city, 29.1]
/** the camera passes the entrance's shutter after this; it holds here until the shutter is open */
const DOOR_AT = 51.4

export interface StoryHost {
  view: View; facility: Facility; entrance: GateWall; env: Env; music: Music; voice: Voice; audio: AudioSys
  /** the title frame: position, look, lens (landscape degrees) */
  titleShot(): { p: THREE.Vector3; l: THREE.Vector3; fov: number }
  /** the first gameplay frame's float at the practice stop (x, y offsets and the roll), as placeCamera draws it */
  floatPose(out: { x: number; y: number; roll: number }): void
  /** the HUD settling in: 1 progress at 0, 2 the ball counter, 3 the pause control */
  hudStage(n: 1 | 2 | 3): void
  /** the entrance's real release (and its sounds) */
  openDoor(reduced: boolean): void
}

// ------------------------------------------------------------------------------------------------ data helpers
type K4 = [number, number, number, number]
const at = (o: THREE.Vector3) => (keys: K4[]) => keys.map(k => ({ t: k[0], p: [k[1] + o.x, k[2] + o.y, k[3] + o.z] as V3 }))
const atV = (o: THREE.Vector3) => (keys: K4[]) => keys.map(k => ({ t: k[0], v: [k[1] + o.x, k[2] + o.y, k[3] + o.z] as V3 }))
const S = at(SPACE_AT), SV = atV(SPACE_AT), R = at(RIFT_AT), RV = atV(RIFT_AT), W = at(new THREE.Vector3()), WV = atV(new THREE.Vector3())
const clamp01 = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x)
const sm = (x: number) => { const u = clamp01(x); return u * u * (3 - 2 * u) }
const ramp = (t: number, a: number, b: number) => sm((t - a) / (b - a))
/** a key k metres out of the way-out facet along its normal (negative: still inside the prism) */
const fx = (t: number, k: number): K4 => { const p = EXIT.F.clone().addScaledVector(EXIT.n, k); return [t, p.x, p.y, p.z] }
/** a bump: up over a..b, down over c..d */
const bump = (t: number, a: number, b: number, c: number, d: number) => ramp(t, a, b) * (1 - ramp(t, c, d))

// ---- the shots: camera position, look target and lens, per world (space and the crossing in their own frames)
const CAM = {
  space: new Path(S([
    [START, 0.2, 0.08, 22.4], [3.0, 0, 0, 19.0], [3.6, 0, 0, 16.0], [4.4, 0.05, 0.02, 14.6], [5.4, 0.3, 0.04, 13.2], [6.6, 0.75, 0.05, 11.0],
    [9.0, 1.14, 0.05, 8.17], [11.4, 1.22, 0.06, 7.75], [12.3, 1.15, 0.08, 7.9], [13.3, 0.35, 0.2, 9.05], [14.6, -0.84, 0.29, 8.93],
    [16.5, -0.88, 0.3, 9.0], [19.2, -0.9, 0.3, 9.05], [20.4, -0.86, 0.3, 9.0], [22.1, -0.7, 0.3, 8.8], [23.3, 0.5, 0.36, 7.9],
    [24.4, 4.6, 0.45, 6.2], [25.45, 12.6, 0.26, 3.25],
  ])),
  rift: new Path(R([[25.0, 0.4, 0.2, 6.4], [25.45, 0.45, 0.22, 2.4], [26.5, 0.55, 0.25, -8.6], [27.6, 0.7, 0.28, -17.6], [28.6, 0.8, 0.3, -23.6]])),
  city: new Path(W([
    [28.2, 16.4, 45.75, 100.6], [28.6, 16.1, 45.6, 99.9], [29.4, 15.8, 45.35, 99.0], [30.6, 16.4, 44.7, 98.5], [31.8, 17.2, 44.6, 98.3],
    [33.0, 17.5, 45.4, 98.2], [34.1, 17.6, 45.6, 98.3], [35.4, 16.2, 44.6, 80], [36.4, 13.6, 42.4, 56], [37.1, 12.2, 41.4, 41.6],
    [37.6, 11.9, 41.1, 38.2], [38.6, 12.2, 40.75, 36.0], [39.4, 12.4, 40.9, 36.5], [40.6, 15.5, 45.5, 50], [41.4, 15.8, 46.5, 54],
    [42.0, 15.4, 45.8, 54.4], [43.5, 7, 25, 53], [45.0, 0.5, 13, 47], [46.0, 0.9, 7.85, 41.9], [47.0, 1.2, 7.95, 42.3], [48.0, 2.2, 8.4, 45], [49.4, 0.8, 5, 31.4],
    [50.6, 0.15, 2.3, 18], [51.8, 0, 1.66, 4.6], [52.3, 0, 1.6, 1.0], [52.8, 0, 1.65, -3.0], [53.4, 0, 1.69, -6.0], [54, 0, 1.7, -8],
  ])),
}
const LOOK = {
  space: new Point3(SV([
    [START, -40, 13, -80], [2.2, -36, 11.5, -80], [3.6, 0, 0, -80], [4.8, -1.5, -0.4, -20], [6.0, -1.6, -0.2, 4.0], [7.4, -0.9, 0.02, 5.4], [9.0, -0.69, 0.05, 5.8],
    [11.6, -0.45, 0.06, 5.5], [12.4, -0.6, 0.06, 5.4], [13.2, 0.6, 0.2, 5.5], [14.0, 5.0, 0.42, 3.9], [14.6, 8.0, 0.5, 2.7], [19.2, 8.4, 0.5, 2.8],
    [22.1, 8.6, 0.5, 3.0], [23.3, 8.8, 0.55, 3.6], [24.4, 13.0, 0.4, 2.9], [25.45, 16, 0.15, 1.9],
  ])),
  rift: new Point3(RV([[25.45, 0.1, 0.05, -8], [28.6, 0.35, 0.12, -34]])),
  city: new Point3(WV([
    // on the prism's facet as the rock and Pip come out, then swung round after Pip to the skyline
    ...[28.2, 28.6, 29.15].map(t => { const k = fx(t, 0); return [t, k[1], k[2], k[3]] as K4 }),
    [29.5, 24.72, 47.37, 103.09], [29.8, 25.53, 47.21, 101.03], [30.0, 25.77, 46.76, 96.87], [30.15, 23.22, 45.82, 91.64], [30.3, 18.5, 44.86, 88.88],
    [30.6, 15.53, 44.0, 88.56], [30.9, 14.37, 43.46, 88.78], [31.8, -3, 30, 0], [33.0, -14, 24, -60], [34.1, -14, 24, -60], [35.4, 4, 36, 10],
    [36.4, 10, 40, 26], [37.6, 10.2, 40.3, 31], [38.6, 9.6, 40.45, 33.2], [39.4, 9.4, 40.1, 31.5], [40.6, 5, 28, 8], [41.4, 3, 21, 8], [42.0, 2, 18, 10],
    [43.5, 0.5, 10, 10], [45.0, 0, 10, -4], [46.0, 1.4, 7.55, 39.0], [47.0, 1.3, 7.45, 38.5], [48.0, 0.6, 5.5, 22], [49.4, 0.2, 3.4, 12],
    [50.6, 0, 2.0, 0], [51.8, 0, 1.7, -20], [54, 0, 1.7, -30],
  ])),
}
/** the lens (vertical degrees, landscape; the view widens it on narrow screens). The title's is 50 */
const FOV = new Track([[0, 50], [3.6, 50], [5.6, 46], [12, 46], [14.2, 44], [19.2, 44], [22.2, 46], [25.45, 50], [28.6, 52], [31, 50], [34, 48], [37, 46], [39, 48], [42, 50], [45.5, 48], [48, 52], [51.8, 55], [54, 55]])

// ---- Pip: its body's path, where its lens looks, and its acts
const PIP = {
  space: new Path(S([
    [START, 3.6, 3.3, 27.0], [3.0, 2.5, 2.4, 18.0], [3.6, 1.5, 1.5, 14.2], [3.95, 0.45, 0.35, 13.4], [4.3, -0.7, -0.6, 12.9], [4.7, -1.8, -1.3, 12.2], [5.3, -2.1, -1.15, 10.6],
    [6.0, -1.6, -0.5, 9.3], [7.2, -1.1, -0.1, 8.0], [9.0, -0.9, 0, 7.2], [10.8, -0.75, 0.02, 6.9], [12.2, -0.6, 0.04, 6.6],
    [13.4, -0.45, 0.06, 6.62], [14.4, 0.42, 0.1, 6.85], [14.6, 0.5, 0.11, 6.88], [14.65, 0.5, 0.11, 6.88], [15.2, 0.44, 0.11, 6.87],
    [15.25, 0.44, 0.11, 6.87], [19.3, 0.42, 0.12, 6.88], [20.2, 0.44, 0.12, 6.86], [20.8, 0.6, 0.13, 6.82], [21.2, 0.78, 0.14, 6.76],
    [22.15, 0.8, 0.14, 6.75], [23.3, 2.6, 0.22, 6.2], [24.4, 7.0, 0.32, 4.8], [25.45, 14.6, 0.2, 2.4],
  ])),
  rift: new Path(R([[25.0, 0, 0, 4], [25.45, 0, 0, 0], [26.5, 0.1, 0.05, -11], [27.6, 0.2, 0.08, -20], [28.6, 0.3, 0.1, -26]])),
  city: new Path(W([
    // inside the prism, out of its facet fast, past the lens, braking to the hover
    fx(28.2, -0.9), fx(28.6, -0.9), fx(29.05, -0.35), fx(29.25, 0.5), fx(29.5, 2.4), fx(29.85, 5.0),
    [30.3, 16.6, 44.75, 95.5], [30.9, 15.45, 44.36, 94.25], [31.5, 15.27, 44.31, 94.05], [33.9, 15.25, 44.3, 94.0], [35.4, 13.9, 43.2, 72], [36.4, 12.0, 41.6, 50], [37.1, 10.6, 40.4, 34.2], [37.15, 10.6, 40.4, 34.2],
    [39.8, 10.5, 40.3, 34.4], [41.6, 9, 33, 37], [43.6, 3.5, 16, 40.5], [45.0, 0.6, 9.5, 41], [45.4, 1.2, 7.9, 40.4], [45.7, 1.6, 7.5, 40.0],
    [47.6, 1.55, 7.4, 39.8], [49.4, 0.6, 4.6, 28], [50.6, 0.15, 2.6, 16], [51.8, 0, 2.02, 3.6], [52.3, 0, 1.98, 0.9],
    [52.8, 0, 1.92, -2.4], [53.4, 0, 1.88, -5.3], [54, 0, 1.86, -7.55],
  ])),
}
const GAZE = {
  space: new Point3(SV([
    [3.6, -1, -1.5, 8], [5.3, -1.6, -0.6, 5.0], [6.0, -1.8, -0.1, 4.0], [6.7, -3.2, 0.1, 4.2], [7.7, -0.5, 0.1, 4.2],
    [8.25, 0.55, 0.1, 5.35], [11.8, 0.45, 0.08, 5.5], [12.4, 3.0, 0.3, 5.4], [13.0, 7, 0.6, 4.0], [13.3, 14, 0.8, 2.6], [25.45, 14, 0.8, 2.6],
  ])),
  rift: new Point3(RV([[25.45, 0, 0, -12], [28.6, 0.3, 0.1, -36]])),
  city: new Point3(WV([
    ...[28.2, 29.9].map(t => { const k = fx(t, 20); return [t, k[1], k[2], k[3]] as K4 }), [30.6, 12, 40, 60], [32.0, -10, 26, -60], [33.9, -10, 26, -60], [34.3, 10, 40, 30], [37.4, 10, 40, 29.6],
    [38.9, 12, 41, 40], [39.6, 8, 46, 20], [41.4, 1, 4, 30], [43.4, -13, 4, -1.5], [45.4, 13, 4, -1.5], [45.7, 0, 8, -2],
    [47.5, 0, 6, -2], [47.7, 0, 2, -10], [54, 0, 1.8, -40],
  ])),
}
/** the rock: drifting in space, pulled in first; out over the approach ahead of Pip, the shield, the bounce */
const ROCK = {
  space: new Path(S([[START, 1.15, 0.38, 4.35], [3.6, 1.0, 0.3, 4.6], [9.0, 0.6, 0.1, 5.3], [12.0, 0.45, 0.06, 5.5], [18.8, 0.3, 0, 5.2], [19.9, 3.6, 0.25, 4.7], [20.9, 8.6, 0.55, 3.4], [21.5, 14.0, 0.8, 2.6], [21.8, 15.2, 0.85, 2.2]])),
  city: new Path(W([fx(28.2, -0.9), fx(28.6, -0.9), fx(28.8, -0.3), fx(28.95, 0.7), fx(29.3, 3.2), [30.0, 21.53, 46.4, 94.6], [31, 19.8, 45.4, 85], [34, 13, 42, 58], [36.4, SHIELD_HIT.x, SHIELD_HIT.y, SHIELD_HIT.z], [37.1, 9.7, 40.15, 31.9], [37.75, 8.9, 40.8, 34.4], [38.4, 8.0, 41.3, 38.2], [39.2, 7.0, 42.0, 43.0], [41.5, 5.2, 43.5, 52]])),
}
const PIP_FACE = new Track([[3.6, 0], [5.6, 0], [6.2, 0.7], [12.0, 0.7], [12.4, 0.9], [19.2, 0.9], [20.2, 0.5], [22.2, 0.15], [25, 0], [30.6, 0], [31.4, 0.6], [34.1, 0.6], [34.4, 0], [37.2, 0], [37.6, 0.8], [45.4, 0.8], [45.7, 1], [47.4, 1], [47.7, 0.2], [54, 0]])
const PIP_IRIS = new Track([[0, 0.9], [9.15, 0.9], [9.3, 0.62], [9.85, 0.62], [10.3, 0.9], [13.3, 0.9], [13.6, 1.08], [15.4, 1.0], [19.3, 1.06], [22.1, 0.92], [22.3, 1.28], [24.2, 1.22], [25.4, 1.0], [33, 0.86], [36.3, 0.9], [36.5, 1.15], [37.4, 1.0], [46.2, 1.0], [46.5, 1.1], [47.3, 0.95]])
const PIP_SCAN = new Track([[5.4, 0], [5.9, 1], [9.9, 1], [10.5, 0.55], [12.2, 0.55], [12.6, 1], [14.4, 1], [15.1, 0], [43.3, 0], [43.6, 0.7], [45.4, 0.7], [45.7, 0]])
const PIP_SWEEP = new Track([[5.9, 0], [6.2, 0.26], [7.9, 0.26], [8.25, 0], [12.4, 0], [12.6, 0.32], [13.25, 0.32], [13.45, 0]])
const PIP_STRAIN = new Track([[20.4, 0], [21.0, 0.6], [22.05, 1], [22.3, 0.25], [25.3, 0.15], [25.5, 0]])
const PIP_SWIVEL = new Track([[20.5, 0], [20.95, 1], [22.15, 1], [22.6, 0.2], [25.3, 0]])
const PIP_LEAN = new Track([[19.1, 0], [19.45, 0.3], [20.0, 0.28], [20.4, 0], [37.0, 0], [37.15, -0.12], [37.5, 0]])

// ---- what is said, by whom, when (the earliest; a line waits for the one before it)
type Who = 'pip' | 'whisper' | 'gate'
const LINES: { at: number; key: string; who: Who }[] = [
  { at: 5.8, key: 'introPipScan', who: 'pip' },
  { at: 9.6, key: 'introPipRock', who: 'pip' },
  { at: 19.3, key: 'introPipFound', who: 'pip' },
  { at: 22.2, key: 'introPipFoundMe', who: 'pip' },
  { at: 33.0, key: 'introPipWorld', who: 'whisper' },
  { at: 39.4, key: 'introPipThanks', who: 'pip' },
  { at: 42.4, key: 'introGates', who: 'gate' },
  { at: 46.3, key: 'introPipAim', who: 'pip' },
]
/** who speaks each line (the caption becomes that speaker's bar), and the device's own voice if a recording will not
 *  play: Pip small and quick, the whisper soft, the gates low and even (the recordings: tools/build_vo.py CAST) */
const STYLE: Record<Who, VoiceStyle> = { pip: { pitch: 1.45, rate: 1.04, speaker: 'pip' }, whisper: { pitch: 1.3, rate: 0.84, volume: 0.55, speaker: 'pip' }, gate: { pitch: 0.78, rate: 0.92, speaker: 'gate' } }

/** the reduced-motion views: the story frozen at t (the camera there, level, no damping), and their lines */
const STILLS: { t: number; lines: string[]; min: number }[] = [
  { t: 9.5, lines: ['introPipScan', 'introPipRock'], min: 2.4 },
  { t: 19.0, lines: ['introPipFound', 'introPipFoundMe'], min: 2.4 },
  { t: 41.0, lines: ['introPipWorld'], min: 2.6 },
  { t: 45.6, lines: ['introGates', 'introPipAim'], min: 2.4 },
  { t: END, lines: [], min: 0.6 },
]

interface Cue { at: number; f: () => void; sound?: boolean }

export class Story {
  readonly sets = new IntroSets()
  readonly pip = new Pip()
  t = 0
  private tPrev = 0
  world: World = 'title'
  /** false once stopped (skip, start over): nothing more fires */
  live = true
  private reduced: boolean
  private cues: Cue[] = []
  private ci = 0
  private li = 0
  private lineWait = 0
  private doorHold = 0
  private finished = false
  private resolveDone: (() => void) | null = null
  readonly done: Promise<void>
  // the camera's own state (damped rotation, bank)
  private q = new THREE.Quaternion()
  private qTarget = new THREE.Quaternion()
  private roll = 0
  private snapCam = true
  private lastWorld: World = 'title'
  // the dip from the title (game time) and the opening's fade up; the title prism's own place, given back after
  private dip = 0
  private begun = false
  private fadeUp = false
  private prismWas: { p: THREE.Vector3; q: THREE.Quaternion; s: number; up: THREE.Vector3; spin: THREE.Quaternion } | null = null
  // sound
  private hum: ReturnType<Music['cabinHum']> = null
  private pull: ReturnType<Music['pullBed']> = null
  private wind: ReturnType<Music['windBed']> = null
  private motor: ReturnType<Music['drone']> = null
  // reduced motion
  private still = { i: -1, stage: 'idle' as 'idle' | 'fade' | 'lines' | 'hold', timer: 0, line: 0 }
  private fadeEl = document.getElementById('fade')
  private fadeTl: gsap.core.Timeline | null = null
  private fl = { x: 0, y: 0, roll: 0 }

  constructor(private host: StoryHost, reduced: boolean) {
    this.reduced = reduced
    this.done = new Promise(res => { this.resolveDone = res })
    const scene = host.view.scene
    scene.add(this.sets.root, this.pip.group)
    this.sets.root.visible = false
    host.facility.prismSpin.add(this.sets.window, this.sets.exitGlow)
    // the portal faces where Pip and the camera see it from
    this.sets.portal.lookAt(_v.set(-0.6, 0.2, 7.6).add(SPACE_AT))
    host.view.prewarm([this.sets.root, this.pip.group])
    this.buildCues()
  }

  // ------------------------------------------------------------------------------------------------ start
  /** Play: the title dips to black, then the story opens in space (reduced motion: the first still's fade) */
  start(): void {
    const h = this.host, prism = h.facility.prism
    this.live = true
    h.audio.duckFx = true
    this.prismWas = { p: prism.position.clone(), q: prism.quaternion.clone(), s: prism.scale.x, up: prism.up.clone(), spin: h.facility.prismSpin.quaternion.clone() }
    this.t = this.tPrev = START
    this.dip = 0
    // every line's recording fetched and decoded now, so none waits on the network when its moment comes
    h.voice.preload(...LINES.map(L => L.key))
    if (this.reduced) this.nextStill()
  }
  /** the story's own world from here: space first; the title prism waits over the approach as the way out */
  private begin(): void {
    if (this.begun) return
    this.begun = true
    const h = this.host, prism = h.facility.prism
    this.sets.root.visible = true
    h.facility.prismFree = false
    const at = EXIT.E.clone(), look = EXIT.E.clone().add(EXIT.n)
    if (prism.parent) { prism.parent.updateMatrixWorld(true); prism.parent.worldToLocal(at) }
    prism.position.copy(at)
    prism.up.set(0, 1, 0)
    prism.lookAt(look)
    prism.scale.setScalar(EXIT.scale)
    h.facility.prismSpin.quaternion.identity()
    prism.visible = false
    this.snapCam = true
  }

  // ------------------------------------------------------------------------------------------------ the clock
  /** one fixed step of game time */
  step(h: number): void {
    if (!this.live || this.finished) return
    this.tPrev = this.t
    if (this.reduced) { this.stepStill(h); return }
    if (!this.begun) {
      // the title dips to black, then the story opens (its cues at START fire on the first step after)
      this.dip += h
      if (this.fadeEl) this.fadeEl.style.opacity = String(Math.min(1, (this.dip / DIP) ** 2))
      if (this.dip >= DIP) { this.begin(); this.fadeUp = true; this.fire(this.t, false) }
      return
    }
    let next = this.t + h
    // never through the entrance before it is open (the clock holds; after 3 s it is opened outright)
    if (next > DOOR_AT && this.t <= DOOR_AT + 1e-6 && !this.host.entrance.isOpen) {
      next = Math.max(this.t, DOOR_AT)
      this.doorHold += h
      if (this.doorHold > 3) this.host.entrance.setOpen()
    }
    this.t = Math.min(END, next)
    this.fire(this.t, false)
    this.speak(h)
    if (this.t >= END) this.finish()
  }
  private fire(t: number, silent: boolean): void {
    while (this.ci < this.cues.length && this.cues[this.ci].at <= t) {
      const c = this.cues[this.ci++]
      if (silent && c.sound) continue
      c.f()
    }
  }
  /** the next line when its time has come and the one before has finished (a line overdue by 2.5 s cuts in) */
  private speak(h: number): void {
    const L = LINES[this.li]
    if (!L || this.t < L.at) return
    const v = this.host.voice
    if (v.busy) { this.lineWait += h; if (this.lineWait < 2.5) return }
    this.lineWait = 0
    this.li++
    void v.say(L.key, 0.5, true, null, STYLE[L.who])
  }
  private finish(): void {
    if (this.finished) return
    this.finished = true
    this.resolveDone?.()
  }
  get isDone(): boolean { return this.finished }

  /** QA: jump to t (cues before it are applied without their sounds, lines before it are dropped) */
  seek(t: number): void {
    if (this.reduced) return
    this.begin()
    this.fadeUp = false
    if (this.fadeEl) this.fadeEl.style.opacity = '0'
    this.t = this.tPrev = Math.max(START, Math.min(END - 0.01, t))
    this.fire(this.t, true)
    while (LINES[this.li] && LINES[this.li].at < this.t) this.li++
    this.snapCam = true
  }

  // ------------------------------------------------------------------------------------------------ cues
  private buildCues(): void {
    const h = this.host, m = h.music, pip = this.pip
    const c = (t: number, f: () => void, sound = true) => this.cues.push({ at: t, f, sound })
    // the opening: the Play note decays into deep space and the drone's onboard hum; a small motor passes
    c(START, () => m.setMode('off', 2.4))
    c(START, () => { this.hum = m.cabinHum(); this.hum?.set(0.45, 0.3) })
    c(3.4, () => this.hum?.set(0.75, 0.5))
    c(3.72, () => m.motorPass(0.55, -0.75, 1.3))
    c(4.5, () => { this.motor = m.drone(2.3) })
    // 5-12: the scan, servo clicks, a dry blip; the focus click before "That's a rock."
    for (const t of [5.5, 6.6, 7.7, 8.25, 12.2, 14.4, 15.2, 37.1, 46.6, 47.4]) c(t, () => m.servo(0.5))
    c(5.9, () => { m.blip(0); m.scanSweep(1.4, 0.3) })
    c(7.0, () => m.scanSweep(1.2, 0.4))
    c(8.25, () => m.blip(0))
    c(9.2, () => m.blip(1))
    c(9.2, () => pip.cue('focus'), false)
    // 12-19: the scan over empty space, three replies, the lines joining, the last facet seating, the pull
    c(12.6, () => m.scanSweep(1.6, 0.6))
    ;[13.3, 13.75, 14.2].forEach((t, i) => c(t, () => m.reply(i)))
    for (const t of [15.4, 15.7, 16.0]) c(t, () => m.mech('trace', 0, true, 0.35))
    c(18.4, () => { m.seat(); this.pull = m.pullBed(); this.pull?.set(0.25, 0.25) })
    // 25-29: the facet across the lens; the rumble narrows to near silence; then air and one glass shimmer
    c(INTO[0], () => m.whoosh(0.35))
    c(OUTOF[0], () => m.whoosh(-0.3))
    c(CUT.city, () => { this.pull?.stop(); this.pull = null; this.wind = m.windBed(); this.wind?.set(0.75, 0.55); m.shimmer(); this.hum?.set(0.25, 0.4) })
    // out of the prism: the rock, then Pip past the lens; Pip brakes and wobbles once
    c(28.95, () => m.whoosh(0.45))
    c(29.25, () => m.motorPass(0.6, -0.7, 1.2))
    c(30.95, () => pip.cue('wobble'), false)
    c(30.4, () => m.setMode('title', 4))
    // 36-42: the tink and the energy running over the shield; the brake; the nod
    c(36.4, () => m.tink(-0.1))
    c(38.9, () => pip.cue('nod'), false)
    // 42-48: the gates' pulse, the hall, the facets one by one; Pip's nod to the player; the launcher
    c(42.0, () => m.machinery(true))
    c(42.3, () => { m.missionPulse(); m.setMode('intro', 3) })
    for (let i = 0; i < 8; i++) c(43.6 + i * 0.25, () => m.facetTick(i))
    c(46.3, () => pip.cue('nod'), false)
    c(46.8, () => m.launcherClick())
    // 48-54: the real entrance opens; the HUD settles in
    c(48.0, () => h.openDoor(false), false)
    c(51.8, () => h.hudStage(1), false)
    c(52.6, () => h.hudStage(2), false)
    c(53.2, () => h.hudStage(3), false)
    c(53.0, () => { this.wind?.stop(); this.wind = null; this.hum?.stop(); this.hum = null })
    this.cues.sort((a, b) => a.at - b.at)
  }

  // ------------------------------------------------------------------------------------------------ reduced motion
  private nextStill(): void {
    const st = this.still
    st.i++
    st.stage = 'fade'
    st.timer = 0
    st.line = 0
    const v = STILLS[st.i]
    if (!v) { this.finish(); return }
    const m = this.host.music
    const set = () => {
      if (!this.live) return
      this.begin()
      this.t = this.tPrev = v.t
      this.fire(v.t, true)
      this.snapCam = true
      // a quiet bed for each view: the drone's hum in space, open air over Crystal World
      if (v.t < CUT.rift) { if (!this.hum) this.hum = m.cabinHum(); this.hum?.set(0.55, 0.4) }
      else { this.hum?.stop(); this.hum = null; if (!this.wind && v.t < END) { this.wind = m.windBed(); this.wind?.set(0.45, 0.45) } }
      if (st.i === 0) m.setMode('off', 1.5)
      if (st.i === 1) m.seat()
      if (st.i === 2) { m.shimmer(); m.setMode('title', 2) }
      if (st.i === 3) { m.missionPulse(); m.setMode('intro', 2); m.machinery(true); this.host.openDoor(true) }
      if (v.t >= END) { this.wind?.stop(); this.wind = null; this.host.entrance.setOpen(); this.host.hudStage(1); this.host.hudStage(2); this.host.hudStage(3) }
      st.stage = 'lines'
    }
    if (!this.fadeEl) { set(); return }
    this.fadeTl?.kill()
    this.fadeTl = gsap.timeline().to(this.fadeEl, { opacity: 1, duration: 0.22, ease: EASE.IN }).add(set).to(this.fadeEl, { opacity: 0, duration: 0.3, ease: EASE.OUT })
  }
  private stepStill(h: number): void {
    const st = this.still, v = STILLS[st.i]
    if (!v) return
    st.timer += h
    if (st.stage === 'lines') {
      if (this.host.voice.busy) return
      const key = v.lines[st.line]
      if (key) {
        st.line++
        const who = LINES.find(L => L.key === key)?.who ?? 'pip'
        void this.host.voice.say(key, 0.5, true, null, STYLE[who])
        return
      }
      st.stage = 'hold'
    }
    if (st.stage === 'hold' && st.timer >= v.min) this.nextStill()
  }

  // ------------------------------------------------------------------------------------------------ the frame
  /** place everything for this frame, between the last two steps (alpha), dt real unpaused seconds */
  render(alpha: number, dt: number): void {
    if (!this.begun) return // the title holds through the dip
    const t = this.reduced ? this.t : this.tPrev + (this.t - this.tPrev) * alpha
    this.apply(t, dt)
  }

  private worldAt(t: number): World { return !this.begun ? 'title' : t < CUT.rift ? 'space' : t < CUT.city ? 'rift' : 'city' }

  private apply(t: number, dt: number): void {
    const h = this.host, cam = h.view.camera, sets = this.sets, pip = this.pip
    const world = this.worldAt(t)
    if (world !== this.lastWorld) { this.snapCam = true; this.lastWorld = world }
    this.world = world
    sets.tick(dt)
    // ---- what is shown
    const away = world === 'space' || world === 'rift'
    sets.space.visible = world === 'space'
    sets.rift.visible = world === 'rift'
    sets.city.visible = world === 'city'
    sets.sky.visible = away
    sets.skyMat.uniforms.uRift.value = world === 'rift' ? 1 : 0
    this.light(world)
    // ---- the opening's fade up out of the dip
    if (this.fadeUp && this.fadeEl) {
      const k = 1 - ramp(t, START + 0.05, START + 1.25)
      this.fadeEl.style.opacity = String(k)
      if (k <= 0) this.fadeUp = false
    }
    // ---- the way out: the title prism over the approach, the portal's swirl open in its facet, a flare as the rock
    // and then Pip come out of it
    h.facility.prism.visible = world === 'city' && t < 34
    if (world === 'city' && t < 34) {
      sets.setExitPortal(ramp(t, 28.45, 28.7) * (1 - ramp(t, 29.9, 30.8)))
      sets.setExitGlow(0.3 * bump(t, 28.45, 28.75, 29.5, 30.4) + Math.exp(-(((t - 28.95) / 0.13) ** 2)) + 1.25 * Math.exp(-(((t - 29.27) / 0.15) ** 2)))
    } else { sets.setExitPortal(0); sets.setExitGlow(0) }
    sets.setRiftExit(world === 'rift' ? ramp(t, 25.9, 28.0) : 0)
    // ---- the portal, the lensing, the pull
    if (world === 'space') {
      const pts = [13.3, 13.75, 14.2].map(a => clamp01((t - a) / 0.5))
      const lines = [15.4, 15.7, 16.0].map(a => sm((t - a) / 0.55))
      sets.setPortal({ points: pts, lines, shards: clamp01((t - 15.8) / 2.6), core: sm((t - 16.6) / 1.4), light: ramp(t, 17.0, 18.4), pull: ramp(t, 18.4, 19.4), t })
      const pw = sets.portal.getWorldPosition(_v)
      const dist = Math.max(0.5, pw.distanceTo(cam.position))
      const su = sets.skyMat.uniforms
      su.uLens.value = ramp(t, 16.0, 18.4)
      su.uHole.value.copy(pw).sub(cam.position).normalize()
      su.uLensR.value = Math.atan((1.55 * 1.5 * 1.6) / dist)
      pip.tint(sets.portalColor, sets.portalGlow * clamp01(1 - (pw.distanceTo(pip.pos) - 6) / 12))
    } else { sets.skyMat.uniforms.uLens.value = 0; pip.tint(sets.portalColor, world === 'rift' ? 0.25 : 0) }
    sets.setRockScan(world === 'space' && t < 11 ? PIP_SCAN.at(t) * (1 - ramp(t, 9.9, 10.5)) : 0)
    // ---- Crystal World: the shield, the route, the facets
    if (world === 'city') {
      const hitT = t - 36.4
      const vis = 0.32 * (ramp(t, 36.4, 36.9) - ramp(t, 41.8, 43.8))
      if (this.reduced && t > 40 && t < 42) sets.setShield(-1, 0, 1, 0.6)
      else sets.setShield(hitT >= 0 && hitT < 7.5 ? hitT : -1, t > 38.5 && t < 41.6 ? (t - 38.5) / 3.0 : 0, bump(t, 40.6, 41.8, 46.0, 47.6), Math.max(0, vis))
      sets.setRoute(ramp(t, 42.0, 43.5) * 1.04, Array.from({ length: 8 }, (_, i) => ramp(t, 43.6 + i * 0.25, 43.85 + i * 0.25) * (1 - 0.45 * ramp(t, 46.5, 48))))
    } else sets.setShield(-1, 0, 0, 0)
    if (cam.children.indexOf(sets.occluder) < 0) cam.add(sets.occluder)
    // ---- the rock (pulled into the black hole's heart, shrinking into it as it falls; a flash round the shadow)
    const rock = sets.rock
    if (world === 'space' && t < 21.6) {
      ROCK.space.at(t, rock.position)
      if (t > 20.3) rock.position.lerp(sets.holeAt(_h), ramp(t, 20.3, 21.45))
    } else if (world === 'city' && t < 41.5) ROCK.city.at(t, rock.position)
    rock.visible = (world === 'space' && t < 21.5) || (world === 'city' && t > 28.75 && t < 41.5)
    rock.scale.setScalar(world === 'space' ? 0.55 * (1 - ramp(t, 20.85, 21.48)) + 1e-3 : 0.55)
    sets.setHoleFlash(world === 'space' ? Math.exp(-(((t - 21.5) / 0.22) ** 2)) : 0)
    const spin = world === 'city' ? 0.4 * t + 2.4 * ramp(t, 36.4, 38.6) : 0.22 * t + 0.9 * ramp(t, 8.2, 9.6) + 3.5 * ramp(t, 18.8, 21.6) ** 2 + 6 * ramp(t, 20.6, 21.5) ** 2
    rock.quaternion.setFromAxisAngle(_axis, spin)
    // ---- Pip
    pip.group.visible = (world === 'space' && t > 2.6) || world === 'rift' || (world === 'city' && t > 29.0 && t < END - 0.05)
    if (world !== 'title') {
      const P = world === 'space' ? PIP.space : world === 'rift' ? PIP.rift : PIP.city
      P.at(t, pip.pos)
      const G = world === 'space' ? GAZE.space : world === 'rift' ? GAZE.rift : GAZE.city
      G.at(t, pip.gaze)
      // following the rock with one eye movement as it bounces past; turned to the player for its line
      if (world === 'city' && t > 37.45 && t < 38.75) pip.gaze.copy(rock.position)
      if (world === 'city' && t > 45.5 && t < 47.4) pip.gaze.copy(cam.position)
      pip.face = PIP_FACE.at(t)
      pip.irisOpen = PIP_IRIS.at(t)
      pip.scan = PIP_SCAN.at(t)
      pip.scanReach = Math.min(7, Math.max(1.2, pip.pos.distanceTo(pip.gaze)))
      pip.scanSweep = this.reduced ? 0 : PIP_SWEEP.at(t) * Math.sin(t * 3.4)
      pip.swivel = PIP_SWIVEL.at(t)
      pip.lean = PIP_LEAN.at(t)
      pip.launcherOut = t >= 46.8 ? 1 : 0
      const strain = PIP_STRAIN.at(t)
      const sp = this.speedOf(P, t)
      pip.thrust = Math.min(1, 0.22 + sp / 9 + strain * 0.8)
      pip.hover = 1
      pip.update(dt, this.reduced)
      if (this.motor) this.motor.set(Math.min(1, 0.08 + sp / 14 + strain * 0.85), Math.max(-0.6, Math.min(0.6, h.view.project(pip.pos).x / Math.max(1, h.view.width) * 2 - 1)))
    }
    // ---- sound beds that follow the picture
    if (this.pull && world === 'space') this.pull.set(0.25 + 0.75 * ramp(t, 19.2, 25.2), 0.25 + 0.5 * ramp(t, 20, 25))
    if (this.pull && world === 'rift') this.pull.set(0.7 * (1 - ramp(t, 25.6, 28.3)) + 0.05, 0.75 - 0.6 * ramp(t, 25.6, 28.3))
    if (this.wind && world === 'city') this.wind.set(0.75 - 0.4 * ramp(t, 30, 34) - 0.2 * ramp(t, 42, 46), 0.55 - 0.25 * ramp(t, 30, 36))
    if (this.motor && (world === 'title' || t > 52.6)) { this.motor.stop(); this.motor = null }
    // ---- the camera (the only writer while the story runs)
    this.placeCamera(t, world, dt)
    this.transition(t, world)
  }

  /** the changes of world over the whole screen, placed where they happen on screen: the shadow grows from its own edge
   *  until the view is dark and the crossing opens from the middle in a ring of light; the light at the end of the
   *  crossing swells over everything and recedes into the prism's facet as Crystal World comes in */
  private transition(t: number, world: World): void {
    const sets = this.sets, cam = this.host.view.camera
    if (this.reduced || t < INTO[0] || t > OUTOF[2] || (t > INTO[2] && t < OUTOF[0])) { sets.setTransition(null); return }
    cam.updateMatrixWorld()
    const asp = cam.aspect
    if (world === 'space') {
      const c = sets.holeAt(_h, -0.5), D = c.distanceTo(cam.position)
      c.project(cam)
      const r0 = Math.tan(Math.asin(Math.min(0.99, sets.holeR / D))) / Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2)
      sets.setTransition(0, sm((t - INTO[0]) / (INTO[1] - INTO[0])), c.x, c.y, asp, r0)
    } else if (world === 'rift' && t < INTO[2]) sets.setTransition(1, sm((t - INTO[1]) / (INTO[2] - INTO[1])), 0, 0, asp)
    else if (world === 'rift') {
      const c = sets.riftExitAt(_h).project(cam)
      sets.setTransition(2, sm((t - OUTOF[0]) / (OUTOF[1] - OUTOF[0])), c.x, c.y, asp)
    } else if (world === 'city') {
      const c = _h.copy(EXIT.F).project(cam)
      sets.setTransition(2, 1 - sm((t - OUTOF[1]) / (OUTOF[2] - OUTOF[1])), c.x, c.y, asp)
    } else sets.setTransition(null)
  }

  /** how fast a path moves at t (m/s) */
  private speedOf(p: Path, t: number): number { p.at(t - 0.05, _a); p.at(t + 0.05, _b); return _a.distanceTo(_b) / 0.1 }

  private placeCamera(t: number, world: World, dt: number): void {
    const h = this.host, cam = h.view.camera
    let fov = FOV.at(t)
    {
      const P = world === 'space' ? CAM.space : world === 'rift' ? CAM.rift : CAM.city
      const L = world === 'space' ? LOOK.space : world === 'rift' ? LOOK.rift : LOOK.city
      P.at(t, _p); L.at(t, _l)
      aim(_p, _l, this.qTarget)
      // the bank: from the turn rate of the travel (at most 3 degrees, eased), none with reduced motion or at the end
      let bank = 0
      if (!this.reduced) {
        P.at(t - 0.06, _a); P.at(t + 0.06, _b)
        const ya = Math.atan2(_p.x - _a.x, _p.z - _a.z), yb = Math.atan2(_b.x - _p.x, _b.z - _p.z)
        const sp = (_a.distanceTo(_p) + _b.distanceTo(_p)) / 0.12
        let dy = yb - ya
        dy = Math.atan2(Math.sin(dy), Math.cos(dy))
        if (sp > 0.3) bank = Math.max(-0.052, Math.min(0.052, -dy * 6 * Math.min(1, sp / 6)))
        bank *= 1 - ramp(t, 51.5, 53)
      }
      // the end: ease onto the first gameplay frame (its float, as placeCamera will draw it) over the last 1.4 s
      const w = this.reduced ? (t >= END ? 1 : 0) : ramp(t, 52.6, END)
      if (w > 0) {
        h.floatPose(this.fl)
        _p.lerp(_c.set(this.fl.x, 1.7 + this.fl.y, -8), w)
        _q.setFromEuler(_e.set(0, 0, this.fl.roll, 'YXZ'))
        this.qTarget.slerp(_q, w)
      }
      if (this.snapCam || this.reduced) { this.q.copy(this.qTarget); this.roll = bank; this.snapCam = false }
      else {
        const k = t > 52.6 ? 7 + 40 * ramp(t, 52.6, 53.8) : 7
        this.q.slerp(this.qTarget, 1 - Math.exp(-dt * k))
        this.roll += (bank - this.roll) * (1 - Math.exp(-dt * 3))
      }
      if (t >= END - 1e-3) this.q.copy(this.qTarget)
      cam.position.copy(_p)
      cam.quaternion.copy(this.q)
      if (Math.abs(this.roll) > 1e-5) cam.quaternion.multiply(_q.setFromAxisAngle(_z, this.roll))
      if (world === 'space' || world === 'rift') this.sets.sky.position.copy(cam.position)
      if (t >= END - 1e-3) fov = 55
    }
    h.view.flightFov = this.lens(fov, t)
    h.view.updateFov()
    cam.updateMatrixWorld()
  }

  /** the story's lens: the shots are framed for 16:9, so on a narrower landscape screen (4:3) the lens widens to keep
   *  that horizontal reach (Pip and the rock stay in frame). It eases back out on the tunnel approach, so the first
   *  playable frame keeps the game's own lens (widened only below 1.2:1) */
  private lens(fov: number, t: number): number {
    const k = this.reduced ? (t >= END - 1e-3 ? 0 : 1) : 1 - ramp(t, 50.2, 53.4)
    const ref = 1.2 + (16 / 9 - 1.2) * k, a = this.host.view.camera.aspect
    return a >= ref ? fov : Math.min(80, (2 * Math.atan(Math.tan((fov / 2) * DEG) * (ref / a))) / DEG)
  }

  // ------------------------------------------------------------------------------------------------ light
  private saved: { kp: THREE.Vector3; ki: number; fp: THREE.Vector3; fi: number; hi: number } | null = null
  private lit: World | null = null
  /** space and the crossing borrow the world's three lights (never adding any: no shader recompiles at a cut) */
  private light(world: World): void {
    const env = this.host.env
    if (!this.saved) this.saved = { kp: env.key.position.clone(), ki: env.key.intensity, fp: env.fill.position.clone(), fi: env.fill.intensity, hi: env.hemi.intensity }
    const away = world === 'space' || world === 'rift'
    if (!away) { if (this.lit && this.lit !== 'title' && this.lit !== 'city') this.restoreLight(); this.lit = world; return }
    this.lit = world
    if (world === 'space') {
      // starlight from the planet's lit side, a cool rim from behind, very little fill
      env.key.position.copy(SUN_DIR); env.key.color.set('#FFF0E2'); env.key.intensity = 2.3
      env.fill.position.set(-0.45, 0.25, -0.86); env.fill.color.set('#7F9EFF'); env.fill.intensity = 0.9
      env.hemi.color.set('#3A3F7A'); env.hemi.groundColor.set('#0B0A1E'); env.hemi.intensity = 0.55
    } else {
      env.key.position.set(0.4, 0.8, 0.6); env.key.color.set('#C9B8FF'); env.key.intensity = 1.8
      env.fill.position.set(-0.45, -0.15, -0.9); env.fill.color.set('#62E6FF'); env.fill.intensity = 1.1
      env.hemi.color.set('#5A4AA8'); env.hemi.groundColor.set('#141036'); env.hemi.intensity = 0.7
    }
  }
  private restoreLight(): void {
    const env = this.host.env, s = this.saved
    if (!s) return
    env.key.position.copy(s.kp); env.key.intensity = s.ki
    env.fill.position.copy(s.fp); env.fill.intensity = s.fi
    env.hemi.intensity = s.hi
    env.refresh()
  }

  // ------------------------------------------------------------------------------------------------ the end
  /** stop everything this story started (skip, start over, the end) */
  stop(): void {
    this.live = false
    this.hum?.stop(); this.hum = null
    this.pull?.stop(); this.pull = null
    this.wind?.stop(); this.wind = null
    this.motor?.stop(); this.motor = null
    this.fadeTl?.kill(); this.fadeTl = null
    this.host.audio.duckFx = false
  }
  /** release every intro resource and give back what was borrowed (the prism, the lights, the lens) */
  dispose(): void {
    this.stop()
    const h = this.host
    this.restoreLight()
    const pw = this.prismWas, prism = h.facility.prism
    if (pw) { prism.position.copy(pw.p); prism.quaternion.copy(pw.q); prism.scale.setScalar(pw.s); prism.up.copy(pw.up); h.facility.prismSpin.quaternion.copy(pw.spin) }
    h.facility.prismFree = true
    h.facility.prism.visible = true
    this.sets.occluder.removeFromParent()
    this.pip.group.removeFromParent()
    this.pip.dispose()
    this.sets.dispose()
  }
}

const DEG = Math.PI / 180
const _v = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _p = new THREE.Vector3(), _l = new THREE.Vector3()
const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _z = new THREE.Vector3(0, 0, 1)
const _h = new THREE.Vector3()
const _axis = new THREE.Vector3(0.3, 1, 0.2).normalize()
