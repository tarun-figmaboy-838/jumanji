// Types for the kit's engine-independent ball rules (reserve.mjs, the one canonical copy).
export interface Economy {
  startBalls: number; costPerVolley: number; crystalRewards: Record<string, number>; collisionCost: number;
  collisionCooldownSec: number; comboStep: number; maxVolley: number; practiceCost: number; gateCost: number;
  checkpointRetryFloor: number; runStartFloor?: number; boostDurationSec: number; shotCooldownSec: number;
}
export type BoostKind = 'focus' | 'burst' | 'flow'
export interface Reserve { balls: number; streak: number; bank: BoostKind | null; active: BoostKind | null; remaining: number }
export interface Volley { count: number; mode: BoostKind | null; spent: number }
export interface RunRules {
  snapshot(): Reserve;
  volleySize(): number;
  fire(now: number): Volley | null;
  crystal(pickup: { id: string; kind: string }, hit?: boolean): number;
  crash(id: string, now: number): number;
  collect(id: string, kind: string): boolean;
  activate(): boolean;
  tick(unpausedDelta: number): void;
  exhausted(inFlight: number): boolean;
  grant(n: number): number;
}
export function fresh(e: Economy): Reserve
export function startRun(e: Economy, entry?: Reserve, retry?: boolean): RunRules
