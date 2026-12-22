// Typed adapter for the one canonical level file (js/src/content/levels.json, from the kit). Words are keys into
// locales/locales.json; numbers are metres, seconds and balls.
import raw from '../content/levels.json'
import { composeRuns } from './runs.ts'
import type { Economy, BoostKind } from '../game/reserve.mjs'

export type { Economy, BoostKind }
export interface OptionRef { key: string; n?: number }
export interface GateData {
  id: string; screen: number; slide: number; difficulty: 'easy' | 'medium' | 'hard'
  question: string; options: OptionRef[]; correctIndex: number; diagrams: string[]
  hints: [string, string]
}
/** a right answer is met with praise only, in turn (never the working) */
export const PRAISE = ['fbWellDone', 'fbAmazing', 'fbGreatJob'] as const
export type ObstacleKind = 'pane' | 'shutter' | 'rotor'
export interface ObstacleData {
  kind: ObstacleKind; crossingSec: number; centerXM?: number; startDirection?: number; amplitudeM?: number
  periodSec?: number; arms?: number; hubXM?: number; hubYM?: number
  /** which of three machine builds it wears (visual only); drawn at random for every play */
  look?: number
}
export type ExtraKind = 'sweeper' | 'pendulum' | 'roller'
/** hazards added to the kit's runs (sweepers, pendulums, rollers); not counted in cleanHits */
export interface ExtraData { kind: ExtraKind; crossingSec: number; periodSec?: number; variant?: number; look?: number }
export type CrystalKind = 'kite' | 'twin' | 'star'
export interface CrystalData { id: string; kind: CrystalKind; crossingSec: number; xM: number; yM: number }
export interface BoostData { kind: BoostKind; crossingSec: number; xM: number; yM: number }
export interface RunData {
  id: string; screen: number; slide: number; afterGate: number; untilGate: number
  rangeSec: [number, number]; durationSec: number; speedMps: number; cleanHits: number
  obstacles: ObstacleData[]; crystals: CrystalData[]; boost?: BoostData; extras?: ExtraData[]
}
export interface Levels {
  intro: { screen: number; slide: number; key: string; voSec: number }[]
  gates: GateData[]
  runs: RunData[]
  completion: { title: string; line: string; voice: string; replay: string }
  economy: Economy
}
/** the runs' layout seed: ?seed=N for a repeatable layout (testing), else a fresh one every time the game loads */
const asked = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('seed') : null
export const RUN_SEED = asked !== null && asked !== '' && Number.isFinite(Number(asked)) ? Number(asked) : Math.floor(Math.random() * 2 ** 31)
/** the level file, with every run between the gates composed fresh for this play (see core/runs.ts) */
export const LEVELS = composeRuns(raw as unknown as Levels, RUN_SEED)

