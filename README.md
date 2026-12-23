# Prism Break

A first-person glass-smashing game with eight triangle challenges, flown like a drone through one enclosed
futuristic tunnel. Smash glass with a limited stock of balls, collect crystals to refill, read the gravity-driven
machines, and answer a maths question on the full-wall gate that seals the tunnel at each of the eight stops.
Three.js and GSAP, 100% offline, no external requests.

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

- **20 screens, one continuous camera.**
  - S01 title: the facility seen from high above, a solid triangular crystal prism rolling full circle about its own axis in the first frame (still with reduced motion), the PRISM BREAK wordmark (Space Grotesk, white with a navy outline and a short blue drop, over a dark band) with one light sweep, and a large round Play key that shows only the play mark: a glossy neon pink-magenta key, the title prism's own colour, with a deep magenta lip, a navy outline and a bold white play mark (art made with Figma AI, `assets/images/play-key-pink.webp`; screen readers hear "Play").
  - S02 mission: one 15 s drone flight (Catmull-Rom path sampled by arc length, a monotone time curve, damped quaternion targeting, bank at most 3°): aerial over the facility (0-3 s), a 35° orbit (3-6 s), down between the glass monoliths and lit frames (6-9 s), the entrance's scale and its crystal columns rising away (9-12 s), through it, settling at 1.7 m with a 55° view (12-15 s). The mission line is spoken and captioned (no row of facets). Skip intro reaches the warm-up.
  - S03 practice pane: "Tap a glass barrier to smash it." A drawn hand taps once if you wait.
  - S04 demo gate: the hand presses the centre switch, its press sends one free shot, the wall's rows flip up and away. No progress.
  - Warm-up: four free glass targets on the way to Gate 1.
  - S05-S19: eight gates alternating with seven runs. S20: through the last threshold, the facets gather into the prism, "TUNNEL CLEARED", "All eight gates unlocked", stars, Play again.
- **The tunnel.** Modular, enclosed from the entrance to the bright exit: every 7 m a thick translucent blue rib stands proud of the walls with a graphite frame recessed inside it and a lit edge; deep and shallow bays alternate, glazed with crystal facets; light bars run along the upper chamfers (the central sightline stays dark); rails at waist height, lit floor edges and reflected-light strokes on the glossy floor. Each run has its own light (blended across each gate), and its own authored curve: bank at most 3°, pitch at most 2°, crests at most 0.35 m, straight over every gate stop. No sky, no landscape, no walking.
- **Gates.** No doors: a living wall of cut crystal seals the tunnel from floor to roof between two jambs and a header, held by two latches. Each gate has its own crystal colour (aqua, violet, sapphire, teal, purple, ice, ultramarine, prism white; never red, pink, amber or mint), and its own tiles (squares, triangles, diamonds or hexagons; one instanced mesh per wall). The face is kept simple: only the tiles show, each with its own slight shade and glint, a dark seam and a chamfer lit from above, light held in the core and a slow sheen. Behind the words and the drawing it opens a clean, deep reading window with no seams or glints, so the shapes never merge with the wall. The drawing is embedded: each triangle's face is a frosted crystal pane set flush into the wall (shaded under its top edge like a recess), and the lines and labels are cut into the crystal (a dark edge above, a lit lip below; no hard outline). The camera stops 4.85 m away, level and still, and the view widens to fit the wall before the question shows (wall about 86-92 % of the width; one line of words at the top, about 15 %, the diagram filling the space under it, the answer buttons at 80 %, columns at 25/50/75 %). In portrait the lens frames the wall from just under its foot to its top, shifted up without tilting the camera, so the rows use the full height; the keys shrink to the columns and Gate 1-2's fields stack.
  - The top line shows one thing at a time, never two: the question, or "Try again." and the hint (the question returns once the hint has been read), or the praise and then the compact working. Its height is reserved for the longest of these, so the diagram never moves.
  - The diagram is centred and as large as the space allows; its triangles are set into the wall as crystal plates in the gate's colour, so the lines lie on the wall.
  - The answer buttons are chunky, glossy round game keys (ink outline, a darker lip, a gradient face, a gloss pill, white words with a navy outline) standing in round 3D sockets on the wall (at least 48 px across, words 16 px or larger). No tick or cross icons, rings or glows. A tap or keys 1, 2, 3 lock the choice in the same tick; one guided ball flies for about 300 ms and is judged once.
  - Gates 1 and 2 have no keys: the player shoots the drawing itself. A tap fires a free ball (one in flight at a time) to that point of the wall and where it lands decides: between the drawings it just breaks on the crystal; on a wrong drawing it is shocked (amber arcs, the zap) and evaporates, and that drawing dims; on the right one the breach happens in place, at that drawing's size, and the drone swoops over, turning toward it, and barrel-rolls through the opening (a straight glide with reduced motion). Keys 1, 2, 3 and the hidden answer buttons (focus, screen readers) shoot at their drawing; the hint hand taps each drawing once at Gate 1.
  - Wrong: the key turns amber and sinks into its socket, and it stays disabled; "Try again." and the hint take the top line, with the diagram's cue (stronger on the second miss). Nothing else changes.
  - Right: the key turns mint and stands forward in about 160 ms, the figure's relationship animates, the praise takes the top line (it rotates: "Well done!", "Amazing work!", "Great job!") and then gives way to the compact working, and the progress counts one more (a right answer earns no balls: the wall simply opens). After the longer of the proof and the praise, plus 500 ms: the switches withdraw (160 ms), light traces to the latches (200 ms), the reading window dissolves, and the wall comes apart in its own choreography over the gate's time (1.3-1.55 s), its tiles easing in and out, turning to light and shrinking to nothing, to a cascade of glass notes: the demo's rows flip up, G01's triangles scatter from the centre, G02 splits like a chevron, G03 cascades diagonally, G04 splits into both jambs, G05 opens as an iris, G06 spirals away, G07's tiles fall back like dominoes, G08 gathers into the prism, and the entrance's columns rise. It only ever runs one way. The camera moves on only after a clearance check against its corridor.
  - Answer key: 1, 1, 2, 2, 2, 1, 1, 3. Release (the drift of the tiles and the time): G01 up 1.35 s, G02 down 1.30, G03 up 1.40, G04 down 1.35, G05 up 1.30, G06 up 1.40, G07 down 1.50, G08 up 1.55.
  - The diagrams are HTML and CSS (`js/src/ui/diagram.ts`, data in `js/src/content/diagrams.json`); labels stay at 16 CSS px or larger, and side-by-side fields share one scale.
- **Runs.** A fixed teaching order (`js/src/core/runs.ts`, the same every play; the seed only changes cosmetics):
  | Run | Obstacles | Speed | Gap | Order | Boost |
  |---|---|---|---|---|---|
  | 01 | 8 | 6.2 m/s | 2.60 s | CLSRCLSR | |
  | 02 | 10 | 6.7 | 2.50 | LRVLRSVLRV | |
  | 03 | 11 | 7.2 | 2.40 | SVPCSRPLSRV | Focus |
  | 04 | 13 | 7.7 | 2.30 | SSDCPVSLPVSRP | |
  | 05 | 14 | 8.2 | 2.25 | PHVCPSHRDLVHPR | Burst |
  | 06 | 16 | 8.7 | 2.20 | CSHVPRDSHLVPRVHP | Flow |
  | 07 | 17 | 9.2 | 2.15 | VPCSHRPSHDPLVPHRS | |

  Each run opens with the brief's order and then goes on with machines it has already taught (14, 16 ... 26 in all), faster run by run; the drone floats on the tunnel's centre line. C/L/R panes on cradles or wall clamps, S shutters on a rail hung under the roof, V sweepers riding posts on the walls, P real pendulums (period with the large-swing correction), D drops (warn, free fall under g, a bright catch 1.2 s before you, a recovery motor lifts a missed weight), H hubs with two vanes. The glass is 1.4 times its first size; each play deals every family its own jewel (blues, cyans, teals, violets, ice) and varies outlines and mounts, while the order and timing stay the same. Every machine stays inside the shell through its whole motion, every joint is closed (glass set into what holds it, rods and strands running surface to surface), no two machines ever share space, and a machine that stands where a rib would cut through it closes the seam with its own flush band (`npm test` checks all of it). Every moving part is revealed before its lane, and is swept in its own frame, so a ball meets it where it really is.
- **Physics.** Fixed 1/120 s steps with a bounded accumulator and interpolated rendering; balls of 0.075 m at 34 m/s under 9.8 m/s². The tap's ray picks the target; a moving part is led, so the ball goes to the tapped point of that part where it will be when the ball arrives, and the swept contact then meets the real moving shape. Glass only breaks inside its outline; a hit is consumed once and its collider detaches. Pause and hidden tabs freeze everything; resuming clears the clock.
- **Glass.** Cracks in 0-45 ms, the nearest pieces separate by 120 ms, a few large shards tumble with the impact and gravity, the centre is clear by 350 ms, floor pieces bounce once and fade over 1.6-2.5 s (a bounded pool; the frames stay intact).
- **Balls.** Start with 25, one per volley, 160 ms cooldown; crystals +3 / +5 / +10; multiball 2-5 at streaks of 10 / 20 / 30 / 40; a crash costs up to 5, then 1 s of immunity; every run starts with at least 20, and each retry of a lost run adds 15 (up to 80). Progress is not saved; settings and the best distance are.
- **Boosts.** Focus (slows to 55 %), Burst (1.35 m pulse), Flow (hold for free volleys). 5 s each, frozen at gates and while paused.
- **Sound.** Glass and UI sounds (AAC), procedural music around 96 BPM that ducks under the voice, a procedural drone, wind, distant machinery, glass resonance and gate mechanics (latch, servo, trace, motor, settle) synthesised in Web Audio; no third-party audio was added. Narration: 31 clips recorded locally with the open Kokoro-82M model (`assets/VO/en/`, script in `tools/voice-script.csv`), with captions readable with the voice off.
- **Settings.** Pause has sound, voice and reduced-motion toggles, replay voice and start over. Reduced motion: a short level glide instead of the flight, a level horizon, no sway, kick or speed zoom, shorter transitions.
- **UI.** Palette navy #061329, graphite #142D47, cobalt #154F91, cyan #65E8FF, violet #998BFF, white #F1FAFF; mint #77F5C1 only when earned, amber #FFC875 for a recoverable mistake; every state also shows by shape or depth, never by colour alone. Space Grotesk for the title and numbers, Inter for maths, captions and actions (both bundled). HUD: balls top left, the run bar in the centre during runs, Pause in its own corner; the progress (eight facets) and "Run 02 / 07" or "Gate 02 / 08" are read to screen readers only, with nothing else on screen.

## Folders

```
index.html            the page
css/                  styles (game.css, gate.css, fonts.css)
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

- The tunnel is instanced (about a dozen draw calls for all of it) and drawn only up to 170 m ahead; from the air only the facility's proxy tunnels are drawn, and the gameplay objects are hidden.
- No full-screen post-processing (no bloom). Every shader compiles at load; while the player reads a gate, the next two runs are drawn once off-screen so a run never stalls on its first frame or first break.
- Collision sweeps and the course bend allocate nothing per frame; the shard pool is bounded; nothing leaks across replays.
- The 3D view renders at up to 2x on sharp screens and steps its resolution down when frames run slow.
- Small downloads: sounds are AAC, the UI is CSS and SVG, fonts are subset WOFF2, and the game script loads `async` behind a loading bar.

## Build and test (development only)

Node 20+ and the dev dependencies (`npm ci`, which fills `node_modules/`) are needed only to rebuild. The game itself needs neither: `node_modules/` is never committed or deployed, and can be deleted and restored with `npm ci`.

```
npm run typecheck     # tsc --noEmit
npm test              # tools/check.mjs (the kit's content/rules check) + tools/tests/run.mjs (engine tests)
npm run build         # vite -> js/prism-break.js, then tools/build_offline.py -> js/offline-files.js
python3 tools/build_locales.py          # after editing locales/locales.json or the VO clips
node tools/build_runs.mjs               # write the fixed run composition (js/src/core/runs.ts) into levels.json
<kokoro venv>/bin/python tools/build_vo.py --model-dir <Kokoro-82M folder>   # re-record narration locally
```

`?dev=1` adds a small jump menu (title, any gate, any run, the finale, out of balls); `?seed=N` fixes the cosmetic choices.

Browser QA scripts are in `tools/qa/` (Playwright, Chromium; serve the folder on :8080 first):
- `smoke.py`: boots and plays into the practice.
- `play.py W H [wrongs]`: a full playthrough with an auto-shooter, answering every gate wrong a few times and then right.
- `gate_retry.py W H [touch]`: every gate answered wrong twice and then right. Checks the top line (question or message, never both), the ruled-out switches, the diagram marks, a still camera, unchanged stock, one facet and a clean opening before the camera moves. Also tries double taps, held keys, touch plus key, a background click and pausing mid-shot.
- `break_all.py [seed] [gpu]`: shoots through all seven runs and fails if any glass part can't be broken by a shot (a part only knocked out by the drone's crash does not count).
- `gate_doors.py W H`: answers each gate right and shoots its crystal wall mid-opening and open, with one-way progress and the clearance result.
- `replay_check.py`: three finales back to back; geometries, textures and heap must stay flat, with no errors.
- `robust.py`: WebGL unavailable and context loss (a readable Retry), missing audio, slow loading, rapid input, keyboard only, pausing mid-shot, the keys staying aligned with the wall at four screen sizes, and reduced motion.
- `perf.py`: frame times on the title, a gate and a run (optionally with the CPU slowed 4x), and the first-load transfer.
- `gate_look.py`, `run_look.py`, `screens_look.py`, `obstacles_look.py`: screenshots.

Screenshots go to `tools/qa/shots/` (not committed).
