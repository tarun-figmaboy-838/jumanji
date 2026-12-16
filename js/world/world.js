// =====================================================================
// WORLD MANAGER - owns the route, the shared materials and the live areas.
// Areas are built lazily (current + next) and old ones are disposed.
// =====================================================================
import * as THREE from '../vendor/three/three.module.min.js';
import { Route } from './route.js';
import { materials, makeEnvironment, uniforms } from './materials.js';
import { BUILDERS } from './chambers.js';
import { ShardPool, setGlassSun } from './glass.js';
import { BoomerangFlight } from './boomerang.js';
import { Explorer, FirstPersonArm } from './explorer.js';
import * as TX from './textures.js';
import { PRESETS } from './renderer.js';
import { SlideSpray, DebrisBurst } from './fx.js';
import { SPRITES } from '../content/sprites.js';
import { setObstacleAssets } from './obstacles.js';
import { setGateArt } from './gate.js';
import { GemTrail } from './collectibles.js';
import { Trap } from './trap.js';

export const D_STOP_NOMINAL = 4.4;

export class WorldManager {
  constructor(w3d, assets = {}) {
    this.w3d = w3d;
    this.scene = w3d.scene;
    this.scene.userData.camera = w3d.camera;
    this.route = new Route();
    this.mats = materials();
    TX.setAnisotropy(w3d.renderer.capabilities.getMaxAnisotropy());
    this.env = makeEnvironment(w3d.renderer, PRESETS.ridge);
    this.scene.environment = this.env.texture;
    this.ctx = { route: this.route, mats: this.mats, dStop: D_STOP_NOMINAL, assets, renderer: w3d.renderer };
    setObstacleAssets(assets); setGateArt(assets); GemTrail.art = assets.gem || null;
    this.areas = new Array(BUILDERS.length).fill(null);
    this.shards = new ShardPool(this.scene, 8);
    this.boom = new BoomerangFlight(this.scene);
    this.explorer = new Explorer(this.mats);
    if (assets.sprites) this.explorer.useSprite(assets.sprites, SPRITES);
    this.explorer.addTo(this.scene);
    this.ctx.explorer = this.explorer; // the vault (area 9) lights the explorer's hands and scarf with the gem
    this.arm = new FirstPersonArm(this.mats, w3d.camera);
    this.spray = new SlideSpray(this.scene);
    this.debris = new DebrisBurst(this.scene, this.mats.stoneDark);
    this.stoneBreak = new DebrisBurst(this.scene, this.mats.stoneClean); // engraved answer blocks bursting
    this.trap = new Trap(this.scene, this.mats, this.route); // wrong answer: the trapdoor and the river below
    this.time = 0;
  }

  build(i) {
    if (i < 0 || i >= BUILDERS.length || this.areas[i]) return this.areas[i];
    const a = BUILDERS[i](this.ctx);
    a.group.traverse((o) => { if (o.isMesh && o.material && o.material.isMeshStandardMaterial === undefined) o.frustumCulled = true; });
    this.scene.add(a.group);
    this.areas[i] = a;
    return a;
  }

  /** keep areas [i-1, i+1] alive, build i and i+1, drop the rest */
  ensure(i) {
    this.build(i); this.build(i + 1);
    for (let k = 0; k < this.areas.length; k++) {
      if (this.areas[k] && (k < i - 1 || k > i + 2)) { this.scene.remove(this.areas[k].group); this.areas[k].dispose(); this.areas[k] = null; }
    }
  }

  gate(k) { const a = this.areas[k + 1]; return a ? a.gate : null; }
  area(i) { return this.areas[i]; }

  /** warm up shader programs for everything currently in the scene (avoids first-use hitches) */
  compile() { this.w3d.renderer.compile(this.scene, this.w3d.camera); }

  update(t, dt) {
    this.time = t;
    uniforms.uTime.value = t;
    setGlassSun(this.w3d.cur.sun);
    for (const a of this.areas) if (a) a.update(t, dt);
    this.explorer.updateSprite(this.w3d.camera);
    this.shards.update(dt);
    { const cam = this.w3d.camera, h = this.w3d.renderer ? this.w3d.renderer.domElement.height : 720; GemTrail.pixelScale = h / (2 * Math.tan(cam.fov * Math.PI / 360)); }
    this.debris.update(dt); this.stoneBreak.update(dt); this.trap.update(t, dt);
  }

  disposeAll() {
    this.areas.forEach((a, k) => { if (a) { this.scene.remove(a.group); a.dispose(); this.areas[k] = null; } });
  }
}
