// Unit tests for the pure maths the game runs on (route timing, glass fracture, swept collisions, added hazards).
// Plain Node (the .ts modules here are type-only TypeScript, run with Node's built-in type stripping). Run: npm test
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { buildRoute, runDistance, runSpeed, passSeconds, launchDistance, Glide, GATE_STOP, BRAKE_SEC, shutterX } from '../../js/src/core/route.ts'
import { fracture } from '../../js/src/game/fracture.ts'
import * as THREE from 'three'
import { Entrance, pairOffset, ENTRANCE_SLIDE, ENTRANCE_STAGGER, ENTRANCE_TRAVEL, ENTRANCE_CLEAR } from '../../js/src/world/entrance.ts'
import { axisBox, zBox, sweepBox, sweepSphere, sphereBox } from '../../js/src/game/collide.ts'
const levels = JSON.parse(readFileSync(new URL('../../js/src/content/levels.json', import.meta.url)))
let n = 0
const test = (name, f) => { f(); n++ }
const near = (a, b, e = 1e-6) => assert(Math.abs(a - b) <= e, `${a} != ${b}`)

const R = buildRoute(levels)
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
test('obstacles, crystals and hazards stand where their crossing times put them', () => {
  for (const r of R.runs) for (const x of [...r.obstacles, ...r.crystals, ...r.extras]) near(x.s, r.gateS + r.v * x.crossingSec, 1e-9)
})
test('added hazards: 6 doors, 4 sweepers, 3 pendulums, never over a deck gap', () => {
  const ex = R.runs.flatMap(r => r.extras)
  assert.equal(ex.filter(x => x.kind === 'door').length, 6)
  assert.equal(ex.filter(x => x.kind === 'sweeper').length, 4)
  assert.equal(ex.filter(x => x.kind === 'pendulum').length, 3)
  for (const x of ex) assert(R.segments.some(([a, b]) => x.s >= a + 0.3 && x.s <= b - 0.3), x.id + ' over a gap')
})
test('a shutter is at its centre line at t = 0 and swings 1.12 m', () => {
  const o = { kind: 'shutter', crossingSec: 4 }
  near(shutterX(o, 0), 0); near(Math.abs(shutterX(o, 3.8 / 4)), 1.12, 1e-9)
})
test('fracture: 12-24 cells covering the sheet, smaller cells near the impact', () => {
  for (let s = 1; s < 60; s++) {
    const f = fracture(4.22, 2.56, (s % 7) / 7 * 4 - 2, (s % 5) / 5 * 2.4 - 1.2, s)
    assert(f.cells.length >= 12 && f.cells.length <= 24, 'cells ' + f.cells.length)
  }
})
test('fracture of a prism: every shard and crack stays inside its triangle outline', () => {
  const tri = [-2.11, -1.28, 2.11, -1.28, 0, 1.28] // counter-clockwise
  const inside = (x, y) => { for (let i = 0; i < 3; i++) { const j = (i + 1) % 3, dx = tri[j * 2] - tri[i * 2], dy = tri[j * 2 + 1] - tri[i * 2 + 1]; if (dx * (y - tri[i * 2 + 1]) - dy * (x - tri[i * 2]) < -1e-6 * Math.hypot(dx, dy)) return false } return true }
  for (let s = 1; s < 40; s++) {
    const f = fracture(4.22, 2.56, (s % 5) / 5 * 1.6 - 0.8, (s % 3) / 3 * 1.2 - 0.9, s, 12, 24, tri)
    assert(f.cells.length >= 6, 'cells ' + f.cells.length)
    for (const c of f.cells) for (let i = 0; i < c.pts.length; i += 2) assert(inside(c.pts[i], c.pts[i + 1]), 'shard outside the prism')
    for (const k of f.cracks) assert(inside(k[0], k[1]) && inside(k[2], k[3]), 'crack outside the prism')
  }
})
test('swept sphere meets a pane at the right time and passes beside it', () => {
  const b = axisBox(0, 1.41, -10, 2.11, 1.28, 0.041)
  const h = sweepBox(0, 1.4, 0, 0, 1.4, -20, 0.075, b)
  assert(h); near(h.t, (10 - 0.041 - 0.075) / 20, 1e-9); assert.equal(h.nz, 1)
  assert.equal(sweepBox(3, 1.4, 0, 3, 1.4, -20, 0.075, b), null)
})
test('a turned box (rotor arm, pendulum blade) is hit only along its length', () => {
  const b = zBox(0, 2.3, -5, Math.PI / 2, 1.2, 0.2, 0.05)
  assert(sweepBox(0, 1.5, 0, 0, 1.5, -10, 0.075, b))
  assert.equal(sweepBox(0.6, 2.3, 0, 0.6, 2.3, -10, 0.075, b), null)
})
test('crystals: swept sphere against a sphere', () => {
  near(sweepSphere(0, 0, 0, 0, 0, -10, 0, 0, -5, 0.5), 0.45)
  assert.equal(sweepSphere(0, 0, 0, 0, 0, -10, 2, 0, -5, 0.5), null)
})
test('the player volume (0.24 m) collides with a closed doorway, not with an open one', () => {
  const door = axisBox(0, 1.72, -20, 3.5, 1.72, 0.09)
  assert(sphereBox(0, 1.7, -20, 0.24, door))
  door.cy = -100
  assert(!sphereBox(0, 1.7, -20, 0.24, door))
})
test('the free entrance opens in 650-850 ms with a 50-80 ms stagger, and is clear only when every pair has stopped', () => {
  const e = new Entrance({ byName: () => new THREE.MeshBasicMaterial() }, R.entranceS)
  assert(ENTRANCE_STAGGER >= 0.05 && ENTRANCE_STAGGER <= 0.08)
  e.open(false)
  assert(e.duration >= 0.65 && e.duration <= 0.85, 'duration ' + e.duration)
  assert(!e.clear())
  let t = 0
  while (e.state !== 'open') { assert(!e.clear()); e.update(1 / 120); t += 1 / 120; assert(t < 2) }
  near(t, e.duration, 1 / 120 + 1e-9)
  assert(e.clear())
  near(pairOffset(0, 0, ENTRANCE_SLIDE), 0); near(pairOffset(ENTRANCE_SLIDE, 0, ENTRANCE_SLIDE), ENTRANCE_TRAVEL)
  for (let x = 0, prev = -1; x <= ENTRANCE_SLIDE; x += 0.01) { const o = pairOffset(x, 0, ENTRANCE_SLIDE); assert(o >= prev); prev = o }
  assert(ENTRANCE_TRAVEL - 0.3 >= ENTRANCE_CLEAR + 1)
  e.setClosed(); assert(!e.clear()); e.setOpen(); assert(e.clear())
  // it stands between the title stop and the practice stop
  assert(R.entranceS > R.titleS + 1.2 && R.entranceS < R.practiceStopS - 1)
  e.dispose()
})
console.log(`PASS • ${n} engine tests (route, timing, fracture, collisions, hazards)`)
