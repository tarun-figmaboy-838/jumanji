# Prism Break

A first-person glass-smashing game with eight triangle challenges. You ride a floating course through tinted, foggy air.
Smash glass with a limited stock of balls, collect crystals to refill, open brick puzzle doors by hitting their glass
locks, and answer a maths question at each of the eight gates. Three.js, 100% offline, no external requests.

## Play

Double-click `index.html`: the game plays straight from the folder, with no server and no network. Browsers block
`fetch` on file:// pages, so there the page also loads `js/offline-files.js` (the models, sounds and voice clips, packed
by `tools/build_offline.py`) and answers its own fetches from it. Any static web server works too (and is what a
host such as Vercel does); there that file is never requested:

```
python3 tools/serve.py 8080      # then visit http://127.0.0.1:8080/
```

Controls:
- Tap or click to throw.
- Tap the switch under an answer at a gate.
- Keyboard: arrows aim, Space throws, B uses a boost, 1/2/3 answer, P or Esc pauses.

## What is in the game

- **20 screens.**
  - S01 title: a chunky gold-and-navy PRISM BREAK wordmark and an orange hexagon gem play button (shapes generated with Figma AI, `assets/images/title.svg` and `play.svg`; the wordmark is inlined in `index.html` so its light sweep can be clipped to the letters).
  - S02 mission. On the way, a free entrance: a stepped wall of interlocking bevelled blocks whose pairs slide outward on floor tracks as the camera comes (0.78 s, 65 ms apart). No target, no tap, no cost. The camera crosses only once every pair is clear.
  - S03 practice pane.
  - S04 demo gate.
  - S05–S19: eight gates alternating with seven runs.
  - S20 the prism finale.
- **Gates.** The camera stops 4.85 m from each gate. The question and diagrams are drawn on the gate's dark leaves. Answers are three switches.
  - Each gate is a puzzle door: a bevelled frame around a door built from interlocking prism pieces, a different layout per gate. The right answer unlocks it in its own sequence (about 1 s), and none of them slides: 1 iris blades turn and part, 2 stepped jigsaw rows unlock alternately, 3 louvre slats turn edge-on like dominoes and rise, 4 the vault's centre lock spins out and its quarters part, 5 triangle tiles cascade from the centre, 6 fan petals fold down to the sides, 7 the jaws fold up and flat, 8 the crystal bursts. The camera moves on only after a check that every piece has left the passage.
  - The camera stops. The three switches are 3D sockets with glossy domed buttons, and they answer as soon as the panel is up; a pick cuts the narration short. Only a switch tap or keys 1, 2, 3 answer; one guided ball flies for 300 ms and is judged once on impact. Double taps, held keys, touch plus key together and clicks elsewhere do nothing.
  - A wrong answer keeps the gate shut and the camera still: only the chosen switch dips (80 ms down, 160 ms back) and turns amber, and `retry.wav` plays once. No icons. "Try again." and the first hint appear in the strip under the question. From the second mistake on, it shows the second hint and lights only the diagram marks it refers to. The hint stays as the switches come back; the amber clears when the next attempt starts. No stock, progress or restart changes.
  - A right answer turns the switch green in 160 ms, shows the explanation in the strip and lights one facet (+3 balls with no misses, +1 otherwise). After the success sound (or a short read with narration off) and a 500 ms hold, the panel retracts in 160 ms and the door unlocks.
  - The diagrams are drawn with HTML and CSS, not SVG (`js/src/ui/diagram.ts`, data in `js/src/content/diagrams.json`): each edge is a rounded bar rotated into place that draws in by scaleX, each angle arc is a ring masked to its angle, the triangle's glass face and shaded regions are clip-path polygons, and every label is text by key. Each diagram is cropped to fill its field (side-by-side diagrams share one scale and one cm-to-pixel scale, so a 5 cm side is the same length in every choice), labels stay at 16 CSS px or larger, and the strip takes one line when the gate's longest message fits, two otherwise.
  - Answer key: 1, 1, 2, 2, 2, 1, 1, 3.
- **Runs.** Continuous forward movement on a curving course: the picture bends, the camera banks into turns and looks into them. The physics stays on a straight line, so hits land where you tap.
- **Obstacles.** Every breakable obstacle is a solid triangle prism: thick, bevelled crystal, not a flat sheet, in a deep shade of its own colour, with triangle facets that each catch the light differently. No two on the course look alike (shape, cut and colour). Balls break the glass only where the crystal is; they fly past its empty corners, and the shards follow its outline.
  - From the kit, reshaped: standing panes are triangles on two feet (tip centred or leaning), hanging shutters hang point-down, rotor arms are long triangular blades.
  - Added: sweepers (a slanted crystal bar riding up and down) and pendulums (a point-down triangle swinging across the lane), each with its own size and rhythm.
- **Door puzzles.** Six brick doors, each with its own wall, its own rule and its own way of coming apart. Gems are triangles in triangle sockets; nothing on screen explains a rule, it shows itself. In course order:
  1. Run 1, running-bond brick. *Moving gem*: it rides up and down a lit slot. Rows drop back and slide out behind the frame.
  2. Run 3, rough stone. *Order*: one gem is lit; the other waits behind a shutter that opens when the first breaks. Stones lift and sink in a wave.
  3. Run 4, two-size brick. *Tough gems*: the first hit cracks a gem (the ball bounces off); the second breaks it. Bricks turn like blinds, then the leaves swing on their hinges.
  4. Run 5, square tiles. *Sliding covers*: a cover slides to and fro over each gem; hit it while it is clear. Tiles drop back and shuffle out in steps.
  5. Run 6, timber planks. *Pair*: break both gems within 1.5 s, or a lone broken gem grows back. Planks topple like dominoes, then both halves fall like a drawbridge.
  6. Run 7, hexagon tiles. *Chasing light*: one gem is lit at a time and the light hops round the corners; only the lit one breaks. Tiles flip away in a ripple.
  - A closed shutter or cover is solid: a ball knocks off it. Reach a door unsolved and you crash through it (it costs balls like any glass).
  - *Quick solve*: open a door while still 8 m or more away and it pays a crystal's +3 balls, with a rising chime.
- **Difficulty.** It climbs steadily. Glass to break per run goes 3, 4, 4, 5, 6, 7, 9, and the door puzzles get harder in course order (moving gem, order, tough, covers, pair, chasing light). The speed rises from 4.8 to 5.9 m/s. The gates go easy ×3, medium ×2, hard ×3.
- **Balls.**
  - Start with 25, one per volley, with a 160 ms cooldown.
  - Crystals refill +3 / +5 / +10.
  - Multiball 2–5 at crystal streaks of 10 / 20 / 30 / 40.
  - A crash costs up to 10, then 1 s of immunity.
  - Retry gives max(12, entry stock).
  - A checkpoint is saved at every correct gate; the play button continues it on reload.
- **Boosts.** Focus (slows to 55%), Burst (1.35 m pulse), Flow (free autofire). 5 s each, frozen at gates and while paused.
- **Glass.** Cracks appear by 45 ms, a hole by 100 ms, and the sheet is clear by 250 ms. 12–24 shards, gone by 750 ms.
- **World.** Each stretch has its own tinted air: teal, ocean, violet, jade, plum, amber, ember, and gold for the finale. It is open-air, never a room: monoliths rise out of the dark mist, open frames stand over the deck, and light shafts fall through the gaps.
- **Sound.** Kit SFX and procedural music layers. Narration is 36 lines recorded locally with the open Kokoro-82M model (`assets/VO/en/`), with captions.
- **Settings.** Pause has sound, voice and reduced-motion toggles, replay voice, and start over. Reduced motion removes the camera bank and halves the bend.

## Folders

```
index.html            the page
css/                  styles (game.css, gate.css, fonts.css)
js/prism-break.js     the built game (committed; the page runs it directly)
js/offline-files.js   packed models and sounds, loaded only when the page is opened from disk (file://)
js/i18n.js            T(key) / I18n.voice(key)
js/src/               TypeScript sources (core/, game/, world/, ui/, audio/, content/ levels.json + diagrams.json)
locales/              locales.json (English), generated locales.js and voice.js
assets/               fonts/, audio/, VO/en/, models/ (GLB; gate.glb is kept but not loaded), images/ (title, play, icon)
tools/                serve.py, build_locales.py, build_vo.py, build_offline.py, blender/, tests/, check.mjs, qa/
```

## Deploy

The game is static files served from the repository root; the built `js/prism-break.js` is committed, so a host needs no install or build. `vercel.json` tells Vercel exactly that (no install, no build, serve `.`), and `.vercelignore` leaves out what a player never loads (sources, tools, the file:// pack). Pushing `main` deploys.

## Performance

- Nothing farther than 130 m ahead is drawn (the fog is opaque from 96 m): about a third fewer draw calls in runs.
- Each realm's reflection map is baked during the gate's success hold, never mid-run (no 200 ms hitch early in a run); shards follow the new map.
- Every shader compiles at load; instanced meshes use their own material copies (no program switching per frame).
- Collision sweeps and the course bend allocate nothing per frame; the run bar is written only when it moves.
- The models, sounds and diagrams load once; nothing leaks across replays (geometries, textures, programs and DOM stay flat).

## Build and test (development only)

Node 20+ and the dev dependencies (`npm install`) are needed only to rebuild. The game itself needs neither.

```
npm run typecheck     # tsc --noEmit
npm test              # tools/check.mjs (the kit's content/rules check) + tools/tests/run.mjs (engine tests)
npm run build         # vite -> js/prism-break.js, then tools/build_offline.py -> js/offline-files.js
python3 tools/build_locales.py          # after editing locales/locales.json or the VO clips
<kokoro venv>/bin/python tools/build_vo.py --model-dir <Kokoro-82M folder>   # re-record narration locally
```

Browser QA scripts are in `tools/qa/` (Playwright, Chromium):
- `smoke.py`: boots and plays into the practice.
- `play.py W H [wrongs]`: a full playthrough with an auto-shooter, answering every gate wrong a few times and then right.
- `gate_retry.py W H [touch]`: every gate answered wrong three times and then right. Checks the strip text, the amber mark (and that no icons appear), the diagram marks, a still camera, unchanged stock, one facet and a clean opening before the camera moves. Also tries double taps, held keys, touch plus key, a background click and pausing mid-shot.
- `gate_doors.py W H`: answers each gate right and shoots its puzzle door mid-unlock and open, with the clearance result.
- `brief_check.py TAG`: before/after shots of the entrance, the Gate 4 retry sequence, the open passage and an exhausted run.
- `gate_look.py`, `run_look.py`, `screens_look.py`: screenshots. `door_look.py` solves all six door puzzles by shooting and reports each.

Screenshots go to `tools/qa/shots/` (not committed).
