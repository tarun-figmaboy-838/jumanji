// Unit tests for the pure maths the game runs on: route timing, the enclosed tunnel, the fixed teaching order, the
// moving hazards, glass fracture, swept and moving collisions, the gate walls' release and clearance, the course's
// bend limits and the diagrams' angles and labels. Plain Node (the .ts modules are run with Node's built-in type
// stripping; three.js runs headless). Run: npm test
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as THREE from 'three'
import {
  buildRoute, runDistance, runSpeed, passSeconds, launchDistance, Glide, GATE_STOP, BRAKE_SEC, EYE, PLAYER_R,
  TUNNEL_HALF_W, TUNNEL_H, WALL_HALF_W, G, shutterX, pendulumPeriod, pendulumTheta, PEND, DROP, DROP_UP_Y, dropY,
  dropRelease, hubAngle, HUB, FLOOR_Y, ROOF_Y, SHELL_CHAMFER, SHELL_DIAG, WALL_TOP_Y, ENTRANCE_S, RIB_EVERY, RIB_CLEAR,
  ribNear, machineRibs,
} from '../../js/src/core/route.ts'
import { fracture } from '../../js/src/game/fracture.ts'
import { composeRuns, PLAN, FIRST, TAIL, FAMILIES } from '../../js/src/core/runs.ts'
import { axisBox, zBox, sweepBox, sweepSphere, sphereBox, sweepMoving } from '../../js/src/game/collide.ts'
import { STEP, BALL_R, LAUNCH_SPEED, GRAVITY } from '../../js/src/game/sim.ts'
import { Bend, MAX_BANK, MAX_PITCH, MAX_CREST, BANK_LIMITS, COMFORT_BANK } from '../../js/src/world/bend.ts'
import { MANEUVERS, poseAt, chamberSec, motionSec, gravityDir } from '../../js/src/core/maneuvers.ts'
import { GateWall, profileAt } from '../../js/src/world/gateWall.ts'
import { BONUS, BONUS_BANK, pickBonus, bonusGate } from '../../js/src/core/bonus.ts'
import { startRun as startReserve, fresh as freshReserve } from '../../js/src/game/reserve.mjs'
import { buildObstacle, Target, JEWEL_HUES } from '../../js/src/world/obstacles.ts'
import { ribPositions, MODULE, CHAMFER } from '../../js/src/world/tunnel.ts'
import { Ending, OUT_M, EXIT_V } from '../../js/src/core/ending.ts'
const levels = JSON.parse(readFileSync(new URL('../../js/src/content/levels.json', import.meta.url)))
const diagrams = JSON.parse(readFileSync(new URL('../../js/src/content/diagrams.json', import.meta.url)))
let n = 0
const test = (name, f) => { try { f() } catch (e) { console.error('FAIL • ' + name); throw e } n++ }
const near = (a, b, e = 1e-6) => assert(Math.abs(a - b) <= e, `${a} != ${b}`)

const R = buildRoute(levels)

// ---------------------------------------------------------------- route and timing
test('eight gates, seven runs, each run ends 4.85 m before the next gate at rest', () => {
  assert.equal(R.gateS.length, 8); assert.equal(R.runs.length, 7)
  for (const r of R.runs) {
    near(r.stopS + GATE_STOP, r.nextGateS, 1e-6)
    near(runSpeed(r.T, r.v, r.T), 0)
    near(runSpeed(r.T - BRAKE_SEC, r.v, r.T), r.v)
  }
})
test('run distance is continuous and monotonic through the brake', () => {
  for (const r of R.runs) { let prev = -1; for (let t = 0; t <= r.T; t += 0.01) { const d = runDistance(t, r.v, r.T); assert(d >= prev - 1e-9); prev = d } }
})
test('the pass from a gate stop reaches the gate plane at 4.85 / v + 0.25 s', () => {
  for (const v of [4.8, 5.2, 5.9]) near(launchDistance(passSeconds(v), v), GATE_STOP, 1e-9)
})
test('glides start and end at rest at their targets', () => {
  const g = new Glide(8, 45.15, 9)
  near(g.at(0).s, 8); near(g.at(g.duration).s, 45.15); near(g.at(g.duration).v, 0)
})
test('obstacles and crystals stand where their crossing times put them', () => {
  for (const r of R.runs) for (const x of [...r.obstacles, ...r.crystals]) near(x.s, r.gateS + r.v * x.crossingSec, 1e-9)
})
test('the opening sequence in order: entrance, practice pane, demo gate, four warm-up targets, Gate 1', () => {
  const seq = [R.entranceS, R.practiceStopS, R.practicePaneS, R.demoGateS, ...R.warmS, R.gateS[0]]
  for (let i = 1; i < seq.length; i++) assert(seq[i] > seq[i - 1], 'order at ' + i)
  assert(R.demoGateS - GATE_STOP > R.practicePaneS + 1, 'the demo stop is past the practice pane')
  assert(R.warmS[0] > R.demoGateS + 6 && R.warmS[3] < R.gateS[0] - GATE_STOP - 3, 'warm-up targets clear of both walls')
})

// ---------------------------------------------------------------- enclosure
test('one enclosed tunnel: no open-sky stretch, everything between the entrance and the exit, one floor', () => {
  assert(!('open' in R), 'no open-sky spans')
  assert.equal(R.segments.length, 1)
  const [f0, f1] = R.segments[0]
  assert(R.tunnelStartS === R.entranceS && R.tunnelEndS > R.prismS)
  const inside = s => s > R.tunnelStartS + 1 && s < R.tunnelEndS - 1 && s > f0 && s < f1
  for (const s of [R.practicePaneS, R.demoGateS, ...R.warmS, ...R.gateS, R.finalRestS, R.prismS]) assert(inside(s), 'outside at ' + s)
  for (const r of R.runs) for (const x of [...r.obstacles, ...r.crystals, ...(r.boost ? [r.boost] : [])]) assert(inside(x.s), x.id + ' outside')
})
test('the drone floats at the centre of the section; the shell numbers here match the tunnel the game builds', () => {
  near((FLOOR_Y + ROOF_Y) / 2, EYE); near(ROOF_Y - FLOOR_Y, TUNNEL_H)
  assert.equal(SHELL_CHAMFER, CHAMFER); assert.equal(RIB_EVERY, MODULE); assert.equal(R.tunnelStartS, ENTRANCE_S)
  near(SHELL_DIAG, TUNNEL_HALF_W + WALL_TOP_Y)
})
test('every crystal and boost sits inside the tunnel section, clear of the walls and the roof', () => {
  for (const r of R.runs) for (const c of [...r.crystals, ...(r.boost ? [r.boost] : [])]) {
    assert(Math.abs(c.xM) <= TUNNEL_HALF_W - 0.6, c.id + ' x')
    assert(c.yM >= FLOOR_Y + 0.6 && c.yM <= ROOF_Y - 0.6, c.id + ' y')
  }
})

// ---------------------------------------------------------------- the way out (S20)
// the tunnel's mouth is where its last module ends; the drone runs out of it and comes to rest over the city
const mouthOf = route => route.tunnelStartS + Math.ceil((route.tunnelEndS - route.tunnelStartS) / MODULE) * MODULE
test('the way out: through Gate 8, out of the mouth, to rest outside; smooth and always onward', () => {
  const E = new Ending(R, mouthOf(R))
  assert(E.mouthS >= R.tunnelEndS && E.mouthS < R.tunnelEndS + MODULE)
  near(E.restS, E.mouthS + OUT_M)
  assert(E.tMouth > 0 && E.tMouth < E.tRest)
  near(E.distance(0), E.g8); near(E.distance(E.tMouth), E.mouthS, 1e-6); near(E.distance(E.tRest), E.restS, 1e-9)
  let prev = E.distance(0), prevV = R.finalV
  const dt = 1 / 240
  for (let t = dt; t <= E.tRest + 1; t += dt) {
    const s = E.distance(t), v = (s - prev) / dt
    assert(s >= prev - 1e-9, 'onward at ' + t)
    assert(Math.abs(v - prevV) < 0.15, 'no jolt at ' + t.toFixed(3))
    prev = s; prevV = v
  }
  assert(E.v <= EXIT_V && E.v > R.finalV)
})
test('the way out: the drone settles level and still, its nose tipped down to the city; the prize hangs ahead of it in the open', () => {
  const E = new Ending(R, mouthOf(R))
  const a = E.pose(-0.1), b = E.pose(E.tRest), c = E.pose(E.tRest + 5)
  assert(a.lift === 0 && a.pitch === 0 && a.roll === 0, 'level inside the tunnel')
  assert(b.pitch < 0 && Math.abs(b.roll) < 1e-9 && b.lift > 0, 'settled: nose down, no bank')
  near(c.s, b.s); near(c.pitch, b.pitch)
  near(EYE + b.lift, E.restY)
  assert(E.prizeS > E.restS + 5 && E.prizeS > E.mouthS, 'the prize is out in the open, ahead')
  // on the settled line of sight (within a few degrees)
  assert(Math.abs(Math.atan2(E.prizeY - E.restY, E.prizeS - E.restS) - E.restPitch) < 0.08)
})
test('the way out: the light floods in at the mouth and settles; the air opens over the last stretch', () => {
  const E = new Ending(R, mouthOf(R))
  near(E.flood(E.tMouth), 1); near(E.flood(E.tMouth - 3), 0); near(E.flood(E.tMouth + 3), 0)
  near(E.open(E.g8 - 10), 0); near(E.open(E.mouthS), 1); near(E.open(E.restS), 1)
  for (let s = E.g8; s < E.restS; s += 0.5) assert(E.open(s + 0.5) >= E.open(s))
})
test('the way out: a short last stretch lowers the top speed and still comes to rest outside', () => {
  const short = { ...R, gateS: [...R.gateS.slice(0, 7), mouthOf(R) - 4] }
  const E = new Ending(short, mouthOf(R))
  assert(E.v < EXIT_V && E.cruise === 0)
  near(E.distance(E.tRest), E.restS, 1e-9)
  assert(E.tMouth > 0 && E.tMouth < E.tRest)
})

// ---------------------------------------------------------------- the fixed teaching order
// the brief's run table: each run opens with exactly these letters at these speeds and gaps, then runs on (longer
// journeys) with machines it has already met
const BRIEF = [
  [6.2, 2.6, 'CLSRCLSR', null], [6.7, 2.5, 'LRVLRSVLRV', null], [7.2, 2.4, 'SVPCSRPLSRV', 'focus'],
  [7.7, 2.3, 'SSDCPVSLPVSRP', null], [8.2, 2.25, 'PHVCPSHRDLVHPR', 'burst'], [8.7, 2.2, 'CSHVPRDSHLVPRVHP', 'flow'],
  [9.2, 2.15, 'VPCSHRPSHDPLVPHRS', null],
]
const COUNTS = [14, 16, 18, 20, 22, 24, 26]
test("the brief's run table opens every run (speeds, gaps, letter order, boosts); the runs then go on, longer each time", () => {
  const met = new Set()
  levels.runs.forEach((r, k) => {
    const [v, gap, order, boost] = BRIEF[k]
    const code = r.obstacles.map(o => o.code).join('')
    assert.equal(r.obstacles.length, COUNTS[k], r.id + ' count')
    assert.equal(r.speedMps, v, r.id + ' speed')
    assert.equal(PLAN[k].gap, gap, r.id + ' gap')
    assert(code.startsWith(order), r.id + ' opens with the brief order')
    for (const c of order) met.add(c)
    for (const c of code.slice(order.length)) assert(met.has(c), r.id + ' extension uses ' + c + ' before it is taught')
    assert.equal(r.boost?.kind ?? null, boost, r.id + ' boost')
  })
})
test('deterministic teaching order (60 seeds): the same machines at the same times every play; levels.json is the default', () => {
  const base = composeRuns(levels, null)
  // one source for the speeds: the plan, the composed runs and levels.json agree
  base.runs.forEach((r, k) => { assert.equal(r.speedMps, PLAN[k].speed); assert.equal(levels.runs[k].speedMps, PLAN[k].speed) })
  assert.deepEqual(base.runs.map(r => r.obstacles.map(o => [o.code, o.crossingSec])), levels.runs.map(r => r.obstacles.map(o => [o.code, o.crossingSec])))
  for (let seed = 1; seed <= 60; seed++) {
    const L = composeRuns(levels, seed)
    L.runs.forEach((r, k) => {
      const b = base.runs[k]
      assert.deepEqual(r.obstacles.map(o => [o.kind, o.code, o.crossingSec, o.side ?? null, o.startDirection ?? null, o.periodSec ?? null]),
        b.obstacles.map(o => [o.kind, o.code, o.crossingSec, o.side ?? null, o.startDirection ?? null, o.periodSec ?? null]), seed + ' ' + r.id)
      assert.equal(r.durationSec, b.durationSec); assert.equal(r.speedMps, b.speedMps)
      assert.equal(r.boost?.kind, b.boost?.kind); assert.equal(r.boost?.crossingSec, b.boost?.crossingSec)
      const t = r.obstacles.map(o => o.crossingSec)
      near(t[0], FIRST, 1e-9)
      for (let i = 1; i < t.length; i++) assert(t[i] - t[i - 1] >= PLAN[k].gap - 1e-9, `${seed} ${r.id} spacing`)
      assert(t[t.length - 1] <= r.durationSec - TAIL + 1e-9, r.id + ' tail')
      assert.equal(new Set(r.crystals.map(c => c.id)).size, r.crystals.length)
    })
  }
})

// ---------------------------------------------------------------- the moving hazards
test('a shutter is at its centre line at its crossing and travels 1.12 m either side', () => {
  const o = { kind: 'shutter', crossingSec: 4 }
  near(shutterX(o, 4), 0); near(Math.abs(shutterX(o, 4 + 3.8 / 4)), 1.12, 1e-9)
})
test('the pendulum: a real pendulum (period with the large-swing correction), vertical at its crossing, swinging to its amplitude', () => {
  const T0 = 2 * Math.PI * Math.sqrt(PEND.L / G), a = PEND.amp
  near(pendulumPeriod(), T0 * (1 + a * a / 16 + 11 * a ** 4 / 3072), 0.004)
  const o = { kind: 'pendulum', crossingSec: 5 }
  near(pendulumTheta(o, 5), 0, 1e-6)
  let peak = 0
  for (let t = 5; t < 5 + pendulumPeriod(); t += 1 / 240) peak = Math.max(peak, Math.abs(pendulumTheta(o, t)))
  near(peak, a, 0.003)
})
test('the drop: latched, free fall under g, a short brake on the catch, in the lane 1.2 s before the drone, lifted back after', () => {
  const o = { kind: 'drop', crossingSec: 6 }
  const r = dropRelease(o)
  near(dropY(o, r - 0.01), DROP_UP_Y)
  near(dropY(o, r + 0.3), DROP_UP_Y - 0.5 * G * 0.09, 1e-9)
  near(dropY(o, r + DROP.fallSec), DROP_UP_Y - DROP.fall, 1e-9)
  near(dropY(o, o.crossingSec - DROP.window), DROP.laneY, 1e-9)
  let prev = Infinity
  for (let t = r; t <= o.crossingSec; t += 0.005) { const y = dropY(o, t); assert(y <= prev + 1e-9, 'never rises while falling'); prev = y }
  near(dropY(o, o.crossingSec + DROP.liftAt + DROP.liftSec + 0.1), DROP_UP_Y, 1e-9)
})
test('the hub: vane 0 points at the lane centre at its crossing; one turn per period', () => {
  for (const side of [-1, 1]) {
    const o = { kind: 'hub', crossingSec: 3, side, periodSec: 4.4 }
    const a = hubAngle(o, 3, 0), hx = side * HUB.x
    near(a, Math.atan2(EYE - HUB.y, -hx), 1e-9)
    near(Math.abs(hubAngle(o, 3 + 4.4, 0) - a), 2 * Math.PI, 1e-9)
  }
})

// ---------------------------------------------------------------- glass
test('fracture: 12-24 cells covering the sheet', () => {
  for (let s = 1; s < 60; s++) {
    const f = fracture(4.22, 2.56, (s % 7) / 7 * 4 - 2, (s % 5) / 5 * 2.4 - 1.2, s)
    assert(f.cells.length >= 12 && f.cells.length <= 24, 'cells ' + f.cells.length)
  }
})
test('fracture of a prism: every shard and crack stays inside its triangle outline', () => {
  const tri = [-2.11, -1.28, 2.11, -1.28, 0, 1.28] // counter-clockwise
  const inside = (x, y) => { for (let i = 0; i < 3; i++) { const j = (i + 1) % 3, dx = tri[j * 2] - tri[i * 2], dy = tri[j * 2 + 1] - tri[i * 2 + 1]; if (dx * (y - tri[i * 2 + 1]) - dy * (x - tri[i * 2]) < -1e-6 * Math.hypot(dx, dy)) return false } return true }
  for (let s = 1; s < 40; s++) {
    const f = fracture(4.22, 2.56, (s % 5) / 5 * 1.6 - 0.8, (s % 3) / 3 * 1.2 - 0.9, s, 7, 12, tri)
    assert(f.cells.length >= 6, 'cells ' + f.cells.length)
    for (const c of f.cells) for (let i = 0; i < c.pts.length; i += 2) assert(inside(c.pts[i], c.pts[i + 1]), 'shard outside the prism')
    for (const k of f.cracks) assert(inside(k[0], k[1]) && inside(k[2], k[3]), 'crack outside the prism')
  }
})

// ---------------------------------------------------------------- collisions
test('the physics constants of the brief: 1/120 s steps, a 0.075 m ball at 34 m/s, gravity 9.8', () => {
  near(STEP, 1 / 120); near(BALL_R, 0.075); near(LAUNCH_SPEED, 34); near(GRAVITY, 9.8); near(PLAYER_R, 0.24); near(EYE, 1.7)
})
test('swept sphere meets a pane at the right time and passes beside it', () => {
  const b = axisBox(0, 1.41, -10, 2.11, 1.28, 0.041)
  const h = sweepBox(0, 1.4, 0, 0, 1.4, -20, 0.075, b)
  assert(h); near(h.t, (10 - 0.041 - 0.075) / 20, 1e-9); assert.equal(h.nz, 1)
  assert.equal(sweepBox(3, 1.4, 0, 3, 1.4, -20, 0.075, b), null)
})
test('a turned box (pendulum blade, vane) is hit only along its length', () => {
  const b = zBox(0, 2.3, -5, Math.PI / 2, 1.2, 0.2, 0.05)
  assert(sweepBox(0, 1.5, 0, 0, 1.5, -10, 0.075, b))
  assert.equal(sweepBox(0.6, 2.3, 0, 0.6, 2.3, -10, 0.075, b), null)
})
test('moving colliders: a part is met where it is when the ball arrives, never where it was', () => {
  const local = [0, 0, 0]
  // a plate sliding across the lane during the step: it leaves the ball's line before the ball reaches its plane
  const gone0 = axisBox(0, 1.7, -0.3, 0.5, 0.5, 0.04), gone1 = axisBox(1.4, 1.7, -0.3, 0.5, 0.5, 0.04)
  assert.equal(sweepMoving(0, 1.7, 0, 0, 1.7, -34 * STEP, BALL_R, gone0, gone1, local), null, 'hit where it used to be')
  // and one sliding into the line: met
  const come0 = axisBox(-1.4, 1.7, -0.15, 0.5, 0.5, 0.04), come1 = axisBox(-0.2, 1.7, -0.15, 0.5, 0.5, 0.04)
  assert(sweepMoving(0, 1.7, 0, 0, 1.7, -34 * STEP, BALL_R, come0, come1, local), 'missed a plate that arrived')
  // a fast vane turning through a still ball's path is swept, not stepped over: the contact is on the blade
  const v0 = zBox(0, 1.7, -0.2, 0.9, 0.6, 0.05, 0.05), v1 = zBox(0, 1.7, -0.2, -0.9, 0.6, 0.05, 0.05)
  const h = sweepMoving(0, 1.7, 0, 0, 1.7, -0.4, BALL_R, v0, v1, local)
  assert(h, 'the blade swept through the ball'); assert(Math.abs(local[0]) <= 0.6 + BALL_R + 1e-9)
})
test('crystals: swept sphere against a sphere', () => {
  near(sweepSphere(0, 0, 0, 0, 0, -10, 0, 0, -5, 0.5), 0.45)
  assert.equal(sweepSphere(0, 0, 0, 0, 0, -10, 2, 0, -5, 0.5), null)
})
test('the player volume (0.24 m) collides with a closed wall, not with an open one', () => {
  const wall = axisBox(0, 2.5, -20, WALL_HALF_W + 0.15, 2.5, 0.15)
  assert(sphereBox(0, EYE, -20, PLAYER_R, wall))
  wall.cy = 2.5 + 5.35
  assert(!sphereBox(0, EYE, -20, PLAYER_R, wall))
})

// ---------------------------------------------------------------- gate walls
const mats = { std: o => new THREE.MeshStandardMaterial(o), shared: { uSkyTop: { value: new THREE.Color() }, uSkyHor: { value: new THREE.Color() } } }
test('the motion profile: measured acceleration, cruise, an active brake; monotonic, at rest at both ends', () => {
  near(profileAt(0), 0); near(profileAt(1), 1)
  let prev = 0, prevV = 0
  for (let x = 0.001; x <= 1; x += 0.001) { const p = profileAt(x); assert(p >= prev - 1e-12, 'monotonic'); prevV = p - prev; prev = p }
  assert(prevV < 1e-4, 'arrives at rest (no rebound)')
})
test('crystal walls open in the brief’s times, one way (no rebound), and never clear the corridor before their tiles move', () => {
  const rel = [['up', 1.35], ['down', 1.3], ['up', 1.4], ['down', 1.35], ['up', 1.3], ['up', 1.4], ['down', 1.5], ['up', 1.55]]
  assert.deepEqual(levels.gates.map(g => [g.release.dir, g.release.sec]), rel)
  // every wall's own choreography (demo, G01-G08, the entrance), both ways
  for (let kind = 0; kind <= 9; kind++) for (const [dir, sec] of [['up', 1.35], ['down', 1.5]]) {
    const w = new GateWall(mats, 100, kind, { dir, sec }, kind !== 9)
    assert(!w.verifyClear(), `closed blocks the corridor (${kind})`)
    assert.equal(w.solids.length, 1)
    assert.equal(w.offset, 0)
    let done = false
    void w.release(false).then(() => { done = true })
    const phases = []
    w.onPhase = p => phases.push(p)
    let t = 0, moveT = 0, prev = 0, clearAt = -1
    while (w.phase !== 'open') {
      w.update(STEP); t += STEP
      if (w.phase === 'move') moveT += STEP
      assert(w.openAmount() >= prev - 1e-12, 'one way, no rebound'); prev = w.openAmount()
      if (w.phase !== 'open' && clearAt < 0 && w.verifyClear()) clearAt = t
      assert(t < 4)
    }
    assert.deepEqual(phases, ['trace', 'unlatch', 'move', 'open'])
    near(moveT, sec, STEP + 1e-9)
    assert(clearAt < 0 || clearAt >= t - moveT - 1e-9, `not clear before the tiles move (${kind})`)
    assert(w.verifyClear(), 'open and at rest: clear')
    assert.equal(w.solids.length, 0)
    w.setClosed(); assert(!w.verifyClear()); w.setOpen(); assert(w.verifyClear())
    void done
  }
})

// ---------------------------------------------------------------- the course's bend
test("bend limits: each run's bank limit (4-9 degrees; 1.5 in comfort), pitch <= 2 degrees, crests <= 0.35 m, a level horizon with reduced motion, straight at every gate and through every chamber", () => {
  const b = new Bend(R)
  assert(MAX_BANK <= 9 * Math.PI / 180 + 1e-9 && MAX_PITCH <= 2 * Math.PI / 180 + 1e-9 && MAX_CREST <= 0.35)
  assert.equal(BANK_LIMITS.length, 7)
  let peak2 = 0
  for (let s = R.gateS[0]; s < R.gateS[7]; s += 0.5) {
    const k = R.runs.findIndex(r => s >= r.gateS && s < r.nextGateS)
    b.comfort = false; b.update(s, false)
    assert(Math.abs(b.roll) <= BANK_LIMITS[k] + 1e-12 && Math.abs(b.pitch) <= MAX_PITCH + 1e-12)
    if (k === 1) peak2 = Math.max(peak2, Math.abs(b.roll))
    b.comfort = true; b.update(s, false)
    assert(Math.abs(b.roll) <= COMFORT_BANK + 1e-12)
    b.comfort = false; b.update(s, true)
    assert.equal(b.roll, 0); assert.equal(b.pitch, 0)
  }
  assert(peak2 >= 5 * Math.PI / 180, 'Run 02 banks 5-9 degrees into its S-bends: ' + (peak2 * 180 / Math.PI).toFixed(1))
  for (const r of R.runs) if (r.chamber) for (const t of b.list) assert(t.b <= r.chamber.s0 - 5.9 || t.a >= r.chamber.s1 + 5.9, 'a bend in the chamber of ' + r.data.id)
  for (const t of b.list) if (t.ky > 0 || t.ky < 0) { /* crests checked below */ }
  // each crest's rise, measured from its foot (the offset table integrates the curvature as the shader does)
  const crests = b.list.filter(t => t.ky !== 0)
  for (let i = 0; i < crests.length; i += 3) {
    const foot = crests[i].a, end = crests[i + 2].b
    b.update(foot, false)
    let peak = 0
    for (let d = 0; d <= end - foot; d += 0.25) peak = Math.max(peak, Math.abs(b.at(d, 1)))
    assert(peak <= MAX_CREST + 0.01, 'crest ' + peak.toFixed(3))
  }
  // no curvature over a gate stop, the gate and the first metres past it
  for (const g of R.gateS) for (const t of b.list) assert(t.b <= g - GATE_STOP - 1 || t.a >= g + 6, 'bend at gate ' + g)
})

// ---------------------------------------------------------------- the chambers: rotations and gravity
test('every run has one hazard-free chamber between two obstacle groups, the run lengthened to fit it', () => {
  R.runs.forEach((r, k) => {
    const c = r.chamber
    assert(c, r.data.id + ' chamber')
    near(r.T, levels.runs[k].durationSec + chamberSec(c.m), 1e-9)
    near(c.t1 - c.t0, chamberSec(c.m), 1e-9)
    // no crossing inside the chamber or within 1 s of it; moving hazards stand only at their own crossings
    for (const o of r.obstacles) assert(o.crossingSec <= c.t0 - 1 || o.crossingSec >= c.t1 + 1, `${o.id} at ${o.crossingSec} near the chamber ${c.t0}-${c.t1}`)
    assert(c.t0 > 3 && c.t1 < r.T - 3, r.data.id + ' chamber inside the run')
    // the order of the obstacles is unchanged
    assert.deepEqual(r.obstacles.map(o => o.code).join(''), levels.runs[k].obstacles.map(o => o.code).join(''))
  })
})
test('rotation timings: 45 in 1.5-2 s, 90 in 2-3 s, 180 in 3-4 s, a full 360 roll in 5-6 s; the roll really turns a full circle', () => {
  const by = k => MANEUVERS.find(m => m.kind === k)
  const tilt = by('tilt'), side = by('side'), inv = by('invert'), roll = by('roll')
  near(tilt.angle, Math.PI / 4); assert(tilt.tin >= 1.5 && tilt.tin <= 2 && tilt.tout >= 1.5 && tilt.tout <= 2)
  near(side.angle, Math.PI / 2); assert(side.tin >= 2 && side.tin <= 3 && side.tout >= 2 && side.tout <= 3)
  near(inv.angle, Math.PI); assert(inv.tin >= 3 && inv.tin <= 4 && inv.tout >= 3 && inv.tout <= 4)
  near(roll.angle, 2 * Math.PI); assert(motionSec(roll) >= 5 && motionSec(roll) <= 6)
  // explicit roll angle: monotonic through the whole turn, reaching 2 pi (no shortest-path shortcut)
  let prev = -1
  for (let u = 0; u < chamberSec(roll); u += 0.01) { const a = poseAt(roll, u).roll; assert(a >= prev - 1e-9); prev = a }
  near(poseAt(roll, roll.pad + motionSec(roll) - 1e-6).roll, 2 * Math.PI, 1e-4)
  // a barrel roll never turns gravity
  for (let u = 0; u <= chamberSec(roll); u += 0.05) assert.equal(poseAt(roll, u).grav, 0)
})
test('every rotation is smooth (no jump in angle or angular speed) and back to level, at rest height, at both ends', () => {
  for (const m of MANEUVERS) {
    const C = chamberSec(m), h = 0.002
    let p0 = poseAt(m, 0).roll, w0 = 0
    for (let u = h; u <= C; u += h) {
      const p = poseAt(m, u).roll
      let d = p - p0
      d -= 2 * Math.PI * Math.round(d / (2 * Math.PI)) // the same attitude: a full turn is no jump
      const w = d / h
      assert(Math.abs(w - w0) < 0.05, `${m.kind} angular speed jumps at ${u.toFixed(3)}`)
      p0 = p; w0 = w
    }
    for (const u of [0, C]) { const p = poseAt(m, u); assert.equal(p.lift, 0); assert.equal(p.x, 0); near(p.roll % (2 * Math.PI), 0, 1e-9); assert.equal(p.grav, 0) }
  }
})
test('gravity: turned, never shortened (9.8 m/s^2 through every angle, never zero in the inversion); a ball falls toward the new floor', () => {
  const g = { x: 0, y: 0, z: 0 }
  for (let a = 0; a <= Math.PI * 2; a += 0.01) { gravityDir(a, g); near(Math.hypot(g.x, g.y, g.z), 1, 1e-12) }
  const inv = MANEUVERS.find(m => m.kind === 'invert')
  for (let u = 0; u <= chamberSec(inv); u += 0.01) { gravityDir(poseAt(inv, u).grav, g); assert(Math.hypot(g.x, g.y) > 0.999) }
  gravityDir(Math.PI / 2, g); near(g.x, 1, 1e-12); near(g.y, 0, 1e-12) // sideways: toward the right wall
  gravityDir(Math.PI, g); near(g.y, 1, 1e-12)                          // inverted: toward the roof
})

// ---------------------------------------------------------------- diagrams
const vtx = fig => { const l = k => fig.parts.find(p => p.t === 'line' && p.part === k); return [l('ab').a, l('ab').b, l('bc').b] }
const angleAt = (p, a, b) => { const u = [a[0] - p[0], a[1] - p[1]], v = [b[0] - p[0], b[1] - p[1]]; return Math.acos((u[0] * v[0] + u[1] * v[1]) / Math.hypot(...u) / Math.hypot(...v)) * 180 / Math.PI }
test('diagrams: every angle label matches the angle drawn, every arc sweeps its angle, every right-angle mark is 90°', () => {
  for (const [id, fig] of Object.entries(diagrams)) {
    const [A, B, C] = vtx(fig), V = [A, B, C]
    const interior = i => angleAt(V[i], V[(i + 1) % 3], V[(i + 2) % 3])
    near(interior(0) + interior(1) + interior(2), 180, 1e-6)
    for (const p of fig.parts) {
      if (p.t === 'text' && p.key === 'degValue' && typeof p.angle === 'number') near(interior(p.angle), p.n, 0.6)
      if (p.t === 'text') assert(p.size >= 16, id + ' label size')
      if (p.t === 'poly' && p.part === 'square') { const [a, c, b] = p.pts; near(angleAt(c, a, b), 90, 0.5) }
    }
  }
  // G06: the smaller triangle ABD is equilateral (60° at A) and x is the rest of the right angle at A
  const g6 = diagrams.g06, A = [110, 265], B = [110, 43], C = [494.51, 265], D = g6.parts.find(p => p.part === 'ad').b
  near(angleAt(A, B, D), 60, 0.3); near(angleAt(A, D, C), 30, 0.3)
  const arc = g6.parts.find(p => p.t === 'arc'); near(arc.sw, 30, 1e-9)
})
test('diagrams: side labels follow the drawn lengths (Gate 1 at one shared scale, the right triangles by Pythagoras)', () => {
  const len = (fig, k) => { const l = fig.parts.find(p => p.t === 'line' && p.part === k); return Math.hypot(l.b[0] - l.a[0], l.b[1] - l.a[1]) }
  const scale = []
  for (const id of ['g01-a', 'g01-b', 'g01-c']) for (const p of diagrams[id].parts) if (p.t === 'text' && p.key === 'cmValue') scale.push(len(diagrams[id], p.side) / p.n)
  for (const s of scale) near(s, scale[0], scale[0] * 0.02)
  for (const [id, legs] of [['g07', [6, 8]], ['g08', [5, 12]]]) {
    const f = diagrams[id], ls = ['ab', 'bc', 'ca'].map(k => len(f, k)).sort((a, b) => a - b)
    near(ls[0] / ls[1], legs[0] / legs[1], 0.02)
    near(ls[2] / ls[1], Math.hypot(...legs) / legs[1], 0.02)
  }
})

test('the aim leads moving glass with boxAt: it matches the collider update() builds at the same course time', () => {
  const m = { ...mats, glass: () => new THREE.ShaderMaterial({ uniforms: { uAlpha: { value: 1 }, uEdge: { value: null }, uPattern: { value: 0 } } }) }
  const kinds = new Set()
  for (const run of R.runs) for (const o of run.obstacles) {
    if (o.kind === 'pane' || kinds.has(o.kind)) continue
    kinds.add(o.kind)
    const ob = buildObstacle(o, m)
    for (const t of [-1.3, 0, 0.37, 1.9, 3.3]) {
      ob.update(t)
      for (const u of ob.units) {
        const b = ob.boxAt(u, t, {})
        for (const k of ['cx', 'cy', 'cz', 'ux', 'uy', 'vx', 'vy', 'hu', 'hv', 'hw']) near(b[k], u.box[k], 1e-9)
      }
    }
  }
  assert.deepEqual([...kinds].sort(), ['drop', 'hub', 'pendulum', 'shutter', 'sweeper'])
})

test("seeded looks: each play deals every family its own jewel (blues, cyans, teals, violets, ice; never pink, red, amber or mint), and plays differ", () => {
  for (const c of JEWEL_HUES) {
    const hsl = new THREE.Color(c).getHSL({}), h = hsl.h * 360
    assert(h >= 180 && h <= 275, c + ' hue ' + h.toFixed(0))
  }
  const deals = new Set()
  for (let seed = 1; seed <= 40; seed++) {
    const L = composeRuns(levels, seed)
    const hue = {}
    for (const r of L.runs) for (const o of r.obstacles) {
      assert(Number.isInteger(o.hue) && o.hue >= 0 && o.hue < JEWEL_HUES.length, seed + ' ' + o.kind + ' hue')
      if (o.kind in hue) assert.equal(hue[o.kind], o.hue, seed + ' one jewel per family')
      hue[o.kind] = o.hue
    }
    const jewels = FAMILIES.map(f => hue[f] >> 1)
    assert.equal(new Set(jewels).size, FAMILIES.length, seed + ' families share a jewel')
    deals.add(FAMILIES.map(f => hue[f]).join())
  }
  assert(deals.size >= 30, 'plays should look different: ' + deals.size + ' deals in 40 seeds')
})

// ---------------------------------------------------------------- machines in their space
// Every machine (and the practice pane and warm-up targets) is built and run through its motion: every vertex of every
// part stays inside the shell's outline (walls, floor, roof, chamfers) at every sample, no rib stands within reach of
// a machine (it replaces the rib with its own seam), no two machines share space, none reaches a gate's bulkhead, a
// chamber or a crystal, and no solid part ever touches the drone's path.
const SKIP = [R.entranceS, R.demoGateS, ...R.gateS, ...machineRibs(R)]
const RIBS = ribPositions(R, SKIP)
const machineMats = { ...mats, glass: () => new THREE.ShaderMaterial({ uniforms: { uAlpha: { value: 1 }, uEdge: { value: null }, uPattern: { value: 0 } } }) }
const _v = new THREE.Vector3()
/** walk a machine through times ts: check every vertex against the shell, return its world bounds (s along the course) */
function sweepMachine(ob, ts, label) {
  const b = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity, s0: Infinity, s1: -Infinity }
  const e = 0.006
  for (const t of ts) {
    ob.update(t)
    ob.group.updateMatrixWorld(true)
    ob.group.traverse(m => {
      if (!m.isMesh) return
      const pos = m.geometry.getAttribute('position')
      for (let i = 0; i < pos.count; i++) {
        _v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld)
        const s = -_v.z
        b.x0 = Math.min(b.x0, _v.x); b.x1 = Math.max(b.x1, _v.x); b.y0 = Math.min(b.y0, _v.y); b.y1 = Math.max(b.y1, _v.y)
        b.s0 = Math.min(b.s0, s); b.s1 = Math.max(b.s1, s)
        if (m.userData.seam) continue // the seam band is part of the shell
        const ok = Math.abs(_v.x) <= TUNNEL_HALF_W + e && _v.y >= FLOOR_Y - e && _v.y <= ROOF_Y + e && Math.abs(_v.x) + _v.y <= SHELL_DIAG + e
        assert(ok, `${label} pokes out of the shell at t=${t.toFixed(2)}: (${_v.x.toFixed(3)}, ${_v.y.toFixed(3)})`)
      }
    })
  }
  return b
}
test('machines: inside the shell through their whole motion, clear of every rib, the gates, the chambers, the crystals, each other and the drone', () => {
  const all = []
  const span = (c) => Array.from({ length: 101 }, (_, i) => c - 5 + i * 0.1)
  for (const run of R.runs) {
    run.obstacles.forEach((o, k) => {
      const pair = o.kind === 'shutter' && run.index === 3 ? run.obstacles.slice(0, k).filter(p => p.kind === 'shutter').length % 2 : 0
      const ob = buildObstacle(o, machineMats, pair)
      const b = sweepMachine(ob, span(o.crossingSec), o.id)
      all.push({ id: o.id, b, run })
      // the drone's path: no solid part within its volume (with a margin for the float) as it passes
      for (let t = o.crossingSec - 0.4; t <= o.crossingSec + 0.4; t += 0.01) {
        ob.update(t)
        const sd = run.gateS + runDistance(t, run.v, run.T)
        for (const sb of ob.solids) assert(!sphereBox(0, EYE, -sd, PLAYER_R + 0.06, sb), o.id + ' solid in the drone path at t=' + t.toFixed(2))
      }
      if (o.ribS !== undefined) assert(Math.abs(o.ribS - o.s) < RIB_CLEAR && !RIBS.includes(o.ribS), o.id + ' replaces its rib')
    })
  }
  const targets = [new Target('PRACTICE', R.practicePaneS, machineMats, 'practice'), ...R.warmS.map((s, i) => new Target('WARM' + i, s, machineMats, 'warm', [0, -0.7, 0.7, 0][i]))]
  for (const tg of targets) all.push({ id: tg.id, b: sweepMachine(tg, [0], tg.id), run: null })
  all.sort((a, b) => a.b.s0 - b.b.s0)
  for (let i = 0; i < all.length; i++) {
    const { id, b, run } = all[i]
    // no two machines (or their moving parts at any time) share a stretch of tunnel
    if (i > 0) assert(all[i - 1].b.s1 < b.s0 - 1, `${all[i - 1].id} and ${id} overlap`)
    // a rib's glass reaches 0.3 m and its feet 0.45 m either side of its seam: none within a machine's reach
    for (const rs of RIBS) assert(rs + 0.45 < b.s0 || rs - 0.45 > b.s1, `${id} meets the rib at ${rs}`)
    for (const g of R.gateS) assert(g + 1.5 < b.s0 || g - 1.5 > b.s1, `${id} reaches Gate at ${g}`)
    if (!run) continue
    if (run.chamber) assert(run.chamber.s0 - 0.5 > b.s1 || run.chamber.s1 + 0.5 < b.s0, id + ' reaches the chamber')
    for (const c of [...run.crystals, ...(run.boost ? [run.boost] : [])]) assert(c.s + 0.6 < b.s0 || c.s - 0.6 > b.s1, `${id} meets ${c.id}`)
  }
  assert.equal(all.length, R.runs.reduce((n, r) => n + r.obstacles.length, 0) + 5)
})
test('a machine within reach of a rib replaces it (and only then): ribNear', () => {
  near(ribNear(ENTRANCE_S + 7 * 20 + 1.0), ENTRANCE_S + 7 * 20)
  assert.equal(ribNear(ENTRANCE_S + 7 * 20 + 1.2), undefined)
  for (const s of machineRibs(R)) assert(!RIBS.includes(s))
})

test('bonus bank: three different options, one right answer checked by arithmetic, every word and drawing present', () => {
  const en = JSON.parse(readFileSync(new URL('../../locales/locales.json', import.meta.url))).en
  const figs = JSON.parse(readFileSync(new URL('../../js/src/content/diagrams.json', import.meta.url)))
  const say = o => en[o.key].replace('{n}', o.n)
  assert.equal(new Set(BONUS_BANK.map(q => q.id)).size, BONUS_BANK.length)
  for (const q of BONUS_BANK) {
    assert.equal(q.options.length, 3, q.id)
    assert(q.correctIndex >= 0 && q.correctIndex < 3, q.id)
    assert.equal(new Set(q.options.map(say)).size, 3, q.id + ' options must differ')
    for (const k of [q.question, ...q.hints, ...q.working, ...q.options.map(o => o.key)]) assert(k in en, q.id + ' missing locale key ' + k)
    assert(q.need >= 1 && q.need <= 8, q.id)
    if (q.diagram) {
      const f = figs[q.diagram]
      assert(f, 'missing diagram ' + q.diagram)
      assert(en[f.label], q.diagram + ' label')
      for (const k of ['ab', 'bc', 'ca']) assert(f.parts.some(p => p.t === 'line' && p.part === k), q.diagram + ' edge ' + k)
      for (const p of f.parts) if (p.t === 'text') assert(en[p.key], q.diagram + ' text key ' + p.key)
    }
    const g = bonusGate(q)
    assert.equal(g.correctIndex, q.correctIndex); assert.deepEqual(g.diagrams, q.diagram ? [q.diagram] : [])
  }
  const right = id => { const q = BONUS_BANK.find(x => x.id === id); return say(q.options[q.correctIndex]) }
  // equilateral: the one set of three equal sides
  for (const id of ['b1a', 'b1b']) {
    const q = BONUS_BANK.find(x => x.id === id)
    const eq = q.options.map(o => { const v = en[o.key].match(/\d+/g).map(Number); return v.length === 3 && v[0] === v[1] && v[1] === v[2] })
    assert.deepEqual(eq.map((x, i) => x === (i === q.correctIndex)), [true, true, true], id)
  }
  // the angle sum, measured on the drawing too (the two given angles are the drawn ones)
  const ang = (f, i) => { const L = f.parts.filter(p => p.t === 'line'); const P = [L[0].a, L[1].a, L[2].a]; const a = P[i], b = P[(i + 1) % 3], c = P[(i + 2) % 3]
    const u = [b[0] - a[0], b[1] - a[1]], v = [c[0] - a[0], c[1] - a[1]]
    return Math.acos((u[0] * v[0] + u[1] * v[1]) / Math.hypot(...u) / Math.hypot(...v)) * 180 / Math.PI }
  for (const [id, a, c] of [['b2a', 50, 60], ['b2b', 45, 75]]) {
    assert.equal(right(id), (180 - a - c) + '°')
    const f = figs[id]
    near(ang(f, 0), a, 0.05); near(ang(f, 2), c, 0.05); near(ang(f, 1), 180 - a - c, 0.05)
    assert.deepEqual(f.parts.filter(p => p.t === 'text' && p.key === 'degValue').map(p => p.n), [a, c])
  }
  assert.equal(right('b3a'), 3 * 8 + ' cm'); assert.equal(right('b3b'), 3 * 7 + ' cm')
  assert.equal(right('b4a'), Math.hypot(3, 4) + ' cm'); assert.equal(right('b4b'), Math.hypot(9, 12) + ' cm')
})

test('bonus selection: only taught skills, newest first, no repeat until the bank is used up', () => {
  for (let solved = 0; solved <= 8; solved++) {
    const asked = new Set()
    for (let i = 0; i < 12; i++) {
      const q = pickBonus(solved, asked)
      assert(q.need <= Math.max(1, solved), 'untaught skill at ' + solved)
      const open = BONUS_BANK.filter(x => x.need <= Math.max(1, solved))
      if (asked.size < open.length) assert(!asked.has(q.id), 'repeat before the bank ran out')
      asked.add(q.id)
    }
  }
  assert.equal(pickBonus(7, new Set()).need, 7)
  assert.equal(pickBonus(1, new Set()).need, 1)
})

test('bonus grant: exactly +10 or +15 in the run reserve, and a zero stock is no longer out', () => {
  const e = JSON.parse(readFileSync(new URL('../../js/src/content/levels.json', import.meta.url))).economy
  const r = startReserve(e, freshReserve(e))
  const b0 = r.snapshot().balls
  r.grant(BONUS.refill)
  assert.equal(r.snapshot().balls, b0 + 10)
  assert.equal(BONUS.refill, 10); assert.equal(BONUS.rescue, 15)
  assert(BONUS.lowMin === 1 && BONUS.lowMax === 5 && BONUS.wrongBeforeReveal === 2)
})

console.log(`PASS • ${n} engine tests (route, enclosure, the way out, teaching order x60 seeds, seeded looks, hazards, machines in their space, fracture, moving colliders, gate walls, bend, diagrams, chambers, bonus walls)`)
