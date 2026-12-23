// Typed adapter for the one canonical level file (js/src/content/levels.json). Words are keys into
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
  /** the compact working shown once the answer is confirmed (one or two lines, keys) */
  working: string[]
  /** how the wall clears: its tiles drift up or down as they leave, and over how long (s) */
  release: { dir: 'up' | 'down'; sec: number }
  /** how it is answered: the three round keys (the default), or 'shoot': the player shoots the right drawing itself */
  answer?: 'keys' | 'shoot'
}
/** a right answer is met with praise in turn (the working appears beside it, never instead of it) */
export const PRAISE = ['fbWellDone', 'fbAmazing', 'fbGreatJob'] as const

/** the six obstacle families of the brief:
 *  pane    C/L/R: a central magnetic membrane or a left / right cantilever (glass across the lane, dark clamp)
 *  shutter S: an overhead magnetic carriage sliding a bevelled plate across the lane
 *  sweeper V: a translucent wedge travelling vertically in two synced guide shoes
 *  pendulum P: a faceted triangular mass on a visible pivot
 *  drop    D: a latched gravity carriage that falls 1.2 m into the lane and brakes
 *  hub     H: two opposed vanes on a fixed side hub, each breakable on its own */
export type ObstacleKind = 'pane' | 'shutter' | 'sweeper' | 'pendulum' | 'drop' | 'hub'
export interface ObstacleData {
  kind: ObstacleKind
  /** run seconds at which it stands across the lane (t = 0 at the gate plane) */
  crossingSec: number
  /** the brief's family letter (C L R S V P D H) */
  code: string
  /** panes: -1 left cantilever, 0 central membrane, 1 right cantilever; hubs: the wall the hub stands on */
  side?: number
  /** a full-width sacrificial sheet (Run 06's central panes) */
  full?: boolean
  startDirection?: number; amplitudeM?: number; periodSec?: number
  /** breakable parts (two vanes on a hub, else one) */
  arms?: number
  /** which cosmetic build it wears (seeded: its glass's cut and outline, its mount's details) */
  look?: number
  /** which jewel of the obstacle palette its family wears this play (seeded: one per family, so the families read
   *  apart at a glance and every load looks different) */
  hue?: number
}
export type CrystalKind = 'kite' | 'twin' | 'star'
export interface CrystalData { id: string; kind: CrystalKind; crossingSec: number; xM: number; yM: number }
export interface BoostData { kind: BoostKind; crossingSec: number; xM: number; yM: number }
export interface RunData {
  id: string; screen: number; slide: number; afterGate: number; untilGate: number
  rangeSec: [number, number]; durationSec: number; speedMps: number; cleanHits: number
  /** the brief's order of families, as letters */
  order: string
  obstacles: ObstacleData[]; crystals: CrystalData[]; boost?: BoostData
}
export interface Levels {
  intro: { screen: number; slide: number; key: string; voSec: number }[]
  gates: GateData[]
  runs: RunData[]
  completion: { title: string; line: string; voice: string; replay: string }
  economy: Economy
}
/** the cosmetic seed: ?seed=N for a repeatable look (testing), else a fresh one every time the game loads. The
 *  teaching order, spacing and timing never depend on it */
const asked = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('seed') : null
export const RUN_SEED = asked !== null && asked !== '' && Number.isFinite(Number(asked)) ? Number(asked) : Math.floor(Math.random() * 2 ** 31)
/** the level file, with every run between the gates composed for this play (see core/runs.ts) */
export const LEVELS = composeRuns(raw as unknown as Levels, RUN_SEED)
