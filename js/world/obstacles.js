// =====================================================================
// OBSTACLES - breakable crystals on the route. Every breakable part has a crystal (visible) and an
// enlarged invisible proxy (generous touch target). Hits use the part-local contact point so moving
// crystal breaks where it was touched. Collision: the camera crossing an intact part's plane.
//
// Look (js/world/obstacleArt.js): one bold, glowing jewel colour per kind (never red or green: those read as
// wrong / right), held by clean polished mounts (brass, ivory stone, jade inlay). Every mount stands on the path
// or hangs from its own frame, and every moving sweep stays inside the corridor's free space: |x| < 2.85 m near
// the floor (curbs, flume walls, pond rims) and clear of the colonnades, guardians and columns in chambers 2..8.
// What is left after a smash never blocks the way on: the gate's frame is an open portal the player walks
// through, the hanger and blade hub stay overhead, and the sled and the sliding door's brass go with the crystal.
// =====================================================================
import * as THREE from '../vendor/three/three.module.min.js';
import { Builder, tube } from './geo.js';
import { triShape } from './glass.js';
import { artMats, crystalMat, crystalSlab, crystalPyramid, stoneBlock, bar, disc, knob, PULSE } from './obstacleArt.js';
import { settings } from '../core/settings.js';
import { TAU, clamp } from '../core/util.js';
import { TABLET } from './gate.js';

/** one jewel colour per kind (no red, no green): sapphire gate, aquamarine pendulum, topaz sled, rose-magenta
 *  sliding gate, amethyst blades */
const GEM = { pane: 0x3b6cff, hanging: 0x16c4f2, slider: 0xff8c1a, shutter: 0xff3fc6, arms: 0xa04dff };
/** the solid each kind is cut as (outline is the pane-local hit triangle) */
const SOLID = {
  pane: (o) => crystalSlab(o, 0.56, 0.085),
  hanging: (o) => crystalSlab(o, 0.46, 0.075),
  slider: (o, w, h) => crystalPyramid(w, h, 1.0),
  shutter: (o) => crystalSlab(o, 0.44, 0.075),
  arms: (o) => crystalSlab(o, 0.22, 0.05, 0.16),
};
const proxyMat = new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide });
let ASSETS = {};
/** loaded images shared with obstacle builders (kept for future kinds) */
export function setObstacleAssets(a) { ASSETS = a || {}; }
void ASSETS;

/** merged static/moving mount meshes for one group (few draw calls), added to `parent` */
function mount(parent, fill) {
  const B = new Builder();
  fill(B);
  const g = B.build(artMats());
  g.children.forEach((m) => { m.castShadow = m.name !== 'slot'; m.receiveShadow = true; });
  parent.add(g);
  return g;
}

/** a breakable crystal part, child of `parent`, centred at its local origin. proxy: optional [w, h] floor size */
function part(parent, w, h, ob, shape = 'up', proxy = null) {
  const g = new THREE.Group();
  const outline = triShape(shape, w, h);
  const type = ob.spec.type, tint = GEM[type] || GEM.pane;
  const pane = new THREE.Mesh((SOLID[type] || SOLID.pane)(outline, w, h), crystalMat(tint));
  pane.castShadow = true; pane.receiveShadow = false;
  const pw = Math.max(w * 1.22 + 0.25, proxy ? proxy[0] : 0), ph = Math.max(h * 1.15 + 0.2, proxy ? proxy[1] : 0);
  const prox = new THREE.Mesh(new THREE.PlaneGeometry(pw, ph), proxyMat);
  const P = { group: g, pane, proxy: prox, w, h, outline, tint, broken: false, obstacle: ob, prevZ: null };
  prox.userData = { kind: 'glass', part: P };
  g.add(pane, prox);
  parent.add(g);
  ob.parts.push(P);
  return P;
}

class Obstacle {
  constructor(spec, route, s, mats, speedMul = 1) {
    this.spec = spec; this.s = s; this.route = route; this.parts = []; this.t = 0; this.speedMul = speedMul;
    this.group = new THREE.Group();
    route.place(this.group, s, 0, 0);
    this.mats = mats;
    this.owned = [];
  }
  targets() { return this.parts.filter((p) => !p.broken).map((p) => p.proxy); }
  get intact() { return this.parts.some((p) => !p.broken); }
  update(dt) { this.t += dt * this.speedMul; }
  dispose() { this.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); this.owned.forEach((m) => m.dispose()); }
}

const camLocal = new THREE.Vector3(), inv = new THREE.Matrix4();
/**
 * returns the intact part the eye collides with this frame (crossing its plane inside its rect)
 */
export function checkCollision(ob, eye) {
  for (const p of ob.parts) {
    if (p.broken) continue;
    p.group.updateMatrixWorld();
    inv.copy(p.group.matrixWorld).invert();
    camLocal.copy(eye).applyMatrix4(inv);
    const z = camLocal.z;
    const crossed = p.prevZ !== null && Math.sign(z) !== Math.sign(p.prevZ) && Math.abs(z - p.prevZ) < 3;
    p.prevZ = z;
    if (!crossed) continue;
    if (insidePoly(p.outline, camLocal.x, camLocal.y, 0.3) || (camLocal.y < insideBottom(p) && Math.abs(camLocal.x) < p.w / 2)) return p;
  }
  return null;
}

/** point inside a convex polygon grown by margin m (signed edge distances) */
function insidePoly(T, x, y, m) {
  const ccw = ((T[1][0] - T[0][0]) * (T[2][1] - T[0][1]) - (T[2][0] - T[0][0]) * (T[1][1] - T[0][1])) > 0;
  for (let i = 0; i < T.length; i++) {
    const a = T[i], b = T[(i + 1) % T.length]; let nx = b[1] - a[1], ny = -(b[0] - a[0]); if (!ccw) { nx = -nx; ny = -ny; }
    const l = Math.hypot(nx, ny) || 1; if ((nx * (x - a[0]) + ny * (y - a[1])) / l > m) return false;
  }
  return true;
}
/** the body below the eye also collides with glass that reaches the ground (not with hanging or raised parts) */
function insideBottom(p) { return p.groundReach ? -p.h / 2 - 1.6 : -1e9; }

// ------------------------------------------------------------------ the five obstacle kinds (all crystals are triangular)
const KINDS = {
  /** SAPPHIRE GATE: a sapphire triangle locked in an open brass-and-ivory portal: two carved posts on the path's
   *  edges and a jade-inlaid brass lintel. Gold clamps hold its two lower corners (from the posts) and its apex
   *  (from the lintel). Nothing crosses the floor: once the crystal is smashed the portal is an open doorway
   *  (3.5 m between the posts, lintel 3.5 m up) that the player runs straight through. */
  pane(ob) {
    const w = 2.9, h = 2.55, base = 0.64, hw = w / 2, top = base + h;
    const px = 1.95, lin = top + 0.3;                                              // post centres, lintel underside
    mount(ob.group, (B) => {
      for (const sx of [-1, 1]) {
        const x = sx * px;
        B.add('stone', stoneBlock(0.56, 0.32, 0.64, [x, 0.11, 0], 0.05));          // post foot (sunk 0.05)
        B.add('stone', stoneBlock(0.36, lin - 0.2, 0.46, [x, 0.2 + (lin - 0.2) / 2, 0], 0.04)); // post
        for (const y of [1.15, 2.55]) B.add('jade', bar(0.39, 0.13, 0.49, [x, y, 0], [0, 0, 0], 0.02)); // jade bands
        B.add('gold', bar(0.5, 0.14, 0.58, [x, lin - 0.07, 0], [0, 0, 0], 0.03));  // capital under the lintel
        // the corner clamp: a brass shoe cupping the crystal's corner on an arm from the post
        B.add('gold', bar(0.36, 0.2, 0.66, [sx * (hw - 0.01), base + 0.02, 0], [0, 0, 0], 0.04));
        B.add('gold', bar(px - hw - 0.1, 0.12, 0.3, [sx * (hw + px - 0.1) / 2, base + 0.02, 0], [0, 0, 0], 0.03));
        B.add('jade', disc(0.06, 0.7, [sx * (hw - 0.01), base + 0.02, 0], 12));    // jade pin through the shoe
      }
      B.add('gold', bar(2 * px + 0.56, 0.26, 0.5, [0, lin + 0.13, 0], [0, 0, 0], 0.04));  // brass lintel
      B.add('jade', bar(2 * px - 0.5, 0.09, 0.52, [0, lin + 0.13, 0], [0, 0, 0], 0.02));  // jade inlay along it
      B.add('stone', stoneBlock(2 * px + 0.72, 0.2, 0.62, [0, lin + 0.36, 0], 0.05));     // carved cap stone
      B.add('gold', knob(0.18, [0, lin + 0.62, 0]));                                      // finial
      // the apex clasp: a brass cup over the crystal's tip, hung from the lintel
      B.add('gold', bar(0.36, 0.24, 0.66, [0, top - 0.01, 0], [0, 0, 0], 0.04));
      B.add('gold', bar(0.14, lin - top, 0.26, [0, (top + lin) / 2 + 0.02, 0], [0, 0, 0], 0.03));
      B.add('jade', disc(0.06, 0.7, [0, top - 0.01, 0], 12));
    });
    const p = part(ob.group, w, h, ob, 'up'); p.group.position.set(0, base + h / 2, 0); p.groundReach = true;
  },

  /** SAPPHIRE PENDULUM: an inverted sapphire hung on brass rods from a jade-banded gantry (two ivory pillars
   *  and a brass beam); it swings gently on its pivot */
  hanging(ob) {
    const x = ob.spec.x || 0, w = 2.0, h = 2.0, top = 4.4, px = 2.55;
    mount(ob.group, (B) => {
      for (const sx of [-1, 1]) {
        B.add('stone', stoneBlock(0.5, 0.36, 0.62, [sx * px, 0.08, 0]));          // pillar foot (sunk 0.1)
        B.add('stone', stoneBlock(0.4, 4.3, 0.46, [sx * px, 2.3, 0], 0.04));      // pillar
        B.add('jade', bar(0.43, 0.14, 0.49, [sx * px, 1.2, 0], [0, 0, 0], 0.02));
        B.add('jade', bar(0.43, 0.14, 0.49, [sx * px, 3.6, 0], [0, 0, 0], 0.02));
        B.add('gold', bar(0.56, 0.16, 0.6, [sx * px, 4.43, 0], [0, 0, 0], 0.03)); // capital
        B.add('gold', knob(0.12, [sx * px, 4.92, 0]));
      }
      B.add('gold', bar(2 * px + 0.5, 0.22, 0.32, [0, 4.62, 0], [0, 0, 0], 0.04)); // beam
      B.add('bronze', bar(0.34, 0.1, 0.34, [x, 4.47, 0], [0, 0, 0], 0.02));        // pivot bracket under the beam
    });
    const pivot = new THREE.Group(); pivot.position.set(x, top, 0); ob.group.add(pivot);
    const p = part(pivot, w, h, ob, 'down'); p.group.position.set(0, -0.95 - h / 2, 0);
    mount(pivot, (B) => {
      B.add('gold', disc(0.1, 0.2, [0, -0.02, 0], 14));                            // knuckle
      for (const sx of [-1, 1]) B.add('gold', tube([[sx * 0.06, -0.04, 0], [sx * (w / 2 - 0.16), -0.92, 0]], 0.028, 2, 6));
      B.add('gold', bar(w + 0.06, 0.08, 0.5, [0, -0.95, 0], [0, 0, 0], 0.02));     // clamp along the crystal's top edge
      for (const sx of [-1, 1]) B.add('gold', knob(0.07, [sx * (w / 2 - 0.16), -0.92, 0]));
    });
    ob.pivot = pivot; ob.phase = x * 1.7;
    ob.anim = (t) => { pivot.rotation.x = Math.sin(t * 1.6 + ob.phase) * 0.09; pivot.rotation.z = Math.sin(t * 1.1 + ob.phase) * 0.05; };
  },

  /** TOPAZ SLED: a topaz pyramid riding a brass sled along a low floor rail across the path, between end stops.
   *  The sweep stays inside the curbs (|x| < 2.75), so it is narrower and travels less than the old overhead
   *  slider, sized to block the eye for the same share of its period. The sled belongs to the crystal (it goes
   *  when the crystal is smashed); only the flush rail stays. */
  slider(ob) {
    const w = 1.6, h = 1.78, yb = 0.32, span = 1.8, period = ob.spec.period || 3.2, half = 2.72;
    mount(ob.group, (B) => {
      B.add('stone', stoneBlock(2 * half + 0.04, 0.16, 0.8, [0, 0.03, 0], 0.03));  // sleeper bed (sunk 0.05)
      for (const sz of [-1, 1]) B.add('gold', bar(2 * half, 0.06, 0.09, [0, 0.14, sz * 0.24], [0, 0, 0], 0.015));
      for (const sx of [-1, 1]) {
        B.add('gold', bar(0.08, 0.3, 0.7, [sx * (half - 0.04), 0.24, 0], [0, 0, 0], 0.025)); // end stops
        B.add('jade', knob(0.07, [sx * (half - 0.04), 0.44, 0]));
      }
    });
    const car = new THREE.Group(); ob.group.add(car);
    const cy = yb + h / 2, p = part(car, w, h, ob, 'up'); p.group.position.set(0, cy, 0);
    mount(p.group, (B) => {
      B.add('gold', bar(w + 0.06, 0.08, 1.1, [0, 0.27 - cy, -0.12], [0, 0, 0], 0.02));     // sled deck (under the whole pyramid)
      for (const sz of [-1, 1]) B.add('bronze', bar(w - 0.1, 0.06, 0.12, [0, 0.2 - cy, sz * 0.24], [0, 0, 0], 0.02)); // skids on the rails
    });
    ob.anim = (t) => { car.position.x = Math.sin((t - (ob.contactT || 0)) * TAU / period) * span; };
  },

  /** ROSE SLIDING GATE: a right-angled crystal door that slides out of an ivory gatehouse beside the path
   *  on a low floor rail and back in. The gatehouse is hollow: the door runs between its cheek walls. The door's
   *  brass stile and shoe belong to the crystal, so nothing keeps sweeping across the path after a smash. */
  shutter(ob) {
    const side = ob.spec.side || 1, w = 3.0, h = 2.8, yb = 0.22, period = ob.spec.period || 3.6, shut = 0.483, travel = 4.42;
    const x0 = 2.6, x1 = 5.71, zi = 0.34, zo = 0.56, H = 3.42, cx = side * (x0 + x1) / 2, L = x1 - x0;
    mount(ob.group, (B) => {
      const pw = L - 0.8, ph = H - 1.35, py = H / 2 + 0.12, pcx = cx + side * 0.06;
      for (const sz of [-1, 1]) {
        const zf = sz * zo;
        B.add('stone', stoneBlock(L, H + 0.1, zo - zi, [cx, H / 2 - 0.05, sz * (zi + zo) / 2], 0.04)); // cheek walls
        B.add('stone', stoneBlock(L - 0.04, 0.3, zo - zi + 0.08, [cx, 0.05, sz * (zi + zo + 0.08) / 2], 0.04)); // base course
        B.add('jade', bar(pw, ph, 0.03, [pcx, py, zf + sz * 0.012], [0, 0, 0], 0.01));                   // polished jade panel
        for (const dy of [-1, 1]) B.add('gold', bar(pw + 0.1, 0.05, 0.05, [pcx, py + dy * (ph / 2 + 0.025), zf + sz * 0.02], [0, 0, 0], 0.012));
        for (const dx of [-1, 1]) B.add('gold', bar(0.05, ph + 0.15, 0.05, [pcx + dx * (pw / 2 + 0.025), py, zf + sz * 0.02], [0, 0, 0], 0.012));
        B.add('gold', new THREE.CylinderGeometry(0.42, 0.42, 0.05, 3, 1).rotateX(Math.PI / 2).rotateZ(Math.PI).translate(pcx, py - 0.06, zf + sz * 0.04)); // the triangle emblem
        B.add('gold', bar(0.05, H - 0.05, zo - zi + 0.03, [side * (x0 - 0.02), H / 2, sz * (zi + zo) / 2], [0, 0, 0], 0.012)); // brass jambs of the slot
      }
      B.add('stone', stoneBlock(0.14, H + 0.1, 2 * zi + 0.02, [side * (x1 - 0.07), H / 2 - 0.05, 0], 0.03)); // end wall
      const rx = side * (x0 - 0.12 + x1) / 2;
      B.add('stone', stoneBlock(L + 0.12, 0.3, 2 * zo + 0.2, [rx, H + 0.15, 0], 0.05));         // roof slab
      B.add('gold', bar(L + 0.14, 0.05, 2 * zo + 0.24, [rx, H + 0.02, 0], [0, 0, 0], 0.015));   // brass cornice
      B.add('gold', bar(0.14, 0.18, 2 * zi + 0.1, [side * (x0 + 0.02), H - 0.09, 0], [0, 0, 0], 0.02)); // slot lintel (above the door)
      B.add('stone', stoneBlock(L - 0.5, 0.2, 2 * zo - 0.1, [rx, H + 0.4, 0], 0.04));            // upper step of the roof
      B.add('gold', knob(0.15, [rx, H + 0.62, 0]));
      // the floor rail the door runs on, from beyond the far side of the path into the gatehouse
      const r0 = -side * 2.35, r1 = side * (x1 - 0.2);
      B.add('stone', stoneBlock(Math.abs(r1 - r0), 0.1, 0.5, [(r0 + r1) / 2, 0.0, 0], 0.02));
      B.add('gold', bar(Math.abs(r1 - r0), 0.09, 0.12, [(r0 + r1) / 2, 0.095, 0], [0, 0, 0], 0.015));
      B.add('gold', bar(0.1, 0.18, 0.5, [r0 - side * 0.02, 0.1, 0], [0, 0, 0], 0.02));          // far end stop
    });
    const slide = new THREE.Group(); ob.group.add(slide);
    const cy = yb + h / 2, p = part(slide, w, h, ob, side > 0 ? 'right' : 'left'); p.group.position.set(0, cy, 0); p.groundReach = true;
    mount(p.group, (B) => {
      B.add('gold', bar(0.11, h + 0.1, 0.56, [side * (w / 2 + 0.05), 0, 0], [0, 0, 0], 0.02));        // stile on the trailing edge
      B.add('gold', bar(w + 0.14, 0.09, 0.5, [0, yb - 0.035 - cy, 0], [0, 0, 0], 0.02));              // shoe on the rail
      B.add('jade', knob(0.06, [side * (w / 2 + 0.05), h / 2 + 0.11, 0]));
    });
    ob.anim = (t) => { const c = 0.5 - 0.5 * Math.cos((t - (ob.contactT || 0)) * TAU / period); slide.position.x = side * (-shut + c * travel); };
  },

  /** AMETHYST BLADES: two crystal blades spinning on a brass hub held over the path by a cantilever arm from an
   *  ivory tower at the path's edge (spec.side). The whole sweep (r 2.33 m around a hub 3.6 m up) stays above
   *  the floor and inside the curbs; the tower and arm sit behind the blade plane, outside the blade circle. */
  arms(ob) {
    const side = ob.spec.side || 1, rpm = (ob.spec.rpm || 13) * (ob.spec.motionMul || 1), hubY = 3.6, zr = 0.7;
    const r0 = 0.38, L = 1.95, wA = 1.3, tx = side * 2.55;
    mount(ob.group, (B) => {
      B.add('stone', stoneBlock(0.4, 0.34, 0.66, [tx, 0.07, 0.2]));                  // tower foot (sunk 0.1)
      B.add('stone', stoneBlock(0.34, hubY + 0.55, 0.5, [tx, (hubY + 0.55) / 2, 0.2], 0.04)); // tower
      for (const y of [1.3, 2.6]) B.add('jade', bar(0.39, 0.13, 0.53, [tx, y, 0.2], [0, 0, 0], 0.02));
      B.add('gold', bar(0.48, 0.16, 0.62, [tx, hubY + 0.6, 0.2], [0, 0, 0], 0.03));
      B.add('gold', knob(0.12, [tx, hubY + 0.82, 0.2]));
      B.add('gold', bar(Math.abs(tx) - 0.1, 0.2, 0.22, [tx / 2 - side * 0.05, hubY, 0.24], [0, 0, 0], 0.03)); // cantilever arm
      B.add('gold', bar(0.4, 0.34, 0.56, [tx, hubY, 0.2], [0, 0, 0], 0.03));          // collar where the arm meets the tower
      B.add('bronze', disc(0.22, 0.32, [0, hubY, 0.32], 20));                         // bearing housing behind the hub
      B.add('bronze', disc(0.09, 0.22, [0, hubY, 0.56], 12));                         // axle into the hub
    });
    const rot = new THREE.Group(); rot.position.set(0, hubY, zr); ob.group.add(rot);
    mount(rot, (B) => {
      B.add('gold', disc(0.33, 0.2, [0, 0, 0.02], 24));                               // hub
      B.add('jade', knob(0.16, [0, 0, 0.14]));                                         // jade cap
      for (const k of [-1, 1]) {
        B.add('gold', bar(r0, 0.2, 0.16, [k * r0 / 2, 0, 0], [0, 0, 0], 0.03));          // blade root
        B.add('gold', bar(0.1, wA + 0.08, 0.3, [k * (r0 + 0.01), 0, 0], [0, 0, 0], 0.03)); // clamp along the blade's base
      }
    });
    for (const k of [0, 1]) {
      const arm = new THREE.Group(); arm.rotation.z = k * Math.PI; rot.add(arm);
      const p = part(arm, L, wA, ob, 'blade', [L * 1.25 + 0.3, 1.5]); p.group.position.set(r0 + L / 2, 0, 0);
    }
    const w = rpm / 60 * TAU;
    // blade 0 sweeps down through the eye line at the contact time, with the same small lead the old side pier had
    // (its blade met the eye 0.064 rad early), so the blocking window matches the old blades (see the run sim)
    const lead = -side * 0.064;
    ob.anim = (t) => { rot.rotation.z = -Math.PI / 2 + lead + (t - (ob.contactT || 0)) * w * -side; };
  },
};

/** motionMul speeds the obstacle's own motion (gate 8). Animation is keyed to the run clock. */
export function createObstacle(spec, route, s, mats, motionMul = 1) {
  const ob = new Obstacle(spec, route, s, mats, motionMul);
  KINDS[spec.type](ob, mats);
  ob.contactT = (spec.t || 0) * motionMul;
  /** pose for run time t (seconds since the run began) */
  ob.setTime = function (t) { this.t = t * this.speedMul; if (this.anim) this.anim(this.t); };
  ob.update = function (dt) { this.setTime(this.t / this.speedMul + dt); };
  ob.setTime(0);
  /** ambient life (world time): the crystals' glow breathes (steady under reduced motion) */
  ob.idle = function (t) { PULSE.value = settings.reducedMotion ? 0 : 1; if (this.idleExtra) this.idleExtra(t); };
  return ob;
}

/** the gate-1 camera stops TABLET.front + frameDistance() before gate 1; frameDistance() is 4.2..6.3 m on
 *  desktop and tablet screens and up to ~7.3 m on short phone screens in landscape (380..280 px tall) */
const FRAME_MAX = 7.4, PRACTICE_GAP = 0.5;
/** the practice pane on the landing (same pane kind). It never stands closer to gate 1 than the farthest gate-1
 *  camera stop (plus its own half depth), so at the gate-1 stop it is always behind the camera, whatever the
 *  screen, and the player walks through its open portal on the way to the gate. */
export function createPracticePane(route, s, mats) {
  const safe = route.gates[0] - TABLET.front - FRAME_MAX - PRACTICE_GAP;
  return createObstacle({ type: 'pane', x: 0 }, route, Math.min(s, safe), mats);
}
export { clamp, tube };
