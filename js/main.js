// =====================================================================
// MAIN - boot: locales -> fonts + images -> world -> game. One loop drives everything
// (rendering, game state, GSAP, audio scheduling). Everything loads from this folder: no network.
//   ?view=<s>[&up=&x=&yaw=&pitch=&fly]  developer camera at route distance s (no game)
//   ?dev=1                              developer panel: jump straight to any screen (js/ui/devjump.js, loaded only then)
// =====================================================================
import * as THREE from './vendor/three/three.module.min.js';
import { World3D } from './world/renderer.js';
import { WorldManager } from './world/world.js';
import { applyImageTextures } from './world/materials.js';
import { Game } from './game/game.js';
import { initMotion, stepMotion } from './ui/motion.js';
import { settings } from './core/settings.js';

const params = new URLSearchParams(location.search);

function loadTexture(url) {
  return new Promise((res) => {
    new THREE.TextureLoader().load(url, (t) => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; res(t); }, undefined, () => res(null));
  });
}

async function boot() {
  window.I18n.applyStatic();
  document.title = window.T('docTitle');
  initMotion();
  const fonts = document.fonts ? Promise.all([document.fonts.load('900 64px Nunito'), document.fonts.load('800 32px Nunito'), document.fonts.load('400 32px Marcellus')]).catch(() => null) : Promise.resolve();
  const TEX = ['stone', 'stone_n', 'carve', 'carve_n', 'paving', 'paving_n', 'brick', 'brick_n', 'ikat', 'linen', 'canvas', 'leather'];
  const [logo, sprites, tiger, tigerN, gem, , ...texList] = await Promise.all([loadTexture('assets/images/title-logo-jade.webp'),
    loadTexture('assets/images/sprites/explorer.webp'), loadTexture('assets/images/obstacles/tiger.webp'), loadTexture('assets/images/obstacles/tiger_n.jpg'),
    loadTexture('assets/images/ui/gem.webp'), fonts,
    ...TEX.map((n) => loadTexture('assets/images/textures/' + n + '.jpg'))]);
  const tex = {}; TEX.forEach((n, i) => { tex[n.replace('_n', 'N')] = texList[i]; });
  let w3d;
  try { w3d = new World3D(document.getElementById('view')); } catch (e) { window.__pbTrouble && window.__pbTrouble('noWebgl'); return; }
  if (tigerN) tigerN.colorSpace = THREE.NoColorSpace;
  const world = new WorldManager(w3d, { logo, sprites, tiger, tigerN, gem });
  applyImageTextures(world.mats, tex);
  window.__pb = { w3d, world, THREE };
  window.__pbStarted = true;
  if (params.has('view')) return devView(w3d, world);

  const game = new Game(w3d, world);
  window.__pb.game = game;
  game.start();
  checkOrientation();
  addEventListener('resize', checkOrientation);
  document.body.classList.remove('is-booting');
  let last = performance.now();
  const frame = (now) => {
    const dtReal = Math.min(0.1, Math.max(0, (now - last) / 1000)); last = now;
    const dt = Math.min(dtReal, 1 / 20);
    stepMotion(dtReal);
    game.update(dt, dtReal);
    w3d.updateLight(dtReal);
    w3d.render();
    w3d.adapt(dtReal);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  if (params.get('dev') === '1') import('./ui/devjump.js').then((m) => m.initDevJump(game)).catch((e) => console.error('[devjump]', e));
  void settings;
}

/** portrait phones: ask to turn the device (the game frames for landscape) */
function checkOrientation() {
  const r = document.getElementById('rotate');
  const portrait = innerHeight > innerWidth * 1.15 && Math.min(innerWidth, innerHeight) < 600;
  r.hidden = !portrait;
}

function devView(w3d, world) {
  const s0 = parseFloat(params.get('view'));
  world.ensure(world.route.chamberAt(s0));
  const cam = w3d.camera, f = {}, PRESET = ['ridge', 'c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'exit'];
  let s = s0, last = performance.now(), id = -1;
  const yaw = parseFloat(params.get('yaw') || '0'), up = parseFloat(params.get('up') || '1.65'), x = parseFloat(params.get('x') || '0'), pitch = parseFloat(params.get('pitch') || '0');
  const fly = params.has('fly');
  document.body.classList.remove('is-booting');
  const frame = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (fly) s += dt * 4.4;
    const a = world.route.chamberAt(s);
    if (a !== id) { id = a; world.ensure(a); w3d.setPreset(PRESET[a], !fly); }
    world.route.frame(s, f);
    cam.position.copy(f.pos).addScaledVector(f.right, x); cam.position.y = f.pos.y + up;
    cam.rotation.set(pitch, -f.heading + yaw, 0);
    world.update(now / 1000, dt);
    w3d.updateLight(dt); w3d.render();
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

window.I18n.load(boot);
