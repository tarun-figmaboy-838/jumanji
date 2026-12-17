# Prism Break · The Eight Chambers: developer notes

A first-person Three.js maths game. The player travels a fixed route through ancient jungle ruins, smashes crystal obstacles with a returning boomerang, and answers a triangle question at each of eight gates. A god appears at each gate and asks the question; the player answers by hitting one of three answer crystals.

## Run it

```
python3 tools/serve.py        # serves this folder on http://127.0.0.1:8080
```

The game is fully offline. Every library (Three.js r170, GSAP 3.12.5), font, image, voice clip and locale file ships in this folder and loads by relative path. Music and sound effects are synthesised at runtime with Web Audio; only the voice-over is recorded. No build step is needed to play.

Developer views:

- `index.html?dev=1` adds a jump panel (`js/ui/devjump.js`, loaded only then) that goes straight to the title, the hero intro, any gate, any run, the vault or the finale.
- `index.html?view=<s>&x=<lateral>&up=<height>&yaw=<rad>&pitch=<rad>` is a free camera with no game, where `s` is the distance along the route in metres.

## Folder layout

| Path | What lives there |
|---|---|
| `index.html` | Entry page and DOM for the HUD, gate overlay, pause and finale |
| `css/` | `main.css` (HUD, captions, panels), `gate.css` (gate overlay), `fonts.css` |
| `js/main.js` | Boot: fonts, Figma-made images, textures, world, game loop |
| `js/game/game.js` | Game state machine, input, camera, throws, collisions, water-slide camera |
| `js/content/levels.js` | **Questions, choices, answers, hints, runs and obstacles** |
| `js/ui/` | Narrator (captions and voice), gate overlay, exact SVG diagrams, HUD, coins, title, UI tour, hand hint, dev panel, GSAP motion helpers |
| `js/world/` | Route, chambers, gates and gods, guardians, valley, architecture kit, flora, water, glass, obstacles, effects, explorer, vault |
| `js/audio/` | Synthesised music, ambience and sound effects |
| `locales/` | `locales.json` (all English text), plus `locales.js` and `voice.js` generated from it |
| `assets/fonts/`, `assets/images/` | Marcellus and Nunito fonts; title logo, Play icon, coin, hero sprite and stone/fabric textures |
| `assets/VO/en/` | Recorded voice clips, one `.m4a` per text key |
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
- **Title logo / Play button:** re-run `python3 tools/process_title.py <figma_dir>` (writes `assets/images/ui/title-logo.webp` and `assets/images/ui/play.webp`), or replace those two files keeping the names.
- **Title logo / Play icon:** the title sits on gate 1's door. Its size and place are `DOOR_SEAT` in `js/ui/title.js`. The Play button is an icon only; its screen-reader label is the `btnPlay` key (`data-i18n-aria-label` in `index.html`).
- **Coin:** `assets/images/ui/coin.webp`, made by `tools/process_coin.py`. Each gate won adds one coin to the HUD tally (`js/ui/coin.js`).
- **Voice-over:** see the next section.

## Voice-over

Every spoken line is a text key with a clip at `assets/VO/en/<key>.m4a`. The narrator, the hero and each of the eight gods have their own voice. The god lines are keyed `god<N>Hi`, `god<N>Yes`, `god<N>No1` and `god<N>No2`, and the questions are `q1` to `q8`. `game.js` picks them with `godLine` and plays them through the narrator. Greetings and questions are captioned. Praise and wrong-answer lines are voice only, so a wrong answer never puts a hint on screen.

Clips are made locally with the Kokoro model (no online service):

```
HF_HUB_OFFLINE=1 <kokoro venv python> tools/build_vo.py --model-dir <kokoro model dir> --only <key>
python3 tools/build_locales.py        # refreshes locales/voice.js
```

Voices and pitch per speaker are `PITCH` and `GROUPS` in `tools/build_vo.py`. After changing a line's text in `locales.json`, re-record that key so the voice matches the caption.

## Gate arrival and the god

At each gate the camera makes one calm move (`droneCam` in `game.js`, `DRONE_T` about 6.1 s). It holds on the whole door while the god comes down in a beam of light, glides in to his face as he speaks, drifts a little closer, then glides back out and stops before the question appears. The god forms from the crown down inside the beam, with a turning rune circle behind it (`js/world/gate.js`). The cue times are `ASK` in `gate.js`; `ASK_QUICK` is the short version used for reduced motion and replays.

The question then appears on a stone banner, the god draws the figure in gold (`js/ui/diagrams.js`), and the three answer crystals rise. A wrong hit gets the god's gentle line. After a right hit, the banner, the board and the other crystals clear away (`clearAsk` in `gate.js`), the god praises the player, and the gate opens.

Gate 2's angle triangles all follow one rule: each corner has a shaded wedge with an arc, the top value sits inside, and each base value sits under the base at its own corner.

## Dialogue box

The hero and the gods speak in a dialogue box at the bottom of the screen: a round portrait, the speaker's name (`spkHero`, `spkGod1` to `spkGod8`) and the line (`js/ui/narrator.js`). The speaker comes from the line's key (`hero…`, `god<N>…`, `q<N>`). The narrator keeps the plain caption at the top. Portraits are in `assets/images/ui/portraits/`, made by `tools/process_portraits.py`. The captions setting turns the box off too.

## Hero intro

The hero is a drawn sprite with four walk frames per stride (`js/world/sprite.js`). Between frames his body moves with his steps: a dip on each foot plant, a small weight shift and lean. That motion grows with walking speed and eases away when he stops.

After Play, the camera holds the title view, glides down to the hero, shows a cheer, then cranes around and behind into first person (`heroCam`, `craneCam` and `introAnchor` in `game.js`). `S` skips it.

## UI tour and hand hint

- **Tour** (`js/ui/tour.js`): the first time the player reaches gate 1, the game pauses and the tour walks through each HUD control one at a time. It highlights that control and dims the rest. After that the `tourDone` setting is stored. The player can run it again from "How to play" in the pause sheet.
- **New kinds, described once** (`js/ui/tour.js`): the same highlight describes each new kind of obstacle (hanging, slider, shutter, spinning arms) as it first comes into reach on a run, and each new kind of answer option (angle triangles, words, numbers) at its first gate. The hand taps where to hit: each crystal of the obstacle, or all three answers in turn so it never gives away the right one. A kind already described is never described again (the `seen` setting). The glass pane is taught in practice, so it has no description.
- **Hand hint** (`js/ui/handhint.js`): a flat, single-path drawn hand. At gate 1 it shows the "ghost" demo: it glides to the right crystal and taps it, without showing a boomerang hit. On the first glass run it points at the first pane if the player has not hit it after a moment.

## World dressing

- **Guardians** (`js/world/guardians.js`): stone beast statues beside the doors, the runway and the chamber walls. They breathe and move their heads, wings and tails slowly. They cast no shadows, to save cost.
- **Valley** (`js/world/valley.js`): dense jungle, seven distant temples and six waterfalls with moving water and mist (`js/world/water.js`) around the route.
- **Birds** (`birds()` in `js/world/fx.js`): jointed wings that flap in bursts, then glide.
- **Vault** (`js/world/vault.js`, `vaultFx.js`): the final chamber, in the temple style, with treasure and statues of the eight gods.

## Accessibility and motion

Captions, voice-over, full keyboard play (Space/Enter throw, 1–3 or A–C answer, P/Esc pause, M mute, R replay, S skip intro) and 44 px touch targets are built in. A reduced-motion setting (which follows `prefers-reduced-motion`) turns off walking bob, slide sway, spray and door debris, and opens gates instantly. Pause stops game time, audio, timers and all motion together.

## Tests

- `python3 tools/tests/audio_test.py` runs the audio checks in a headless browser.
- The QA scripts used for screenshots and full scripted playthroughs are in `tools/qa/`.
