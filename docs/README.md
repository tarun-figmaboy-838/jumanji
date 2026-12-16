# Prism Break · The Eight Chambers: developer notes

A first-person Three.js maths game. The player travels a fixed route through ancient jungle ruins, smashes jade-crystal obstacles with a returning boomerang, and answers a triangle question at each of eight gates by hitting one of three bronze discs.

## Run it

```
python3 tools/serve.py        # serves this folder on http://127.0.0.1:8080
```

The game is fully offline. Every library (Three.js r170, GSAP 3.12.5), font, image and locale file ships in this folder and loads by relative path. All sound is synthesised at runtime with Web Audio, so there are no audio files. No build step is needed to play.

Developer camera (no game): `index.html?view=<s>&x=<lateral>&up=<height>&yaw=<rad>&pitch=<rad>`, where `s` is the distance along the route in metres.

## Folder layout

| Path | What lives there |
|---|---|
| `index.html` | Entry page and DOM for the HUD, gate overlay, pause and finale |
| `css/` | `main.css` (HUD, captions, panels), `gate.css` (gate overlay), `fonts.css` |
| `js/main.js` | Boot: fonts, Figma-made images, textures, world, game loop |
| `js/game/game.js` | Game state machine, input, camera, throws, collisions, water-slide camera |
| `js/content/levels.js` | **Questions, choices, answers, hints, runs and obstacles** |
| `js/ui/` | Narrator (captions), gate overlay, exact SVG diagrams, HUD, GSAP motion helpers |
| `js/world/` | Route, chambers, architecture kit, flora, water, glass, obstacles, effects, explorer |
| `js/audio/` | Synthesised music, ambience and sound effects |
| `locales/` | `locales.json` (all English text), plus `locales.js` and `voice.js` generated from it |
| `assets/fonts/`, `assets/images/` | Marcellus and Nunito fonts; title logo, Play button and stone/fabric textures |
| `tools/` | Local server, locale builder, texture processor, tests |

## Change a question

1. Edit the level in `js/content/levels.js`: `choices`, `answer` (0-based index), `diagram`, `hints`, `highlight`, `explain`.
2. Edit its text in `locales/locales.json` (keys such as `q3`, `h3a`, `e3`). Never hard-code text in JS or HTML; all words go through `T('key')`.
3. Run `python3 tools/build_locales.py` to regenerate `locales/locales.js`.
4. If the figure changes, adjust or add a diagram in `js/ui/diagrams.js`. Diagrams are drawn to exact geometry from the given sides or angles.

The current answer key is **A A B B B A A C**.

## Change a run or an obstacle

Each level's `run` gives the cruise speed, the target seconds and the obstacles by **contact time** (seconds after the run starts). Obstacles are re-placed at run start from the real start position, so timing stays exact. Obstacle kinds (`pane`, `hanging`, `slider`, `shutter`, `arms`) are built in `js/world/obstacles.js`; their triangle outlines and jade tints are set there.

## Add or move a gate

Gate positions are `route.gates` in `js/world/route.js`. Each chamber has a builder in `js/world/chambers.js` (`BUILDERS[i]`). Only the current and the next chamber are alive at a time (`js/world/world.js`).

## The water slide (River Steps run)

`route.slide` in `route.js` marks where the path drops through a carved flume. The elevation knots make that stretch descend 3.6 m. `route.slideAmt(s)` (0 to 1) drives the following:

- the seated, slope-tilted, swaying camera (`fpCam` in `game.js`);
- the spray (`SlideSpray` in `fx.js`);
- the splash and rushing-water sounds (`slide`, `splash` in `sfx.js`).

Run speed, obstacle timing and collisions are unchanged: obstacle contact is still judged at the standing eye height.

Sliding water elsewhere (stair gutters, chutes, the river cascade) uses `slideMaterial`, `slideGeo`, `stepFlow` and `troughGeo` in `js/world/water.js`.

## Replace an asset

- **Textures:** put new 2×2 sheets in a source folder and run `tools/process_textures.py` (it makes them tileable and builds normal maps). Outputs go to `assets/images/textures/`.
- **Title logo / Play button:** replace `assets/images/title-logo.webp` and `assets/images/play-button.webp`, keeping the same file names.
- **Voice-over:** the game is caption-first. A recorded clip for a text key would go in `assets/VO/<lang>/<key>.mp3`, listed in `locales/voice.js`. None are recorded yet, so lines use timed captions and, if the player turns it on, the device voice.

## Accessibility and motion

Captions, full keyboard play (Space/Enter throw, 1–3 or A–C answer, P/Esc pause, M mute, R replay, S skip intro) and 44 px touch targets are built in. A reduced-motion setting (which follows `prefers-reduced-motion`) turns off walking bob, slide sway, spray and door debris, and opens gates instantly. Pause stops game time, audio, timers and all motion together.

## Tests

- `python3 tools/tests/audio_test.py` runs the audio checks in a headless browser.
- The QA scripts used for screenshots and full scripted playthroughs are in `tools/qa/`.
