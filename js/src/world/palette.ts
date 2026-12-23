// The brief's palette and the tunnel's zones. Navy, graphite and cobalt build the structure; cyan and violet are
// light; white is text and glints. Mint is earned only (a right answer, a reward); amber marks a recoverable mistake.
// Every zone of the tunnel (the opening stretch, the seven runs, the exit) has its own light, blended across each
// gate so the lighting never cuts.
import type { RouteLayout } from '../core/route.ts'

export const COL = {
  navy: '#061329', graphite: '#142D47', cobalt: '#154F91', cyan: '#65E8FF', violet: '#998BFF', white: '#F1FAFF',
  mint: '#77F5C1', amber: '#FFC875',
} as const

export interface Zone {
  /** thick translucent rib glass */
  rib: string
  /** fixtures: light bars, rails, edge lines */
  light: string
  /** a second light for bay strips (depth) */
  bay: string
  /** the air: fog and the far end of the sightline */
  fog: string
  /** ambient sky / ground for the hemisphere light */
  amb: string; ground: string
  /** reflections on glass (top, horizon) */
  reflTop: string; reflHor: string
}
export const ZONES: Zone[] = [
  // the opening stretch, practice, demo gate and warm-up: deep cyan to violet space (reference I1)
  { rib: '#1E5FA8', light: '#65E8FF', bay: '#998BFF', fog: '#071733', amb: '#5C8FD6', ground: '#0B1A36', reflTop: '#9FEFFF', reflHor: '#22356E' },
  // Run 01: a cobalt corridor
  { rib: '#154F91', light: '#8FEFFF', bay: '#65E8FF', fog: '#06152E', amb: '#4E86CC', ground: '#081830', reflTop: '#A8F2FF', reflHor: '#1B3A6E' },
  // Run 02: cobalt with violet bays
  { rib: '#24509E', light: '#65E8FF', bay: '#998BFF', fog: '#08142F', amb: '#5A7FD0', ground: '#0A1634', reflTop: '#A0E8FF', reflHor: '#262F6E' },
  // Run 03: a pale violet bay
  { rib: '#6A5FD0', light: '#D2CCFF', bay: '#998BFF', fog: '#110F33', amb: '#8A80E0', ground: '#120F30', reflTop: '#E2DDFF', reflHor: '#352D7A' },
  // Run 04: deep cyan depth
  { rib: '#17679A', light: '#65E8FF', bay: '#3FC9E8', fog: '#051B30', amb: '#4C9CC8', ground: '#06182C', reflTop: '#A6F4FF', reflHor: '#15406A' },
  // Run 05: violet and cyan
  { rib: '#3A4CB4', light: '#998BFF', bay: '#65E8FF', fog: '#0D1338', amb: '#7178D8', ground: '#0D1234', reflTop: '#C8C2FF', reflHor: '#2A2F78' },
  // Run 06: the benchmark, cobalt and white
  { rib: '#154F91', light: '#F1FAFF', bay: '#65E8FF', fog: '#07162E', amb: '#6A96D2', ground: '#091830', reflTop: '#F1FAFF', reflHor: '#1E3C70' },
  // Run 07: ice blue with violet depth
  { rib: '#3F8FD8', light: '#DDF6FF', bay: '#998BFF', fog: '#16153F', amb: '#8FB4E6', ground: '#141538', reflTop: '#E8FAFF', reflHor: '#3A3480' },
  // the exit: brighter and enclosed
  { rib: '#4FA2E8', light: '#F1FAFF', bay: '#9FE6FF', fog: '#1C3A6A', amb: '#C4E2FF', ground: '#1E3358', reflTop: '#FFFFFF', reflHor: '#6E9AD0' },
]

/** zones a, b and the blend k between them at distance s: each gate wall blends over 6 m either side of its plane */
export function zoneAt(route: RouteLayout, s: number): { a: number; b: number; k: number } {
  const g = route.gateS
  for (let i = 0; i < g.length; i++) {
    const d = s - g[i]
    if (d < -6) return { a: i, b: i, k: 0 }
    if (d <= 6) { const x = (d + 6) / 12; return { a: i, b: i + 1, k: x * x * (3 - 2 * x) } }
  }
  return { a: 8, b: 8, k: 0 }
}
