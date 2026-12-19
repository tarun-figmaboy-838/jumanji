// Writes the planned composition of the seven runs (js/src/core/runs.ts, no randomness) into
// js/src/content/levels.json, so the level file and its checks always match the plan. The game itself composes a
// fresh random layout every time it loads. Run after changing PLAN: node tools/build_runs.mjs, then npm run check.
import { readFileSync, writeFileSync } from 'node:fs'
import { composeRuns } from '../js/src/core/runs.ts'
const path = new URL('../js/src/content/levels.json', import.meta.url)
const levels = JSON.parse(readFileSync(path))
const out = composeRuns(levels, null)
writeFileSync(path, JSON.stringify(out, null, 2) + '\n')
for (const r of out.runs) console.log(r.id, r.durationSec + 's', r.obstacles.length + (r.extras || []).length, 'obstacles', r.crystals.length, 'crystals', r.boost?.kind ?? '')
