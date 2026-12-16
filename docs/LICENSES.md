# Third-party components and assets

| Component | Where | Licence |
|---|---|---|
| Three.js r170 | `js/vendor/three/` | MIT (see `js/vendor/three/LICENSE`) |
| GSAP 3.12.5 | `js/vendor/gsap/` | GreenSock Standard "no charge" licence (free for commercial use) |
| Marcellus (font) | `assets/fonts/marcellus-regular.ttf` | SIL Open Font License 1.1 (`assets/fonts/OFL-marcellus.txt`) |
| Nunito (font) | `assets/fonts/nunito-var.woff2` | SIL Open Font License 1.1 (`assets/fonts/OFL-nunito.txt`) |
| Title logo, Play button | `assets/images/title-logo.webp`, `assets/images/play-button.webp` | Generated with Figma AI for this project; use under Figma's terms for AI-generated content |
| Stone, carving, paving, brick and fabric textures | `assets/images/textures/` | Generated with Figma AI for this project, then processed locally by `tools/process_textures.py` |

All 3D geometry (ruins, flora, explorer, boomerang, water, crystals) is generated procedurally in code. All music, ambience and sound effects are synthesised at runtime with Web Audio; the game ships no audio files.

Note: the title logo image contains the English game name. The localized name is also present as text in the page (`<h1>`, screen-reader visible).
