// The one authoritative game state and the director of all twenty screens, filmed by one camera that never cuts:
// S01 title (high over the facility) -> the opening flight (S02 mission on the way, the entrance unlocks) -> S03
// practice pane -> S04 demo gate -> warm-up -> Gate 1 -> Run 1 -> ... -> Gate 8 -> S20 through the last threshold, out
// of the tunnel's mouth into the open air over the crystal city, to the prism. Nothing is reloaded between gates. Sequences are async functions guarded by a generation token; their
// waits count unpaused game time on the fixed 1/120 s clock (a pause or a hidden tab freezes everything together).
import * as THREE from 'three'
import { LEVELS, PRAISE, type GateData } from '../core/data.ts'
import { buildRoute, EYE, GATE_STOP, WALL_HALF_W, WALL_H, runDistance, launchDistance, passSeconds, Glide, smooth, PLAYER_R, TUNNEL_HALF_W, ROOF_Y, machineRibs, type RouteLayout } from '../core/route.ts'
import { Store } from '../core/store.ts'
import { Ending, FLOOD, type EndingPose } from '../core/ending.ts'
import { fresh, startRun, type Reserve, type RunRules } from './reserve.mjs'
import { Sim, STEP, LAUNCH_SPEED, GRAVITY, BALL_R, type Ball } from './sim.ts'
import { sphereBox, sweepBox, sweepSphere, boxDistance, boxLocal, type Box } from './collide.ts'
import { Input, type InputTarget } from './input.ts'
import { Flight, FLIGHT, FLIGHT_REDUCED, UNLOCK_AT, MISSION_AT, HUD_AT, fitShot } from './cinematic.ts'
import type { View } from '../world/view.ts'
import { Materials } from '../world/materials.ts'
import { Env } from '../world/env.ts'
import { Tunnel, MODULE } from '../world/tunnel.ts'
import { ExitCity } from '../world/exitCity.ts'
import { Chambers } from '../world/chamber.ts'
import { poseAt, gravityDir, type FlightPose } from '../core/maneuvers.ts'
import { BONUS, pickBonus, bonusGate, type BonusQ } from '../core/bonus.ts'
import { Facility, aerialPoints } from '../world/facility.ts'
import { zoneAt } from '../world/palette.ts'
import type { Kit } from '../world/assets.ts'
import { buildObstacle, Target, Hub, copyBox, type Obstacle, type GlassUnit } from '../world/obstacles.ts'
import { insideShape, type ShapeKind } from '../world/shapes.ts'
import { Bend, BENDS, installBend, MAX_PITCH } from '../world/bend.ts'
import { Crystal, BoostRing } from '../world/pickups.ts'
import { GateWall, FACE_Z, type GatePhase } from '../world/gateWall.ts'
import { TraceBolts } from '../world/traceBolts.ts'
import { Shatter } from '../world/shatter.ts'
import { Breach, ccw, incircle, type Tri } from '../world/breach.ts'
import { BallZap } from '../world/zap.ts'
import { HitSparks } from '../world/sparks.ts'
import { BallView } from '../world/balls.ts'
import { Reward } from '../world/reward.ts'
import { Hud } from '../ui/hud.ts'
import { GateOverlay } from '../ui/gateOverlay.ts'
import { Screens } from '../ui/screens.ts'
import { GhostHand } from '../ui/ghostHand.ts'
import { gsap, Motion, d, EASE } from '../ui/motion.ts'
import { AudioSys } from '../audio/audio.ts'
import { Music } from '../audio/music.ts'
import { Voice } from '../audio/voice.ts'

type Phase = 'boot' | 'title' | 'intro' | 'practice' | 'demo' | 'warmup' | 'gate' | 'run' | 'fail' | 'bonus' | 'finale'
type Move =
  | { kind: 'hold' }
  | { kind: 'flight'; t: number; res: () => void }
  | { kind: 'glide'; g: Glide; t: number; res: () => void; toGate: boolean }
  | { kind: 'run' }
  | { kind: 'finale' }
const ECON = LEVELS.economy
/** the practice and warm-up targets' jewels: violet, sapphire, cyan, periwinkle (never red, pink, amber or mint:
 *  pink marks the unknown, amber and mint are the feedback). The runs' machines wear their family's jewel */
const JEWELS = ['#A77BFF', '#4C7DFF', '#62E6FF', '#8C9CFF'].map(c => new THREE.Color(c))
/** a volley as a bunch round the aim (degrees across, up), never a line: a pair on a slant, a triangle, a diamond,
 *  then four round a centre ball */
const BUNCH: [number, number][][] = [
  [[0, 0]],
  [[-1.5, -0.7], [1.5, 0.7]],
  [[0, 1.7], [-1.6, -0.9], [1.6, -0.9]],
  [[0, 1.9], [1.9, 0], [0, -1.9], [-1.9, 0]],
  [[0, 0], [1.7, 1.7], [-1.7, 1.7], [-1.7, -1.7], [1.7, -1.7]],
].map(set => set.map(([a, b]) => [(a * Math.PI) / 180, (b * Math.PI) / 180] as [number, number]))
/** where balls leave from: low right of the view (there is no gun model) */
const MUZZLE = new THREE.Vector3(0.22, -0.24, -0.8)
/** with narration off: how long the praise and working stay before the 500 ms hold */
const SILENT_READ_SEC = 1.8
/** the right answer's proof (relationship, then the working) takes about this long */
const PROOF_SEC = 1.5
/** nothing farther ahead is drawn: the fog (14-120 m) has hidden it */
const DRAW_AHEAD = 140
/** the warm-up: glide speed (m/s, near Run 1's 4.8), each target's sideways offset and cut */
const WARM_V = 4.6
const WARM_X = [0, -0.7, 0.7, 0]
const WARM_SHAPE: ShapeKind[] = ['tri', 'triE', 'triR', 'tri']
/** the plaza's glass monoliths ring as the drone passes them (flight seconds, pan) */
const RESONANCE: [number, number][] = [[7.4, 1], [7.9, -1], [8.6, 1], [9.4, -1]]
/** the demo gate opens upward, like Gate 1 */
const DEMO_RELEASE = { dir: 'up' as const, sec: 1.3 }
const ENTRANCE_RELEASE = { dir: 'up' as const, sec: 1.3 }

interface RunWorld { group: THREE.Group; obstacles: Obstacle[]; units: GlassUnit[]; crystals: Crystal[]; ring: BoostRing | null; from: number; to: number; cull: { node: THREE.Object3D; s: number }[] }

class Waits {
  t = 0
  private list: { at: number; res: () => void }[] = []
  private conds: { f: () => boolean; res: () => void }[] = []
  wait(s: number): Promise<void> { return new Promise(res => this.list.push({ at: this.t + s, res })) }
  until(f: () => boolean): Promise<void> { return f() ? Promise.resolve() : new Promise(res => this.conds.push({ f, res })) }
  update(h: number): void {
    this.t += h
    if (this.list.length) this.list = this.list.filter(w => (w.at <= this.t ? (w.res(), false) : true))
    if (this.conds.length) this.conds = this.conds.filter(c => (c.f() ? (c.res(), false) : true))
  }
  /** drop every pending wait: their sequences simply never continue */
  clear(): void { this.list = []; this.conds = [] }
}

/** ?dev=1 jump targets */
export type DevTarget = { kind: 'title' } | { kind: 'finale' } | { kind: 'gate' | 'run' | 'fail'; k: number; balls?: number }

export class Game implements InputTarget {
  readonly route: RouteLayout
  readonly mats = new Materials()
  readonly env: Env
  readonly bend: Bend
  readonly tunnel: Tunnel
  readonly facility: Facility
  /** the way out after Gate 8: the path out of the tunnel's mouth, and the crystal city outside it */
  readonly ending: Ending
  private exitCity: ExitCity
  /** the travel shutter in the facade: passive markings, no sockets, opened early and for free */
  readonly entrance: GateWall
  readonly demoGate: GateWall
  readonly gates: GateWall[]
  private practice: Target
  /** the warm-up targets between the demo gate and Gate 1 (free throws; one bumped through costs nothing) */
  private warm: Target[] = []
  private warmLast = -9
  readonly runs: RunWorld[] = []
  private reward: Reward
  private shatter: Shatter
  /** the gates' breach: glass, the electric blast, the burst and the opening's lining */
  private breach: Breach
  /** G01-G02: a ball that hit a wrong drawing, shocked and evaporating at the wall */
  private zap: BallZap
  /** an electric crack wherever a ball strikes */
  private sparks: HitSparks
  /** G01-G02: the one ball flying at the drawings (judged where it lands), its gate and when it left */
  private gateBall: { ball: Ball; k: number; t: number } | null = null
  /** the hint hand has shown, once, that Gate 1's drawings are shot */
  private shotHand = false
  private ballView: BallView
  readonly sim: Sim<GlassUnit, Crystal, BoostRing>
  readonly hud = new Hud()
  readonly overlay = new GateOverlay()
  /** electric tracing over a hint's or a right answer's marks on the drawing */
  private traceBolts = new TraceBolts()
  /** how far the screen's fit moves the flight's first frames (relayout): the facility always fits beside the title */
  private aerialShift = { p: new THREE.Vector3(), l: new THREE.Vector3() }
  /** the facility's points the title frame is fitted to */
  private aerialPts: THREE.Vector3[] = []
  /** the title prism's scale for this screen */
  private prismSize = 1
  readonly screens = new Screens()
  readonly audio = new AudioSys()
  readonly music: Music
  readonly voice: Voice
  readonly store = new Store()
  readonly input: Input
  private ray = new THREE.Raycaster()
  private hand = new GhostHand()
  /** the opening flight (title pose, then the shot) */
  private flight = new Flight(FLIGHT, this.aerialShift)
  flightT = 0
  private flightCues = new Set<string>()
  private drone: ReturnType<Music['drone']> = null
  /** how much of the course's curve is drawn (0 during the opening flight, eased to 1 inside) */
  private bendAmt = 0

  phase: Phase = 'boot'
  private gen = 0
  private waits = new Waits()
  paused = false
  camS = 0
  private move: Move = { kind: 'hold' }
  /** times this run has been lost in a row: every retry starts with more balls, so no run can block the way */
  private runFails = 0
  private retryFloor(): number { return Math.min(80, (ECON.runStartFloor ?? ECON.checkpointRetryFloor) + 15 * this.runFails) }
  /** one id per answer attempt: a stale impact callback never judges */
  private attempt = 0
  /** right answers so far this play: which praise comes next */
  private praiseN = 0
  // the drone's speed, fast and slow followers (m/s): their gap is its acceleration, which tips its nose a little
  private droneVf = 0
  private droneVs = 0
  private droneLastS = 0
  // run state
  runIdx = -1
  runT = 0
  private runReal = 0
  /** the game clock for the jewels' breathing light */
  private glowT = 0
  private passDur = 1
  rules: RunRules | null = null
  entry: Reserve = fresh(ECON)
  reserve: Reserve = fresh(ECON)
  solved = 0
  private halt = 1
  private halting = false
  /** a crash: a short, small jolt of the camera (s left; never with reduced motion) */
  private kick = 0
  private jolt = 0
  private flowFresh = false
  private prevActive: string | null = null
  private firstRefill = true
  private firstDouble = true
  private hums: { o: Obstacle; h: ReturnType<Music['hum']> }[] = []
  private railSign: number[] = []
  private railX: number[] = []
  private railK = 0
  /** the run's one instruction ("Tap the glass before you reach it.") has been shown and done */
  private runHintDone = false
  // gate state
  curGate = -1
  wrongCount = 0
  /** gates answered right first time (bit k), and how many in a row */
  private firstTry = 0
  /** the player's form (-1..1): clean smashes raise it, crashes drop it. It sets the run's pace: up to 18 % faster for
   *  a player in flow, up to 8 % slower for one who keeps crashing (the whole course clock, so moving glass too) */
  private form = 0
  private pace = 1
  /** crystals taken this game (the finale's report) */
  private crystalsGot = 0
  /** the finale's climax: hits on the prize so far (-1: not armed), and when the last one landed (finale time) */
  private rightRun = 0
  /** the wall being read: its cells light toward `light`, its lines glow toward `done` */
  private lit: { wall: GateWall; light: number; done: number } | null = null
  // practice
  private practiceWaiting = false
  private practiceIdle = 0
  private handUsed = false
  private practiceDone: (() => void) | null = null
  private warmTapped = false
  // finale
  finaleT = 0
  /** the drone's pose on its way out of the tunnel (S20) */
  private exitPose: EndingPose = { s: 0, lift: 0, pitch: 0, roll: 0 }
  /** a tap on the way out hurries the drone to its rest over the city */
  private finaleRush = false
  /** seconds since the tunnel's mouth opened to the sky (the air outside comes in over the first 1.2 s) */
  private airT = 0
  farthest = 0
  private acc = 0
  // ---- the presented frame (the simulation never reads it back): the camera's pose and the course clock after the
  // last two fixed steps; every frame is drawn `alpha` of the way between them, so motion is even at any refresh rate
  private chambers: Chambers
  // ---- the optional bonus panels (B01 a refill at low ammo, B02 a rescue at zero): one of each per run attempt
  private bonus: { kind: 'refill' | 'rescue'; q: BonusQ; from: 'run' | 'fail'; wrong: number; balls: Ball[]; done: boolean } | null = null
  private bonusUsed = { refill: false, rescue: false }
  private bonusAsked = new Set<string>()
  /** a bonus left with Back: the same question and its ruled-out keys when it is reopened */
  private bonusKept: { kind: 'refill' | 'rescue'; q: BonusQ; ruled: number[] } | null = null
  /** seconds of collision protection after a bonus (no crash, no cost, no points) */
  private protect = 0
  private offerT = 0
  /** 0-1: the drone levelled and the course straightened behind the bonus panel (seconds to get there) */
  private level = 0
  private levelSec = 0.45
  private continueBtn = document.getElementById('btn-continue') as HTMLButtonElement
  /** the bonus question's crystal panel and the dimmed screen behind it */
  private bonusCard = document.getElementById('bonus-card') as HTMLElement
  private bonusDim = document.getElementById('bonus-dim') as HTMLElement
  /** the camera: level (comfort, or reduced motion) or the full authored rolls */
  private comfort = false
  private stepNo = 0
  private poseA = { p: new THREE.Vector3(), q: new THREE.Quaternion(), s: 0, amt: 0 }
  private poseB = { p: new THREE.Vector3(), q: new THREE.Quaternion(), s: 0, amt: 0, step: -1 }
  private poseReady = false
  private runTPrev = 0
  private alpha = 1
  private saved: Box[] = []
  private cuedChamber = -1
  /** QA: multiply game time */
  warp = 1

  constructor(readonly view: View, readonly kit: Kit) {
    const scene = view.scene
    installBend()
    this.route = buildRoute(LEVELS)
    const R = this.route
    this.bend = new Bend(R)
    BENDS.current = this.bend
    this.env = new Env(scene, view.renderer, this.mats)
    this.tunnel = new Tunnel(R, this.mats, [R.entranceS, R.demoGateS, ...R.gateS, ...machineRibs(R)])
    scene.add(this.tunnel.group)
    this.chambers = new Chambers(R, this.mats)
    scene.add(this.chambers.group)
    this.facility = new Facility(this.mats)
    scene.add(this.facility.group)
    // the way out: the tunnel's mouth is where its last module ends
    const mouthS = this.tunnel.moduleS[this.tunnel.moduleS.length - 1] + MODULE
    this.ending = new Ending(R, mouthS)
    this.exitCity = new ExitCity(mouthS)
    scene.add(this.exitCity.group)
    this.music = new Music(this.audio)
    this.voice = new Voice(this.audio)
    // the entrance, the demo gate and the eight gate walls
    this.entrance = new GateWall(this.mats, R.entranceS, 9, ENTRANCE_RELEASE, false)
    this.demoGate = new GateWall(this.mats, R.demoGateS, 0, DEMO_RELEASE)
    this.gates = R.gateS.map((s, i) => new GateWall(this.mats, s, i + 1, LEVELS.gates[i].release))
    for (const w of [this.entrance, this.demoGate, ...this.gates]) {
      scene.add(w.group)
      w.onPhase = p => this.gateSound(w, p)
    }
    this.practice = new Target('PRACTICE', R.practicePaneS, this.mats, 'practice')
    scene.add(this.practice.group)
    this.warm = R.warmS.map((s, i) => {
      const t = new Target('WARM' + (i + 1), s, this.mats, 'warm', WARM_X[i % WARM_X.length], WARM_SHAPE[i % WARM_SHAPE.length])
      scene.add(t.group)
      return t
    })
    // the seven runs, built in advance; each run's glass in its own zone's light
    for (const r of R.runs) {
      const group = new THREE.Group()
      let shutters = 0
      const obstacles = r.obstacles.map(o => buildObstacle(o, this.mats, o.kind === 'shutter' && r.index === 3 ? shutters++ % 2 : 0))
      const cull: RunWorld['cull'] = obstacles.map(o => ({ node: o.group, s: o.s }))
      for (const o of obstacles) group.add(o.group)
      const hold = (node: THREE.Object3D, s: number) => { const h = new THREE.Group(); h.add(node); group.add(h); cull.push({ node: h, s }) }
      const crystals = r.crystals.map(c => { const k = new Crystal(c, kit[c.kind], this.mats); hold(k.group, k.s); return k })
      const ring = r.boost ? new BoostRing(r.boost, this.mats) : null
      if (ring) hold(ring.group, ring.s)
      scene.add(group)
      obstacles.forEach(o => {
        // each obstacle a solid jewel against the blue tunnel: its family's this play (world/obstacles.ts), so the
        // families read apart. Near-opaque, so a machine further on never seems to move inside the glass in front of
        // it; a sheet that fills the whole opening stays a touch clearer, so the way on still shows through it
        const jewel = o.tint
        // its rim in a bright shade of its own colour (a neon edge), its keyline still near-white for a crisp outline
        const rim = jewel.clone().lerp(_white, 0.45)
        for (const u of o.units) {
          u.material.uniforms.uTint.value.copy(jewel)
          u.material.uniforms.uRim.value.copy(rim)
          u.material.uniforms.uVivid.value = 1
          u.material.uniforms.uAlpha.value = o.data?.full ? 0.86 : 0.95
          u.material.uniforms.uHex.value = 1
        }
      })
      for (const o of obstacles) {
        if (o instanceof Hub) o.onSwish = k => { if (this.runIdx === r.index && this.phase === 'run') this.music.swish(Math.max(-1, Math.min(1, o.units[k].box.cx / 3))) }
      }
      this.runs.push({ group, obstacles, units: obstacles.flatMap(o => o.units), crystals, ring, from: r.gateS - 8, to: r.nextGateS + 6, cull })
    }
    // the practice pane and the warm-up targets wear the same jewel glass and honeycomb as the runs' obstacles
    ;[this.practice, ...this.warm].forEach((t, i) => {
      const m = t.unit.material.uniforms
      m.uTint.value.copy(JEWELS[(i + 1) % JEWELS.length]); m.uRim.value.set('#F6FCFF'); m.uAlpha.value = 0.9; m.uHex.value = 1
    })
    this.reward = new Reward(kit.reward, this.mats, this.ending.prizeS, this.ending.prizeY, glowTexture())
    this.reward.attach(scene)
    this.shatter = new Shatter(scene, this.mats)
    this.breach = new Breach(this.mats)
    this.zap = new BallZap(this.mats)
    scene.add(this.zap.group)
    this.sparks = new HitSparks()
    scene.add(this.sparks.group)
    // a hint's or a right answer's traces run as electric bolts along the drawing's lines, a soft crackle with each
    this.overlay.onTrace = (paths, kind) => {
      const wall = this.gates[this.curGate]
      if (!wall) return
      wall.group.add(this.traceBolts.group)
      this.traceBolts.run(paths, kind, FACE_Z + 0.03)
      const starts = [...new Set(paths.filter(p => p.mode === 'run').map(p => Math.round(p.t0 * 10) / 10))].slice(0, 4)
      for (const t of starts.length ? starts : [0]) void this.wait(t).then(() => this.audio.synth('zap', { gain: 0.28 }))
    }
    // the shocked ball evaporates in a spray of amber sparks
    this.zap.onEvaporate = at => { this.shatter.sparkle(at, _back, 30, _amberTint); this.audio.synth('tap', { gain: 0.5 }) }
    this.ballView = new BallView(scene, this.mats)
    this.sim = new Sim<GlassUnit, Crystal, BoostRing>({
      glass: (u, at, dir, ball, local) => this.onGlass(u, at, dir, ball, local),
      crystal: (c, ball) => this.onCrystal(c, ball),
      ring: r => this.onRing(r),
      bounce: () => undefined,
      solid: (_box, at, v, ball) => this.onSolid(at, ball, v.lengthSq()),
    })
    // inside the tunnel: the floor, both walls and the roof turn a ball back
    this.sim.walls = { halfW: TUNNEL_HALF_W, roof: ROOF_Y, inside: z => -z > R.tunnelStartS && -z < R.tunnelEndS }
    this.sim.onExpire = (p, v) => this.ballView.settle(p, v)
    scene.add(view.camera)
    this.shatter.setEnv(this.mats.env)
    // the title frame is fitted to the screen and the title prism hung in it (relayout)
    this.aerialPts = aerialPoints().concat(this.facility.gatesAt.map(q => q.clone().setY(q.y + 22)))
    this.input = new Input(view.renderer.domElement, this)
    this.applyPrefs()
    view.onResize = () => this.relayout()
    this.relayout()
    document.fonts?.addEventListener?.('loadingdone', () => this.relayout())
    this.wireUi()
    this.resetWorld()
    view.compile()
    // the hidden pools (shards, balls) upload behind the title, so the first break does not stall
    view.prewarm(view.scene.children.filter(o => !o.visible && !(o instanceof THREE.Group)))
    view.prewarm([this.exitCity.group])
  }

  // ======================================================================== preferences and UI wiring
  private applyPrefs(): void {
    const p = this.store.prefs
    // one Sound switch: music, effects and voice together
    this.audio.setMuted(!p.sound)
    this.voice.enabled = p.voice && p.sound
    Motion.set(p.reducedMotion)
    this.shatter.reduced = Motion.reduced
    this.breach.reduced = Motion.reduced
    this.zap.reduced = Motion.reduced
    this.sparks.reduced = Motion.reduced
    this.comfort = p.comfort || Motion.reduced
    this.bend.comfort = this.comfort
    this.screens.setPauseLabel(p.sound)
  }
  private wireUi(): void {
    const S = this.screens
    const on = (id: string, f: () => void) => document.getElementById(id)!.addEventListener('click', e => { e.preventDefault(); f() })
    on('btn-play', () => this.play())
    on('btn-skip', () => this.skipIntro())
    on('btn-pause', () => this.togglePause())
    on('btn-voice', () => { if (this.voice.last) void this.voice.say(this.voice.last, 0.4, !this.overlay.mounted) })
    on('btn-resume', () => this.resume())
    on('btn-sound', () => { this.store.setPref('sound', !this.store.prefs.sound); this.applyPrefs(); if (!this.store.prefs.sound) this.voice.cancel() })
    on('btn-startover', () => { S.closeNow(S.pausePanel); S.openNow(S.confirmPanel) })
    on('btn-cancel', () => { S.closeNow(S.confirmPanel); if (this.phase === 'fail' && !this.paused) S.openNow(S.failPanel); else S.openNow(S.pausePanel) })
    on('btn-confirm', () => { S.closeNow(S.confirmPanel); this.paused = false; this.acc = 0; gsap.globalTimeline.resume(); this.audio.resume(); this.toTitle() })
    on('btn-retry', () => this.retryRun())
    on('btn-bonus', () => this.openBonus('refill'))
    on('btn-rescue', () => this.openBonus('rescue'))
    on('btn-back', () => this.bonusBack())
    on('btn-continue', () => void this.bonusContinue())
    on('btn-again', () => { this.screens.hideFinal(); this.toTitle() })
    S.resumeTap.addEventListener('click', () => this.resume())
    this.hud.boostBtn.addEventListener('click', e => { e.preventDefault(); this.useBoost() })
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        if (this.phase === 'title' || this.phase === 'boot') { this.audio.suspend(); return }
        if (!this.paused) this.pause(true)
      } else if (this.phase === 'title') this.audio.resume()
    })
  }

  // ======================================================================== world reset
  private resetWorld(): void {
    this.sim.clear(); this.ballView.clearRest()
    this.shatter.clear()
    this.breach.clear()
    this.traceBolts.clear()
    this.zap.clear()
    this.sparks.clear()
    this.gateBall = null
    this.stopHums()
    this.practice.reset(); this.practice.group.visible = true
    for (const o of this.warm) { o.reset(); o.group.visible = true }
    this.entrance.cancel(); this.entrance.setClosed()
    this.demoGate.cancel(); this.demoGate.setClosed()
    for (const g of this.gates) { g.cancel(); g.setClosed() }
    for (const r of this.runs) this.resetRun(r)
    this.reward.reset()
    this.closeExit()
    this.lit = null
    this.view.gateBlend = 0
    this.view.flightFov = null
  }
  /** the tunnel's far end closed again, the crystal world back over the facility, the air and the light as inside */
  private closeExit(): void {
    this.exitCity.close()
    this.tunnel.openExit(false)
    this.tunnel.group.visible = true
    this.airT = 0
    this.env.setOpen(0, 0)
    this.view.renderer.toneMappingExposure = 1
    this.finaleRush = false
    this.exitPose.lift = 0; this.exitPose.pitch = 0; this.exitPose.roll = 0
  }
  private resetRun(r: RunWorld, ringEnabled = true): void {
    const k = this.runs.indexOf(r)
    for (const o of r.obstacles) { o.reset(); o.update(-passSeconds(this.route.runs[k]?.v ?? 5)) }
    for (const u of r.units) u.material.uniforms.uFocus.value = 1
    for (const c of r.crystals) c.reset()
    r.ring?.reset(ringEnabled)
  }

  /** stop everything that belongs to the current game (start over, play again) */
  private cancelAll(): void {
    this.clearBonus()
    this.gen++
    this.attempt++
    this.waits.clear()
    this.voice.cancel()
    this.voice.clearCaption()
    this.overlay.unmount()
    this.screens.killAll()
    this.hud.clearTransient()
    this.halting = false; this.halt = 1
    this.kick = 0; this.jolt = 0
    this.screens.failGlow(false)
    this.audio.stopAll()
    this.music.pedal(false)
    this.drone?.stop(); this.drone = null
    this.rules = null
  }

  // ======================================================================== S01 title
  enterTitle(): void {
    this.cancelAll()
    this.hand.stop()
    this.resetWorld()
    this.phase = 'title'
    this.move = { kind: 'hold' }
    this.flight = new Flight(FLIGHT, this.aerialShift)
    this.flightT = 0
    this.flightCues.clear()
    this.bendAmt = 0
    this.reserve = fresh(ECON)
    this.form = 0; this.pace = 1
    this.entry = fresh(ECON)
    this.solved = 0
    this.praiseN = 0
    this.firstTry = 0; this.rightRun = 0; this.crystalsGot = 0
    this.runIdx = -1
    this.curGate = -1
    this.farthest = 0
    this.firstRefill = true
    this.firstDouble = true
    this.runHintDone = false
    this.handUsed = false
    this.shotHand = false
    this.hud.visible(false)
    this.hud.setBoost(null, null, 0, 5, false)
    this.hud.voiceBtn.hidden = true
    this.hud.count(null)
    this.hud.setProgress(0)
    this.screens.showSkip(false)
    this.screens.showTitle()
    gsap.killTweensOf(this.facility.prism.scale)
    this.facility.prism.scale.setScalar(this.prismSize)
    this.placeFlight(0, 1)
    if (this.audio.ctx) { this.music.setMode('title', 1.5); this.music.machinery(true) }
  }
  private toTitle(): void {
    this.screens.closeNow(this.screens.failPanel)
    this.screens.closeNow(this.screens.pausePanel)
    this.screens.resumeTap.hidden = true
    this.paused = false
    this.acc = 0
    this.enterTitle()
  }

  private startAudio(): void {
    void this.audio.unlock().then(() => { this.music.glassNote(); this.music.machinery(this.phase === 'intro' || this.phase === 'title') })
    this.audio.setMuted(!this.store.prefs.sound)
  }

  /** Play: a short glass note, and the drone lifts off from the title frame into the opening flight */
  play(): void {
    if (this.phase !== 'title') return
    this.startAudio()
    const g = ++this.gen
    void this.screens.hideTitle()
    // the title prism draws in to nothing as the drone lifts off
    gsap.to(this.facility.prism.scale, { x: 0, y: 0, z: 0, duration: Motion.reduced ? 0.01 : 0.55, ease: EASE.IN })
    this.phase = 'intro'
    this.reserve = fresh(ECON)
    this.form = 0; this.pace = 1
    void this.intro(g)
  }

  // ======================================================================== the opening flight, S02, S03, S04
  private async intro(g: number): Promise<void> {
    const reduced = Motion.reduced
    const at = reduced ? { m: MISSION_AT.reduced, u: UNLOCK_AT.reduced, h: HUD_AT.reduced } : { m: MISSION_AT.full, u: UNLOCK_AT.full, h: HUD_AT.full }
    this.screens.showSkip(true)
    if (reduced) {
      // reduced motion: a short fade into a short, level glide from the plaza
      const fade = document.getElementById('fade')!
      await new Promise<void>(res => { gsap.timeline().to(fade, { opacity: 1, duration: 0.18, ease: EASE.IN }).add(res) }); if (g !== this.gen) return
      this.flight = new Flight(FLIGHT_REDUCED)
      this.flightT = 0
      this.placeFlight(0, 1)
      gsap.to(fade, { opacity: 0, duration: 0.25, ease: EASE.OUT })
    }
    this.drone = this.music.drone()
    this.music.setMode('title', 0.5)
    const done = new Promise<void>(res => { this.move = { kind: 'flight', t: this.flightT, res } })
    // the soundtrack builds as the drone comes down
    void this.untilFlight(reduced ? 0.5 : 3).then(() => { if (g === this.gen) this.music.setMode('intro', reduced ? 1 : 3) })
    // ---- S02: the mission line, spoken and captioned (no row of facets: progress is never shown as diamonds)
    void this.untilFlight(at.m).then(() => {
      if (g !== this.gen) return
      this.music.missionPulse()
      this.hud.visible(true)
      this.hud.gateMode(false)
      this.hud.ammoMode('off')
      this.hud.setProgress(0)
      this.hud.progressVisible(true)
      void this.voice.say('s02Mission')
    })
    // ---- the entrance unlocks as the drone pushes in (free: no question, no sockets)
    void this.untilFlight(at.u).then(() => { if (g === this.gen) void this.entrance.release(reduced) })
    // ---- the HUD settles in as the drone levels inside
    void this.untilFlight(at.h).then(() => {
      if (g !== this.gen) return
      this.hud.ammoMode('on')
      this.hud.setBalls(this.reserve.balls, 1, false)
    })
    await done; if (g !== this.gen) return
    this.view.flightFov = null
    this.drone?.stop(); this.drone = null
    this.music.machinery(false)
    // ---- S03: the practice pane
    this.phase = 'practice'
    this.camS = this.route.practiceStopS
    this.move = { kind: 'hold' }
    void this.voice.say('s03Practice', 0.4, false)
    this.hud.instruction('s03Practice')
    this.practiceIdle = 0
    this.practiceWaiting = true
    await new Promise<void>(res => { this.practiceDone = res }); if (g !== this.gen) return
    this.hud.instruction(null)
    await this.wait(0.6); if (g !== this.gen) return
    // ---- S04: the demo gate
    this.phase = 'demo'
    const m = this.demoGate
    const toDemo = this.glide(this.camS, this.route.demoGateS - GATE_STOP, 4.6, 0.5, 0.8, true)
    const mv = this.move as Move
    const dur = mv.kind === 'glide' ? mv.g.duration : 0
    await this.wait(Math.max(0, dur - 1.2)); if (g !== this.gen) return
    const say = this.voice.say('s04Demo', 0.4, false) // the wall shows these words: no caption as well
    await toDemo; if (g !== this.gen) return
    m.lock()
    this.music.mech('latch', 0, true, 0.6)
    this.overlay.mount(null, -1)
    this.overlay.layout(this.view, m)
    m.showSockets(true)
    this.lit = { wall: m, light: 1, done: 0 }
    await this.overlay.introduce(); if (g !== this.gen) return
    await say; if (g !== this.gen) return
    // the hand presses the middle switch; its press sends one free guided shot there (0.3 s); no progress
    const key = m.keyWorld(1, new THREE.Vector3())
    const sp = this.overlay.switchPoint(1) ?? this.view.project(key)
    await new Promise<void>(res => { void this.hand.tap(sp.x, sp.y, 1, () => this.guidedShot(key, 0.3, () => res())) }); if (g !== this.gen) return
    m.press(1)
    this.overlay.pressVisual(1)
    this.music.mech('latch', 0, true, 0.5)
    // the pressed key turns mint (a right answer earns no balls: the wall simply opens)
    m.setKey(1, 'right')
    this.audio.synth('right', { k: 0 })
    await this.wait(1.1); if (g !== this.gen) return
    void this.overlay.retract()
    await this.openGate(m); if (g !== this.gen) return
    this.overlay.unmount()
    void this.warmup(g)
  }
  private untilFlight(t: number): Promise<void> { return this.until(() => this.flightT >= t || this.phase !== 'intro') }

  /** the warm-up: on at run pace, smashing the four targets on the way, to the first real gate. Skip intro lands here
   *  too: it skips the lessons, never the smashing */
  private async warmup(g: number): Promise<void> {
    this.screens.showSkip(false)
    this.phase = 'warmup'
    this.warmTapped = false
    if (!this.runHintDone) this.hud.instruction('runHint')
    await this.glide(this.camS, this.route.gateS[0] - GATE_STOP, WARM_V, 0.5, 0.8, true); if (g !== this.gen) return
    void this.gateStage(0, g)
  }

  skipIntro(): void {
    if (this.phase !== 'intro' && this.phase !== 'practice' && this.phase !== 'demo') return
    const g = ++this.gen
    this.waits.clear()
    this.voice.cancel()
    this.overlay.unmount()
    this.screens.killAll()
    this.screens.showSkip(false)
    this.practiceWaiting = false
    this.hand.stop()
    this.hud.instruction(null)
    const fade = document.getElementById('fade')!
    gsap.timeline()
      .to(fade, { opacity: 1, duration: d(0.2), ease: EASE.IN })
      .add(() => {
        if (g !== this.gen) return
        this.sim.clear(); this.shatter.clear(); this.ballView.clearRest()
        this.practice.unit.intact = false
        this.practice.unit.visual.visible = false
        for (const o of this.warm) { o.reset(); o.group.visible = true }
        this.entrance.setOpen()
        this.demoGate.setOpen()
        this.lit = null
        this.drone?.stop(); this.drone = null
        this.music.machinery(false)
        this.music.setMode('intro', 0.6)
        this.view.flightFov = null
        this.bendAmt = 1
        this.camS = this.route.demoGateS - GATE_STOP // before the open demo gate: the warm-up runs from here
        this.move = { kind: 'hold' }
        this.view.gateBlend = 0
        this.view.updateFov()
        this.hud.visible(true)
        this.hud.gateMode(false)
        this.hud.ammoMode('on')
        this.hud.setBalls(this.reserve.balls, 1, false)
        this.hud.progressVisible(true)
        this.hud.setProgress(0)
        this.placeCamera()
        void this.warmup(g)
      })
      .to(fade, { opacity: 0, duration: d(0.25), ease: EASE.OUT })
  }

  /** ?dev=1 only: jump straight to a screen from any state (a clean world first, like Start over) */
  devJump(to: DevTarget): void {
    for (const p of [this.screens.failPanel, this.screens.pausePanel, this.screens.confirmPanel]) this.screens.closeNow(p)
    this.screens.hideFinal()
    this.paused = false
    this.acc = 0
    gsap.globalTimeline.resume()
    this.enterTitle()
    if (to.kind === 'title') return
    this.view.flightFov = null
    this.startAudio()
    this.music.machinery(false)
    const g = ++this.gen
    void this.screens.hideTitle()
    const k = to.kind === 'finale' ? 7 : to.k
    this.reserve = { ...fresh(ECON), balls: 'balls' in to && to.balls !== undefined ? to.balls : 60 }
    this.entry = { ...this.reserve }
    this.solved = to.kind === 'gate' ? (1 << k) - 1 : to.kind === 'finale' ? 255 : (1 << (k + 1)) - 1
    this.firstTry = this.solved & 0b01011011 // a mix of first-time and helped facets for the finale preview
    this.crystalsGot = to.kind === 'finale' ? 138 : 0
    this.practice.unit.intact = false
    this.practice.unit.visual.visible = false
    this.clearWarm()
    this.entrance.setOpen()
    this.demoGate.setOpen()
    for (let i = 0; i < (to.kind === 'gate' ? k : k + 1); i++) this.gates[i].setOpen()
    this.bendAmt = 1
    this.runHintDone = true
    this.camS = this.route.gateS[k] - GATE_STOP
    this.farthest = this.camS
    this.hud.visible(true)
    this.hud.progressVisible(true)
    this.hud.setProgress(this.solved)
    this.view.gateBlend = 1
    this.placeCamera()
    if (to.kind === 'gate') { void this.gateStage(k, g); return }
    if (to.kind === 'finale') { void this.finale(g); return }
    this.runIdx = k
    void this.passInto(k, g, false)
    if (to.kind === 'fail') void this.until(() => this.runT > 1.5).then(() => { if (g === this.gen) this.fail() })
  }

  // ======================================================================== S03 practice
  private practiceTap(x: number, y: number): void {
    if (!this.practiceWaiting) return
    const unit = this.practice.unit
    const p = this.view.unprojectToZ(x, y, unit.box.cz)
    const l = boxLocal(p.x, p.y, p.z, unit.box)
    if (!insideShape(unit.shape, l[0], l[1], 0.15)) return // only the pane accepts the free throw
    this.practiceWaiting = false
    this.hand.stop()
    unit.material.uniforms.uSweep.value = -99
    const from = this.muzzle(new THREE.Vector3())
    this.audio.play('throw', { gain: 0.7, pan: 0.25 })
    const g = this.gen
    this.guidedShot(p, from.distanceTo(p) / LAUNCH_SPEED, b => {
      if (g !== this.gen) return
      unit.intact = false
      this.breakUnit(unit, p, b.v.clone().normalize(), false)
      this.practiceDone?.()
      this.practiceDone = null
    })
  }

  // ======================================================================== gates
  /** a gate's phases after the approach: lock -> reveal -> answer (-> wrong ...) -> correct -> release -> pass */
  private async gateStage(k: number, g: number): Promise<void> {
    const gate = LEVELS.gates[k]
    const wall = this.gates[k]
    this.phase = 'gate'
    this.curGate = k
    this.wrongCount = 0
    this.attempt++
    this.runIdx = k > 0 ? k - 1 : -1
    this.rules = null
    this.stopHums()
    this.move = { kind: 'hold' }
    this.music.run = -1
    this.music.setMode(k === 7 ? 'hush' : 'think', k === 7 ? 1.2 : 1.5)
    this.hud.instruction(null)
    // ---- 1 approach and lock: at rest, the latches engage; the camera is level and still
    this.view.gateBlend = 1
    this.placeCamera()
    wall.lock()
    this.music.mech('latch', 0, true, 0.7)
    this.hud.gateMode(true)
    this.hud.runBar(false)
    this.hud.count('gate', k + 1, 8)
    // ---- 2 reveal: the words and sockets laid out on the wall from one projection; the cells light up
    this.overlay.mount(gate, k)
    // G01-G02: the drawings are the targets (no keys); a keyboard or screen-reader answer shoots at its drawing
    const shoot = this.overlay.shoot
    this.overlay.onPick = i => (shoot ? this.shootDrawing(i) : this.pick(i))
    this.overlay.layout(this.view, wall)
    wall.showSockets(!shoot)
    this.lit = { wall, light: 1, done: 0 }
    this.music.arrive()
    for (let i = 0; i < 3; i++) this.audio.synth('gem', { when: this.audio.now + 0.35 + i * 0.12, k: 1 + i * 2, gain: 0.45 })
    await this.overlay.introduce(); if (g !== this.gen) return
    this.warmRuns(k) // calm: the player reads the question (gate k opens into run k)
    this.voice.preload(gate.hints[0], gate.hints[1], PRAISE[this.praiseN % PRAISE.length])
    this.hud.voiceBtn.hidden = false
    // ---- 3 answer: the switches answer as soon as the words are up; picking one cuts the narration short
    void this.voice.say(gate.question, 0.4, false, this.overlay.syncQuestion())
    this.overlay.enable(true)
    // the first gate that is shot: the hint hand taps each drawing in turn, once, unless the player is already shooting
    if (shoot && !this.shotHand) {
      this.shotHand = true
      void this.wait(1.2).then(() => { if (g === this.gen && this.curGate === k && this.overlay.isEnabled && !this.gateBall && this.wrongCount === 0) this.showShotHand(wall) })
    }
  }
  /** the hint hand over the drawings' triangles, one after another */
  private showShotHand(wall: GateWall): void {
    const pts: { x: number; y: number }[] = []
    for (let i = 0; i < 3; i++) {
      const t = this.overlay.targetOf(i)
      const sp = t ? this.view.project(_v.set(t.x, t.y, wall.faceZ)) : null
      if (sp?.front) pts.push({ x: sp.x, y: sp.y })
    }
    void this.hand.tour(pts)
  }

  // ======================================================================== bonus panels (optional, ad-free)

  /** B01: the low-ammo offer (1-5 balls) in a live run, never with Flow running, in a chamber or near the run's end;
   *  it stays in one place beside the count (it never moves under a finger) */
  private bonusOfferable(): boolean {
    const r = this.rules
    if (this.phase !== 'run' || !r || this.paused || this.halting || this.bonusUsed.refill || this.bonus) return false
    const sn = r.snapshot(), run = this.route.runs[this.runIdx]
    if (sn.balls < BONUS.lowMin || sn.balls > BONUS.lowMax || sn.active === 'flow') return false
    if (this.runT < 0.3 || !run || this.runT > run.T - 2.5) return false
    return !(run.chamber && this.runT > run.chamber.t0 - 0.5 && this.runT < run.chamber.t1 + 0.5)
  }
  private updateOffer(dt: number): void {
    const shown = !this.hud.bonusBtn.hidden
    const ok = this.bonusOfferable()
    this.offerT = ok ? this.offerT + dt : 0
    // it appears once the condition has held 0.3 s, and goes at once
    if (!shown && this.offerT >= 0.3) { this.hud.bonusOffer(true, BONUS.refill); this.audio.synth('gem', { k: 3, gain: 0.35 }) }
    else if (shown && !ok) this.hud.bonusOffer(false, 0)
  }

  /** B03: bring the bonus panel up over the run. The run is kept exactly as it was: its clock, hazards, boosts and
   *  pickups stop; held input is dropped; balls in flight wait aside. Answering is free (guided shots) */
  private async openBonus(kind: 'refill' | 'rescue'): Promise<void> {
    if (this.bonus || this.paused) return
    if (kind === 'refill' && !this.bonusOfferable()) return
    if (kind === 'rescue' && (this.phase !== 'fail' || this.bonusUsed.rescue || !this.rules)) return
    const from = this.phase as 'run' | 'fail'
    const kept = this.bonusKept?.kind === kind ? this.bonusKept : null
    this.bonusKept = null
    const q = kept ? kept.q : pickBonus(popcount(this.solved), this.bonusAsked)
    this.bonusAsked.add(q.id)
    this.input.drop()
    this.flowFresh = false
    const balls = this.sim.balls
    this.sim.balls = []
    this.bonus = { kind, q, from, wrong: kept ? kept.ruled.length : 0, balls, done: false }
    this.phase = 'bonus'
    const g = this.gen
    if (from === 'fail') { this.screens.closeNow(this.screens.failPanel); this.screens.failGlow(false) }
    this.hud.bonusOffer(false, 0)
    this.hud.runBar(false)
    this.hud.instruction(null)
    this.hud.backBtn.hidden = false
    enterEl(this.hud.backBtn)
    this.stopHums()
    this.music.setMode('think', 0.8)
    // the panel: the run holds still behind a dimmed screen; the question comes up on a crystal panel over it
    this.audio.synth('gem', { k: 2, gain: 0.35 })
    await this.bonusPanel(true); if (g !== this.gen || this.bonus?.q !== q) return
    this.mountBonus(kept ? kept.ruled : [])
  }
  /** the bonus panel comes up (scaled up a little from 94 %, over a dimmed screen) or goes */
  private bonusPanel(on: boolean): Promise<void> {
    const card = this.bonusCard, dim = this.bonusDim
    gsap.killTweensOf([card, dim])
    return new Promise(res => {
      if (on) {
        card.hidden = dim.hidden = false
        gsap.fromTo(dim, { opacity: 0 }, { opacity: 1, duration: Motion.reduced ? 0.01 : 0.25, ease: EASE.OUT })
        gsap.fromTo(card, { opacity: 0, scale: Motion.reduced ? 1 : 0.94 }, { opacity: 1, scale: 1, duration: Motion.reduced ? 0.01 : 0.32, ease: EASE.POP, onComplete: () => res() })
      } else {
        gsap.to(dim, { opacity: 0, duration: Motion.reduced ? 0.01 : 0.2, ease: EASE.IN })
        gsap.to(card, { opacity: 0, scale: Motion.reduced ? 1 : 0.96, duration: Motion.reduced ? 0.01 : 0.22, ease: EASE.IN, onComplete: () => { card.hidden = dim.hidden = true; res() } })
      }
    })
  }
  /** the question on the panel (ruled: keys already marked wrong when it was left with Back) */
  private mountBonus(ruled: number[]): void {
    const b = this.bonus
    if (!b) return
    const g = this.gen, q = b.q
    this.overlay.mount(bonusGate(q), -1, true)
    this.overlay.onPick = i => this.bonusPick(i)
    this.overlay.layoutCard(this.bonusCard)
    this.music.arrive()
    for (const i of ruled) this.overlay.wrong(i)
    void this.overlay.introduce().then(() => { if (g === this.gen && this.bonus?.q === q && !b.done) this.overlay.enable(true) })
  }
  private bonusPick(i: number): void {
    if (this.phase !== 'bonus' || !this.bonus || this.bonus.done || !this.overlay.canPick(i) || this.paused) return
    this.overlay.enable(false)
    const attempt = ++this.attempt, g = this.gen, b = this.bonus
    this.overlay.clearWrong()
    // a panel key is pressed straight in (a click and its press), then judged
    this.overlay.pressVisual(i)
    this.audio.synth('tap', { gain: 0.9 })
    void this.wait(0.16).then(() => {
      if (g === this.gen && attempt === this.attempt && this.bonus === b) void this.bonusJudge(i, g, attempt)
    })
  }
  /** B04: a mistake keeps the question and gives a hint; a second one shows the solution (free, no reward) and a fresh
   *  question follows. A right answer grants exactly +10 (refill) or +15 (rescue), once, and the balls fly to the count */
  private async bonusJudge(i: number, g: number, attempt: number): Promise<void> {
    const b = this.bonus!, q = b.q
    const live = () => g === this.gen && attempt === this.attempt && this.bonus === b
    if (i !== q.correctIndex) {
      b.wrong++
      this.rightRun = 0
      this.overlay.wrong(i)
      this.audio.synth('wrong')
      if (b.wrong < BONUS.wrongBeforeReveal) {
        // no narration on a bonus panel: the hint shows whole at once (nothing waits for a voice to light it)
        this.overlay.message(T('tryAgainHint', { hint: T(q.hints[0]) }), 'hint')
        void this.wait(SILENT_READ_SEC + 1.6).then(() => { if (live() && !b.done) this.overlay.showQuestion() })
        await this.wait(0.4); if (!live()) return
        this.overlay.enable(true)
        return
      }
      // the solution, explained for free: the right key lit, the working on the panel; then a fresh question
      this.overlay.right(q.correctIndex)
      this.overlay.message(T('bonusShown'), 'hint', 0)
      void this.wait(1.2).then(() => { if (live()) this.overlay.working(q.working.map(k => T(k))) })
      await this.wait(Math.max(PROOF_SEC, SILENT_READ_SEC) + 1.2); if (!live()) return
      const next = pickBonus(popcount(this.solved), this.bonusAsked)
      this.bonusAsked.add(next.id)
      b.q = next; b.wrong = 0
      this.attempt++
      this.overlay.unmount()
      this.mountBonus([])
      return
    }
    b.done = true
    this.overlay.right(i)
    this.audio.synth('right', { k: 0 })
    this.music.success(0)
    await this.wait(0.16); if (!live()) return
    const n = b.kind === 'refill' ? BONUS.refill : BONUS.rescue
    // committed once, in the run's own reserve
    this.rules?.grant(n)
    this.bonusUsed[b.kind] = true
    this.overlay.message(T('bonusReward', { n }), 'ok', 0)
    this.flyBalls(i)
    void this.wait(1.1).then(() => { if (live()) this.overlay.working(q.working.map(k => T(k))) })
    await this.wait(1.2); if (!live()) return
    const c = this.continueBtn
    c.hidden = false
    enterEl(c)
    c.focus({ preventScroll: true })
  }
  /** a bonus panel's reward: a few chrome balls pulled along a curve from the key to the count, which then counts up */
  private flyBalls(i: number, n = 5): void {
    const from = this.overlay.switchPoint(i)
    const done = () => { this.syncHud(true); this.hud.pulseAmmo(); this.audio.synth('gem', { k: 5, gain: 0.4 }) }
    if (!from || Motion.reduced) { done(); return }
    const to = document.getElementById('ammo-n')!.getBoundingClientRect()
    const fx = document.getElementById('fx-layer')!
    const tx = to.left + to.width / 2, ty = to.top + to.height / 2
    for (let k = 0; k < n; k++) {
      const el = document.createElement('i')
      el.className = 'fx-ball'
      fx.appendChild(el)
      const delay = k * 0.07
      gsap.set(el, { x: from.x, y: from.y, scale: 0.6, opacity: 0 })
      gsap.to(el, { opacity: 1, scale: 1, duration: 0.12, delay, ease: EASE.OUT })
      // x eases in and y eases out: the path bows like a pull toward a magnet
      gsap.to(el, { x: tx, duration: 0.62, delay, ease: 'power2.in' })
      gsap.to(el, { y: ty, duration: 0.62, delay, ease: 'power2.out', onComplete: () => { el.remove(); if (k === n - 1) done() } })
    }
  }
  /** Continue: the panel goes, then "Ready" and the run picks up from the same spot */
  private async bonusContinue(): Promise<void> {
    const b = this.bonus
    if (!b || !b.done || this.paused || this.continueBtn.hidden) return
    this.continueBtn.hidden = true
    this.hud.backBtn.hidden = true
    const g = this.gen
    await this.overlay.retract(); if (g !== this.gen || this.bonus !== b) return
    await this.bonusPanel(false); if (g !== this.gen || this.bonus !== b) return
    this.overlay.unmount()
    this.endBonus(true)
  }
  /** Back: the run exactly as it was, with nothing granted (the same question waits if it is opened again) */
  private bonusBack(): void {
    const b = this.bonus
    if (!b || this.paused) return
    if (b.done) { void this.bonusContinue(); return }
    this.bonusKept = { kind: b.kind, q: b.q, ruled: [...this.overlay.ruledOut] }
    this.attempt++
    this.overlay.unmount()
    this.endBonus(false)
  }
  /** take the panel down and go back: to the run ("Ready", a 0.6 s ramp, 1.5 s of protection) or to the fail band */
  private endBonus(granted: boolean): void {
    const b = this.bonus
    if (!b) return
    this.bonus = null
    this.hideBonusPanel()
    this.sim.balls.push(...b.balls)
    if (b.from === 'fail' && !granted) {
      // no rescue taken: the run stays lost, with the same choice as before
      this.phase = 'fail'
      this.music.setMode('think', 0.6)
      this.screens.failGlow(true)
      this.screens.fail(Math.floor(this.farthest), this.store.reach(this.farthest), this.bonusUsed.rescue ? 0 : BONUS.rescue)
      return
    }
    if (b.from === 'fail') { this.runFails = Math.max(0, this.runFails - 1); this.halting = false; this.halt = 0 }
    this.phase = 'run'
    this.protect = 1.5
    this.offerT = 0
    this.hud.runBar(true)
    const k = this.runIdx
    this.music.setMode(k === 6 ? 'intro' : 'travel', 0.8)
    if (k === 6) this.music.pedal(true)
    if (this.runT >= 0) this.startHums(k)
    this.hud.toast(T('bonusReady'), 0.9)
    this.syncHud(false)
  }
  private hideBonusPanel(): void {
    gsap.killTweensOf([this.bonusCard, this.bonusDim])
    this.bonusCard.hidden = this.bonusDim.hidden = true
    this.hud.backBtn.hidden = true
    this.continueBtn.hidden = true
  }
  /** a quit, a retry or a jump during a bonus: the panel and its state go (nothing granted) */
  private clearBonus(): void {
    if (this.bonus) { this.sim.balls.push(...this.bonus.balls); this.bonus = null }
    this.bonusKept = null
    this.hideBonusPanel()
    this.hud.bonusOffer(false, 0)
    this.offerT = 0
  }

  /** keys 1/2/3 (held-key repeats are dropped by the input layer) */
  answer(i: number): void {
    if (this.phase === 'gate' && this.overlay.shoot) this.shootDrawing(i)
    else if (this.phase === 'gate' && this.overlay.canPick(i) && !this.paused) this.pick(i)
    else if (this.phase === 'bonus' && this.overlay.canPick(i) && !this.paused) this.bonusPick(i)
  }

  /** one answer attempt: inputs lock in the same tick, one free guided ball over 300 ms, judged once at impact */
  private pick(i: number): void {
    if (this.phase !== 'gate' || !this.overlay.canPick(i) || this.paused) return
    this.overlay.enable(false) // locked at once: double taps, touch + key together and repeats do nothing
    const attempt = ++this.attempt
    this.voice.cancel()
    const k = this.curGate, wall = this.gates[k], g = this.gen
    this.overlay.clearWrong()
    this.audio.play('throw', { gain: 0.7, pan: 0.25 })
    this.guidedShot(wall.keyWorld(i, new THREE.Vector3()), 0.3, () => {
      if (g === this.gen && attempt === this.attempt && this.phase === 'gate' && this.curGate === k) void this.judge(k, i, g, attempt)
    })
  }

  /** the ball strikes a key: it is driven in and flashes, sparks burst off it (mint right, amber wrong), a click */
  private keyImpact(wall: GateWall, i: number, right: boolean): void {
    wall.press(i)
    const at = wall.keyWorld(i, new THREE.Vector3())
    this.shatter.sparkle(at, _back, 26, right ? _mintTint : _amberTint)
    this.audio.synth('tap', { gain: 0.9 })
  }

  private async judge(k: number, i: number, g: number, attempt: number): Promise<void> {
    const right = i === LEVELS.gates[k].correctIndex
    this.keyImpact(this.gates[k], i, right)
    await (right ? this.rightAnswer(k, i, g, attempt) : this.wrongAnswer(k, i, g, attempt))
  }

  // ---- G01-G02: the drawings are shot
  /** a tap at a shot gate: a ball to the point of the wall under the finger */
  private gateTap(x: number, y: number): void {
    const wall = this.gates[this.curGate]
    if (!wall) return
    const p = this.view.unprojectToZ(x, y, wall.faceZ, _t)
    this.fireAtWall(p.x, p.y)
  }
  /** keys 1/2/3, or an answer button (focus, screen reader): a ball at the middle of drawing i's triangle */
  private shootDrawing(i: number): void {
    const t = this.overlay.canPick(i) ? this.overlay.targetOf(i) : null
    if (t) this.fireAtWall(t.x, t.y)
  }
  /** one free ball (a gate never costs balls) at a point of the wall's face, thrown as in the runs; one in flight at a
   *  time, only while the drawings answer, and only at the crystal itself */
  private fireAtWall(x: number, y: number): void {
    if (this.phase !== 'gate' || this.paused || !this.overlay.isEnabled || this.gateBall) return
    if (Math.abs(x) > WALL_HALF_W || y < 0.08 || y > WALL_H - 0.08) return
    const k = this.curGate, wall = this.gates[k]
    this.hand.stop()
    const from = this.muzzle(new THREE.Vector3())
    const ball = this.sim.spawn(from, this.launch(_a.set(x, y, wall.faceZ), from, new THREE.Vector3()), false)
    this.gateBall = { ball, k, t: this.waits.t }
    this.audio.play('throw', { gain: 0.65, pan: 0.25, rate: 0.97 + Math.random() * 0.06 })
  }
  /** a ball met an opaque solid: the shot gate's ball stops on the wall and is judged where it landed */
  private onSolid(at: THREE.Vector3, ball: Ball, speed2: number): 'stop' | void {
    const gb = this.gateBall
    // a real strike sparks (a slow ball resting or rolling on a solid touches it every step: no crackle for that)
    if (!gb || gb.ball !== ball) { if (speed2 > 16) this.sparks.hit(at, 0.6); return }
    this.gateBall = null
    const wall = this.gates[gb.k]
    if (this.phase === 'gate' && this.curGate === gb.k && Math.abs(at.z - wall.faceZ) < 0.4) this.shotLands(gb.k, at)
    return 'stop'
  }
  /** where the ball landed chooses: a drawing still in play is judged (wrong: the ball is shocked and evaporates; right:
   *  a mint spark and the breach in place); anywhere else the ball just breaks on the crystal, harmlessly */
  private shotLands(k: number, at: THREE.Vector3): void {
    const wall = this.gates[k], gate = LEVELS.gates[k]
    const i = this.overlay.figureAt(at.x, at.y)
    if (i < 0 || !this.overlay.canPick(i)) {
      this.sparks.hit(at, 0.8)
      this.shatter.sparkle(at, _back, 12, wall.lightColor)
      this.audio.synth('tap', { gain: 0.55 })
      return
    }
    this.overlay.enable(false) // locked at once, as a key press locks the keys
    this.hand.stop()
    this.voice.cancel()
    const attempt = ++this.attempt, g = this.gen
    if (i !== gate.correctIndex) {
      this.zap.start(at, k * 131 + this.wrongCount * 17 + 7)
      this.audio.synth('zap')
      void this.wrongAnswer(k, i, g, attempt, 0.25)
    } else {
      this.sparks.hit(at, 1.2)
      this.shatter.sparkle(at, _back, 26, _mintTint)
      this.audio.synth('tap', { gain: 0.9 })
      void this.rightAnswer(k, i, g, attempt)
    }
  }

  /** ---- 4 wrong: the key turns amber and sinks (a shot drawing flickers and dims), it stays out of play; "Try
   *  again." and the next hint take the top line from the question, which comes back once the hint has been read; a
   *  geometric cue on the drawing (stronger the second time, never the answer). No penalty: nothing else changes.
   *  `delay`: the feedback waits while a shot ball is shocked */
  private async wrongAnswer(k: number, i: number, g: number, attempt: number, delay = 0): Promise<void> {
    const gate: GateData = LEVELS.gates[k]
    const wall = this.gates[k]
    const live = () => g === this.gen && attempt === this.attempt
    const shoot = this.overlay.shoot
    this.wrongCount++
    this.rightRun = 0
    const hk = this.wrongCount === 1 ? gate.hints[0] : gate.hints[1]
    if (!shoot) wall.setKey(i, 'wrong')
    this.overlay.wrong(i)
    if (delay > 0) { await this.wait(delay); if (!live()) return }
    this.audio.synth('wrong')
    const lead = T('tryAgainHint', { hint: '' }).trim().split(/\s+/).filter(Boolean).length
    const light = this.overlay.message(T('tryAgainHint', { hint: T(hk) }), 'hint', lead)
    this.overlay.hintMarks(this.wrongCount > 1, (w, nth) => (this.voice.enabled && !this.audio.muted ? this.voice.timeOf(hk, w, nth) : null))
    // the words are on the wall: no caption. Spoken or silent (then it waits a reading time), the hint holds 1.6 s
    // more before the question returns, unless the player has already tried again
    void this.voice.say(hk, 0.4, false, light).then(() => this.wait(1.6))
      .then(() => { if (live() && this.phase === 'gate') this.overlay.showQuestion() })
    // a shot gate answers again once the shocked ball has gone
    await this.wait(shoot ? 0.75 : 0.4); if (!live()) return
    this.overlay.enable(true)
  }

  /** ---- 5 correct: the key turns mint and stands forward in 160 ms, the relationship animates, then the compact
   *  working; one facet; the praise in turn (a shot drawing breaks open at once instead, the others step back, and
   *  the praise and working are read with the opening standing there). No reward: a right answer opens the wall. No
   *  modal: it all happens on the wall */
  private async rightAnswer(k: number, i: number, g: number, attempt: number): Promise<void> {
    const gate: GateData = LEVELS.gates[k]
    const wall = this.gates[k]
    const live = () => g === this.gen && attempt === this.attempt
    const shoot = this.overlay.shoot
    if (!shoot) {
      wall.setKey(i, 'right')
      for (let j = 0; j < 3; j++) if (j !== i && !this.overlay.ruledOut.has(j)) wall.setKey(j, 'out')
    }
    this.overlay.right(i)
    // a shot drawing breaks the instant the ball lands, and the opening stands there while the praise is read
    const shotTris = shoot ? this.overlay.wallTriangles() : []
    const broke = shotTris.length ? this.breakThrough(wall, k, shotTris, i, true) : null
    if (this.wrongCount === 0) { this.firstTry |= 1 << k; this.rightRun++ }
    this.audio.synth('right', { k: Math.max(0, this.rightRun - 1) })
    this.music.success(k)
    this.lit = { wall, light: 1, done: 1 }
    const praise = PRAISE[this.praiseN++ % PRAISE.length]
    await this.wait(0.16); if (!live()) return
    if (!broke) this.overlay.successMarks()
    const lightOk = this.overlay.message(T(praise), 'ok', 0)
    this.solved |= 1 << k
    this.hud.lightFacet(k)
    this.hud.setProgress(this.solved)
    const said = this.voice.say(praise, 0.2, false, lightOk)
    // the praise holds the top line for a moment, then gives way to the compact working
    void this.wait(1.1).then(() => { if (live()) this.overlay.working(gate.working.map(w => T(w))) })
    // hold for the longer of the proof and the praise, then 500 ms
    await (this.voice.enabled && !this.audio.muted ? Promise.all([said, this.wait(PROOF_SEC)]) : this.wait(Math.max(PROOF_SEC, SILENT_READ_SEC))); if (!live()) return
    await this.wait(0.5); if (!live()) return
    this.hud.voiceBtn.hidden = true
    // ---- 6 release: the words leave, the switches withdraw, the light runs into the latches, the mass moves
    const tris = broke ? [] : this.overlay.wallTriangles()
    if (broke) wall.drainEtch() // the top line fades as the drone sets off
    void this.overlay.retract()
    if (k === 7) this.music.setMode('hush', 0.5)
    await (broke ?? (tris.length ? this.breakThrough(wall, k, tris, i) : this.openGate(wall))); if (!live()) return
    this.overlay.unmount()
    // ---- 7 pass: only once every moving part is clear of the drone's corridor
    if (k < 7) void this.passInto(k, g, false)
    else void this.finale(g)
  }

  /** the breach (G01-G08): the drawing turns to glass, an electric blast runs round the right triangle, it bursts
   *  and leaves an opening lined in hologram light that the drone flies through; the wall stays. With three drawings
   *  (shot at G01-G02) the right one breaks at once where the ball hit (`instant`: no blast) while the other two stay
   *  engraved as they were, and it opens in its own place at its own size: nothing moves or grows, and the drone
   *  swoops over to it */
  private async breakThrough(wall: GateWall, k: number, raw: [number, number][][], right: number, instant = false): Promise<void> {
    const g = this.gen, live = () => g === this.gen
    const tris = raw.map(t => ccw(t as Tri))
    right = Math.min(tris.length - 1, right)
    const T = tris[right]
    const tint = wall.lightColor.clone()
    wall.group.add(this.breach.group)
    this.breach.crystallize(tris, tint)
    // instant: only the right drawing leaves the engraving (it is glass and breaks); the others stay engraved as
    // they are, labels and all, and the top line stays lit for the praise and the working
    tris.forEach((_, j) => { if (j !== right) { if (instant) this.breach.hidePane(j); else this.breach.dimPane(j) } })
    if (instant) this.overlay.dropDrawing(right)
    else wall.drainEtch()
    // a shot drawing breaks the instant the ball lands (no charge); a key's answer charges the wall first
    if (!instant) {
      this.music.mech('trace', 0, true, 1)
      await this.wait(0.4); if (!live()) return
      const face = { halfW: WALL_HALF_W, h: WALL_H }
      // the charge: arcs crawl in from the jambs and the header over the whole wall, then gather into the drawing
      const sparks = (n: number, gap: number) => { for (let i = 0; i < n; i++) void this.wait(i * gap).then(() => { if (live()) this.audio.synth('zap') }) }
      wall.light = 1
      this.breach.charge(T, right, face, 0.9, 0.6, k * 977 + 13)
      sparks(3, 0.55)
      await this.wait(1.5); if (!live()) return
      wall.light = 0
      this.breach.burst()
    }
    const ic = incircle(T)
    this.burstPane(right, true)
    // one of three drawings: the drone swoops over to it and rolls right round as it threads it (reduced motion: a
    // plain glide); a single drawing in the middle: the plain glide
    const side = tris.length > 1
    this.traceBolts.clear()
    wall.cutHole(T, ic.x, ic.y, side, side && !Motion.reduced ? (ic.x > 0.05 ? -1 : 1) : 0, instant)
    this.breach.open(T, 0.3)
    this.audio.synth('boom')
    if (!Motion.reduced) this.kick = KICK * 0.6
    const p = this.view.project(_v.set(ic.x, ic.y, wall.faceZ))
    if (p.front) this.hud.impact(0, p.x, p.y, '#' + tint.getHexString())
    await this.wait(0.5)
  }
  /** one glass triangle bursts toward the drone: shards, motes and a flash, and the glass sound */
  private burstPane(i: number, big: boolean): void {
    const p = this.breach.pane(i)
    if (!p) return
    const ic = incircle(p.tri)
    const at = p.mesh.getWorldPosition(new THREE.Vector3()).setX(ic.x).setY(ic.y)
    const tint = p.mat.uniforms.uTint.value as THREE.Color
    if (big) {
      // the opening's glass in four triangles, each breaking from the middle: many small pieces flying out
      this.breach.quarters(i).forEach((q, n) => {
        q.mesh.updateWorldMatrix(true, false)
        this.shatter.spawn({ sheet: q.mesh, w: q.w, h: q.h, t: 0.07, shape: q.pts }, at, _back, i * 7919 + n * 131 + 17, () => this.breach.hidePane(i), true)
      })
    } else this.shatter.spawn({ sheet: p.mesh, w: p.w, h: p.h, t: 0.07, shape: p.pts }, at, _back, i * 7919 + 17, () => this.breach.hidePane(i), false)
    if (big) this.shatter.burst(at, 140, tint)
    else this.shatter.sparkle(at, _back, 30, tint)
    this.audio.glass(Math.max(-0.8, Math.min(0.8, ic.x / 3)), big ? 1 : 0.7)
  }

  /** upload runs k and k + 1 ahead of time (at the gate before them, while the player reads) */
  private warmRuns(k: number): void {
    for (const r of [k, k + 1]) if (r < this.runs.length) this.view.prewarm([this.runs[r].group])
  }

  /** release a wall and wait until its tiles have all gone and the corridor is clear */
  private async openGate(wall: GateWall): Promise<void> {
    await wall.release(Motion.reduced)
    await this.until(() => wall.verifyClear())
    if (this.lit?.wall === wall) this.lit = null
  }
  /** each release phase has its own sound (the entrance's are lower and quieter); the crystal wall leaves to a
   *  cascade of glass notes over its own move time, climbing for walls that open upward */
  private gateSound(w: GateWall, p: GatePhase): void {
    if (this.phase === 'title') return
    const quiet = w === this.entrance ? 0.6 : 1
    const rel = w === this.entrance ? ENTRANCE_RELEASE : w === this.demoGate ? DEMO_RELEASE : LEVELS.gates[this.gates.indexOf(w)]?.release ?? DEMO_RELEASE
    const sec = Motion.reduced ? Math.min(0.9, rel.sec) : rel.sec
    switch (p) {
      case 'withdraw': if (w !== this.entrance) this.music.mech('servo', 0, true, quiet); break
      case 'trace': if (w !== this.entrance) this.music.mech('trace', 0, true, quiet); break
      case 'unlatch': this.music.mech('latch', 0, true, quiet); break
      case 'move': {
        this.music.mech('shimmer', sec, rel.dir === 'up', quiet)
        for (let i = 0; i < 6; i++) this.audio.synth('gem', { when: this.audio.now + (i * sec) / 7, k: rel.dir === 'up' ? i : 5 - i, gain: 0.32 * quiet })
        break
      }
      case 'open': this.music.mech('settle', 0, true, quiet * 0.8); break
      default: break
    }
  }

  // ======================================================================== runs
  /** from rest at a gate stop: accelerate 0.5 s, cruise through the opening; the run clock is 0 at the threshold */
  private async passInto(k: number, g: number, retry: boolean): Promise<void> {
    const run = this.route.runs[k]
    this.phase = 'run'
    this.runIdx = k
    this.curGate = -1
    this.passDur = passSeconds(run.v)
    this.runT = -this.passDur
    this.cuedChamber = -1
    this.bonusUsed = { refill: false, rescue: false }
    this.bonusKept = null
    this.protect = 0
    this.runReal = 0
    this.halt = 1; this.halting = false
    this.kick = 0; this.jolt = 0
    this.screens.failGlow(false)
    if (!retry) { this.entry = { ...this.reserve }; this.runFails = 0 }
    this.rules = startRun(retry ? { ...ECON, checkpointRetryFloor: this.retryFloor() } : ECON, { ...this.entry }, retry)
    const topUp = this.rules.snapshot().balls - this.entry.balls
    if (topUp > 0 && !retry) this.hud.plus(topUp, this.view.width * 0.12, 110, 'crystal')
    this.prevActive = this.rules.snapshot().active
    this.flowFresh = false
    const rw = this.runs[k]
    rw.ring?.setEnabled(this.rules.snapshot().bank === null)
    this.move = { kind: 'run' }
    this.hud.gateMode(false)
    this.hud.ammoMode('on')
    this.hud.resetLow()
    this.hud.count('run', k + 1, 7)
    this.syncHud(false)
    this.hud.runBar(true, 0)
    this.music.run = k
    this.music.setMode(k === 6 ? 'intro' : 'travel', 1.6) // Run 07 is quiet
    this.railSign = rw.obstacles.map(() => 0)
    this.railX = rw.obstacles.map(o => o.x())
    if (!this.runHintDone) this.hud.instruction('runHint')
    await this.until(() => this.runT >= 0); if (g !== this.gen) return
    if (k === 6) this.music.pedal(true)
    this.startHums(k)
  }

  private endRun(): void {
    const k = this.runIdx
    this.reserve = this.rules!.snapshot()
    this.stopHums()
    this.hud.runBar(false)
    void this.gateStage(k + 1, this.gen)
  }

  /** is any intact glass of run k within reach of the drone at course distance s (its volume plus a margin)? */
  private glassAt(k: number, s: number): boolean {
    for (const u of this.runs[k]?.units ?? []) if (u.intact && sphereBox(0, EYE, -s, PLAYER_R + 0.35, u.body)) return true
    return false
  }

  /** out of balls: the run eases to rest, the edges shade deep navy, the result band rises (the camera stays put) */
  private fail(): void {
    if (this.phase !== 'run') return
    this.phase = 'fail'
    this.runFails++
    this.halting = true
    this.stopHums()
    this.music.setMode('think', 0.6)
    this.music.pedal(false)
    this.hud.runBar(false)
    const g = this.gen
    this.screens.failGlow(true)
    void this.wait(0.35).then(() => {
      if (g !== this.gen) return
      this.audio.play('bump', { gain: 0.5, rate: 0.7 })
      return this.wait(Motion.reduced ? 0.1 : 0.5)
    }).then(() => {
      if (g !== this.gen) return
      const best = this.store.reach(this.farthest)
      this.screens.fail(Math.floor(this.farthest), best, this.bonusUsed.rescue ? 0 : BONUS.rescue)
    })
  }

  /** Retry run: the same run from its gate, deterministic (the same layout and timings), with max(retry floor, entry
   *  stock); the floor rises 15 balls with every loss in a row (20, 35, 50 ... 80) */
  retryRun(): void {
    if (this.phase !== 'fail') return
    this.clearBonus()
    const k = this.runIdx
    this.screens.closeNow(this.screens.failPanel)
    this.kick = 0; this.jolt = 0
    this.screens.failGlow(false)
    const g = ++this.gen
    this.waits.clear()
    this.voice.cancel()
    const fade = document.getElementById('fade')!
    gsap.timeline()
      .to(fade, { opacity: 1, duration: d(0.18), ease: EASE.IN })
      .add(() => {
        if (g !== this.gen) return
        this.sim.clear(); this.shatter.clear(); this.ballView.clearRest()
        this.resetRun(this.runs[k], this.entry.bank === null)
        this.gates[k].setOpen()
        if (this.gates[k + 1]) { this.gates[k + 1].cancel(); this.gates[k + 1].setClosed() }
        this.camS = this.route.gateS[k] - GATE_STOP
        this.view.gateBlend = 1
        this.reserve = { ...this.entry }
        this.placeCamera()
        void this.passInto(k, g, true)
      })
      .to(fade, { opacity: 0, duration: d(0.25), ease: EASE.OUT })
  }

  // ======================================================================== S20
  /** through the last threshold, down the tunnel's last stretch toward the light, out of its mouth into the open air
   *  high over the crystal city (js/src/core/ending.ts): the prize grows ahead as the drone glides to rest, the eight
   *  facets fly into it, and the climax is the player's */
  private async finale(g: number): Promise<void> {
    const R = this.route, E = this.ending
    this.phase = 'finale'
    this.rules = null
    this.runIdx = -1
    this.passDur = passSeconds(R.finalV)
    this.finaleT = -this.passDur
    this.finaleRush = false
    this.exitPose.lift = 0; this.exitPose.pitch = 0; this.exitPose.roll = 0
    this.move = { kind: 'finale' }
    this.hud.ammoMode('off')
    this.hud.gateMode(false)
    this.hud.count(null)
    this.hud.progressVisible(true)
    this.music.setMode('finale', 1.6)
    // the rush of air as the drone bursts out of the mouth
    await this.until(() => this.finaleT >= E.tMouth - 0.9); if (g !== this.gen) return
    this.music.rollWind(2.8, 0.9)
    // out in the open, inside the crystal city (js/src/world/exitCity.ts): a chord as the light
    // settles, and the result once the drone comes to rest (no prize to break)
    await this.until(() => this.finaleT >= E.tMouth + 0.3); if (g !== this.gen) return
    this.music.finaleChord()
    await this.until(() => this.finaleT >= E.tRest - 0.2); if (g !== this.gen) return
    this.hud.visible(false)
    this.store.reach(this.farthest)
    await this.wait(0.4); if (g !== this.gen) return
    this.screens.finalText()
    void this.voice.say('s20Voice', 0, false)
    // stars: 1 for completing, 2 for five to seven right first time, 3 for all eight
    let first = 0
    for (let i = 0; i < 8; i++) if (this.firstTry & (1 << i)) first++
    const stars = first === 8 ? 3 : first >= 5 ? 2 : 1
    await this.wait(0.7); if (g !== this.gen) return
    await this.screens.finalResult({ balls: this.reserve.balls, gold: this.firstTry, crystals: this.crystalsGot, stars }, {
      onTick: () => this.audio.synth('tick', { gain: 0.5 }),
      onTotal: () => this.audio.synth('right'),
      onStar: (i, on) => { if (on) this.audio.synth('star', { k: i }) },
      onSegment: k => this.audio.synth('gem', { k, gain: 0.55 }),
    })
    if (g !== this.gen) return
    await this.wait(0.3); if (g !== this.gen) return
    this.screens.finalButton()
    this.music.setMode('title', 3)
  }
  /** a tap in the ending: on the way out it hurries the drone to its rest over the city */
  private finaleHit(): void {
    if (this.finaleT < this.ending.tRest) this.finaleRush = true
  }

  // ======================================================================== shooting
  keyboardAimAllowed(): boolean { return this.phase === 'run' || this.phase === 'practice' || this.phase === 'warmup' || (this.phase === 'gate' && this.overlay.shoot && this.overlay.isEnabled) }

  /** a warm-up throw: free (the ball count carries into Gate 1 untouched), at most one every 0.2 s */
  private warmTap(x: number, y: number): void {
    const now = this.waits.t
    if (now - this.warmLast < 0.2) return
    this.warmLast = now
    this.warmTapped = true
    this.hand.stop()
    this.sim.spawn(this.muzzle(new THREE.Vector3()), this.aim(x, y, new THREE.Vector3()), false)
    this.audio.play('throw', { gain: 0.65, pan: 0.25, rate: 0.97 + Math.random() * 0.06 })
  }
  private clearWarm(): void { for (const o of this.warm) { o.unit.intact = false; o.unit.visual.visible = false } }
  tap(x: number, y: number): void {
    if (this.paused) return
    if (this.phase === 'practice') { this.practiceIdle = 0; this.practiceTap(x, y); return }
    if (this.phase === 'warmup') { this.warmTap(x, y); return }
    if (this.phase === 'gate' && this.overlay.shoot) { this.gateTap(x, y); return }
    if (this.phase === 'run') this.fireAt(x, y)
    else if (this.phase === 'finale') this.finaleHit()
  }
  release(): void { this.flowFresh = false }

  /** one valid tap: one volley (multiball from the chain), charged once */
  private fireAt(x: number, y: number): boolean {
    const rules = this.rules
    if (!rules || this.halting) return false
    const vol = rules.fire(this.runReal)
    if (!vol) return false
    const v = this.aim(x, y, new THREE.Vector3())
    const from = this.muzzle(new THREE.Vector3())
    _camUp.set(0, 1, 0).applyQuaternion(this.view.camera.quaternion)
    _camRight.set(1, 0, 0).applyQuaternion(this.view.camera.quaternion)
    const bunch = BUNCH[Math.min(BUNCH.length, Math.max(1, vol.count)) - 1]
    for (let i = 0; i < vol.count; i++) {
      const [across, up] = bunch[i % bunch.length]
      // each a touch faster or slower too, so the bunch spreads in depth and the hits ring out one after another
      _v.copy(v).applyAxisAngle(_camUp, -across).applyAxisAngle(_camRight, up).multiplyScalar(1 + (i % 3 - 1) * 0.03)
      this.sim.spawn(from, _v, vol.mode === 'burst')
    }
    this.audio.play('throw', { gain: 0.65, pan: 0.25, rate: 0.97 + Math.random() * 0.06 })
    this.syncHud(true)
    return true
  }

  /** launch velocity: converge on the tapped ray at 8 m, or on the first target it meets (out to 40 m), lifted for
   *  gravity, so the ball lands where the reticle (or the finger) is. The ray is the one drawn on screen: on a curving
   *  course it is walked in 1 m steps and each step is mapped back onto the straight course where the simulation
   *  lives. A moving part is led: the ball goes to the tapped point of that part where the part will be when the ball
   *  arrives (the sim then sweeps the real moving shape at contact). */
  aim(x: number, y: number, out: THREE.Vector3): THREE.Vector3 {
    const cam = this.view.camera
    this.ray.setFromCamera(_ndc.set((x / this.view.width) * 2 - 1, -(y / this.view.height) * 2 + 1), cam)
    const o = this.ray.ray.origin, dir = this.ray.ray.direction, camZ = cam.position.z
    const at = (t: number, v: THREE.Vector3) => this.bend.unapply(v.copy(dir).multiplyScalar(t).add(o), camZ)
    let D = -1
    let hit: GlassUnit | null = null
    for (let t0 = 0; t0 < 40 && D < 0; t0 += 1) {
      const a = at(t0, _a), b = at(t0 + 1, _b)
      let best = 2, bu: GlassUnit | null = null
      for (const u of this.sim.units) {
        if (!u.intact) continue
        const h = sweepBox(a.x, a.y, a.z, b.x, b.y, b.z, 0, u.box)
        if (h && h.t < best) { best = h.t; bu = u }
      }
      for (const c of this.sim.crystals) {
        if (!c.alive) continue
        const p = c.group.position
        const t = sweepSphere(a.x, a.y, a.z, b.x, b.y, b.z, p.x, p.y, p.z, c.radius)
        if (t !== null && t < best) { best = t; bu = null }
      }
      if (best <= 1) { D = Math.max(1.5, t0 + best); hit = bu }
    }
    if (D < 0 || D > 40) { D = 8; hit = null }
    const from = this.muzzle(_m)
    const target = at(D, _t)
    if (hit) this.lead(hit, target, from)
    return this.launch(target, from, out)
  }
  /** the launch velocity from `from` that lands on `target`, lifted for gravity over the flight */
  private launch(target: THREE.Vector3, from: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    const tau = target.distanceTo(from) / LAUNCH_SPEED
    return out.copy(target).addScaledVector(this.sim.gravity, -0.5 * tau * tau).sub(from).normalize().multiplyScalar(LAUNCH_SPEED)
  }
  /** move an aim point on a part of the live run to where that point of the part will be when a ball from `from`
   *  gets there (three refinements; the course clock runs slower in Focus and while easing to rest) */
  private lead(u: GlassUnit, target: THREE.Vector3, from: THREE.Vector3): void {
    if (this.phase !== 'run' || !this.rules) return
    const rw = this.runs[this.runIdx]
    if (!rw || !rw.units.includes(u)) return
    const L = boxLocal(target.x, target.y, target.z, u.box)
    const rate = (this.rules.snapshot().active === 'focus' ? 0.55 : 1) * this.halt * this.pace
    for (let i = 0; i < 3; i++) {
      const tau = target.distanceTo(from) / LAUNCH_SPEED
      const b = u.owner.boxAt(u, this.runT + tau * rate, _lead)
      target.set(b.cx + b.ux * L[0] + b.vx * L[1] + b.wx * L[2], b.cy + b.uy * L[0] + b.vy * L[1] + b.wy * L[2], b.cz + b.uz * L[0] + b.vz * L[1] + b.wz * L[2])
    }
  }
  private muzzle(out: THREE.Vector3): THREE.Vector3 { this.view.camera.updateMatrixWorld(); return out.copy(MUZZLE).applyMatrix4(this.view.camera.matrixWorld) }

  /** a guided ball from the lower right to a point (gate switches, the practice throw, the demo): free and
   *  deterministic */
  private guidedShot(to: THREE.Vector3, dur: number, onArrive: (b: Ball) => void): void {
    this.sim.guided(this.muzzle(new THREE.Vector3()), to, dur, onArrive)
  }

  useBoost(): void {
    if (this.paused || this.phase !== 'run' || !this.rules) return
    if (this.rules.activate()) { this.music.beatPing(81); this.syncHud(false) }
  }

  // ======================================================================== contacts
  /** the player's centre is within the part's outline (its empty corners let the drone through) */
  private inShape(u: GlassUnit, p: THREE.Vector3): boolean {
    const l = boxLocal(p.x, p.y, p.z, u.body)
    return insideShape(u.shape, l[0], l[1], PLAYER_R * 0.6)
  }
  /** a ball met a glass part's box: it breaks only if the contact is inside the part's real outline (in the part's
   *  own frame at that moment); the hit is consumed once and the part's collider goes with it */
  private onGlass(u: GlassUnit, at: THREE.Vector3, dir: THREE.Vector3, ball: Ball, local: number[]): 'miss' | void {
    // (the simulation has already marked u as hit, so that it is resolved once: do not test u.intact here)
    if (!insideShape(u.shape, local[0], local[1], BALL_R)) return 'miss'
    this.sparks.hit(at, 1)
    if (this.phase === 'run') this.form = Math.min(1, this.form + 0.05)
    this.breakUnit(u, at, dir, false)
    if (!this.runHintDone && (this.phase === 'run' || this.phase === 'warmup')) { this.runHintDone = true; this.hud.instruction(null) }
    if (ball.pulse) {
      // Burst: other live glass within 1.35 m of this contact breaks once
      for (const o of this.sim.units) {
        if (!o.intact || o === u || boxDistance(at.x, at.y, at.z, o.box) > 1.35) continue
        const l = boxLocal(at.x, at.y, at.z, o.box)
        const cu = Math.max(-o.box.hu, Math.min(o.box.hu, l[0])), cv = Math.max(-o.box.hv, Math.min(o.box.hv, l[1]))
        const p = new THREE.Vector3(o.box.cx + o.box.ux * cu + o.box.vx * cv, o.box.cy + o.box.uy * cu + o.box.vy * cv, o.box.cz)
        this.breakUnit(o, p, dir, false)
      }
    }
  }
  breakUnit(u: GlassUnit, at: THREE.Vector3, dir: THREE.Vector3, crash: boolean): void {
    u.intact = false
    const seed = (Math.floor(at.x * 1000) * 73856093) ^ (Math.floor(at.y * 1000) * 19349663) ^ (u.id.length * 83492791)
    this.shatter.spawn({ sheet: u.sheet, w: u.w, h: u.h, t: u.t, shape: u.shape }, at, dir, seed, () => { u.visual.visible = false }, crash)
    this.audio.glass(Math.max(-0.8, Math.min(0.8, at.x / 3)), crash ? 0.7 : 0.85)
  }
  private onCrystal(c: Crystal, _ball: Ball): void {
    if (!c.alive || !this.rules) return
    c.collect()
    c.settled = true
    this.crystalsGot++
    this.shatter.sparkle(c.group.position, _fwd, 20, (c.glow.material as THREE.SpriteMaterial).color)
    const before = this.rules.volleySize()
    const n = this.rules.crystal({ id: c.id, kind: c.kind }, true)
    if (n > 0) {
      this.audio.play('refill', { gain: 0.75, pan: Math.max(-0.8, Math.min(0.8, c.data.xM / 3)), rate: c.kind === 'star' ? 1.12 : c.kind === 'twin' ? 1.05 : 1 })
      const p = this.view.project(c.group.position)
      if (p.front) this.hud.plus(n, p.x, p.y, c.kind)
      if (this.firstRefill) { this.firstRefill = false; this.hud.pulseAmmo(); this.music.beatPing(86) }
      if (this.rules.volleySize() > before && before === 1 && this.firstDouble) { this.firstDouble = false; this.music.softBass() }
    }
    this.syncHud(true)
  }
  private onRing(r: BoostRing): void {
    if (!this.rules || !r.alive) return
    if (this.rules.collect(r.id, r.kind)) {
      r.collect()
      this.music.beatPing(88)
      for (const rw of this.runs) if (rw.ring && rw.ring !== r && rw.ring.alive) rw.ring.setEnabled(false)
      this.syncHud(false)
    }
  }
  private crash(u: GlassUnit): void {
    const rules = this.rules!
    const loss = rules.crash(u.id, this.runReal)
    this.form = Math.max(-1, this.form - 0.4)
    this.breakUnit(u, this.view.camera.position.clone().setZ(u.box.cz), _fwd, true)
    this.audio.play('bump', { gain: 0.9 })
    // the drone stumbles: the course clock drops to a quarter and climbs back to full speed in about half a second
    if (!this.halting) this.halt = Math.min(this.halt, 0.25)
    this.impact(u, loss)
    this.syncHud(true)
  }
  /** the crash feedback: a hard jolt (nose kicked up, a firm shake), the edges flash red, and at the impact point a
   *  burst of red and white shards and the cost in red */
  private impact(u: GlassUnit, loss: number): void {
    this.hud.edgeHit()
    if (!Motion.reduced) { this.kick = KICK; this.jolt = JOLT }
    // where the drone met the pane, pulled a little toward the pane's middle, kept well inside the screen
    const cam = this.view.camera.position
    _v.set(cam.x + (u.box.cx - cam.x) * 0.35, cam.y + (u.box.cy - cam.y) * 0.35, cam.z - 1.5)
    const p = this.view.project(_v), W = this.view.width, H = this.view.height
    const x = Math.max(W * 0.22, Math.min(W * 0.78, p.front ? p.x : W / 2))
    const y = Math.max(H * 0.28, Math.min(H * 0.62, p.front ? p.y : H * 0.45))
    this.hud.impact(loss, x, y, '#' + (u.material.uniforms.uTint.value as THREE.Color).getHexString(), true)
  }

  private syncHud(animate: boolean): void {
    const r = this.rules ? this.rules.snapshot() : this.reserve
    const volley = this.rules ? this.rules.volleySize() : Math.min(ECON.maxVolley, 1 + Math.floor(r.streak / ECON.comboStep))
    this.hud.setBalls(r.balls, volley, animate)
    this.hud.setBoost(r.bank, r.active, r.remaining, ECON.boostDurationSec, this.phase === 'run' && !r.active && r.balls > 0)
  }

  // ======================================================================== hums and rail ticks (sound per run)
  private startHums(k: number): void {
    this.stopHums()
    for (const o of this.runs[k].obstacles) if (o.kind === 'shutter' && k !== 3) this.hums.push({ o, h: this.music.hum() })
  }
  private stopHums(): void { for (const h of this.hums) h.h?.stop(); this.hums = [] }

  // ======================================================================== motion helpers
  private wait(s: number): Promise<void> { return this.waits.wait(s) }
  private until(f: () => boolean): Promise<void> { return this.waits.until(f) }
  private glide(s0: number, s1: number, vMax: number, accel: number, brake: number, toGate: boolean): Promise<void> {
    return new Promise(res => { this.move = { kind: 'glide', g: new Glide(s0, s1, vMax, accel, brake), t: 0, res, toGate } })
  }

  // ======================================================================== pause
  togglePause(): void { if (this.paused) this.resume(); else this.pause(false) }
  pause(hidden: boolean): void {
    if (this.paused || this.phase === 'title' || this.phase === 'boot') return
    this.paused = true
    this.audio.suspend()
    this.voice.pause()
    gsap.globalTimeline.pause() // every UI animation freezes with the world
    if (hidden) this.screens.resumeTap.hidden = false
    else { this.screens.setPauseLabel(this.store.prefs.sound); this.screens.openNow(this.screens.pausePanel) }
  }
  resume(): void {
    if (!this.paused) return
    this.paused = false
    this.acc = 0 // no burst of steps for the time spent paused
    this.screens.resumeTap.hidden = true
    gsap.globalTimeline.resume()
    this.screens.close(this.screens.pausePanel)
    this.screens.closeNow(this.screens.confirmPanel)
    this.audio.resume()
    this.voice.resume()
  }

  // ======================================================================== the loop
  frame(dtReal: number): void {
    this.view.adapt(dtReal)
    this.music.update()
    if (!this.paused) {
      const dt = Math.min(dtReal, 0.1) * this.warp
      this.acc += dt
      let n = 0
      while (this.acc >= STEP && n < 48) { this.fixed(STEP); this.acc -= STEP; n++ }
      if (n >= 48) this.acc = 0
      this.alpha = Math.min(1, this.acc / STEP)
      this.present()
      this.update(dt)
    }
    this.overlay.etchFrame()
    this.view.render()
  }

  private fixed(h: number): void {
    this.glowT += h
    this.mats.shared.uTime.value = this.glowT
    this.tunnel.update(this.glowT, Motion.reduced)
    this.breach.update(h)
    this.traceBolts.update(h)
    this.zap.update(h)
    this.sparks.update(h, this.view.camera)
    // a shot gate's ball that never reached the wall frees the next throw
    if (this.gateBall && (this.phase !== 'gate' || this.waits.t - this.gateBall.t > 1.2)) this.gateBall = null
    this.stepNo++
    this.runTPrev = this.runT
    this.waits.update(h)
    const R = this.route
    // ---- a bonus: the drone levels and the course straightens behind the panel, and comes back after
    const lt = this.bonus ? 1 : 0
    if (this.level !== lt) this.level = lt > this.level ? Math.min(1, this.level + h / this.levelSec) : Math.max(0, this.level - h / this.levelSec)
    // ---- camera travel
    const m = this.move
    if (m.kind === 'flight') {
      // the flight holds short of the entrance until it has opened (it always has: this is a guard)
      const ent = this.entrance
      const next = Math.min(this.flight.duration, this.flightT + h)
      this.flight.at(next, _p, _l)
      if (ent.isOpen || -_p.z < R.entranceS - 2.5 || _p.y > ROOF_Y + 1) this.flightT = next
      this.cueFlight()
      if (this.flightT >= this.flight.duration) { this.move = { kind: 'hold' }; this.camS = -_p.z; m.res() }
    } else if (m.kind === 'glide') {
      m.t += h
      const st = m.g.at(m.t)
      this.camS = st.s
      if (m.toGate) this.view.gateBlend = smooth((m.t - (m.g.duration - 0.8)) / 0.8)
      else if (this.view.gateBlend > 0) this.view.gateBlend = 1 - smooth(m.t / 0.8)
      if (m.t >= m.g.duration) { this.move = { kind: 'hold' }; m.res() }
    } else if (m.kind === 'run' && (this.phase === 'run' || this.phase === 'fail')) {
      const k = this.runIdx, run = R.runs[k]
      if (this.halting) this.halt = Math.max(0, this.halt - h / 0.35)
      else if (this.halt < 1) this.halt = Math.min(1, this.halt + h / 0.6) // back from a bonus: up to speed in 0.6 s
      const snap = this.rules?.snapshot()
      const focus = this.runT >= 0 && snap?.active === 'focus' ? 0.55 : 1
      const stop = run.gateS - GATE_STOP
      const at = (t: number) => (t < 0 ? stop + launchDistance(t + this.passDur, run.v) : run.gateS + runDistance(t, run.v, run.T))
      // the pace follows the player's form, gently (about 2 s to settle), and only once the run has begun
      const want = this.runT < 0 ? 1 : 1 + 0.18 * Math.max(0, this.form) - 0.08 * Math.max(0, -this.form)
      this.pace += (want - this.pace) * Math.min(1, h * 0.5)
      // through the breached wall the drone glides (threadRate): the course's clock slows with it, like Focus
      const thr = this.gates[k]?.hole ? threadRate(this.camS - run.gateS, run.v) : 1
      const nextT = Math.min(run.T, this.runT + h * focus * this.halt * this.pace * thr)
      // easing to rest after a fail: never into intact glass (the course's clock stops, so moving glass stops too)
      if (this.halting && nextT > this.runT && this.glassAt(k, at(nextT))) this.halt = 0
      else this.runT = nextT
      this.runReal += h
      this.camS = at(this.runT)
      this.view.gateBlend = Math.max(smooth(this.level), this.runT < 0 ? 1 - smooth((this.runT + this.passDur) / 0.8) : smooth((this.runT - (run.T - 0.8)) / 0.8))
    } else if (m.kind === 'run' && this.phase === 'bonus') {
      this.view.gateBlend = smooth(this.level)
    } else if (m.kind === 'finale') {
      // through the threshold (the route's own pass), then the way out of the tunnel to rest over the city; a tap on
      // the way hurries it (the same path, faster)
      const thr = this.gates[7]?.hole ? threadRate(this.camS - R.gateS[7], R.finalV) : 1
      this.finaleT += h * thr * (this.finaleRush && this.finaleT < this.ending.tRest ? FINALE_RUSH : 1)
      const t = this.finaleT
      if (t < 0) { this.camS = R.gateS[7] - GATE_STOP + launchDistance(t + this.passDur, R.finalV); this.exitPose.lift = this.exitPose.pitch = this.exitPose.roll = 0 }
      else this.camS = this.ending.pose(t, this.exitPose).s
      this.view.gateBlend = t < 0 ? 1 - smooth((t + this.passDur) / 0.8) : 0
    }
    // the drone's speed (a jump of the camera, a skip or a retry, is not flight)
    const vNow = (this.camS - this.droneLastS) / h
    this.droneLastS = this.camS
    if (Math.abs(vNow) < 40) { this.droneVf += (vNow - this.droneVf) * Math.min(1, h * 8); this.droneVs += (vNow - this.droneVs) * Math.min(1, h * 1.5) }
    if (this.phase !== 'title' && this.phase !== 'intro') this.farthest = Math.max(this.farthest, this.camS)
    if (this.kick > 0) this.kick = Math.max(0, this.kick - h)
    if (this.jolt > 0) this.jolt = Math.max(0, this.jolt - h)
    // the course's curve comes in once the drone is inside (over 1.5 s)
    if (this.phase !== 'title' && this.phase !== 'intro') this.bendAmt = Math.min(1, this.bendAmt + h / 1.5)
    if (this.phase === 'title' || (this.phase === 'intro' && this.flightT < this.flight.duration)) this.placeFlight(this.flightT, h)
    else this.placeCamera()
    // ---- the walls on the game clock; the wall being read lights up
    this.entrance.update(h)
    this.demoGate.update(h)
    for (const g of this.gates) if (Math.abs(g.s - this.camS) < 160) g.update(h)
    if (this.lit) {
      const w = this.lit.wall, u = w.faceMat.uniforms
      w.light += (this.lit.light - w.light) * Math.min(1, h * 3.5)
      u.uDone.value += (this.lit.done - u.uDone.value) * Math.min(1, h * 3)
    }
    // ---- hazards: the current run on its clock; the next ones frozen at their pass start
    for (let k = 0; k < this.runs.length; k++) {
      const run = R.runs[k]
      const t = k === this.runIdx && (this.phase === 'run' || this.phase === 'fail') ? this.runT : k > this.runIdx ? -passSeconds(run.v) : null
      if (t === null) continue
      const rw = this.runs[k]
      if (rw.from > this.camS + 220) continue
      for (const o of rw.obstacles) o.update(t)
      // every intact jewel breathes a little light, each on its own beat, so the course looks alive
      if (k === this.runIdx || k === this.runIdx + 1) rw.units.forEach((u, i) => { if (u.intact) u.material.uniforms.uGlow.value = Motion.reduced ? 0.2 : 0.2 + 0.16 * Math.sin(this.glowT * 2.6 + i * 1.7) })
    }
    // the practice pane and the warm-up targets breathe the same way
    if (this.phase === 'practice' || this.phase === 'warmup' || this.phase === 'demo') {
      ;[this.practice, ...this.warm].forEach((t, i) => { if (t.unit.intact) t.unit.material.uniforms.uGlow.value = Motion.reduced ? 0.2 : 0.2 + 0.16 * Math.sin(this.glowT * 2.6 + i * 1.7) })
    }
    // ---- projectiles against the live window
    const k = this.runIdx
    const active = this.phase === 'run' || this.phase === 'fail' ? k : -1
    const near = [active, active + 1].filter(i => i >= 0 && i < this.runs.length).map(i => this.runs[i])
    this.sim.units = near.flatMap(r => r.units)
    if (this.phase === 'warmup') for (const o of this.warm) if (o.unit.intact) this.sim.units.push(o.unit)
    this.sim.crystals = active >= 0 ? this.runs[active].crystals : []
    this.sim.rings = near.flatMap(r => (r.ring ? [r.ring] : []))
    this.sim.solids = near.flatMap(r => r.obstacles.flatMap(o => o.solids))
    for (const g of this.gates) if (!g.isOpen && Math.abs(g.s - this.camS) < 120) this.sim.solids.push(...g.solids)
    if (!this.demoGate.isOpen) this.sim.solids.push(...this.demoGate.solids)
    if (this.phase === 'warmup' || this.phase === 'practice') for (const o of [this.practice, ...this.warm]) this.sim.solids.push(...o.solids)
    this.syncGravity()
    this.chamberCues()
    this.sim.step(h)
    if (this.phase === 'warmup') {
      // a warm-up target the camera reaches still standing breaks against it: a bump, no balls lost
      const cp = this.view.camera.position
      for (const o of this.warm) {
        const u = o.unit
        if (!u.intact || !sphereBox(cp.x, cp.y, cp.z, PLAYER_R, u.body) || !this.inShape(u, cp)) continue
        this.breakUnit(u, cp.clone().setZ(u.box.cz), _fwd, true)
        this.audio.play('bump', { gain: 0.7 })
        this.impact(u, 0)
      }
    }
    if (this.phase !== 'run' || !this.rules) return
    const rules = this.rules
    const rw = this.runs[k], run = R.runs[k]
    // ---- the player's travel volume against intact glass (its real outline)
    const cp = this.view.camera.position
    _c.set(cp.x, EYE, cp.z)
    if (this.protect > 0) this.protect = Math.max(0, this.protect - h)
    for (const u of rw.units) {
      if (!u.intact || !sphereBox(_c.x, _c.y, _c.z, PLAYER_R, u.body) || !this.inShape(u, _c)) continue
      // just back from a bonus: the glass gives way with no cost and no points
      if (this.protect > 0) { this.breakUnit(u, cp.clone().setZ(u.box.cz), _fwd, true); continue }
      this.crash(u)
    }
    // ---- crystals passed uncollected break the chain
    for (const c of rw.crystals) if (c.alive && !c.settled && this.camS > c.s + 0.6) { c.settled = true; rules.crystal({ id: c.id, kind: c.kind }, false); this.syncHud(false) }
    if (this.runT >= 0 && !this.halting) {
      const before = rules.snapshot()
      if (before.active) {
        rules.tick(h)
        const after = rules.snapshot()
        if (before.active === 'flow' && !after.active && this.input.held) this.flowFresh = true
        if (!after.active) { this.syncHud(false); for (const r of this.runs) if (r.ring?.alive) r.ring.setEnabled(after.bank === null) }
      }
    }
    // ---- Flow: hold to throw free volleys every 160 ms
    const snap = rules.snapshot()
    if (snap.active === 'flow' && this.input.held && !this.flowFresh) this.fireAt(this.input.x, this.input.y)
    if (snap.active !== this.prevActive) { this.prevActive = snap.active; this.syncHud(false) }
    // ---- out of balls (after every in-flight rescue)
    if (rules.exhausted(this.sim.inFlight())) { this.fail(); return }
    // ---- the end of the run: stopped before the next gate
    if (this.runT >= run.T) {
      if (snap.balls === 0) return // a ball still in flight or Flow may rescue it
      this.endRun()
    }
  }

  /** the flight's cues on its own clock: the monoliths ring as the drone passes them */
  private cueFlight(): void {
    if (Motion.reduced) return
    for (const [t, pan] of RESONANCE) {
      const key = 'r' + t
      if (this.flightT >= t && !this.flightCues.has(key)) { this.flightCues.add(key); this.music.resonance(pan) }
    }
  }

  /** the title frame and the opening flight: the shot's own pose and lens; the course is straight from out here */
  private placeFlight(t: number, h: number): void {
    const cam = this.view.camera
    const fov = this.flight.pose(t, h, cam, Motion.reduced)
    this.view.flightFov = this.view.flightLens(fov)
    this.bend.update(-cam.position.z, Motion.reduced, 0)
    this.view.updateFov()
    cam.updateMatrixWorld()
    this.recordPose(-cam.position.z, 0)
    // the drone's sound follows its speed
    if (this.drone && h > 0) {
      const sp = cam.position.distanceTo(_lastCam) / h
      _lastCam.copy(cam.position)
      this.drone.set(Math.min(1, sp / 40), 0)
    }
  }

  /** first person: floating on the tunnel's centre line (eye height for what the player meets), facing along the
   *  course; a bank into bends within the run's limit (4-9 degrees) and a pitch of at most 2; in the run's chamber the
   *  authored rise, S and roll (comfort or reduced motion: level, the chamber turns instead). A slow float of a few
   *  centimetres on the way; level and still at every gate */
  private placeCamera(): void {
    const cam = this.view.camera
    let x = 0, y = EYE, pitch = 0, roll = 0
    const full = !Motion.reduced
    if (full && (this.phase === 'run' || this.phase === 'warmup' || this.phase === 'finale' || this.phase === 'demo')) {
      // the nose dips a touch as the drone speeds up and lifts as it brakes (gone at rest)
      const f = 1 - this.view.gateBlend
      pitch += Math.max(-0.012, Math.min(0.012, -(this.droneVf - this.droneVs) * 0.01)) * f
    }
    if (full && this.kick > 0) {
      // a crash: a short, firm shake that dies away in 300 ms (none with reduced motion)
      const k = this.kick / KICK, a = k * k * 0.06, t = this.kick * 80
      x += Math.sin(t * 1.3) * a; y += Math.sin(t * 1.7 + 1) * a * 0.7; roll += Math.sin(t) * a * 0.45
    }
    if (full && this.jolt > 0) {
      // a crash on top of that: the nose snaps up and settles, and a heavier shake dies away over half a second
      const j = this.jolt / JOLT, a = j * j * 0.11, t = this.jolt * 62
      pitch += Math.sin(Math.min(1, (1 - j) * 6) * Math.PI * 0.5) * j * 0.07
      x += Math.sin(t * 1.1 + 0.4) * a; y += Math.sin(t * 1.9) * a * 0.6; roll += Math.sin(t * 0.8 + 1.3) * a * 0.5
    }
    // a breached wall: the drone threads its opening (eased in from the stop before it, back out over 6 m past it)
    const th = this.threadPose()
    x += th.x; y += th.y
    // the run's chamber: the gentle rise, the S, and the roll (comfort: half the rise, no roll)
    const fp = this.flightPose()
    const c = this.comfort ? 0.5 : 1
    x += fp.x * c; y += fp.lift * c
    if (!this.comfort) roll += fp.roll
    // out of the tunnel's mouth: the climb over the city and the nose tipping down to it (a lean on the way out, none
    // in comfort mode)
    let look = 0
    if (this.phase === 'finale') {
      const e = this.exitPose
      y += e.lift; look = e.pitch
      if (!this.comfort) roll += e.roll
    }
    if (full) {
      // floating on the tunnel's centre line: a slow bob and sway of a few centimetres, gone at every gate stop and
      // behind a bonus panel (none with reduced motion)
      const f = (1 - this.view.gateBlend) * (1 - smooth(this.level)), t = this.glowT
      x += Math.sin(t * 0.71) * 0.035 * f; y += Math.sin(t * 1.13 + 0.8) * 0.055 * f; roll += Math.sin(t * 0.53 + 2.1) * 0.006 * f
    }
    cam.position.set(x, y, -this.camS)
    const amt = this.bendAmt * (1 - smooth(this.level))
    this.bend.update(this.camS, Motion.reduced, amt)
    cam.rotation.set(Math.max(-MAX_PITCH, Math.min(MAX_PITCH, this.bend.pitch + pitch)) + look, this.bend.yaw, this.bend.roll + roll)
    if (th.turn) { cam.rotation.x += th.pitch; cam.rotation.y += th.yaw; cam.rotation.z += th.roll }
    this.view.updateFov()
    cam.updateMatrixWorld()
    this.recordPose(this.camS, amt)
  }

  /** the way through a breached wall's opening, by the drone's distance to the wall. Straight ahead (G03-G08): eased
   *  over from the stop, back out over 6 m past it. To one of three drawings (G01-G02) it swoops: it eases across
   *  to line up with the opening's incircle (C2-smooth, done 1 m short of the wall), turning and tipping its nose
   *  toward where it is going and banking into the swoop, crosses the wall square to it, and barrel-rolls once
   *  through the opening; then it eases back to the middle the same way. Reduced motion: the same line, level */
  private threadPose(): ThreadPose {
    const o = _thread
    o.x = o.y = o.pitch = o.yaw = o.roll = 0; o.turn = false
    for (const w of this.gates) {
      const hl = w.hole
      if (!hl) continue
      const dd = this.camS - w.s
      if (dd < -GATE_STOP || dd > 7.2) continue
      if (!hl.swoop) {
        const kk = dd < -0.6 ? smooth((dd + GATE_STOP) / (GATE_STOP - 0.6)) : dd < 0.8 ? 1 : 1 - smooth((dd - 0.8) / 6.2)
        o.x += hl.x * kk; o.y += (hl.y - EYE) * kk
        continue
      }
      const [e, de] = threadEase(dd)
      o.x += hl.x * e; o.y += (hl.y - EYE) * e
      if (Motion.reduced) continue
      const sx = hl.x * de, sy = (hl.y - EYE) * de
      o.turn = true
      o.yaw -= Math.atan(sx) * THREAD.look
      o.pitch += Math.atan(sy) * THREAD.look
      o.roll += Math.max(-THREAD.bank, Math.min(THREAD.bank, -sx * 0.35)) + hl.spin * 2 * Math.PI * smoother((dd - THREAD.rollIn) / (THREAD.rollOut - THREAD.rollIn))
    }
    return o
  }

  /** the drone's authored pose in the live run's chamber (level everywhere else) */
  private flightPose(): FlightPose {
    const k = this.runIdx
    const live = (this.phase === 'run' || this.phase === 'fail' || this.phase === 'bonus') && k >= 0 && k < this.route.runs.length
    const ch = live ? this.route.runs[k].chamber : null
    const p = poseAt(ch ? ch.m : NO_MANEUVER, ch ? this.runT - ch.t0 : -1)
    if (this.level > 0) {
      // levelled behind the bonus panel: the shortest way round to upright, and back
      const f = 1 - smooth(this.level)
      p.roll = wrapAngle(p.roll) * f; p.grav = wrapAngle(p.grav) * f; p.lift *= f; p.x *= f
    }
    return p
  }
  /** gravity for this step: turned with the drone in a gravity chamber (in either camera mode), always 9.8 long */
  private syncGravity(): void {
    const a = this.flightPose().grav
    gravityDir(a, _gd)
    this.sim.gravity.set(_gd.x, _gd.y, _gd.z).multiplyScalar(GRAVITY)
    this.shatter.gravity.copy(this.sim.gravity)
  }
  /** a chamber's sounds start with its motion (once per run pass) */
  private chamberCues(): void {
    const k = this.runIdx
    if (this.phase !== 'run' || k < 0 || k >= this.route.runs.length) return
    const ch = this.route.runs[k].chamber
    if (!ch || this.cuedChamber === k) return
    const w = this.runT - ch.t0 - ch.m.pad
    if (w < 0 || w > 0.5) return
    this.cuedChamber = k
    const m = ch.m, dur = m.tin + m.hold + m.tout
    if (m.gravity) this.music.gravityCharge(dur, 0.6 + 0.2 * (m.angle / Math.PI))
    else if (m.kind === 'roll' || m.kind === 'rings') this.music.rollWind(dur, m.kind === 'roll' ? 1 : 0.6)
  }

  /** the camera as the simulation just placed it: the newest of the two poses frames are drawn between. A second
   *  placement in the same step replaces it; a jump (a skip, a retry, a cut) is never drawn as motion */
  private recordPose(s: number, amt: number): void {
    const cam = this.view.camera, A = this.poseA, B = this.poseB
    if (B.step !== this.stepNo) { A.p.copy(B.p); A.q.copy(B.q); A.s = B.s; A.amt = B.amt; B.step = this.stepNo }
    B.p.copy(cam.position); B.q.copy(cam.quaternion); B.s = s; B.amt = amt
    if (!this.poseReady || A.p.distanceToSquared(B.p) > 1 || Math.abs(A.s - B.s) > 1.5 || A.q.angleTo(B.q) > 0.25) {
      A.p.copy(B.p); A.q.copy(B.q); A.s = B.s; A.amt = B.amt
      this.runTPrev = this.runT
      this.poseReady = true
    }
  }

  /** draw this frame between the last two steps: the camera and the course's curve, and the run's moving hazards
   *  (their colliders are put back exactly as the step left them) */
  private present(): void {
    if (!this.poseReady) return
    const a = this.alpha, A = this.poseA, B = this.poseB, cam = this.view.camera
    cam.position.lerpVectors(A.p, B.p, a)
    cam.quaternion.slerpQuaternions(A.q, B.q, a)
    this.bend.update(A.s + (B.s - A.s) * a, Motion.reduced, A.amt + (B.amt - A.amt) * a)
    cam.updateMatrixWorld()
    const k = this.runIdx
    if ((this.phase !== 'run' && this.phase !== 'fail') || k < 0 || k >= this.runs.length || a >= 1) return
    const t = this.runTPrev + (this.runT - this.runTPrev) * a
    const rw = this.runs[k]
    if (rw.from > this.camS + 220) return
    let n = 0
    const keep = (b: Box) => { const d = this.saved[n] ?? (this.saved[n] = {} as Box); copyBox(d, b); n++ }
    const back = (b: Box) => { copyBox(b, this.saved[n]); n++ }
    for (const o of rw.obstacles) {
      n = 0
      for (const u of o.units) { keep(u.box); keep(u.prev); keep(u.body) }
      for (const b of o.solids) keep(b)
      o.update(t)
      n = 0
      for (const u of o.units) { back(u.box); back(u.prev); back(u.body) }
      for (const b of o.solids) back(b)
    }
  }

  private update(dt: number): void {
    const time = this.waits.t
    const cam = this.view.camera
    this.input.update(dt)
    this.voice.update(dt)
    this.hud.update(dt)
    // the air and light: the hall while the drone is outside, then each zone's light blended across its gate
    const hall = Math.max(smooth((cam.position.y - 4) / 30), smooth((cam.position.z - 6) / 40))
    this.env.setHall(this.phase === 'title' || this.phase === 'intro' ? hall : 0)
    const z = zoneAt(this.route, this.camS)
    this.env.setZone(z.a, z.b, z.k)
    // the facility is drawn only while the drone is outside; the tunnel only as far as the fog reaches (from the hall,
    // only the stretch its first straight wraps)
    const p = cam.position
    const inTunnel = p.z < -3 && Math.abs(p.x) < TUNNEL_HALF_W + 1 && p.y < ROOF_Y + 0.5
    const outside = (this.phase === 'title' || this.phase === 'intro') && !inTunnel
    this.facility.group.visible = outside
    if (outside) this.facility.update(dt, Motion.reduced)
    const aerial = (this.phase === 'title' || this.phase === 'intro') && this.env.hall > 0.3
    const s = Math.max(0, -cam.position.z)
    this.tunnel.limit(aerial ? 56 : s + DRAW_AHEAD + 30)
    // culling: only what is near the camera is drawn; nothing of the course during the aerial shots
    const ahead = s + DRAW_AHEAD
    for (const rw of this.runs) {
      rw.group.visible = !aerial && rw.to > s - 6 && rw.from < ahead
      if (rw.group.visible) for (const c of rw.cull) c.node.visible = c.s > s - 6 && c.s < ahead
    }
    for (const g of this.gates) g.group.visible = !aerial && g.s > s - 8 && g.s < ahead
    this.demoGate.group.visible = !aerial && this.route.demoGateS > s - 8
    this.entrance.group.visible = s < this.entrance.s + 3
    this.practice.group.visible = !aerial && this.practice.unit.visual.visible && this.route.practicePaneS > s - 8
    for (const o of this.warm) o.group.visible = !aerial && o.unit.visual.visible && o.s > s - 8
    this.reward.group.visible = this.reward.group.visible && !aerial
    // the way out: once Gate 8 is solved the tunnel's mouth is open to the sky and the crystal city outside is drawn
    // (the world lent by the facility); the air opens over 1.2 s (behind the closed wall), the sky's light pours in
    // over the last stretch, and the light floods in at the mouth like an eye adjusting
    const mouth = this.phase === 'finale' || (this.phase === 'gate' && this.curGate === 7 && (this.solved & 128) !== 0)
    if (mouth !== this.exitCity.isOpen) {
      if (mouth) { this.exitCity.open(this.facility.world); this.tunnel.openExit(true) } else this.closeExit()
    }
    // out over the city the tunnel lies behind the drone: it is not drawn (its whole length is instanced, uncullable)
    this.tunnel.group.visible = !(this.phase === 'finale' && this.camS > this.ending.mouthS + 3)
    if (mouth) {
      this.airT += dt
      const air = smooth(this.airT / 1.2)
      this.exitCity.aim(this.view.camera.aspect)
      this.exitCity.update(dt, Motion.reduced, this.camS, air)
      this.env.setOpen(air, this.ending.open(this.camS))
      const fl = this.phase === 'finale' && this.finaleT > 0 ? this.ending.flood(this.finaleT) : 0
      this.view.renderer.toneMappingExposure = 1 + fl * (Motion.reduced ? FLOOD.reduced : FLOOD.peak)
    }
    // the warm-up's first target: if nobody has thrown yet as it comes near, the hand taps it once
    if (this.phase === 'warmup' && !this.warmTapped && !this.hand.busy) {
      const u = this.warm[0]?.unit
      if (u?.intact && -u.box.cz - this.camS < 11 && -u.box.cz - this.camS > 6) {
        this.warmTapped = true
        const sp = this.view.project(_v.set(u.box.cx, u.box.cy, u.box.cz))
        if (sp.front) void this.hand.tap(sp.x, sp.y, 1)
      }
    }
    for (const rw of this.runs) {
      if (!rw.group.visible) continue
      for (const c of rw.crystals) c.update(dt, time)
      rw.ring?.update(dt, time)
    }
    this.updateRunSounds()
    // the practice pane's idle hint: one light sweep every few seconds of waiting, and once, the hand taps it
    if (this.practiceWaiting) {
      this.practiceIdle += dt
      const u = this.practice.unit.material.uniforms.uSweep
      if (this.practiceIdle >= 3 && u.value < -50) u.value = -3.5
      if (u.value > -50) { u.value += dt * 6.5; if (u.value > 4) { u.value = -99; this.practiceIdle = 0 } }
      if (!this.handUsed && !this.hand.busy && this.practiceIdle > 2.4) {
        this.handUsed = true
        const b = this.practice.unit.box
        const sp = this.view.project(_v.set(b.cx, b.cy - 0.1, b.cz))
        if (sp.front) void this.hand.tap(sp.x, sp.y, 1)
      }
    }
    this.shatter.update(dt, cam.position.z, this.view.height * this.view.dpr / (2 * Math.tan((cam.fov * Math.PI) / 360)))
    this.reward.update(dt, Motion.reduced)
    {
      const k = this.phase === 'run' || this.phase === 'fail' ? this.runIdx : -1
      this.chambers.update(k, this.runTPrev + (this.runT - this.runTPrev) * this.alpha, this.waits.t, this.comfort)
    }
    this.ballView.begin()
    for (const b of this.sim.balls) this.ballView.add(b, this.alpha)
    this.ballView.end(dt, cam.position.z)
    this.ballView.electric(cam, this.glowT, Motion.reduced)
    this.updateOffer(dt)
    if (this.rules && this.phase === 'run') {
      const run = this.route.runs[this.runIdx]
      this.hud.runBar(true, Math.max(0, this.runT) / run.T)
      const sn = this.rules.snapshot()
      this.hud.setBoost(sn.bank, sn.active, sn.remaining, ECON.boostDurationSec, !sn.active && sn.balls > 0)
    }
  }

  /** shutter hums, Run 04's two rail ticks, Run 06's nearest-target contrast, Run 07's pedal */
  private updateRunSounds(): void {
    if (this.phase !== 'run' || this.runIdx < 0) return
    const k = this.runIdx, rw = this.runs[k]
    for (const h of this.hums) {
      const near = Math.max(0, 1 - Math.abs(h.o.s - this.camS) / 26) * (h.o.units[0].intact ? 1 : 0)
      h.h?.set(h.o.x(), near)
    }
    if (k === 3) {
      // each shutter ticks as its carriage turns at the end of its rail: the two rails have their own pitch
      rw.obstacles.forEach((o, i) => {
        if (o.kind !== 'shutter') return
        const x = o.x(), sgn = Math.sign(x - this.railX[i]), prev = this.railSign[i]
        this.railX[i] = x
        if (sgn !== 0 && prev !== 0 && sgn !== prev && o.units[0].intact && this.runT > -0.5 && Math.abs(o.s - this.camS) < 40) this.music.railNote(this.railK++, Math.max(-1, Math.min(1, x / 3)))
        if (sgn !== 0) this.railSign[i] = sgn
      })
    }
    if (k === 5) {
      // the benchmark: only the nearest target ahead is at full contrast
      let nearest: Obstacle | null = null
      for (const o of rw.obstacles) if (o.s > this.camS - 0.5 && o.units.some(u => u.intact) && (!nearest || o.s < nearest.s)) nearest = o
      for (const o of rw.obstacles) for (const u of o.units) {
        const f = u.material.uniforms.uFocus
        f.value += ((o === nearest ? 1 : 0.5) - f.value) * 0.08
      }
    }
    if (k === 6) {
      const last = rw.obstacles[rw.obstacles.length - 1]
      if (last && (last.units.every(u => !u.intact) || this.camS > last.s + 1)) this.music.pedal(false)
    }
  }

  relayout(): void {
    // the title frame: the whole facility is centred between the wordmark and Play, and the prism hangs in the
    // middle of the screen in front of it. The flight eases from this fitted frame into its own path by 4.5 s
    const asp = this.view.width / Math.max(1, this.view.height), wide = asp >= 1.25
    const fov = this.view.flightLens(FLIGHT[0].fov)
    const p0 = new THREE.Vector3(...FLIGHT[0].p), l0 = new THREE.Vector3(...FLIGHT[0].l)
    const fit = fitShot(this.aerialPts, p0, l0, asp, fov, wide ? [0.06, 0.24, 0.94, 0.9] : [0.05, 0.3, 0.95, 0.78])
    this.aerialShift.p.copy(fit.p).sub(p0); this.aerialShift.l.copy(fit.l).sub(l0)
    // the prism hangs 44 m down the fitted frame's line of sight, at the centre of the screen, sized to stay clear of
    // the wordmark and Play
    const basis = new THREE.Matrix4().lookAt(fit.p, fit.l, new THREE.Vector3(0, 1, 0))
    const dir = fit.l.clone().sub(fit.p).normalize()
    const up = new THREE.Vector3().setFromMatrixColumn(basis, 1)
    const hh = 44 * Math.tan((fov * Math.PI) / 360), hw = hh * asp
    const size = wide ? Math.min(0.34 * hh, 0.22 * hw) : Math.min(0.22 * hh, 0.5 * hw)
    const prism = this.facility.prism
    if (!gsap.isTweening(prism.scale)) prism.scale.setScalar(this.phase === 'title' ? size / 7.5 : 0)
    prism.position.copy(fit.p).addScaledVector(dir, 44).addScaledVector(up, 0.02 * hh)
    prism.up.copy(up)
    prism.lookAt(fit.p)
    this.prismSize = size / 7.5
    if (!this.overlay.mounted) return
    if (this.phase === 'bonus') { this.overlay.layoutCard(this.bonusCard); return }
    const w = this.curGate >= 0 ? this.gates[this.curGate] : this.demoGate
    this.placeCamera()
    this.overlay.layout(this.view, w)
  }
  /** for QA (tools/qa): plain state */
  state(): Record<string, unknown> {
    const r = this.rules ? this.rules.snapshot() : this.reserve
    return {
      phase: this.phase, paused: this.paused, camS: +this.camS.toFixed(3), runIdx: this.runIdx, runT: +this.runT.toFixed(3), curGate: this.curGate,
      flightT: +this.flightT.toFixed(3), entrance: this.entrance.phase, gatePhase: this.curGate >= 0 ? this.gates[this.curGate].phase : null,
      gateOpen: this.curGate >= 0 ? this.gates[this.curGate].openAmount() : null,
      solved: this.solved, balls: r.balls, streak: r.streak, bank: r.bank, active: r.active, remaining: r.remaining, wrong: this.wrongCount,
      inFlight: this.sim.inFlight(), overlay: this.overlay.isEnabled, shoot: this.overlay.shoot, zap: this.zap.busy, hole: this.curGate >= 0 ? this.gates[this.curGate].hole : null, farthest: Math.floor(this.farthest), finaleT: this.finaleT,
      exitOpen: this.exitCity.isOpen, exposure: +this.view.renderer.toneMappingExposure.toFixed(3),
      fps: Math.round(this.view.fps), dpr: this.view.dpr, voice: this.voice.lastSource, shards: this.shatter.activeCount(),
      calls: this.view.renderer.info.render.calls, tris: this.view.renderer.info.render.triangles,
      geometries: this.view.renderer.info.memory.geometries, textures: this.view.renderer.info.memory.textures,
    }
  }
  /** QA: the screen point of a world position */
  screenOf(x: number, y: number, z: number): { x: number; y: number; front: boolean } { const p = this.view.project(new THREE.Vector3(x, y, z)); return { x: p.x, y: p.y, front: p.front } }
}

function glowTexture(): THREE.Texture {
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const g = c.getContext('2d')!
  const grd = g.createRadialGradient(128, 128, 0, 128, 128, 128)
  grd.addColorStop(0, 'rgba(255,255,255,1)')
  grd.addColorStop(0.3, 'rgba(180,240,255,0.5)')
  grd.addColorStop(1, 'rgba(101,232,255,0)')
  g.fillStyle = grd
  g.fillRect(0, 0, 256, 256)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _p = new THREE.Vector3(), _l = new THREE.Vector3(), _lastCam = new THREE.Vector3()
/** the aim's look-ahead box (written by Obstacle.boxAt) */
const _lead = {} as Box
const _gd = { x: 0, y: -1, z: 0 }, _camUp = new THREE.Vector3(), _camRight = new THREE.Vector3()
/** an angle in (-pi, pi] */
const wrapAngle = (a: number): number => a - 2 * Math.PI * Math.round(a / (2 * Math.PI))
/** gates solved: the bits set in the mask */
const popcount = (m: number): number => { let n = 0; while (m) { n += m & 1; m >>>= 1 } return n }
/** a quick, small entrance for a button that appears (transform and opacity only) */
const enterEl = (el: HTMLElement): void => { if (!Motion.reduced) gsap.fromTo(el, { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.22, ease: EASE.OUT, clearProps: 'transform' }) }
/** a chamber that never starts (the pose outside every chamber) */
const NO_MANEUVER = { kind: 'float', at: 0, angle: 0, tin: 1, hold: 0, tout: 0, pad: 0, gravity: false, lift: 0, sway: 0 } as const
/** the swoop through an opening off to one side (metres before (-) and after (+) the wall): lined up by `aligned`
 *  short of it, held to `hold` past it, eased back to the middle over `back`; the nose turns `look` of the way along
 *  its path; a bank of at most `bank` rad; the roll runs from rollIn to rollOut */
const THREAD = { aligned: 1.0, hold: 0.9, back: 6.2, look: 0.75, bank: 0.4, rollIn: -3.8, rollOut: 4.6 }
/** through a breached wall the drone glides at THREAD_V (m/s) so the opening's hologram, and the roll through it, are
 *  seen: the course's whole clock slows with it (as with Focus), so moving glass keeps its timing. Fully slow from
 *  in1 to out0 (m from the wall), eased in and out over the metres either side. The roll's one full turn runs over
 *  THREAD.rollIn..rollOut inside it: about 4 s, never faster than about 180 degrees a second */
const THREAD_V = 2.2, THREAD_SLOW = { in0: -4.6, in1: -3.6, out0: 4.4, out1: 6.8 }
function threadRate(dd: number, v: number): number {
  const S = THREAD_SLOW
  if (dd <= S.in0 || dd >= S.out1) return 1
  const k = dd < S.in1 ? smooth((dd - S.in0) / (S.in1 - S.in0)) : dd <= S.out0 ? 1 : 1 - smooth((dd - S.out0) / (S.out1 - S.out0))
  return 1 - (1 - Math.min(1, THREAD_V / v)) * k
}
interface ThreadPose { x: number; y: number; pitch: number; yaw: number; roll: number; turn: boolean }
const _thread: ThreadPose = { x: 0, y: 0, pitch: 0, yaw: 0, roll: 0, turn: false }
/** C2-smooth 0..1 (zero speed and acceleration at both ends), and its slope */
const smoother = (u: number): number => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * u * (u * (u * 6 - 15) + 10))
const smootherD = (u: number): number => (u <= 0 || u >= 1 ? 0 : 30 * u * u * (u - 1) * (u - 1))
/** how far over to an opening the drone is (0..1) at distance dd to the wall, and how fast that changes per metre */
function threadEase(dd: number): [number, number] {
  const L = GATE_STOP - THREAD.aligned
  if (dd <= -GATE_STOP || dd >= THREAD.hold + THREAD.back) return [0, 0]
  if (dd < -THREAD.aligned) { const u = (dd + GATE_STOP) / L; return [smoother(u), smootherD(u) / L] }
  if (dd <= THREAD.hold) return [1, 0]
  const u = (dd - THREAD.hold) / THREAD.back
  return [1 - smoother(u), -smootherD(u) / THREAD.back]
}
/** how long a crash shake lasts, in seconds */
const KICK = 0.3
/** a crash's jolt, seconds */
const JOLT = 0.5
/** how much faster the way out runs once the player taps (the same path, hurried) */
const FINALE_RUSH = 2.2
const _mintTint = new THREE.Color('#77F5C1'), _amberTint = new THREE.Color('#FFC875'), _white = new THREE.Color('#FFFFFF')
const _back = new THREE.Vector3(0, 0, 1)
const _v = new THREE.Vector3(), _ndc = new THREE.Vector2(), _m = new THREE.Vector3(), _t = new THREE.Vector3(), _fwd = new THREE.Vector3(0, 0, -1)
