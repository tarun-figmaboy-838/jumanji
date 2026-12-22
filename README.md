# Prism Break

A first-person glass-smashing game with eight triangle challenges. You ride through a chain of closed, tinted rooms
and open-sky stretches. Smash glass with a limited stock of balls, collect crystals to refill, slip through puzzle
shutters that spin open in the portals, and answer a maths question at each of the eight gates. Three.js, 100% offline, no external
requests.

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
  - S01 title: a neon PRISM BREAK wordmark (the name from the locale, in near-white type with a layered cyan glow) under a glowing prism outline, and a round neon play button; both CSS and SVG, so they stay sharp at any size.
  - S02 mission. On the way, a free entrance: a stepped wall of interlocking bevelled blocks whose pairs slide outward on floor tracks as the camera comes (0.78 s, 65 ms apart). No target, no tap, no cost. The camera crosses only once every pair is clear.
  - S03 practice pane. A simple drawn hint hand taps the prism after a moment, and again every few seconds until you tap.
  - S04 demo gate. The hint hand presses the middle button, and its press sends the demonstration shot.
  - S05–S19: eight gates alternating with seven runs.
  - S20 the prism finale.
- **Warm-up.** After the demo gate the camera runs on along the open deck (54 m at 4.6 m/s) past four glass prisms before Gate 1, so the first question comes after some smashing. Throws there are free (the ball count reaches Gate 1 unchanged); if nobody has thrown as the first prism nears, the drawn hand taps it once; a prism left standing breaks against the camera with a bump and costs nothing. Skip intro skips the mission, practice and demo gate but never the warm-up: it lands before the open demo gate and the warm-up runs from there.
- **Gates.** The camera stops 4.85 m from each gate. The question and diagrams are drawn on the gate's dark door. Answers are three switches.
  - Each gate is one solid door, never cut into pieces: a dark glass-metal panel with a glowing line pattern tiled from the question's own triangle (so every gate has its own), in a dark frame lined with neon under a tall housing. The pattern dims under the question; on the right answer it flares and the whole door lifts into the housing (about 1.3 s). The camera moves on only after a check that the door has left the passage.
  - The camera stops. The three switches are 3D sockets with glossy domed buttons, and they answer as soon as the panel is up; a pick cuts the narration short. Only a switch tap or keys 1, 2, 3 answer; one guided ball flies for 300 ms and is judged once on impact. Double taps, held keys, touch plus key together and clicks elsewhere do nothing.
  - A wrong answer keeps the gate shut and the camera still: the chosen switch dips, greys out and can't be picked again (so a gate can never block you), and a soft synth tone plays. The narration box turns amber with "Try again." and a short hint (the first hint, then the second; never the answer and never a long equation), and from the first mistake the diagram animates what to look at: sides trace, angle arcs pulse, the right-angle square glows. Left idle, the remaining switches pulse now and then. No stock, progress or restart changes.
  - A right answer turns the switch green in 160 ms, the box turns green with praise only ("Well done!", "Amazing work!", "Great job!" in turn, spoken too; never the working), the right figure's marks glow green, and one facet lights (+3 balls with no misses, +1 otherwise). After the praise (or a short read with narration off) and a 500 ms hold, the panel retracts in 160 ms and the door lifts.
  - The diagrams are drawn with HTML and CSS, not SVG (`js/src/ui/diagram.ts`, data in `js/src/content/diagrams.json`): each edge is a rounded bar rotated into place that draws in by scaleX, each angle arc is a ring masked to its angle, the triangle's glass face and shaded regions are clip-path polygons, and every label is text by key. Each diagram is cropped to fill its field (side-by-side diagrams share one scale and one cm-to-pixel scale, so a 5 cm side is the same length in every choice), labels stay at 16 CSS px or larger, and the strip keeps the question's line count: a longer hint or success line shrinks to fit it (to 75 % and 16 CSS px at least, measured as laid out), so every figure gets the same room; only a message too long for that takes an extra line. The UI fonts load with the models, so the box measures words in the real face. Gate 4's 40° triangle is drawn a little wider than true (not to scale) so it fills its field like the others.
  - Answer key: 1, 1, 2, 2, 2, 1, 1, 3.
- **Runs.** Continuous forward movement on a curving course, flown like a drone, not run: the camera hovers on two slow drifting waves, drifts and sways a little, dips its nose as it speeds up and lifts it as it brakes, and banks into turns and looks into them; all of it settles to still at every gate, where the question is laid out. The physics stays on a straight line, so hits land where you tap. Balls fall under Earth's gravity (9.8 m/s², like the shards); the aim allows for the drop.
- **Obstacles.** Every breakable obstacle is a solid triangle prism: thick, bevelled crystal, not a flat sheet, in a deep shade of its own colour, with triangle facets that each catch the light differently. Balls break the glass only where the crystal is; they fly past its empty corners, and the shards follow its outline. Spinning rotor blades also count a near miss, because they turn while the ball is in flight.
  - From the kit, reshaped: standing panes are triangles on two feet (tip centred or leaning), hanging shutters hang point-down, rotor arms are long triangular blades.
  - Added: sweepers (a slanted crystal bar riding up and down) and pendulums (a point-down triangle swinging across the lane), each with its own size and rhythm, and rollers (two or three long triangular crystal bars stacked between geared posts, each rolling on its long axis, one always at eye height, so it must be smashed), one each in Runs 4–7.
  - Moving obstacles wear one of three machine builds (`js/src/world/mech.ts`: gears that turn with the motion, racks, pistons, warning bands). The dressing is visual only.
  - The layout is random every play (`js/src/core/runs.ts`): each run's obstacle mix is shuffled under fairness rules (no wheel first, no two wheels in a row, never three of a kind in a row), with sides, directions, variants and machine builds drawn at random. `?seed=N` gives a repeatable layout.
- **Difficulty.** Runs get longer, not harder: 8, 10, 11, 13, 14, 16 and 17 obstacles (23.5 s to 42.5 s), always at least about 2 s apart. The speed rises from 4.8 to 5.9 m/s. The gates go easy ×3, medium ×2, hard ×3.
- **Balls.**
  - Start with 25, one per volley, with a 160 ms cooldown.
  - Crystals refill +3 / +5 / +10.
  - Multiball 2–5 at crystal streaks of 10 / 20 / 30 / 40.
  - A crash costs up to 10, then 1 s of immunity.
  - Every run starts with at least 20 balls; each retry of a lost run adds 15 more (up to 80), so no run can block the way.
  - Progress is not saved: a reload starts the game from the beginning (sound, voice and motion settings and the best distance are kept).
- **Boosts.** Focus (slows to 55%), Burst (1.35 m pulse), Flow (free autofire). 5 s each, frozen at gates and while paused.
- **Glass.** A hit splits the crystal into up to 44 thin see-through shards (smaller near the impact) plus chips and glitter; pieces that land hard break again, and the debris clears in about 2.5 s.
- **World.** A futuristic world: deep night-blue skies over a glowing neon horizon and dark glass-metal rooms. One glossy material covers walls, floor, ceiling and track (no separate runway); it reflects the realm's sky, is darker toward the floor and brighter toward the ceiling, and carries glowing lines in world space: light streaks run down the floors, side walls are tall glass panels with bright seams, and the faces across the way keep a faint grid (antialiased, fading where they would crowd, so they never shimmer). A soft bloom makes the neon glow. Fog melts every corridor into the horizon's glow far ahead. Each stage has a neon of its own (never red): cyan, electric blue, violet, jade, magenta, amber, lime, and gold for the finale. Light rays spill from every doorway; living walls slide out, rise from the floor or drop from the ceiling as you come (always outside the lane, never near a gate, doorway, wheel or machine). The open sky's towers, cubes and slabs are dark glass blocks lined in the same neon, and glowing triangle frames turn slowly in the air. Glass obstacles are icy neon (cyan, aqua, lilac, ice blue, frost, orchid, sea-green, lime), never in their room's hue. The camera rolls a little in every room, more run by run, and banks into bends.
  - *Open sky*: from Run 2 on, one stretch of every run (up to 46 m) has no room and no path. The camera flies through open air over the clouds and makes one slow, full 360° barrel roll there, at least 7 s long (centred on the stretch, through its portal walls when the stretch is short, easing in and out, clear of both gates, the other way every other run; none with reduced motion; taps still aim true), past towers rising from below, cubes turning in the air and slabs hanging high; standing glass keeps its feet and rides its own small floating island of deck (lit edges, a crystal keel below) that bobs gently, with its hit boxes riding along; a hanging shutter's gantry and a wheel's post stand on floating islands of their own (nothing dangles into the drop), and a sweeper, pendulum or roller there stands on its own island of deck; glowing triangle frames turn slowly in the air. The portal walls keep 3 m clear of glass (2.4 m in the densest runs). Balls that miss fall away into the drop.
  - *Portals*: every doorway (between rooms, and into and out of the open sky) glows with the realm's light, rimmed by lit strips, brightest from afar and clearing as you come. Passing one gives a rush of air (no screen flash). Its door is one solid dark panel (never cut into pieces) with a glowing line pattern, one of five (triangles, diamonds, chevrons, hexagons, nested triangles), in the room's colour: as you come it drops from the wall over the opening and lifts back into it, over and over, in one of five rhythms (steady, brisk, lazy, a double shut, a half-close tease), each move a slow 1.4–2 s; neighbours never share a pattern or a rhythm. At the open sky the wall rises high enough to hold the lifted door. It runs on the run clock and is always wide open from 0.7 s before you reach it, so it can never block the way. Closed, it stops balls where it covers the opening.
- **Sound.** Kit SFX, synth sounds (taps, a right-answer chime that climbs with a streak, whoosh, ticks, stars) and procedural music layers. Narration is 36 lines recorded locally with the open Kokoro-82M model (`assets/VO/en/`), with captions that light word by word.
- **Settings.** Pause has sound, voice and reduced-motion toggles, replay voice, and start over. Reduced motion removes the camera bank, halves the bend and turns off confetti and the title float.
- **UI.** Futuristic and drawn in CSS and SVG, so it stays sharp at any size (no bitmaps): a neon wordmark (the game's name from the locale) under a glowing prism, a round neon play button, dark glass buttons, panels and HUD with glowing cyan edges (the ball counter, pause, voice, progress facets, the narration box), a bright cyan capsule for the main action, the ball counter glows amber when low and slate when empty, confetti on right answers, and a finale that counts the balls and awards up to three stars.

## Folders

```
index.html            the page
css/                  styles (game.css, gate.css, pills.css, fonts.css)
js/prism-break.js     the built game (committed; the page runs it directly)
js/offline-files.js   packed models and sounds, loaded only when the page is opened from disk (file://)
js/i18n.js            T(key) / I18n.voice(key)
js/src/               TypeScript sources (core/, game/, world/, ui/, audio/, content/ levels.json + diagrams.json)
locales/              locales.json (English), generated locales.js and voice.js
assets/               fonts/, audio/, VO/en/, models/ (GLB), images/ (icon)
tools/                serve.py, build_locales.py, build_vo.py, build_offline.py, build_runs.mjs, blender/, tests/, check.mjs, qa/
```

## Deploy

The game is static files served from the repository root; the built `js/prism-break.js` is committed, so a host needs no install or build. `vercel.json` tells Vercel exactly that (no install, no build, serve `.`), and `.vercelignore` leaves out what a player never loads (sources, tools, the file:// pack). Pushing `main` deploys.

## Performance

- Nothing farther than 130 m ahead is drawn (the fog is opaque from 96 m): about a third fewer draw calls in runs.
- Each realm's reflection map is baked during the gate's success hold, never mid-run (no 200 ms hitch early in a run); shards follow the new map.
- Every shader compiles at load; instanced meshes use their own material copies (no program switching per frame).
- Collision sweeps and the course bend allocate nothing per frame; the run bar is written only when it moves.
- The models, sounds and diagrams load once; nothing leaks across replays (geometries, textures, programs and DOM stay flat).
- Warm-up: while the player reads a gate's question, the next two runs' rooms and obstacles are drawn once off-screen (a 1×1 pixel, one group per frame), so a run never stalls on its first frame or first break, even on a slow phone. Measured at 6× CPU throttle: no frame over 150 ms in a run.
- The neon glow (bloom) runs at half resolution and only on WebGL2 devices that are not small or 4-core-or-less; if frames stay slow even at the lowest resolution it switches off for good. Shaders compile for the buffer it draws into, so turning it on adds no stall.
- The 3D view renders at up to 2× on sharp screens; when frames run slow its resolution steps down, never below 1× (lower looked pixelated), and climbs back when they recover.
- Small downloads: sounds are AAC (`.m4a`, 97 KB for all eight), the title and buttons are CSS and SVG (no images), and the game script loads `async` behind a loading bar. Assets are cached for a day by the browser (`vercel.json`). Whole first load is about 0.65 MB; on slow 3G with a 4× slower CPU the title is up in about 15 s, on 4G with a 6× slower CPU in about 6 s.

## Build and test (development only)

Node 20+ and the dev dependencies (`npm ci`, which fills `node_modules/`) are needed only to rebuild. The game itself needs neither: `node_modules/` is never committed or deployed, and can be deleted and restored with `npm ci`.

```
npm run typecheck     # tsc --noEmit
npm test              # tools/check.mjs (the kit's content/rules check) + tools/tests/run.mjs (engine tests)
npm run build         # vite -> js/prism-break.js, then tools/build_offline.py -> js/offline-files.js
python3 tools/build_locales.py          # after editing locales/locales.json or the VO clips
node tools/build_runs.mjs               # refresh the default run layouts in levels.json (play randomizes them anyway)
<kokoro venv>/bin/python tools/build_vo.py --model-dir <Kokoro-82M folder>   # re-record narration locally
```

`?dev=1` adds a small jump menu (title, any gate, any run, the finale, out of balls); `?seed=N` fixes the random layout.

Browser QA scripts are in `tools/qa/` (Playwright, Chromium; serve the folder on :8080 first):
- `smoke.py`: boots and plays into the practice.
- `play.py W H [wrongs]`: a full playthrough with an auto-shooter, answering every gate wrong a few times and then right.
- `gate_retry.py W H [touch]`: every gate answered wrong twice and then right. Checks the narration box, the ruled-out switches, the diagram marks, a still camera, unchanged stock, one facet and a clean opening before the camera moves. Also tries double taps, held keys, touch plus key, a background click and pausing mid-shot.
- `break_all.py [seed]`: shoots through all seven runs and fails if any glass part can't be broken.
- `gate_doors.py W H`: answers each gate right and shoots its puzzle door mid-unlock and open, with the clearance result.
- `replay_check.py`: three finales back to back; memory must stay flat.
- `gate_look.py`, `run_look.py`, `screens_look.py`, `obstacles_look.py`: screenshots.

Screenshots go to `tools/qa/shots/` (not committed).
