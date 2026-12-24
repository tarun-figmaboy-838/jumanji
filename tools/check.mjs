// The kit's content and rules check (Prism_Break/tools/check.mjs), adapted to this project: the level file is
// js/src/content/levels.json with words as keys, and the English lives in locales/locales.json. Run: npm test
import assert from 'node:assert/strict'
import { readFileSync, existsSync, readdirSync } from 'node:fs'
import { startRun, fresh } from '../js/src/game/reserve.mjs'
const read = p => readFileSync(new URL('../' + p, import.meta.url))
const data = JSON.parse(read('js/src/content/levels.json'))
const en = JSON.parse(read('locales/locales.json')).en
const diagrams = JSON.parse(read('js/src/content/diagrams.json'))
const say = o => en[o.key].replace('{n}', o.n)
const { gates, runs, economy: e } = data
assert.deepEqual(gates.map(g => say(g.options[g.correctIndex])), ['A', 'A', 'B', '70°', '27 cm', '10 cm', '12 cm', '30°'])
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
  for (const k of [g.question, ...g.hints, ...g.options.map(o => o.key)]) assert(k in en, 'missing locale key ' + k)
  for (const d of g.diagrams) {
    const fig = diagrams[d]
    assert(fig, 'missing diagram ' + d)
    for (const k of ['ab', 'bc', 'ca']) assert(fig.parts.some(p => p.t === 'line' && p.part === k), d + ' needs edge ' + k)
    assert(en[fig.label], d + ' label key ' + fig.label)
    for (const p of fig.parts) if (p.t === 'text') assert(en[p.key], d + ' text key ' + p.key)
  }
}
// narration: the 30 clips the game plays, each recorded locally, then the opening story's 8 lines still to be recorded
// (Pip, the whisper and the gate system: spoken by the device's own voice with captions until then); the voice script
// lists exactly these, in order (a right answer earns nothing, so the demo gate no longer announces a reward)
const voiced = ['s03Practice', 's04Demo', ...[1, 2, 3, 4, 5, 6, 7, 8].flatMap(n => ['Question', 'Hint1', 'Hint2'].map(p => 'g' + n + p)), 'fbWellDone', 'fbAmazing', 'fbGreatJob', 's20Voice']
const pending = ['introPipScan', 'introPipRock', 'introPipFound', 'introPipFoundMe', 'introPipWorld', 'introPipThanks', 'introGates', 'introPipAim']
assert.equal(voiced.length, 30)
const script = read('tools/voice-script.csv').toString().trim().split('\n').slice(1).map(l => l.split(',')[0])
assert.deepEqual(script, [...voiced, ...pending], 'tools/voice-script.csv must list the 30 runtime clips, then the 8 opening lines')
for (const k of pending) assert(k in en, 'missing locale key ' + k)
assert(!('s02Mission' in en), 'the old mission line is gone (the gate system speaks introGates)')
// no reward clip or line is left behind, and every clip on disk is one the game plays
assert(!('s04Reward' in en), 'the demo reward line is gone')
for (const f of readdirSync(new URL('../assets/VO/en/', import.meta.url)).filter(f => /\.(m4a|webm|mp3|ogg)$/.test(f))) assert(voiced.includes(f.replace(/\.\w+$/, '')), 'unused clip ' + f)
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
// long journeys: every run holds more obstacles than the one before (14 up to 26), and more glass to break (kit hits + one per
// sweeper/pendulum); obstacles never closer than 1.4 s
const count = r => r.obstacles.length + (r.extras || []).length
const glass = r => r.cleanHits + (r.extras || []).length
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
assert.equal(r.snapshot().balls, Math.max(25, e.runStartFloor) - 1) // a run starts with at least the floor
gems.forEach((c, i) => {
  assert.equal(r.crystal(c), e.crystalRewards[c.kind])
  assert.equal(r.crystal(c), 0)
  assert.equal(r.volleySize(), Math.min(e.maxVolley, 1 + Math.floor((i + 1) / e.comboStep)))
})
let before = r.snapshot().balls
assert.equal(r.fire(1).count, 5)
assert.equal(r.snapshot().balls, before - 1)
// a crash costs 5 balls (lowered from the kit's 10), then a second of immunity; the same obstacle never twice
assert.equal(e.collisionCost, 5)
assert.equal(r.crash('a', 1), 5)
assert.equal(r.crash('b', 1.5), 0)
assert.equal(r.crash('a', 2), 0)
assert.equal(r.crash('c', 2), 5)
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
  assert.deepEqual(r.fire(0), { count: kind === 'burst' ? 1 : Math.min(e.maxVolley, 1 + Math.floor(20 / e.comboStep)), mode: kind, spent: kind === 'flow' ? 0 : 1 })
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
for (const file of ['kite', 'twin', 'star']) {
  const bin = read('assets/models/' + file + '.glb')
  assert.equal(bin.readUInt32LE(0), 0x46546c67)
  assert.equal(bin.readUInt32LE(4), 2)
  assert.equal(bin.readUInt32LE(8), bin.length)
  const jsonSize = bin.readUInt32LE(12)
  const gl = JSON.parse(bin.subarray(20, 20 + jsonSize).toString())
  assert(gl.meshes.length > 0)
}
console.log(`PASS • 8 gates / 7 runs / 12 CSS diagrams / ${voiced.length} recorded VO lines / ${gems.length} crystals / 4 GLBs / obstacles per run ${runs.map(count).join('-')}`)
console.log('PASS • ammo, cooldown, last shot rescue, crash immunity, combos, retry, boosts')
console.log('Reserve in clean single-hit accounting cases =', ideal.balls, 'with crystals and boost shots,', noRefill.balls, 'without either.')
