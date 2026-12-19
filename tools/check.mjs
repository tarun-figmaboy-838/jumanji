// The kit's content and rules check (Prism_Break/tools/check.mjs), adapted to this project: the level file is
// js/src/content/levels.json with words as keys, and the English lives in locales/locales.json. Run: npm test
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { startRun, fresh } from '../js/src/game/reserve.mjs'
const read = p => readFileSync(new URL('../' + p, import.meta.url))
const data = JSON.parse(read('js/src/content/levels.json'))
const en = JSON.parse(read('locales/locales.json')).en
const diagrams = JSON.parse(read('js/src/content/diagrams.json'))
const say = o => en[o.key].replace('{n}', o.n)
const { gates, runs, economy: e } = data
assert.deepEqual(gates.map(g => say(g.options[g.correctIndex])), ['A', 'A', 'B', '70°', '27 cm', '30°', '10 cm', '12 cm'])
assert.deepEqual(gates.map(g => g.difficulty), ['easy', 'easy', 'easy', 'medium', 'medium', 'hard', 'hard', 'hard'])
assert.deepEqual(gates.map(g => g.screen), [5, 7, 9, 11, 13, 15, 17, 19])
assert.deepEqual(runs.map(r => r.screen), [6, 8, 10, 12, 14, 16, 18])
assert.deepEqual(gates[0].lengthsCm.filter(([l, r, b]) => l === r && r === b), [[5, 5, 5]])
for (const angles of gates[1].anglesDeg) assert.equal(angles.reduce((x, y) => x + y), 180)
assert.deepEqual(gates[1].anglesDeg.map(a => new Set(a).size), [2, 3, 3])
assert.equal((180 - 40) / 2, 70); assert.equal(9 * 3, 27); assert.equal(90 - 60, 30)
assert.equal(Math.hypot(6, 8), 10); assert.equal(Math.sqrt(13 ** 2 - 5 ** 2), 12)
assert.equal(gates.flatMap(g => g.diagrams).length, 12)
for (const g of gates) {
  assert.equal(g.options.length, 3)
  assert.equal(g.hints.length, 2)
  for (const k of [g.question, ...g.hints, g.success, ...g.options.map(o => o.key)]) assert(k in en, 'missing locale key ' + k)
  for (const d of g.diagrams) {
    const fig = diagrams[d]
    assert(fig, 'missing diagram ' + d)
    for (const k of ['ab', 'bc', 'ca']) assert(fig.parts.some(p => p.t === 'line' && p.part === k), d + ' needs edge ' + k)
    assert(en[fig.label], d + ' label key ' + fig.label)
    for (const p of fig.parts) if (p.t === 'text') assert(en[p.key], d + ' text key ' + p.key)
  }
}
// narration: the 36 lines of the kit's voice script, each recorded locally
assert.equal(read('tools/voice-script.csv').toString().trim().split('\n').length, 37)
const voiced = ['s02Mission', 's03Practice', 's04Demo', ...[1, 2, 3, 4, 5, 6, 7, 8].flatMap(n => ['Question', 'Hint1', 'Hint2', 'Success'].map(p => 'g' + n + p)), 's20Voice']
assert.equal(voiced.length, 36)
for (const k of voiced) { assert(k in en, k); assert(existsSync(new URL('../assets/VO/en/' + k + '.m4a', import.meta.url)), 'missing clip ' + k) }
const gems = runs.flatMap(r => r.crystals)
assert.equal(new Set(gems.map(c => c.id)).size, gems.length)
for (const r of runs) {
  assert.equal(r.cleanHits, r.obstacles.reduce((sum, o) => sum + (o.arms || 1), 0))
  assert(r.durationSec >= r.rangeSec[0] && r.durationSec <= r.rangeSec[1])
  for (const x of [...r.obstacles, ...r.crystals, ...(r.boost ? [r.boost] : []), ...(r.extras || [])]) assert(x.crossingSec > 0 && x.crossingSec <= r.durationSec - 1.8 + 1e-6)
  // added hazards keep a full second clear of the kit's obstacles
  for (const x of r.extras || []) for (const o of r.obstacles) assert(Math.abs(x.crossingSec - o.crossingSec) >= 1, r.id + ' ' + x.kind)
}
// every door puzzle appears, each run introducing its own first
assert.deepEqual([...new Set(runs.flatMap(r => (r.extras || []).filter(x => x.kind === 'door').map(x => x.style)))], [0, 1, 3, 4, 5, 2])
// long journeys: every run holds more obstacles than the one before, and more glass to break (kit hits + one per
// sweeper/pendulum + every door lock); obstacles never closer than 1.4 s
const LOCKS = [1, 2, 4, 2, 2, 2]
const count = r => r.obstacles.length + (r.extras || []).length
const glass = r => r.cleanHits + (r.extras || []).reduce((n, x) => n + (x.kind === 'door' ? LOCKS[x.style] : 1), 0)
for (let i = 0; i < runs.length; i++) {
  assert(count(runs[i]) >= 8, runs[i].id + ' too few obstacles')
  if (i) { assert(count(runs[i]) > count(runs[i - 1])); assert(glass(runs[i]) > glass(runs[i - 1])) }
  const t = [...runs[i].obstacles, ...(runs[i].extras || [])].map(x => x.crossingSec).sort((a, b) => a - b)
  for (let j = 1; j < t.length; j++) assert(t[j] - t[j - 1] >= 1.4, runs[i].id + ' obstacles too close at ' + t[j])
}
for (let i = 1; i < runs.length; i++) assert(runs[i].speedMps >= runs[i - 1].speedMps)
let stock = fresh(e)
assert.equal(stock.balls, 25)
let r = startRun(e, stock)
assert.equal(r.fire(0).count, 1)
assert.equal(r.fire(.05), null)
assert.equal(r.snapshot().balls, 24)
gems.forEach((c, i) => {
  assert.equal(r.crystal(c), e.crystalRewards[c.kind])
  assert.equal(r.crystal(c), 0)
  assert.equal(r.volleySize(), Math.min(e.maxVolley, 1 + Math.floor((i + 1) / e.comboStep)))
})
let before = r.snapshot().balls
assert.equal(r.fire(1).count, 5)
assert.equal(r.snapshot().balls, before - 1)
assert.equal(r.crash('a', 1), 10)
assert.equal(r.crash('b', 1.5), 0)
assert.equal(r.crash('a', 2), 0)
assert.equal(r.crash('c', 2), 10)
assert.equal(r.volleySize(), 1)
const e0 = { ...e, runStartFloor: 0 } // the kit's own rules, without the run start top-up
r = startRun(e0, { ...stock, balls: 1 })
r.fire(0)
assert(!r.exhausted(1))
assert.equal(r.fire(.2), null)
r.crystal(gems[0])
assert(!r.exhausted(0))
assert.equal(r.crash('last', 1), 3)
assert(r.exhausted(0))
assert.equal(startRun(e0, r.snapshot(), true).snapshot().balls, 12)
assert.equal(startRun(e, r.snapshot()).snapshot().balls, e.runStartFloor)
r = startRun(e, { ...stock, streak: 10 })
r.crystal(gems[0], false)
assert.equal(r.volleySize(), 1)
assert.equal(r.crystal(gems[0]), 0)
for (const kind of ['focus', 'burst', 'flow']) {
  r = startRun(e, { ...stock, streak: 20 })
  assert(r.collect('one', kind))
  assert(!r.collect('second', kind))
  assert(r.activate())
  assert(!r.activate())
  assert.deepEqual(r.fire(0), { count: kind === 'burst' ? 1 : 3, mode: kind, spent: kind === 'flow' ? 0 : 1 })
  r.tick(2)
  r = startRun(e, r.snapshot())
  assert.equal(r.snapshot().remaining, 3)
  r.tick(3)
  assert.equal(r.snapshot().active, null)
}
// Each item is hit separately. No bonus is activated. This checks accounting only (kit obstacles only).
let ideal = fresh(e), noRefill = fresh(e)
for (const level of runs) {
  const a = startRun(e, ideal), b = startRun(e, noRefill)
  let now = 0
  for (const c of level.crystals) { assert(a.fire(now++)); a.crystal(c) }
  for (let i = 0; i < level.cleanHits; i++) { assert(a.fire(now)); assert(b.fire(now++)) }
  if (level.boost) assert(a.fire(now++))
  ideal = a.snapshot()
  noRefill = b.snapshot()
}
// a player who takes every crystal ends rich; one who takes none still starts every run with the floor
assert(ideal.balls > 200)
assert.equal(noRefill.balls, e.runStartFloor - runs[runs.length - 1].cleanHits)
for (const file of ['gate', 'track', 'pane', 'arm', 'kite', 'twin', 'star', 'reward']) {
  const bin = read('assets/models/' + file + '.glb')
  assert.equal(bin.readUInt32LE(0), 0x46546c67)
  assert.equal(bin.readUInt32LE(4), 2)
  assert.equal(bin.readUInt32LE(8), bin.length)
  const jsonSize = bin.readUInt32LE(12)
  const gl = JSON.parse(bin.subarray(20, 20 + jsonSize).toString())
  assert(gl.meshes.length > 0)
  if (file === 'gate') {
    assert.deepEqual(gl.animations.map(a => a.name).sort(), ['DoorLeft', 'DoorRight'])
    for (const clip of gl.animations) {
      const sampler = clip.samplers[0]
      assert.equal(gl.accessors[sampler.input].max[0], .6)
      const ac = gl.accessors[sampler.output], bv = gl.bufferViews[ac.bufferView]
      const last = bin.readFloatLE(28 + jsonSize + (bv.byteOffset || 0) + (ac.byteOffset || 0) + (ac.count - 1) * 12)
      assert(Math.abs(last - (clip.name === 'DoorLeft' ? -3.64 : 3.64)) < 1e-5)
    }
  }
}
console.log(`PASS • 8 gates / 7 runs / 12 CSS diagrams / 36 recorded VO lines / ${gems.length} crystals / 8 GLBs / 6 door puzzles / obstacles per run ${runs.map(count).join('-')}`)
console.log('PASS • ammo, cooldown, last shot rescue, crash immunity, combos, retry, boosts')
console.log('Reserve in clean single-hit accounting cases =', ideal.balls, 'with crystals and boost shots,', noRefill.balls, 'without either.')
