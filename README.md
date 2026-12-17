# Prism Break

A first-person glass-smashing game with eight triangle challenges. You ride a floating course through tinted, foggy air.
Smash glass with a limited stock of balls, collect crystals to refill, open brick puzzle doors by hitting their glass
locks, and answer a maths question at each of the eight gates. Three.js, 100% offline, no external requests.

## Play

The game is a static page, so open it through any local web server:

```
python3 tools/serve.py 8080      # then visit http://127.0.0.1:8080/
```

Opening `index.html` straight from the disk (file://) shows a message asking for a local server, because browsers block
audio and model loading from file://.

Controls:
- Tap or click to throw.
- Tap the switch under an answer at a gate.
- Keyboard: arrows aim, Space throws, B uses a boost, 1/2/3 answer, P or Esc pauses.

## What is in the game

- **20 screens.**
  - S01 title (a wordmark and gem play button, designed with Figma AI).
  - S02 mission.
  - S03 practice pane.
  - S04 demo gate.
  - S05–S19: eight gates alternating with seven runs.
  - S20 the prism finale.
- **Gates.** The camera stops 4.85 m from each gate. The question and diagrams are drawn on the gate's dark leaves. Answers are three switches.
  - A wrong answer gives an amber pulse and a spoken hint.
  - A right answer gives a green ring, the spoken explanation, and then the doors open.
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
js/i18n.js            T(key) / I18n.voice(key)
js/src/               TypeScript sources (core/, game/, world/, ui/, audio/, content/)
locales/              locales.json (English), generated locales.js and voice.js
assets/               fonts/, audio/, VO/en/, models/ (GLB), images/
tools/                serve.py, build_locales.py, build_vo.py, blender/, tests/, check.mjs, qa/
```

## Deploy

The game is static files served from the repository root; the built `js/prism-break.js` is committed, so a host needs no install or build. `vercel.json` tells Vercel exactly that (no install, no build, serve `.`).

## Build and test (development only)

Node 20+ and the dev dependencies (`npm install`) are needed only to rebuild. The game itself needs neither.

```
npm run typecheck     # tsc --noEmit
npm test              # tools/check.mjs (the kit's content/rules check) + tools/tests/run.mjs (engine tests)
npm run build         # vite -> js/prism-break.js
python3 tools/build_locales.py          # after editing locales/locales.json or the VO clips
<kokoro venv>/bin/python tools/build_vo.py --model-dir <Kokoro-82M folder>   # re-record narration locally
```

Browser QA scripts are in `tools/qa/` (Playwright, Chromium):
- `smoke.py`: boots and plays into the practice.
- `play.py W H [wrongs]`: a full playthrough with an auto-shooter, answering every gate wrong a few times and then right.
- `gate_look.py`, `run_look.py`, `screens_look.py`: screenshots. `door_look.py` solves all six door puzzles by shooting and reports each.

Screenshots go to `tools/qa/shots/` (not committed).
