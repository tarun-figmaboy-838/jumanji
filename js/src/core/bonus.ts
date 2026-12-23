// The optional bonus walls: an ad-free learning reward inside a run. One configurable object holds the numbers; the
// question bank holds verified questions on skills already taught (each with exactly one right answer), never a
// main gate's question and never a later gate's skill. Pure data and selection: the Node checks use it too.
import type { GateData, OptionRef } from './data.ts'

/** the suggested starting values (the brief): +10 balls for a low-ammo refill, 15 from zero for a rescue; the offer
 *  shows at 1-5 balls; one refill and one rescue per run attempt */
export const BONUS = { refill: 10, rescue: 15, lowMin: 1, lowMax: 5, wrongBeforeReveal: 2 } as const

export interface BonusQ {
  id: string
  /** gates that must be solved before it can be asked (its skill's gate) */
  need: number
  question: string
  options: OptionRef[]
  correctIndex: number
  /** one engraved drawing, or none */
  diagram: string | null
  hints: [string, string]
  working: string[]
}

const cm = (n: number): OptionRef => ({ key: 'cmValue', n })
const deg = (n: number): OptionRef => ({ key: 'degValue', n })

export const BONUS_BANK: BonusQ[] = [
  // Gate 1: equilateral triangles (three equal sides)
  { id: 'b1a', need: 1, question: 'b1aQuestion', options: [{ key: 'b1aOptA' }, { key: 'b1aOptB' }, { key: 'b1aOptC' }], correctIndex: 1, diagram: null, hints: ['b1Hint1', 'b1Hint2'], working: ['b1aWork'] },
  { id: 'b1b', need: 1, question: 'b1aQuestion', options: [{ key: 'b1bOptA' }, { key: 'b1bOptB' }, { key: 'b1bOptC' }], correctIndex: 2, diagram: null, hints: ['b1Hint1', 'b1Hint2'], working: ['b1bWork'] },
  // Gate 4: the angles of a triangle add up to 180 degrees
  { id: 'b2a', need: 4, question: 'b2Question', options: [deg(70), deg(80), deg(110)], correctIndex: 0, diagram: 'b2a', hints: ['b2Hint1', 'b2aHint2'], working: ['b2aWork'] },
  { id: 'b2b', need: 4, question: 'b2Question', options: [deg(50), deg(120), deg(60)], correctIndex: 2, diagram: 'b2b', hints: ['b2Hint1', 'b2bHint2'], working: ['b2bWork'] },
  // Gate 5: the perimeter of an equilateral triangle
  { id: 'b3a', need: 5, question: 'b3Question', options: [cm(16), cm(32), cm(24)], correctIndex: 2, diagram: 'b3a', hints: ['b3Hint1', 'b3aHint2'], working: ['b3aWork'] },
  { id: 'b3b', need: 5, question: 'b3Question', options: [cm(21), cm(14), cm(28)], correctIndex: 0, diagram: 'b3b', hints: ['b3Hint1', 'b3bHint2'], working: ['b3bWork'] },
  // Gate 7: the hypotenuse from the two legs (Pythagoras)
  { id: 'b4a', need: 7, question: 'b4Question', options: [cm(7), cm(5), cm(6)], correctIndex: 1, diagram: 'b4a', hints: ['b4Hint1', 'b4aHint2'], working: ['b4aWork'] },
  { id: 'b4b', need: 7, question: 'b4Question', options: [cm(21), cm(15), cm(17)], correctIndex: 1, diagram: 'b4b', hints: ['b4Hint1', 'b4bHint2'], working: ['b4bWork'] },
]

/** the next question for a player who has solved `solved` gates: the newest skill first, never one already asked
 *  this attempt while another is left (the bank starts over when every one has been asked) */
export function pickBonus(solved: number, asked: ReadonlySet<string>): BonusQ {
  const open = BONUS_BANK.filter(q => q.need <= Math.max(1, solved))
  const fresh = open.filter(q => !asked.has(q.id))
  const pool = fresh.length ? fresh : open
  const top = Math.max(...pool.map(q => q.need))
  return pool.find(q => q.need === top)!
}

/** a bonus question in the shape the gate wall's overlay draws */
export function bonusGate(q: BonusQ): GateData {
  return {
    id: q.id, screen: 0, slide: 0, difficulty: 'easy', question: q.question, options: q.options, correctIndex: q.correctIndex,
    diagrams: q.diagram ? [q.diagram] : [], hints: q.hints, working: q.working, release: { dir: 'up', sec: 1.2 },
  }
}
