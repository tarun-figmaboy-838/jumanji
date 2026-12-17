// Typed adapter for the one canonical level file (js/src/content/levels.json, from the kit). Words are keys into
// locales/locales.json; numbers are metres, seconds and balls.
import raw from '../content/levels.json'
import type { Economy, BoostKind } from '../game/reserve.mjs'

export type { Economy, BoostKind }
export interface OptionRef { key: string; n?: number }
export interface GateData {
  id: string; screen: number; slide: number; difficulty: 'easy' | 'medium' | 'hard'
  question: string; options: OptionRef[]; correctIndex: number; diagrams: string[]
  hints: [string, string]; success: string
}
export type ObstacleKind = 'pane' | 'shutter' | 'rotor'
export interface ObstacleData {
  kind: ObstacleKind; crossingSec: number; centerXM?: number; startDirection?: number; amplitudeM?: number
  periodSec?: number; arms?: number; hubXM?: number; hubYM?: number
}
export type ExtraKind = 'door' | 'sweeper' | 'pendulum'
/** hazards added to the kit's runs (doors, sweepers, pendulums); not counted in cleanHits */
export interface ExtraData { kind: ExtraKind; crossingSec: number; periodSec?: number; style?: number; variant?: number }
export type CrystalKind = 'kite' | 'twin' | 'star'
export interface CrystalData { id: string; kind: CrystalKind; crossingSec: number; xM: number; yM: number }
export interface BoostData { kind: BoostKind; crossingSec: number; xM: number; yM: number }
export interface RunData {
  id: string; screen: number; slide: number; name: string; afterGate: number; untilGate: number; instruction: string
  rangeSec: [number, number]; durationSec: number; speedMps: number; cleanHits: number
  obstacles: ObstacleData[]; crystals: CrystalData[]; boost?: BoostData; extras?: ExtraData[]
}
export interface Levels {
  intro: { screen: number; slide: number; key: string; voSec: number }[]
  gateInstruction: string
  gates: GateData[]
  runs: RunData[]
  completion: { title: string; line: string; voice: string; replay: string }
  economy: Economy
}
export const LEVELS = raw as unknown as Levels

/** The diagrams, bundled as text (only these twelve files), sanitised and scoped when mounted. */
const svgs = import.meta.glob('../content/diagrams/*.svg', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
export function diagramSource(file: string): string {
  const s = svgs['../content/diagrams/' + file]
  if (!s) throw new Error('Missing diagram ' + file)
  return s
}
