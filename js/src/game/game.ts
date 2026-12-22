// The one authoritative game state and the director of all twenty screens:
// boot -> S01 title -> S02 mission -> S03 practice -> S04 demo gate -> gate arrival -> question -> shot -> feedback
// -> opening -> passage -> run -> next arrival ... -> S20 reward. One camera moves along one open course; nothing
// is ever reloaded between gates. Sequences are async functions guarded by a generation token; their waits count
// unpaused game time (a pause or a hidden tab freezes everything together).
import * as THREE from 'three'
import { LEVELS, PRAISE, type GateData } from '../core/data.ts'
import { diagramOutline } from '../ui/diagram.ts'
import { buildRoute, EYE, GATE_STOP, runDistance, launchDistance, passSeconds, Glide, brakeDistance, smooth, PLAYER_R, type RouteLayout, type PlacedObstacle } from '../core/route.ts'
import { Store } from '../core/store.ts'
import { fresh, startRun, type Reserve, type RunRules } from './reserve.mjs'
import { Sim, STEP, LAUNCH_SPEED, GRAVITY, type Ball } from './sim.ts'
import { sphereBox, sweepBox, sweepSphere, boxDistance, boxLocal } from './collide.ts'
import { Input, type InputTarget } from './input.ts'
import type { View } from '../world/view.ts'
import { Materials } from '../world/materials.ts'
import { Sky, PALETTES } from '../world/sky.ts'
import { buildTrack, Scenery } from '../world/course.ts'
import type { Kit } from '../world/assets.ts'
import { PaneObstacle, RotorObstacle, type Obstacle, type GlassUnit } from '../world/obstacles.ts'
import { SweeperObstacle, PendulumObstacle, RollerObstacle } from '../world/hazards.ts'
import { insideShape, shapePts, type ShapeKind } from '../world/shapes.ts'
import { Bend, BENDS, installBend } from '../world/bend.ts'
import { Crystal, BoostRing } from '../world/pickups.ts'
import { GateModel, TRY_AGAIN, RIGHT } from '../world/gate.ts'
import { Realms } from '../world/realms.ts'
import { Entrance } from '../world/entrance.ts'
import { Shatter } from '../world/shatter.ts'
import { BallView } from '../world/balls.ts'
import { Reward } from '../world/reward.ts'
import { Hud } from '../ui/hud.ts'
import { GateOverlay } from '../ui/gateOverlay.ts'
import { Screens } from '../ui/screens.ts'
import { GhostHand } from '../ui/ghostHand.ts'
import { gsap, Motion, d, EASE } from '../ui/motion.ts'
import { confettiBurst, confettiRain, confettiClear } from '../ui/confetti.ts'
import { AudioSys } from '../audio/audio.ts'
import { Music } from '../audio/music.ts'
import { Voice } from '../audio/voice.ts'

type Phase = 'boot' | 'title' | 'intro' | 'practice' | 'demo' | 'warmup' | 'gate' | 'run' | 'fail' | 'finale'
type Move =
  | { kind: 'hold' }
  | { kind: 'glide'; g: Glide; t: number; res: () => void; toGate: boolean }
  | { kind: 'run' }
  | { kind: 'finale' }
const ECON = LEVELS.economy
const FAN = [0, 1.5, -1.5, 3, -3].map(a => (a * Math.PI) / 180)
const MUZZLE = new THREE.Vector3(0.22, -0.24, -0.8)
/** the success moment (the right-answer chime and confetti) plays out before the hold */
const CONFIRM_SEC = 0.73
/** the open-sky barrel roll: one full turn over about this long (s) at cruising speed */
const ROLL_SEC = 7
/** with narration off: how long the solved equation stays before the 500 ms hold */
const SILENT_READ_SEC = 1.8
/** the camera stops this far before a closed entrance until its pairs are clear */
const ENTRANCE_HOLD = 1.2
/** the entrance starts to open when the approaching camera is this close */
const ENTRANCE_TRIGGER = 5.0

/** nothing farther ahead is drawn: Fog(9, 96) has already hidden it (0 changed pixels even at 110 m) */
const DRAW_AHEAD = 130
const _white = new THREE.Color('#FFFFFF')
/** the warm-up: glide speed (m/s, near Run 1's 4.8) and each prism's sideways offset and tint (index into TINTS) */
const WARM_V = 4.6
const WARM_X = [0, -0.6, 0.6, 0]
const WARM_TINT = [2, 4, 1, 3]

interface RunWorld { group: THREE.Group; obstacles: Obstacle[]; extras: Obstacle[]; all: Obstacle[]; units: GlassUnit[]; crystals: Crystal[]; ring: BoostRing | null; from: number; to: number; cull: { node: THREE.Object3D; s: number }[] }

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

const _look = new THREE.Vector3(), _burst = new THREE.Vector3(), _burstPush = new THREE.Vector3()

/** how far (m) beside a rotor blade's outline a ball still breaks it (the blade turns while the ball is in flight) */
const ARM_HIT_MARGIN = 0.55

/** ?dev=1 jump targets */
export type DevTarget = { kind: 'title' } | { kind: 'finale' } | { kind: 'gate' | 'run' | 'fail'; k: number; balls?: number }

export class Game implements InputTarget {
  readonly route: RouteLayout
  readonly mats = new Materials()
  readonly sky: Sky
  readonly bend: Bend
  private scenery: Scenery
  private realms: Realms
  private lastCamS = 0
  /** times this run has been lost in a row: every retry starts with more balls, so no run can block the way */
  private runFails = 0
  private retryFloor(): number { return Math.min(80, (ECON.runStartFloor ?? ECON.checkpointRetryFloor) + 15 * this.runFails) }
  /** the free entrance on the opening approach */
  readonly entrance: Entrance
  /** one id per answer attempt: a stale impact callback never judges */
  private attempt = 0
  private shatter: Shatter
  private ballView: BallView
  readonly sim: Sim<GlassUnit, Crystal, BoostRing>
  readonly gates: GateModel[]
  private demoGate: GateModel
  private practice: PaneObstacle
  /** the warm-up prisms between the demo gate and Gate 1 (free throws; one bumped through costs nothing) */
  private warm: PaneObstacle[] = []
  private warmLast = -9
  /** right answers so far this play: which praise comes next */
  private praiseN = 0
  /** the drone's speed, fast and slow followers (m/s): their gap is its acceleration, which tips its nose */
  private droneVf = 0
  private droneVs = 0
  private droneLastS = 0
  private warmTapped = false
  readonly runs: RunWorld[] = []
  private reward: Reward
  readonly hud = new Hud()
  readonly overlay = new GateOverlay()
  readonly screens = new Screens()
  readonly audio = new AudioSys()
  readonly music: Music
  readonly voice: Voice
  readonly store = new Store()
  readonly input: Input
  private ray = new THREE.Raycaster()

  phase: Phase = 'boot'
  private gen = 0
  private waits = new Waits()
  paused = false
  camS = 0
  private move: Move = { kind: 'hold' }
  private titleT = 0
  // run state
  runIdx = -1
  runT = 0
  private runReal = 0
  private passDur = 1
  rules: RunRules | null = null
  entry: Reserve = fresh(ECON)
  reserve: Reserve = fresh(ECON)
  solved = 0
  private halt = 1
  private halting = false
  /** run failure: the camera lifts out of the player's eyes into a game view, up, back and to one side
   * (0 .. 1 over 1.5 s), then keeps a slow sway while the result shows */
  private thrown = 0
  private throwing = false
  private throwSide = 1
  private orbitT = 0
  /** a glass hit: a short jolt of the camera (s left) */
  private kick = 0
  private flowFresh = false
  private prevActive: string | null = null
  private firstRefill = true
  private firstDouble = true
  private hums: { o: Obstacle; h: ReturnType<Music['hum']> }[] = []
  private railSign: number[] = []
  private railK = 0
  // gate state
  curGate = -1
  wrongCount = 0
  /** gates answered right first time (bit k), and how many in a row */
  private firstTry = 0
  private rightRun = 0
  // practice
  private practiceWaiting = false
  private practiceIdle = 0
  /** the drawn hint hand (S03: taps the practice prism every few seconds of waiting; S04: presses the middle disk) */
  private hand = new GhostHand()
  private handWait = 0
  private practiceDone: (() => void) | null = null
  // finale
  finaleT = 0
  farthest = 0
  private acc = 0
  /** QA: multiply game time */
  warp = 1

  constructor(readonly view: View, readonly kit: Kit) {
    const scene = view.scene
    installBend()
    this.route = buildRoute(LEVELS)
    this.bend = new Bend(this.route)
    BENDS.current = this.bend
    this.sky = new Sky(scene, view.renderer, this.mats)
    const lowDetail = Math.min(window.innerWidth, window.innerHeight) < 500 || (navigator.hardwareConcurrency || 8) <= 4
    this.realms = new Realms(scene, this.route)
    buildTrack(scene, kit.track, this.route, this.mats, this.realms.mat)
    this.scenery = new Scenery(scene, this.route, this.mats, lowDetail)
    if (!lowDetail) view.enableGlow()
    this.entrance = new Entrance(this.mats, this.route.entranceS)
    scene.add(this.entrance.group)
    this.music = new Music(this.audio)
    this.voice = new Voice(this.audio)
    // practice pane, demo gate and the eight real gates
    this.practice = new PaneObstacle({ kind: 'pane', crossingSec: 0, centerXM: 0, id: 'PRACTICE', s: this.route.practicePaneS, run: -1 } as PlacedObstacle, kit.pane, this.mats, true)
    this.practice.setShape('tri')
    scene.add(this.practice.group)
    this.warm = this.route.warmS.map((s, i) => {
      const o = new PaneObstacle({ kind: 'pane', crossingSec: 0, centerXM: WARM_X[i % WARM_X.length], id: 'WARM' + (i + 1), s, run: -1 } as PlacedObstacle, kit.pane, this.mats, true)
      scene.add(o.group)
      return o
    })
    this.demoGate = new GateModel(this.mats, this.route.demoGateS)
    scene.add(this.demoGate.group)
    // each door's pattern is tiled from its own question's triangle (the middle figure where there are three)
    this.gates = this.route.gateS.map((s, i) => {
      const ids = LEVELS.gates[i]?.diagrams ?? []
      const g = new GateModel(this.mats, s, diagramOutline(ids[Math.floor(ids.length / 2)] ?? '') as [number, number][] | null)
      scene.add(g.group)
      return g
    })
    // the seven runs, placed in advance
    for (const r of this.route.runs) {
      const group = new THREE.Group()
      const obstacles: Obstacle[] = r.obstacles.map(o => (o.kind === 'rotor' ? new RotorObstacle(o, kit.arm, this.mats) : new PaneObstacle(o, kit.pane, this.mats, true)))
      const extras: Obstacle[] = r.extras.map(x => (x.kind === 'sweeper' ? new SweeperObstacle(x, this.mats) : x.kind === 'roller' ? new RollerObstacle(x, this.mats) : new PendulumObstacle(x, this.mats)))
      const all = [...obstacles, ...extras]
      for (const o of all) group.add(o.group)
      // culled one by one; crystals and the ring hide themselves when taken, so each sits in its own holder
      const cull: RunWorld['cull'] = all.map(o => ({ node: o.group, s: o.s }))
      const hold = (node: THREE.Object3D, s: number) => { const h = new THREE.Group(); h.add(node); group.add(h); cull.push({ node: h, s }) }
      const crystals = r.crystals.map(c => { const k = new Crystal(c, kit[c.kind], this.mats); hold(k.group, k.s); return k })
      const ring = r.boost ? new BoostRing(r.boost, this.mats) : null
      if (ring) hold(ring.group, ring.s)
      scene.add(group)
      for (const o of obstacles) if (o instanceof RotorObstacle) o.onSwish = k => { if (this.runIdx === r.index && this.phase === 'run') this.music.swish(Math.max(-1, Math.min(1, o.units[k].box.cx / 3))) }
      this.runs.push({ group, obstacles, extras, all, units: all.flatMap(o => o.units), crystals, ring, from: r.gateS - 8, to: r.nextGateS + 6, cull })
    }
    // no two obstacles alike: each breakable obstacle on the course gets its own triangle prism, cut and tint. Standing
    // panes are triangles on a flat base (for their feet) that still cover the player's path; hanging shutters and
    // pendulums hang point-down from a flat top; arms are long triangular blades; bars slant (two triangles).
    // glass a step more saturated than the pale haze behind it, so its edges read against a bright sky, and never in
    // the hue of its run's walls (at least 55 degrees round the colour wheel away), so it never melts into the room
    // icy neon glass, as in a futuristic world: cyan, aqua-mint, lilac, ice blue, pale frost, orchid, sea-green, lime
    const TINTS = ['#7FE9FF', '#8FF5D8', '#B6A6FF', '#86C6FF', '#DDF3FF', '#E9A6FF', '#7FF0D0', '#C6F58A']
    const hsl = { h: 0, s: 0, l: 0 }
    const hue = (c: string) => new THREE.Color(c).getHSL(hsl).h * 360
    const apart = (a: number, b: number) => { const d = Math.abs(a - b) % 360; return Math.min(d, 360 - d) }
    const SHAPES: Record<string, ShapeKind[]> = {
      // every kind of triangle a worksheet names: isosceles, scalene, right-angled and equilateral (marks drawn on each)
      pane: ['tri', 'triR', 'triS', 'triE', 'triSL', 'triRL'], shutter: ['triDown', 'triDownR', 'triDownS', 'triDownSL'],
      rotor: ['wedge'], sweeper: ['para'], pendulum: ['triDown', 'triDownSL', 'triDownR', 'triDownS'],
    }
    const shapeN: Record<string, number> = {}
    let look = 0
    this.runs.forEach((rw, ri) => { const wall = hue(PALETTES[ri].solid); for (const o of [...rw.all].sort((a, b) => a.s - b.s)) {
      const list = SHAPES[o.kind]
      if (list && o.setShape) {
        let n = shapeN[o.kind] ?? 0
        if (o instanceof PaneObstacle && o.kind === 'pane') {
          // the shape must still stand in the player's way
          const cx = (o.data as PlacedObstacle).centerXM ?? 0
          for (let tries = 0; tries < list.length && !insideShape(shapePts(list[n % list.length], 2.11, 1.28), -cx, EYE - 1.41, -0.2); tries++) n++
        }
        o.setShape(list[n % list.length])
        shapeN[o.kind] = n + 1
      }
      let ti = (look * 3) % 8
      for (let tries = 0; tries < 8 && apart(hue(TINTS[ti]), wall) < 55; tries++) ti = (ti + 3) % 8
      for (const m of new Set(o.units.map(u => u.material))) { m.uniforms.uPattern.value = 0; m.uniforms.uTint.value.set(TINTS[ti]).lerp(_white, 0.3); m.uniforms.uRim.value.set('#FFFFFF') }
      look++
    } })
    // the warm-up prisms: a cut each that still covers the eye, tints that read against the pale teal sky
    this.warm.forEach((o, i) => {
      const cx = WARM_X[i % WARM_X.length], list = SHAPES.pane
      let n = i
      for (let tries = 0; tries < list.length && !insideShape(shapePts(list[n % list.length], 2.11, 1.28), -cx, EYE - 1.41, -0.2); tries++) n++
      o.setShape(list[n % list.length])
      o.material.uniforms.uPattern.value = 0
      o.material.uniforms.uTint.value.set(TINTS[WARM_TINT[i % WARM_TINT.length]]).lerp(_white, 0.3)
      o.material.uniforms.uRim.value.set('#FFFFFF')
    })
    // in the open sky there is no deck: whatever stands there (off a door or machine's island) loses its feet and
    // shadows, and its posts reach down into the drop
    const onDeck = (s: number) => this.route.segments.some(([a, b]) => s >= a && s <= b)
    for (const rw of this.runs) for (const o of rw.all) {
      const foot = o.s + (o.kind === 'rotor' ? 0.8 : 0)
      if (this.route.open.some(([a, b]) => o.s > a && o.s < b) && !onDeck(foot)) o.openAir?.()
    }
    this.reward = new Reward(kit.reward, this.mats, this.route.prismS, this.route.prismY, glowTexture())
    this.reward.attach(scene)
    this.shatter = new Shatter(scene, this.mats)
    this.ballView = new BallView(scene, this.mats)
    this.sim = new Sim<GlassUnit, Crystal, BoostRing>({
      glass: (u, at, dir, ball) => this.onGlass(u, at, dir, ball),
      crystal: (c, ball) => this.onCrystal(c, ball),
      ring: r => this.onRing(r),
      bounce: () => undefined,
    })
    this.sim.deck = (_x, z) => { const s = -z; return this.route.segments.some(([a, b]) => s >= a && s <= b) }
    this.shatter.deck = this.sim.deck
    this.ballView.deck = this.sim.deck
    this.sim.onExpire = (p, v) => this.ballView.settle(p, v)
    scene.add(view.camera)
    this.sky.refreshEnv(true)
    this.shatter.setEnv(this.mats.env)
    // shards kept the first, disposed map; the glossy rooms and sky blocks reflect the realm's sky too
    const glossy = (env: THREE.Texture | null) => { for (const m of [this.realms.mat, this.scenery.blockMat]) { if (!m.envMap !== !env) m.needsUpdate = true; m.envMap = env } }
    glossy(this.mats.env)
    this.sky.onEnv = env => { this.shatter.setEnv(env); glossy(env) }
    this.input = new Input(view.renderer.domElement, this)
    this.applyPrefs()
    view.onResize = () => this.relayout()
    this.wireUi()
    this.resetWorld()
    view.compile() // all the programs now (some used to compile in the intro and practice)
    // the hidden pools (shards, glitter, flashes, balls) upload behind the title, so the first break does not stall
    view.prewarm(view.scene.children.filter(o => !o.visible && !(o instanceof THREE.Group)))
    this.warmRuns(0)
  }

  // ======================================================================== preferences and UI wiring
  private applyPrefs(): void {
    const p = this.store.prefs
    this.audio.setMuted(!p.sound)
    this.voice.enabled = p.voice
    Motion.set(p.reducedMotion)
    this.shatter.reduced = Motion.reduced
    this.screens.setPauseLabels(p.sound, p.voice, Motion.reduced)
  }
  private wireUi(): void {
    const S = this.screens
    const on = (id: string, f: () => void) => document.getElementById(id)!.addEventListener('click', e => { e.preventDefault(); f() })
    // gold sparks fly off the play button as it is pressed (the studio's play burst)
    on('btn-play', () => { const r = S.play.getBoundingClientRect(); confettiBurst(r.left + r.width / 2, r.top + r.height / 2, 16); this.play() })
    on('btn-skip', () => this.skipIntro())
    on('btn-pause', () => this.togglePause())
    on('btn-voice', () => { if (this.voice.last) void this.voice.say(this.voice.last, 0.4, !this.overlay.mounted) })
    on('btn-resume', () => this.resume())
    on('btn-sound', () => { this.store.setPref('sound', !this.store.prefs.sound); this.applyPrefs() })
    on('btn-voice-toggle', () => { this.store.setPref('voice', !this.store.prefs.voice); this.applyPrefs(); if (!this.store.prefs.voice) this.voice.cancel() })
    on('btn-motion', () => { this.store.setPref('reducedMotion', !Motion.reduced); this.applyPrefs() })
    on('btn-replay', () => { this.resume(); if (this.voice.last) void this.voice.say(this.voice.last, 0.4, !this.overlay.mounted) })
    on('btn-startover', () => { S.closeNow(S.pausePanel); S.openNow(S.confirmPanel) })
    on('btn-cancel', () => { S.closeNow(S.confirmPanel); if (this.phase === 'fail' && !this.paused) S.openNow(S.failPanel); else S.openNow(S.pausePanel) })
    on('btn-confirm', () => { S.closeNow(S.confirmPanel); this.paused = false; gsap.globalTimeline.resume(); this.audio.resume(); this.toTitle() })
    on('btn-retry', () => this.retryRun())
    on('btn-again', () => { confettiClear(); this.screens.hideFinal(); this.toTitle() })
    S.resumeTap.addEventListener('click', () => this.resume())
    this.hud.boostBtn.addEventListener('click', e => { e.preventDefault(); this.useBoost() })
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        if (this.phase === 'title' || this.phase === 'boot') { this.audio.suspend(); return }
        if (!this.paused) { this.pause(true) }
      } else if (this.phase === 'title') this.audio.resume()
    })
  }

  // ======================================================================== world reset
  private resetWorld(): void {
    this.sim.clear(); this.ballView.clearRest()
    this.shatter.clear()
    this.stopHums()
    this.practice.reset(); this.practice.group.visible = true
    for (const o of this.warm) { o.reset(); o.group.visible = true }
    this.entrance.setClosed()
    this.demoGate.setClosed(); this.demoGate.showDisks(false); this.demoGate.setMarks(true)
    for (const g of this.gates) { g.setClosed(); g.showDisks(false); g.setMarks(true) }
    for (const r of this.runs) this.resetRun(r)
    this.reward.reset()
    this.sky.glint.visible = false
    this.sky.setScene(0, true)
    this.view.gateBlend = 0
  }
  private resetRun(r: RunWorld, ringEnabled = true): void {
    for (const o of r.all) { o.reset(); o.update(-passSeconds(this.route.runs[this.runs.indexOf(r)]?.v ?? 5)) }
    for (const c of r.crystals) c.reset()
    r.ring?.reset(ringEnabled)
    for (const o of r.obstacles) if (o instanceof PaneObstacle) o.material.uniforms.uFocus.value = 1
  }

  /** stop everything that belongs to the current game (start over, play again) */
  private cancelAll(): void {
    this.gen++
    this.attempt++
    this.waits.clear()
    this.voice.cancel()
    this.voice.clearCaption()
    this.overlay.unmount()
    this.screens.killAll()
    this.hud.clearTransient()
    this.halting = false; this.halt = 1
    this.thrown = 0; this.throwing = false; this.kick = 0; this.orbitT = 0; this.screens.failGlow(false)
    this.audio.stopAll()
    this.music.pedal(false)
    this.rules = null
  }

  // ======================================================================== S01
  enterTitle(): void {
    this.cancelAll()
    this.hand.stop()
    confettiClear()
    this.resetWorld()
    this.phase = 'title'
    this.camS = this.route.titleS
    this.move = { kind: 'hold' }
    this.reserve = fresh(ECON)
    this.entry = fresh(ECON)
    this.solved = 0
    this.praiseN = 0
    this.firstTry = 0; this.rightRun = 0
    this.runIdx = -1
    this.curGate = -1
    this.farthest = 0
    this.firstRefill = true
    this.firstDouble = true
    this.hud.visible(false)
    this.hud.setBoost(null, null, 0, 5, false)
    this.hud.voiceBtn.hidden = true
    this.screens.showSkip(false)
    this.screens.showTitle()
    if (this.audio.ctx) this.music.setMode('title', 1.5)
  }
  private toTitle(): void {
    this.screens.closeNow(this.screens.failPanel)
    this.screens.closeNow(this.screens.pausePanel)
    this.screens.resumeTap.hidden = true
    this.paused = false
    this.enterTitle()
  }

  private startAudio(): void {
    void this.audio.unlock().then(() => this.music.glassNote())
    this.audio.setMuted(!this.store.prefs.sound)
  }

  /** PLAY: a short glass note, then a push forward over 0.55 s straight into the mission and the practice */
  play(): void {
    if (this.phase !== 'title') return
    this.startAudio()
    const g = ++this.gen
    void this.screens.hideTitle()
    this.phase = 'intro'
    this.reserve = fresh(ECON)
    void this.intro(g)
  }

  private async intro(g: number): Promise<void> {
    const R = this.route
    this.screens.showSkip(true)
    const arrive = this.glide(this.camS, R.practiceStopS, 2.2, 0.55, 1.1, false)
    await this.wait(0.55); if (g !== this.gen) return
    // ---- S02 mission
    this.music.setMode('intro', 1.5)
    this.music.missionPulse()
    this.hud.visible(true)
    this.hud.gateMode(false)
    this.hud.ammoMode('off')
    this.hud.setProgress(0)
    this.hud.progressVisible(false)
    this.revealGlint()
    const said = this.voice.say('s02Mission')
    await this.screens.mission(Array.from({ length: 8 }, (_, i) => this.hud.facetPoint(i))); if (g !== this.gen) return
    this.hud.progressVisible(true)
    await said; if (g !== this.gen) return
    // ---- S03 first hit
    this.phase = 'practice'
    this.hud.ammoMode('on')
    this.hud.setBalls(this.reserve.balls, 1, false)
    void this.voice.say('s03Practice')
    await arrive; if (g !== this.gen) return
    this.practiceIdle = 0
    this.handWait = 0.8
    this.practiceWaiting = true
    await new Promise<void>(res => { this.practiceDone = res }); if (g !== this.gen) return
    await this.wait(0.5); if (g !== this.gen) return
    // ---- S04 demo gate
    this.phase = 'demo'
    const demoStop = R.demoGateS - GATE_STOP
    const toDemo = this.glide(this.camS, demoStop, 6, 0.5, 0.8, true)
    const dur = this.move.kind === 'glide' ? this.move.g.duration : 0
    await this.wait(Math.max(0, dur - 1.4)); if (g !== this.gen) return
    const say = this.voice.say('s04Demo', 0.4, false) // the gate's box shows these words: no caption as well
    await toDemo; if (g !== this.gen) return
    const m = this.demoGate
    m.setMarks(false)
    m.layoutDisks(this.view)
    m.showDisks(true)
    this.overlay.mount(null, -1)
    this.overlay.onFigures = o => m.setBlocks(this.view, o)
    this.overlay.layout(this.view, m)
    await this.overlay.introduce(); if (g !== this.gen) return
    await say; if (g !== this.gen) return
    // the hand presses the middle disk, and its press sends a neutral demonstration shot there in 0.3 s
    const at = m.disks[1].group.getWorldPosition(new THREE.Vector3())
    const sp = this.view.project(at)
    await new Promise<void>(res => { void this.hand.tap(sp.x, sp.y, 1, () => this.guidedShot(at, 0.3, () => res())) }); if (g !== this.gen) return
    this.pressDisk(m, 1)
    this.overlay.pressVisual(1)
    await this.wait(0.3); if (g !== this.gen) return
    await this.overlay.retract(m); if (g !== this.gen) return
    this.overlay.unmount()
    m.showDisks(false)
    m.setMarks(true)
    await this.openGate(m); if (g !== this.gen) return
    void this.warmup(g)
  }

  /** the warm-up: on along the open deck at run pace, smashing the prisms on the way, to the first real gate. Skip
   *  intro lands here too: it skips the lessons, never the smashing */
  private async warmup(g: number): Promise<void> {
    this.screens.showSkip(false)
    this.phase = 'warmup'
    this.warmTapped = false
    await this.glide(this.camS, this.route.gateS[0] - GATE_STOP, WARM_V, 0.8, 1.0, true); if (g !== this.gen) return
    void this.gateStage(0, g)
  }

  private revealGlint(): void {
    const sp = this.sky.glint
    sp.visible = true
    const mat = sp.material as THREE.SpriteMaterial
    gsap.fromTo(mat, { opacity: 0 }, { opacity: 1, duration: d(0.8), ease: EASE.OUT })
    gsap.fromTo(sp.scale, { x: 2, y: 2 }, { x: 10, y: 10, duration: d(0.8), ease: EASE.OUT })
  }

  skipIntro(): void {
    if (this.phase !== 'intro' && this.phase !== 'practice' && this.phase !== 'demo') return
    const g = ++this.gen
    this.waits.clear()
    this.voice.cancel()
    this.overlay.unmount()
    this.screens.killAll()
    document.getElementById('mission-facets')!.hidden = true
    this.screens.showSkip(false)
    this.practiceWaiting = false
    this.hand.stop()
    const fade = document.getElementById('fade')!
    gsap.timeline()
      .to(fade, { opacity: 1, duration: d(0.2), ease: EASE.IN })
      .add(() => {
        if (g !== this.gen) return
        this.sim.clear(); this.shatter.clear(); this.ballView.clearRest()
        this.practice.units[0].intact = false
        this.practice.group.visible = false
        for (const o of this.warm) { o.reset(); o.group.visible = true }
        this.entrance.setOpen()
        this.demoGate.showDisks(false); this.demoGate.setMarks(true); this.demoGate.setOpen()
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
        this.sky.glint.visible = true
        ;(this.sky.glint.material as THREE.SpriteMaterial).opacity = 1
        this.sky.glint.scale.setScalar(10)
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
    gsap.globalTimeline.resume()
    this.enterTitle()
    if (to.kind === 'title') return
    this.startAudio()
    const g = ++this.gen
    void this.screens.hideTitle()
    const k = to.kind === 'finale' ? 7 : to.k
    this.sky.glint.visible = true
    ;(this.sky.glint.material as THREE.SpriteMaterial).opacity = 1
    this.sky.glint.scale.setScalar(10)
    this.reserve = { ...fresh(ECON), balls: 'balls' in to && to.balls !== undefined ? to.balls : 60 }
    this.entry = { ...this.reserve }
    this.solved = to.kind === 'gate' ? (1 << k) - 1 : to.kind === 'finale' ? 255 : (1 << (k + 1)) - 1
    this.firstTry = this.solved & 0b01011011 // a mix of gold and helped facets for the finale preview
    this.practice.units[0].intact = false
    this.practice.group.visible = false
    this.clearWarm()
    this.entrance.setOpen()
    this.demoGate.setOpen()
    for (let i = 0; i < (to.kind === 'gate' ? k : k + 1); i++) this.gates[i].setOpen()
    this.camS = this.route.gateS[k] - GATE_STOP
    this.farthest = this.camS
    this.sky.setScene(k, true)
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
    const p = this.view.unprojectToZ(x, y, -this.route.practicePaneS)
    if (!insideShape(this.practice.units[0].shape!, p.x, p.y - 1.41)) return // only the prism accepts the free throw
    this.practiceWaiting = false
    this.hand.stop()
    this.practice.material.uniforms.uSweep.value = -99
    const unit = this.practice.units[0]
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
  private async gateStage(k: number, g: number): Promise<void> {
    const gate = LEVELS.gates[k]
    const model = this.gates[k]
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
    this.hud.gateMode(true)
    this.hud.runBar(false)
    this.view.gateBlend = 1
    this.view.updateFov()
    this.placeCamera()
    model.setMarks(false)
    model.layoutDisks(this.view)
    model.showDisks(true)
    // the answers arrive one by one, 0.24 s apart, each with a rising chime
    model.popDisks(0.55)
    for (let i = 0; i < 3; i++) this.audio.synth('gem', { when: this.audio.now + 0.55 + i * 0.24, k: 1 + i * 2, gain: 0.7 })
    this.overlay.mount(gate, k)
    this.overlay.onFigures = o => model.setBlocks(this.view, o)
    this.overlay.onPick = i => this.pick(i)
    this.overlay.layout(this.view, model)
    this.music.arrive()
    await this.overlay.introduce(); if (g !== this.gen) return
    this.warmRuns(k) // calm: the player reads the question (gate k opens into run k)
    this.voice.preload(gate.hints[0], gate.hints[1], PRAISE[this.praiseN % PRAISE.length])
    this.hud.voiceBtn.hidden = false
    // the switches answer as soon as the panel is up (no dead taps); picking one cuts the narration short
    const asked = this.voice.say(gate.question, 0.4, false, this.overlay.syncQuestion())
    this.overlay.enable(true)
    void asked.then(() => this.nudgeIdle(k, g))
  }

  /** nobody has picked for a while: every answer still open swells together with a soft bloop (5 s after the line,
   *  then every 6 s, three times at most; it never points at the right one and never repeats the voice) */
  private async nudgeIdle(k: number, g: number): Promise<void> {
    const a = this.attempt
    for (let n = 0; n < 3; n++) {
      await this.wait(n ? 6 : 5)
      if (g !== this.gen || this.attempt !== a || this.phase !== 'gate' || this.curGate !== k || !this.overlay.isEnabled) return
      this.gates[k].pulseDisks(this.overlay.ruledOut)
      this.audio.synth('bloop', { gain: 0.6 })
    }
  }

  /** keys 1/2/3 (held-key repeats are dropped by the input layer) */
  answer(i: number): void { if (this.phase === 'gate' && this.overlay.canPick(i) && !this.paused) this.pick(i) }

  /** one answer attempt: lock synchronously, one free guided ball over 300 ms, judged once at impact */
  private pick(i: number): void {
    if (this.phase !== 'gate' || !this.overlay.canPick(i) || this.paused) return
    this.overlay.enable(false) // locked at once: double taps, touch + key together and repeats do nothing
    const attempt = ++this.attempt
    this.voice.cancel()
    const k = this.curGate, model = this.gates[k], g = this.gen
    // the next attempt starts: the old amber mark goes; the hint text stays until it is replaced
    this.overlay.clearWrong()
    model.tintDisks(null)
    for (const j of this.overlay.ruledOut) model.greyDisk(j)
    this.audio.play('throw', { gain: 0.7, pan: 0.25 })
    this.guidedShot(model.disks[i].group.getWorldPosition(new THREE.Vector3()), 0.3, () => {
      if (g === this.gen && attempt === this.attempt && this.phase === 'gate' && this.curGate === k) void this.judge(k, i, g, attempt)
    })
  }

  private async judge(k: number, i: number, g: number, attempt: number): Promise<void> {
    const gate: GateData = LEVELS.gates[k]
    const model = this.gates[k]
    const live = () => g === this.gen && attempt === this.attempt
    this.pressDisk(model, i)
    if (i !== gate.correctIndex) {
      // a mistake: the gate stays shut and the camera stays still; no stock, progress or restart change
      this.wrongCount++
      this.rightRun = 0
      const hk = this.wrongCount === 1 ? gate.hints[0] : gate.hints[1]
      this.overlay.wrong(i)
      model.tintDisks(TRY_AGAIN, i)
      this.audio.synth('wrong')
      model.wobble(i)
      // "Try again." shows at once; the hint's words light up as they are spoken, and the marks start on their words
      const lead = T('tryAgainHint', { hint: '' }).trim().split(/\s+/).filter(Boolean).length
      const light = this.overlay.message(T('tryAgainHint', { hint: T(hk) }), 'hint', lead)
      this.overlay.hintMarks((w, nth) => (this.voice.enabled && !this.audio.muted ? this.voice.timeOf(hk, w, nth) : null))
      const said = this.voice.say(hk, 0.4, false, light) // the words are in the strip: no caption
      await this.wait(0.4); if (!live()) return
      this.overlay.enable(true) // the hint stays visible
      void said.then(() => this.nudgeIdle(k, g))
      return
    }
    // correct: green check in 160 ms, praise in the strip (well done, amazing work, great job in turn), one facet
    this.overlay.right(i)
    model.tintDisks(RIGHT, i)
    for (const j of this.overlay.ruledOut) model.greyDisk(j)
    if (this.wrongCount === 0) { this.firstTry |= 1 << k; this.rightRun++ }
    // the chime climbs with every first-try answer in a row
    this.audio.synth('right', { k: Math.max(0, this.rightRun - 1) })
    this.music.success(k)
    this.overlay.successMarks()
    const praise = PRAISE[this.praiseN++ % PRAISE.length]
    const lightOk = this.overlay.message(T(praise), 'ok', 0)
    this.solved |= 1 << k
    this.hud.lightFacet(k)
    this.hud.setProgress(this.solved)
    const bonus = this.wrongCount === 0 ? 3 : 1
    this.reserve = { ...this.reserve, balls: Math.min(9999, this.reserve.balls + bonus) }
    // the reward rises from the switch that earned it, clear of the diagram
    const sw = this.overlay.switches[i]?.getBoundingClientRect()
    if (sw) confettiBurst(sw.left + sw.width / 2, sw.top + sw.height / 2, this.wrongCount === 0 ? 40 : 22)
    this.hud.plus(bonus, sw ? sw.left + sw.width / 2 : this.view.width / 2, sw ? sw.top - 8 : this.view.height * .8, 'crystal')
    this.audio.synth('badge', { when: this.audio.now + 0.35, gain: 0.8 })
    // finish the success moment and the spoken line (which has its own bounded fallback), then hold 500 ms
    // with narration off or muted there is nothing to finish: a short read of the strip instead of a silent wait
    const said = this.voice.say(praise, 0.2, false, lightOk)
    await (this.voice.enabled && !this.audio.muted ? Promise.all([said, this.wait(CONFIRM_SEC)]) : this.wait(SILENT_READ_SEC)); if (!live()) return
    this.sky.bakeEnv(k) // the next realm's reflections, baked while nothing moves (passInto / finale ease to k)
    await this.wait(0.5); if (!live()) return
    this.hud.voiceBtn.hidden = true
    await this.overlay.retract(model); if (!live()) return
    this.overlay.unmount()
    model.showDisks(false)
    model.setMarks(true)
    if (k === 7) { this.music.setMode('hush', 0.5); await this.wait(0.5); if (!live()) return }
    await this.openGate(model); if (!live()) return
    if (k < 7) void this.passInto(k, g, false)
    else void this.finale(g)
  }

  /** upload runs k and k + 1 (room and machines) ahead of time: a room appears all at once 130 m before its run,
   *  in the middle of the run before, so it is warmed at the gate before that */
  private warmRuns(k: number): void {
    for (const r of [k, k + 1]) if (r < this.runs.length) this.view.prewarm([this.realms.worldGroup(r), this.runs[r].group])
  }

  private pressDisk(model: GateModel, i: number): void {
    const face = model.disks[i].face
    gsap.timeline().to(face.position, { z: -0.1, duration: 0.08, ease: EASE.OUT }).to(face.position, { z: 0, duration: 0.16, ease: EASE.OUT })
  }
  private async openGate(model: GateModel): Promise<void> {
    this.audio.play('slide', { gain: 0.6 })
    await model.open()
    if (!model.verifyOpen()) console.warn('[gate] the door is still in the passage after opening')
  }

  // ======================================================================== runs
  /** from rest at a gate stop: ease forward 0.5 s, cruise through the gate; the run clock is 0 at the threshold */
  private async passInto(k: number, g: number, retry: boolean): Promise<void> {
    const run = this.route.runs[k]
    this.phase = 'run'
    this.runIdx = k
    this.curGate = -1
    this.passDur = passSeconds(run.v)
    this.runT = -this.passDur
    this.runReal = 0
    this.halt = 1; this.halting = false
    this.thrown = 0; this.throwing = false; this.kick = 0; this.orbitT = 0; this.screens.failGlow(false)
    if (!retry) { this.entry = { ...this.reserve }; this.runFails = 0 }
    this.rules = startRun(retry ? { ...ECON, checkpointRetryFloor: this.retryFloor() } : ECON, { ...this.entry }, retry)
    const topUp = this.rules.snapshot().balls - this.entry.balls
    if (topUp > 0 && !retry) this.hud.plus(topUp, this.view.width / 2, 96, 'crystal')
    this.prevActive = this.rules.snapshot().active
    this.flowFresh = false
    const rw = this.runs[k]
    rw.ring?.setEnabled(this.rules.snapshot().bank === null)
    this.move = { kind: 'run' }
    this.hud.gateMode(false)
    this.hud.ammoMode('on')
    this.hud.resetLow()
    this.syncHud(false)
    this.hud.runBar(true, 0)
    this.music.run = k
    this.music.setMode('travel', 1.6)
    this.railSign = rw.obstacles.map(() => 0)
    await this.until(() => this.runT >= 0); if (g !== this.gen) return
    // the threshold: colours ease over 1.2 s
    this.sky.setScene(k)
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
    // the run eases to rest (350 ms) and the screen edges shade deep navy; the camera lifts out into the game view, and the result
    // shows as it settles
    this.throwSide = Math.random() < 0.5 ? -1 : 1
    this.screens.failGlow(true)
    void this.wait(0.35).then(() => {
      if (g !== this.gen) return
      this.throwing = !Motion.reduced
      this.audio.play('bump', { gain: 0.6, rate: 0.7 })
      return this.wait(Motion.reduced ? 0.1 : 0.9)
    }).then(() => {
      if (g !== this.gen) return
      const best = this.store.reach(this.farthest)
      this.screens.fail(Math.floor(this.farthest), best)
    })
  }

  /** Retry run: the same run from its gate, with max(retry floor, entry stock), one ball per tap and the entry layout;
   *  the floor rises 15 balls with every loss in a row (20, 35, 50 ... 80) */
  retryRun(): void {
    if (this.phase !== 'fail') return
    const k = this.runIdx
    this.screens.closeNow(this.screens.failPanel)
    this.thrown = 0; this.throwing = false; this.kick = 0; this.orbitT = 0; this.screens.failGlow(false)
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
        if (this.gates[k + 1]) this.gates[k + 1].setClosed()
        this.camS = this.route.gateS[k] - GATE_STOP
        this.sky.setScene(k, true)
        this.view.gateBlend = 1
        this.reserve = { ...this.entry }
        this.placeCamera()
        void this.passInto(k, g, true)
      })
      .to(fade, { opacity: 0, duration: d(0.25), ease: EASE.OUT })
  }

  // ======================================================================== S20
  private async finale(g: number): Promise<void> {
    const R = this.route
    this.phase = 'finale'
    this.rules = null
    this.runIdx = -1
    this.passDur = passSeconds(R.finalV)
    this.finaleT = -this.passDur
    this.move = { kind: 'finale' }
    this.hud.ammoMode('off')
    this.hud.gateMode(false)
    this.hud.progressVisible(true)
    this.music.setMode('finale', 1.6)
    await this.until(() => this.finaleT >= 0); if (g !== this.gen) return
    // 0-1.6 s: the glint grows into the prism; wind softens into a warm chord
    this.sky.setScene(7)
    this.reward.grow()
    this.music.finaleChord()
    gsap.to(this.sky.glint.material as THREE.SpriteMaterial, { opacity: 0, duration: d(1.6), ease: 'power1.in' })
    await this.until(() => this.finaleT >= 1.6); if (g !== this.gen) return
    // 1.6-2.6 s: eight facets to their sockets, one every 115 ms
    this.audio.play('prism', { bus: 'ui', gain: 0.9 })
    const camZ = this.view.camera.position.z
    for (let i = 0; i < 8; i++) {
      const p = this.hud.facetPoint(i)
      const w = this.view.unprojectToZ(p.x, p.y, camZ - 1.6)
      this.reward.fly(i, w, i * 0.115)
      this.hud.facetFlown(i, i * 0.115)
    }
    await this.until(() => this.finaleT >= 2.6); if (g !== this.gen) return
    this.reward.lock()
    // the facets fold home: a chime, a warm flash and three bursts of glints round the prize
    this.audio.synth('badge')
    this.celebrate()
    await this.until(() => this.finaleT >= 3.4); if (g !== this.gen) return
    this.hud.visible(false)
    this.screens.finalText()
    this.store.reach(this.farthest)
    void this.voice.say('s20Voice', 0, false)
    // the result, with no words: eight facets (gold where the answer was right first time, one rising chime each),
    // the balls kept count up, then three stars (all eight first time: 3; five or more: 2; else 1) and a confetti rain
    let first = 0
    for (let i = 0; i < 8; i++) if (this.firstTry & (1 << i)) first++
    const stars = first === 8 ? 3 : first >= 5 ? 2 : 1
    await this.screens.finalResult(this.reserve.balls, this.firstTry, stars, {
      onFacet: (i, gold) => this.audio.synth('gem', { k: gold ? i + 2 : i, gain: 0.7 }),
      onTick: () => this.audio.synth('tick', { gain: 0.6 }),
      onTotal: () => { this.audio.synth('right'); this.celebrate(1) },
      onStar: (i, on) => { if (on) this.audio.synth('star', { k: i }) },
    })
    if (g !== this.gen) return
    confettiRain(90)
    this.audio.synth('badge', { gain: 0.9 })
    await this.wait(0.6); if (g !== this.gen) return
    this.audio.synth('bloop')
    this.screens.finalButton()
    this.music.setMode('title', 3)
  }

  /** bursts of gold and cyan glints round the prize (n bursts, 0.18 s apart) and a warm flash */
  private celebrate(n = 3): void {
    if (Motion.reduced) return
    const at = this.reward.group.position
    const cols = [new THREE.Color('#FFD27A'), new THREE.Color('#9BF3FF'), new THREE.Color('#FFFFFF')]
    for (let i = 0; i < n; i++) {
      gsap.delayedCall(i * 0.18, () => {
        this.shatter.sparkle(at.clone().add(_burst.set((i - 1) * 0.5, 0, 0.3)), _burstPush.set((i - 1) * 1.5, 2.2, 1.2), 60, cols[i % cols.length])
      })
    }
    const fl = document.getElementById('fade')
    if (fl) { fl.classList.add('fade--warm'); gsap.fromTo(fl, { opacity: 0.35 }, { opacity: 0, duration: 0.5, ease: 'power2.out', onComplete: () => fl.classList.remove('fade--warm') }) }
  }

  // ======================================================================== shooting
  keyboardAimAllowed(): boolean { return this.phase === 'run' || this.phase === 'practice' }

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
  private clearWarm(): void { for (const o of this.warm) { o.units[0].intact = false; o.group.visible = false } }
  tap(x: number, y: number): void {
    if (this.paused) return
    if (this.phase === 'practice') { this.practiceIdle = 0; this.practiceTap(x, y); return }
    if (this.phase === 'warmup') { this.warmTap(x, y); return }
    if (this.phase === 'run') this.fireAt(x, y)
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
    for (let i = 0; i < vol.count; i++) {
      _v.copy(v).applyAxisAngle(_up, FAN[i])
      this.sim.spawn(from, _v, vol.mode === 'burst')
    }
    this.audio.play('throw', { gain: 0.65, pan: 0.25, rate: 0.97 + Math.random() * 0.06 })
    this.syncHud(true)
    return true
  }

  /** launch velocity: converge on the tapped ray at 8 m, or on the first target it meets (out to 40 m), lifted for
   *  gravity. The ray is the one drawn on screen: on a curving course it is walked in 1 m steps and each step is
   *  mapped back onto the straight course where the simulation lives. */
  aim(x: number, y: number, out: THREE.Vector3): THREE.Vector3 {
    const cam = this.view.camera
    this.ray.setFromCamera(_ndc.set((x / this.view.width) * 2 - 1, -(y / this.view.height) * 2 + 1), cam)
    const o = this.ray.ray.origin, dir = this.ray.ray.direction, camZ = cam.position.z
    const at = (t: number, v: THREE.Vector3) => this.bend.unapply(v.copy(dir).multiplyScalar(t).add(o), camZ)
    let D = -1
    for (let t0 = 0; t0 < 40 && D < 0; t0 += 1) {
      const a = at(t0, _a), b = at(t0 + 1, _b)
      let best = 2
      for (const u of this.sim.units) {
        if (!u.intact) continue
        const h = sweepBox(a.x, a.y, a.z, b.x, b.y, b.z, 0, u.box)
        if (h) best = Math.min(best, h.t)
      }
      for (const c of this.sim.crystals) {
        if (!c.alive) continue
        const p = c.group.position
        const t = sweepSphere(a.x, a.y, a.z, b.x, b.y, b.z, p.x, p.y, p.z, c.radius)
        if (t !== null) best = Math.min(best, t)
      }
      if (best <= 1) D = Math.max(1.5, t0 + best)
    }
    if (D < 0 || D > 40) D = 8
    const from = this.muzzle(_m)
    const target = at(D, _t)
    const tau = target.distanceTo(from) / LAUNCH_SPEED
    target.y += 0.5 * GRAVITY * tau * tau
    return out.copy(target).sub(from).normalize().multiplyScalar(LAUNCH_SPEED)
  }
  private muzzle(out: THREE.Vector3): THREE.Vector3 { this.view.camera.updateMatrixWorld(); return out.copy(MUZZLE).applyMatrix4(this.view.camera.matrixWorld) }

  /** a guided ball from the lower right to a point (gate switches, the practice throw, the demo) */
  private guidedShot(to: THREE.Vector3, dur: number, onArrive: (b: Ball) => void): void {
    this.sim.guided(this.muzzle(new THREE.Vector3()), to, dur, onArrive)
  }

  useBoost(): void {
    if (this.paused || this.phase !== 'run' || !this.rules) return
    if (this.rules.activate()) { this.music.beatPing(81); this.syncHud(false) }
  }

  // ======================================================================== contacts
  /** the player's centre is within the prism's outline (or the unit is a plain box) */
  private inShape(u: GlassUnit, p: THREE.Vector3): boolean {
    if (!u.shape) return true
    const l = boxLocal(p.x, p.y, p.z, u.body)
    return insideShape(u.shape, l[0], l[1], PLAYER_R * 0.6)
  }
  private onGlass(u: GlassUnit, at: THREE.Vector3, dir: THREE.Vector3, ball: Ball): 'miss' | 'bounce' | void {
    if (u.shape) {
      // a spinning rotor blade is a thin sliver that moves on while the ball flies: a near miss still counts
      const l = boxLocal(at.x, at.y, at.z, u.box)
      if (!insideShape(u.shape, l[0], l[1], u.kind === 'arm' ? ARM_HIT_MARGIN : 0.075)) return 'miss'
    }
    if (u.owner.absorb?.(u)) {
      this.audio.play('bump', { gain: 0.45, rate: 1.6 })
      return 'bounce'
    }
    this.breakUnit(u, at, dir, false)
    if (ball.pulse) {
      // Burst: other live glass within 1.35 m of this contact breaks once
      for (const o of this.sim.units) {
        if (!o.intact || o === u || boxDistance(at.x, at.y, at.z, o.box) > 1.35) continue
        o.intact = false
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
    // the crystal bursts into glitter in its own colour
    this.shatter.sparkle(c.group.position, _fwd, c.kind === 'star' ? 46 : 30, (c.glow.material as THREE.SpriteMaterial).color)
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
    this.breakUnit(u, this.view.camera.position.clone().setZ(u.box.cz), _fwd, true)
    this.audio.play('bump', { gain: 0.9 })
    this.hud.edgeHit()
    if (!Motion.reduced) this.kick = 0.28
    if (loss > 0) this.hud.cost(loss, this.view.width / 2, this.view.height * 0.42)
    this.syncHud(true)
  }

  private syncHud(animate: boolean): void {
    const r = this.rules ? this.rules.snapshot() : this.reserve
    const volley = this.rules ? this.rules.volleySize() : Math.min(ECON.maxVolley, 1 + Math.floor(r.streak / ECON.comboStep))
    this.hud.setBalls(r.balls, volley, animate)
    this.hud.setBoost(r.bank, r.active, r.remaining, ECON.boostDurationSec, this.phase === 'run' && !r.active && r.balls > 0)
  }

  // ======================================================================== hums and rail notes (sound design per run)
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
    else { this.screens.setPauseLabels(this.store.prefs.sound, this.store.prefs.voice, Motion.reduced); this.screens.openNow(this.screens.pausePanel) }
  }
  resume(): void {
    if (!this.paused) return
    this.paused = false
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
      this.update(dt)
    }
    this.view.render()
  }

  private fixed(h: number): void {
    this.waits.update(h)
    const R = this.route
    // ---- the free entrance opens as the camera approaches; the camera crosses only once it is clear
    const ent = this.entrance
    if (ent.state === 'closed' && this.phase !== 'title' && this.phase !== 'boot' && ent.s - this.camS <= ENTRANCE_TRIGGER && this.camS < ent.s) {
      ent.open(Motion.reduced)
      this.audio.play('slide', { gain: 0.45, rate: 1.15 })
    }
    ent.update(h)
    // ---- camera travel
    const m = this.move
    if (m.kind === 'glide') {
      const holdAt = ent.s - ENTRANCE_HOLD
      if (ent.clear() || this.camS >= ent.s || m.g.at(m.t + h).s < holdAt) m.t += h
      const st = m.g.at(m.t)
      this.camS = st.s
      if (m.toGate) this.view.gateBlend = smooth((m.t - (m.g.duration - 0.8)) / 0.8)
      else if (this.view.gateBlend > 0) this.view.gateBlend = 1 - smooth(m.t / 0.8)
      if (m.t >= m.g.duration) { this.move = { kind: 'hold' }; m.res() }
    } else if (m.kind === 'run' && (this.phase === 'run' || this.phase === 'fail')) {
      const k = this.runIdx, run = R.runs[k]
      if (this.halting) this.halt = Math.max(0, this.halt - h / 0.35)
      const snap = this.rules?.snapshot()
      const focus = this.runT >= 0 && snap?.active === 'focus' ? 0.55 : 1
      this.runT = Math.min(run.T, this.runT + h * focus * this.halt * (this.halting ? 1 : 1))
      this.runReal += h
      const stop = run.gateS - GATE_STOP
      this.camS = this.runT < 0 ? stop + launchDistance(this.runT + this.passDur, run.v) : run.gateS + runDistance(this.runT, run.v, run.T)
      this.view.gateBlend = this.runT < 0 ? 1 - smooth((this.runT + this.passDur) / 0.8) : smooth((this.runT - (run.T - 0.8)) / 0.8)
    } else if (m.kind === 'finale') {
      this.finaleT += h
      const t = this.finaleT, v = R.finalV, g8 = R.gateS[7]
      this.camS = t < 0 ? g8 - GATE_STOP + launchDistance(t + this.passDur, v) : t < 1.6 ? g8 + v * t : g8 + v * 1.6 + brakeDistance(t - 1.6, v, 1.0)
      this.view.gateBlend = t < 0 ? 1 - smooth((t + this.passDur) / 0.8) : 0
    }
    // the drone's speed (a jump of the camera, a skip or a retry, is not flight)
    const vNow = (this.camS - this.droneLastS) / h
    this.droneLastS = this.camS
    if (Math.abs(vNow) < 40) { this.droneVf += (vNow - this.droneVf) * Math.min(1, h * 8); this.droneVs += (vNow - this.droneVs) * Math.min(1, h * 1.5) }
    if (this.phase !== 'title') this.farthest = Math.max(this.farthest, this.camS)
    if (this.throwing) { this.thrown = Math.min(1, this.thrown + h / 1.5); if (this.thrown >= 1) this.orbitT += h }
    if (this.kick > 0) this.kick = Math.max(0, this.kick - h)
    this.placeCamera()
    // ---- hazards: the current run on its clock; the next one frozen at its pass start
    for (let k = 0; k < this.runs.length; k++) {
      const run = R.runs[k]
      const t = k === this.runIdx && (this.phase === 'run' || this.phase === 'fail') ? this.runT : k > this.runIdx ? -passSeconds(run.v) : null
      if (t === null) continue
      const rw = this.runs[k]
      if (rw.from > this.camS + 220) continue
      for (const o of rw.all) o.update(t)
      this.realms.tick(k, t)
    }
    // ---- projectiles against the live window
    const k = this.runIdx
    const active = this.phase === 'run' || this.phase === 'fail' ? k : -1
    const near = [active, active + 1].filter(i => i >= 0 && i < this.runs.length).map(i => this.runs[i])
    this.sim.units = near.flatMap(r => r.units)
    if (this.phase === 'warmup') for (const o of this.warm) if (o.units[0].intact) this.sim.units.push(o.units[0])
    this.sim.crystals = active >= 0 ? this.runs[active].crystals : []
    this.sim.rings = near.flatMap(r => (r.ring ? [r.ring] : []))
    this.sim.solids = near.flatMap(r => r.all.flatMap(o => o.solids))
    for (const i of [active, active + 1]) if (i >= 0 && i < this.runs.length) this.sim.solids.push(...this.realms.solids(i))
    for (const g of this.gates) if (g.state === 'closed' && Math.abs(g.s - this.camS) < 120) this.sim.solids.push(...g.solids)
    if (this.demoGate.state === 'closed') this.sim.solids.push(...this.demoGate.solids)
    this.sim.step(h)
    if (this.phase === 'warmup') {
      // a warm-up prism the camera reaches still standing breaks against it: a bump, no balls lost
      const cp = this.view.camera.position
      for (const o of this.warm) {
        const u = o.units[0]
        if (!u.intact || !sphereBox(cp.x, cp.y, cp.z, PLAYER_R, u.body) || !this.inShape(u, cp)) continue
        this.breakUnit(u, cp.clone().setZ(u.box.cz), _fwd, true)
        this.audio.play('bump', { gain: 0.7 })
        this.hud.edgeHit()
        if (!Motion.reduced) this.kick = 0.22
      }
    }
    if (this.phase !== 'run' || !this.rules) return
    const rules = this.rules
    const rw = this.runs[k], run = R.runs[k]
    // ---- the player's travel volume against intact glass
    const cp = this.view.camera.position
    for (const u of rw.units) if (u.intact && sphereBox(cp.x, cp.y, cp.z, PLAYER_R, u.body) && this.inShape(u, cp)) this.crash(u)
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

  /** each chamber rolls the camera its own way, a little more each time (a slow sway, a long rock, a wide lean),
   *  easing in after the gate and out before the next one, so every question is asked with a level horizon */
  private chamberRoll(): number {
    const k = this.runIdx, run = this.route.runs[k]
    if (!run || this.runT <= 0) return 0
    const t = this.runT, env = smooth(Math.min(1, t / 1.6)) * smooth(Math.min(1, Math.max(0, (run.T - t) / 1.6)))
    const a = [0.09, 0.15, 0.22, 0.18, 0.32, 0.26, 0.4][k % 7], p = [9, 7, 11, 5.5, 12, 8, 13][k % 7]
    return a * Math.sin((2 * Math.PI * t) / p + (k % 2 ? Math.PI : 0)) * env
  }

  /** the open sky: the camera makes one slow, full 360 degree barrel roll there, about ROLL_SEC long at cruising speed
   *  (a short stretch lends it the rooms either side, through its portal walls), easing in and out, centred on the
   *  stretch and clear of both gates, so the horizon is level at every gate; every other run rolls the other way.
   *  Taps still aim true (they unproject through the rolled camera) */
  private skyRoll(): number {
    const run = this.route.runs[this.runIdx]
    if (!run || this.runT <= 0) return 0
    const sky = this.route.open.find(([a]) => a > run.gateS && a < run.nextGateS)
    if (!sky) return 0
    const minS = run.gateS + run.v, maxS = run.stopS - run.v * 1.5
    const L = Math.min(maxS - minS, Math.max(sky[1] - sky[0], run.v * ROLL_SEC))
    const a = Math.max(minS, Math.min(maxS - L, (sky[0] + sky[1]) / 2 - L / 2))
    if (L <= 0 || this.camS <= a || this.camS >= a + L) return 0
    return (this.runIdx % 2 ? -1 : 1) * Math.PI * 2 * smooth((this.camS - a) / L)
  }

  /** run failure: the game view. The camera swings up, back and out to one side round a point on the road ahead,
   * banking through the swing and levelling out, then sways slowly while the result shows (ease in-out, 1.5 s) */
  private placeGameView(): void {
    const cam = this.view.camera
    const t = this.thrown, e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
    const side = this.throwSide, sway = Math.sin(this.orbitT * 0.5)
    const th = side * (0.36 * e + 0.05 * sway * e)
    const R = 5 + 3.8 * e, ahead = 5
    const back = Math.cos(th) * R - ahead
    const s = this.camS - back
    this.bend.update(s, false)
    const d = Math.cos(th) * R
    _look.set(this.bend.at(d, 0), EYE + (0.7 - EYE) * e + this.bend.at(d, 1), -(this.camS + ahead))
    cam.position.set(Math.sin(th) * R, EYE + (4.3 - EYE) * e, -s)
    cam.up.set(0, 1, 0)
    cam.lookAt(_look)
    cam.rotateZ(side * 0.22 * Math.sin(Math.PI * Math.min(1, t * 1.15)) + 0.015 * sway * e)
    this.view.updateFov()
    cam.updateMatrixWorld()
  }

  private placeCamera(): void {
    const cam = this.view.camera
    let x = 0, yaw = 0, y = EYE
    if (this.phase === 'title') {
      // a subtle six-second idle drift
      const a = (this.titleT / 6) * Math.PI * 2
      x = Motion.reduced ? 0 : Math.sin(a) * 0.12
      yaw = Motion.reduced ? 0 : Math.sin(a + 1.1) * 0.012
      y = EYE + (Motion.reduced ? 0 : Math.sin(a * 2) * 0.02)
    }
    let pitch = 0, roll = 0
    if (this.thrown > 0) { this.placeGameView(); return }
    if (this.phase === 'run' && this.runIdx >= 0 && !Motion.reduced) roll += this.chamberRoll() + this.skyRoll()
    if (!Motion.reduced && (this.phase === 'intro' || this.phase === 'practice' || this.phase === 'demo' || this.phase === 'warmup' || this.phase === 'run' || this.phase === 'finale')) {
      // a drone, not a runner: a slow hover on two drifting waves, a little side drift and sway, the nose dipping as
      // it speeds up and lifting as it brakes; all of it settles to still at a gate (the question is laid out on it)
      const t = this.waits.t, f = 1 - this.view.gateBlend
      y += (Math.sin(t * 2.6) * 0.035 + Math.sin(t * 1.15 + 1.3) * 0.025) * f
      x += Math.sin(t * 0.9 + 0.4) * 0.05 * f
      roll += Math.sin(t * 1.3 + 2) * 0.012 * f
      pitch += Math.max(-0.07, Math.min(0.07, -(this.droneVf - this.droneVs) * 0.03)) * f
    }
    if (this.kick > 0) {
      // a glass hit: a quick jolt that dies away in 280 ms
      const a = (this.kick / 0.28) * 0.045, t = this.kick * 70
      x += Math.sin(t * 1.3) * a; y += Math.sin(t * 1.7 + 1) * a * 0.7; roll += Math.sin(t) * a * 0.5
    }
    cam.position.set(x, y, -this.camS)
    this.bend.update(this.camS, Motion.reduced)
    cam.rotation.set(this.bend.pitch + pitch, yaw + this.bend.yaw, this.bend.roll + roll)
    this.view.updateFov()
    cam.updateMatrixWorld()
  }

  private update(dt: number): void {
    const time = this.waits.t
    if (this.phase === 'title') { this.titleT += dt; this.placeCamera() }
    this.input.update(dt)
    this.voice.update(dt)
    this.hud.update(dt)
    this.sky.update(dt, time, this.view.camera)
    this.realms.update(this.camS, this.sky.solidColor, this.sky.glowColor, this.paused ? 0 : dt)
    // a rush of air through every doorway between rooms
    if (this.phase === 'run' && this.camS > this.lastCamS) {
      for (const d of this.realms.doorways) if (d + 0.6 > this.lastCamS && d + 0.6 <= this.camS) this.audio.synth('whoosh')
    }
    this.lastCamS = this.camS
    this.scenery.update(this.sky, (this.view.scene.fog as THREE.Fog).color)
    // culling: only what is near the camera is drawn
    const ahead = this.camS + DRAW_AHEAD
    for (const rw of this.runs) {
      rw.group.visible = rw.to > this.camS - 6 && rw.from < ahead
      if (rw.group.visible) for (const c of rw.cull) c.node.visible = c.s > this.camS - 6 && c.s < ahead
    }
    for (const g of this.gates) { g.group.visible = g.s > this.camS - 8 && g.s < ahead; g.update(dt, Motion.reduced) }
    this.demoGate.group.visible = this.route.demoGateS > this.camS - 8
    this.demoGate.update(dt, Motion.reduced)
    this.entrance.group.visible = this.camS < this.entrance.s + 3
    this.practice.group.visible = this.practice.group.visible && this.route.practicePaneS > this.camS - 8
    for (const o of this.warm) o.group.visible = o.group.visible && o.s > this.camS - 8
    // the warm-up's first prism: if nobody has thrown yet as it comes near, the hand taps it once
    if (this.phase === 'warmup' && !this.warmTapped && !this.hand.busy) {
      const u = this.warm[0]?.units[0]
      if (u?.intact && -u.box.cz - this.camS < 11 && -u.box.cz - this.camS > 6) {
        this.warmTapped = true
        const sp = this.view.project(new THREE.Vector3(u.box.cx, 1.2, u.box.cz))
        if (sp.front) void this.hand.tap(sp.x, sp.y, 1)
      }
    }
    for (const rw of this.runs) {
      if (!rw.group.visible) continue
      for (const c of rw.crystals) c.update(dt, time)
      rw.ring?.update(dt, time)
    }
    this.updateRunSounds()
    // the practice pane's idle hint: one reflection sweep every few seconds of waiting
    if (this.practiceWaiting) {
      this.practiceIdle += dt
      const u = this.practice.material.uniforms.uSweep
      if (this.practiceIdle >= 4 && u.value < -50) { u.value = -3.5 }
      if (u.value > -50) { u.value += dt * 6.5; if (u.value > 4) { u.value = -99; this.practiceIdle = 0 } }
      // and the hand taps the prism: first after a moment, then every few seconds while nobody has
      if (!this.hand.busy && (this.handWait -= dt) <= 0) {
        this.handWait = 3.2
        const pts = this.practice.units[0].shape!, n = pts.length / 2
        let cx = 0, cy = 0
        for (let i = 0; i < n; i++) { cx += pts[2 * i] / n; cy += pts[2 * i + 1] / n }
        const c = new THREE.Vector3(cx, 1.41 + cy, -this.route.practicePaneS)
        const sp = this.view.project(c)
        if (sp.front) void this.hand.tap(sp.x, sp.y)
      }
    }
    this.shatter.update(dt, this.view.camera.position.z, this.view.height * this.view.dpr / (2 * Math.tan((this.view.camera.fov * Math.PI) / 360)))
    this.reward.update(dt, Motion.reduced)
    this.ballView.begin()
    for (const b of this.sim.balls) this.ballView.add(b.p, b.v, b.pulse)
    this.ballView.end(dt, this.view.camera.position.z)
    if (this.rules && this.phase === 'run') {
      const run = this.route.runs[this.runIdx]
      this.hud.runBar(true, Math.max(0, this.runT) / run.T)
      const s = this.rules.snapshot()
      this.hud.setBoost(s.bank, s.active, s.remaining, ECON.boostDurationSec, !s.active && s.balls > 0)
    }
  }

  /** shutter hum, R4 rail notes, R4 depth contrast, R7 pedal */
  private updateRunSounds(): void {
    if (this.phase !== 'run' || this.runIdx < 0) return
    const k = this.runIdx, rw = this.runs[k]
    for (const h of this.hums) {
      const near = Math.max(0, 1 - Math.abs(h.o.s - this.camS) / 26) * (h.o.units[0].intact ? 1 : 0)
      h.h?.set(h.o.x(), near)
    }
    if (k === 3) {
      rw.obstacles.forEach((o, i) => {
        const x = o.x(), prev = this.railSign[i]
        const sgn = Math.sign(x - ((o as unknown as { _lx?: number })._lx ?? x))
        ;(o as unknown as { _lx?: number })._lx = x
        if (sgn !== 0 && prev !== 0 && sgn !== prev && o.units[0].intact && this.runT > -0.5) this.music.railNote(this.railK++, Math.max(-1, Math.min(1, x / 3)))
        if (sgn !== 0) this.railSign[i] = sgn
      })
      // the nearer shutter has more contrast; the far one comes into focus as the near one clears
      const [nearO, farO] = rw.obstacles as PaneObstacle[]
      const cleared = !nearO.units[0].intact || this.camS > nearO.s
      const u = farO.material.uniforms.uFocus
      u.value += ((cleared ? 1 : 0.55) - u.value) * 0.08
    }
    if (k === 6) {
      const rotor = rw.obstacles.find(o => o.kind === 'rotor')
      if (rotor && (rotor.units.every(u => !u.intact) || this.camS > rotor.s + 1)) this.music.pedal(false)
    }
  }

  relayout(): void {
    if (this.overlay.mounted) {
      const m = this.curGate >= 0 ? this.gates[this.curGate] : this.demoGate
      this.placeCamera()
      m.layoutDisks(this.view)
      this.overlay.layout(this.view, m)
    }
  }
  /** for QA (tools/qa): plain state */
  state(): Record<string, unknown> {
    const r = this.rules ? this.rules.snapshot() : this.reserve
    return {
      phase: this.phase, paused: this.paused, camS: +this.camS.toFixed(3), runIdx: this.runIdx, runT: +this.runT.toFixed(3), curGate: this.curGate,
      entrance: this.entrance.state, gateOpen: this.curGate >= 0 ? this.gates[this.curGate].openAmount() : null,
      solved: this.solved, balls: r.balls, streak: r.streak, bank: r.bank, active: r.active, remaining: r.remaining, wrong: this.wrongCount,
      inFlight: this.sim.inFlight(), overlay: this.overlay.isEnabled, farthest: Math.floor(this.farthest), finaleT: this.finaleT,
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
  c.width = c.height = 64
  const g = c.getContext('2d')!
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32)
  grd.addColorStop(0, 'rgba(255,255,255,1)')
  grd.addColorStop(0.3, 'rgba(255,230,180,0.5)')
  grd.addColorStop(1, 'rgba(255,200,120,0)')
  g.fillStyle = grd
  g.fillRect(0, 0, 64, 64)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}
const _a = new THREE.Vector3(), _b = new THREE.Vector3()
const _v = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0), _ndc = new THREE.Vector2(), _m = new THREE.Vector3(), _t = new THREE.Vector3(), _fwd = new THREE.Vector3(0, 0, -1)
