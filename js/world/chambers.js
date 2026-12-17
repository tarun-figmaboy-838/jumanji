// =====================================================================
// CHAMBERS - composition of the entry valley (0), the eight chambers (1..8) and the exit (9).
// Each build returns { id, group, gate, obstacles, practice, update(t, dt), dispose() }.
// Only the current and the next area are alive at a time (js/world/world.js).
// =====================================================================
import * as THREE from '../vendor/three/three.module.min.js';
import { Builder, rbox, xf, contactAO, merge, tube, foliageBlob, swayByHeight, paint, lathe, disposeTree } from './geo.js';
import { Forest, scatter, species } from './flora.js';
import * as K from './kit.js';
import { groundRibbon, pathStrip, curbs, bankProfile } from './terrain.js';
import { waterSurfaceMaterial, fallMaterial, waterfallGeo, Mist, slideMaterial, slideGeo, stepFlow, troughGeo, edgeAttr } from './water.js';
import { buildValley, SKY_WATER } from './valley.js';
import { Gate, TABLET } from './gate.js';
import { createObstacle, createPracticePane } from './obstacles.js';
import * as FX from './fx.js';
import { GemTrail } from './collectibles.js';
import { Vault } from './vault.js';
import { guardians, attachGuardians, withGuardians, statuePair, bustPair } from './guardians.js';
import { Temple, sunkFloor, stations, templeKeys, ST, CL, CV, DK } from './temple.js';
import * as TX from './textures.js';
import { LEVELS, RUN_RULES } from '../content/levels.js';
import { LANDING_Y, STAIR_LEN, GATE1_S } from './route.js';
import { rng, fbm2, noise3, smooth, clamp, lerp, TAU } from '../core/util.js';

/** distance travelled t seconds into a run (smooth 0.8 s acceleration, then cruise) */
export function runDist(t, v) {
  const a = RUN_RULES.accel;
  if (t <= a) { const x = t / a; return v * a * (x * x * x - 0.5 * x * x * x * x); }
  return v * a * 0.5 + v * (t - a);
}

const M4 = () => new THREE.Matrix4();

/** shared helpers for one area */
function area(ctx, id, { s0, s1, height, pathHalf = 2.9, path = true, curbsOn = true, groundS0, groundS1, skipCurb }) {
  const { route, mats } = ctx;
  const b = new Builder(), forest = new Forest(mats), group = new THREE.Group(), fx = [], owned = [];
  const g0 = groundS0 ?? s0 - 3, g1 = groundS1 ?? s1 + 3;
  b.add('ground', groundRibbon(route, { s0: g0, s1: g1, height }));
  if (path) { b.add('paving', pathStrip(route, { s0, s1, half: pathHalf })); if (curbsOn) curbs(b, route, { s0, s1, half: pathHalf, skip: skipCurb || (() => false) }); }
  const P = new THREE.Vector3(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), mm = new THREE.Matrix4();
  const plant = (name, s, x, scale = 1, yaw = 0, sink = 0.05) => {
    route.at(s, x, height(s, x) - sink, P);
    Q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    forest.add(name, mm.compose(P, Q, S.setScalar(scale)));
  };
  /** matrix at (s, x) standing on the terrain, facing along the path (+ yaw) */
  const at = (s, x, yaw = 0, up = null) => route.matrix(s, x, up ?? height(s, x), yaw, M4());
  const scatterPlant = (name, opts, scaleMul = 1) => scatter(route, opts).forEach((p) => plant(name, p.s, p.x, p.scale * scaleMul, p.yaw));
  return { b, forest, group, fx, owned, plant, at, scatterPlant, height, route, mats, id, s0, s1 };
}

/** the living layer: leaves drifting down through the light, gnats over the plants, mist in damp places.
 *  Leaves stay out of the gate-tablet zone (they read as specks on the answer cards): beside the path only
 *  wherever a gate stands, and none at all inside the enclosed temple halls. */
const MISTY = new Set([0, 2, 6, 7]);
function life(A) {
  const { route } = A, L = A.s1 - A.s0, nb = Math.max(1, Math.round(L / 24)), f = {};
  if (!A.indoor) {
    for (let i = 0; i < nb; i++) {
      const s = A.s0 + L * (i + 0.5) / nb; route.frame(s, f);
      if (A.id === 0) { A.fx.push(FX.leaves({ center: route.at(s, 0, 0.1), area: [22, 9, L / nb + 4], count: 20, yaw: -f.heading, seed: A.id * 7 + i })); continue; }
      for (const sx of [-1, 1]) A.fx.push(FX.leaves({ center: route.at(s, sx * 8.6, 0.1), area: [7.2, 9, L / nb + 4], count: 10, yaw: -f.heading, seed: A.id * 7 + i * 2 + (sx > 0 ? 1 : 0) }));
    }
  }
  const mid = (A.s0 + A.s1) / 2; route.frame(mid, f);
  if (MISTY.has(A.id)) A.fx.push(FX.mist({ center: route.at(mid, 0, 0), area: [A.indoor ? 13 : 30, L], count: Math.round(L / (A.indoor ? 9 : 6)), opacity: A.indoor ? 0.1 : 0.16, yaw: -f.heading, seed: A.id }));
}

function finish(A, extra = {}) {
  const g = A.group;
  if (extra.life !== false) life(A);
  if (extra.gate && !A.indoor) gateRoots(A, extra.gate.s, Math.round(extra.gate.s));
  g.add(A.b.build(A.mats));
  g.add(A.forest.build());
  A.fx.forEach((f) => g.add(f.object));
  const obstacles = extra.obstacles || [];
  obstacles.forEach((o) => g.add(o.group));
  // runs carry a trail of collectible gems (laid out at run start, between the obstacles)
  const gems = obstacles.length ? new GemTrail(A.route) : null;
  if (gems) g.add(gems.object);
  if (extra.practice) g.add(extra.practice.group);
  if (extra.gate) g.add(extra.gate.group);
  (extra.objects || []).forEach((o) => g.add(o));
  if (extra.stele) g.add(extra.stele);
  return {
    id: A.id, group: g, gate: extra.gate || null, obstacles, gems, practice: extra.practice || null, stele: extra.stele || null,
    update(t, dt) { if (gems) gems.update(t, dt); A.fx.forEach((f) => f.update(t, dt)); (extra.updates || []).forEach((u) => u(t, dt)); obstacles.forEach((o) => o.idle(t)); if (extra.practice) extra.practice.idle(t); },
    dispose() { if (gems) gems.dispose(); A.fx.forEach((f) => f.dispose && f.dispose()); obstacles.forEach((o) => o.dispose()); if (extra.gate) extra.gate.dispose(); disposeTree(g); A.owned.forEach((m) => m.dispose && m.dispose()); },
  };
}

/** standard forest dressing along an area */
function dress(A, { s0, s1, trees = 24, tall = 8, palms = 5, banana = 12, ferns = 40, bush = 22, grass = 50, rocks = 14, flower = 0, seed = 1, xMin = 7, avoid = [] }) {
  const o = { s0, s1, avoid };
  A.scatterPlant('tree', { ...o, xMin: xMin + 2, xMax: 42, count: trees, seed: seed + 1, minGap: 5 });
  A.scatterPlant('treeTall', { ...o, xMin: xMin + 8, xMax: 44, count: tall, seed: seed + 2, minGap: 7 });
  A.scatterPlant('palm', { ...o, xMin: xMin, xMax: 22, count: palms, seed: seed + 3, minGap: 4 });
  A.scatterPlant('banana', { ...o, xMin: 4.4, xMax: 14, count: banana, seed: seed + 4, minGap: 2.5 });
  A.scatterPlant('fern', { ...o, xMin: 3.7, xMax: 12, count: ferns, seed: seed + 5 });
  A.scatterPlant('bush', { ...o, xMin: 3.8, xMax: 16, count: bush, seed: seed + 6 });
  A.scatterPlant('grass', { ...o, xMin: 3.35, xMax: 8, count: grass, seed: seed + 7 }, 1.1);
  A.scatterPlant('rock', { ...o, xMin: 3.6, xMax: 20, count: rocks, seed: seed + 8 }, 0.7);
  if (flower) A.scatterPlant('frangipani', { ...o, xMin: 5, xMax: 14, count: flower, seed: seed + 9, minGap: 4 });
  // ruins: tumbled blocks, fallen columns and broken stumps among the plants
  const r = rng(seed + 50), n = Math.round((s1 - s0) / 3.2);
  for (let i = 0; i < n; i++) {
    const s = r.range(s0, s1), x = r.sign() * r.range(Math.max(3.7, xMin - 4), xMin + 6);
    if (avoid.some((a) => Math.abs(s - a.s) < a.ds && Math.abs(x - a.x) < a.dx)) continue;
    const k = r();
    if (k < 0.55) K.rubble(A.b, A.at(s, x, r.range(0, TAU)), 0, 0, r, 0, r.int(2, 4));
    else if (k < 0.8) K.fallenColumn(A.b, A.at(s, x, r.range(0, TAU)), { r: r.range(0.26, 0.38), segs: r.int(2, 4), seed: i + seed });
    else K.pillar(A.b, A.at(s, x, r.range(0, TAU)), { h: r.range(2.5, 4), r: 0.3, broken: true, seed: i + seed });
  }
}

/** strangler-fig roots poured over the gate towers, with trees rooted on top: the ruin has been taken by the forest.
 *  The roots run down the towers' outer flanks (never in front of the door face, where they read as stripes). */
function gateRoots(A, S, seed) {
  const r = rng(seed * 3 + 1), m = A.route.matrix(S, 0, 0, 0, new THREE.Matrix4()), roots = [], blobs = [];
  for (const sx of [-1, 1]) {
    const cx = sx * r.range(4.6, 5.2), top = r.range(8.8, 10.2);
    for (let k = 0; k < 4; k++) {
      const x0 = cx + sx * r.range(0, 0.5), z0 = r.range(-1.5, 0.2), xs = sx * r.range(5.35, 5.6), zs = r.range(-1.7, 0.5);
      const xe = sx * r.range(5.9, 7.0), ze = zs + r.range(-0.6, 0.6);
      const pts = [[x0, top, z0], [xs, top - 1.2, zs * 0.7 + z0 * 0.3], [xs + sx * 0.05, top * 0.6, zs], [xs + sx * 0.12, top * 0.28, zs + r.range(-0.2, 0.2)], [xe, 0.5, ze], [xe + sx * r.range(0.2, 0.6), -0.1, ze + r.range(-0.3, 0.3)]];
      roots.push(tube(pts, r.range(0.13, 0.24), 26, 7, (t) => 1 - t * 0.4));
      if (r() < 0.5) { const pa = pts[3]; roots.push(tube([pa, [pa[0] + sx * r.range(0.3, 0.8), pa[1] * 0.5, pa[2] + r.range(-0.3, 0.3)], [pa[0] + sx * r.range(0.6, 1.4), -0.1, pa[2] + r.range(-0.5, 0.5)]], 0.07, 12, 5, (t) => 1 - t * 0.6)); }
    }
    // the tree that took the tower: a short trunk and a broad canopy
    roots.push(tube([[cx, top - 0.5, -0.6], [cx + sx * 0.3, top + 1.2, -0.7], [cx + sx * 0.1, top + 2.4, -0.5]], 0.42, 8, 9, (t) => 1 - t * 0.4));
    for (let j = 0; j < 3; j++) blobs.push(xf(foliageBlob(r.range(2.2, 3.0), 1, (a, b2, c) => noise3(a + j * 5 + seed, b2, c), 0x86b04a, 0x20431c, 0.6), [cx + sx * r.range(-0.5, 1.8), top + r.range(2.6, 3.6), r.range(-1.8, 0.4)]));
  }
  const tg = merge(roots); contactAO(tg, 0, 2.5, 0.45); tg.applyMatrix4(m); A.b.add('bark', tg);
  const cg = merge(blobs); swayByHeight(cg, 9, 15, 1.5, 0.3); cg.applyMatrix4(m); A.b.add('foliage', cg);
}

/** obstacles of a run, placed by contact time from the previous gate's camera stop */
function runObstacles(ctx, level, prevGateS) {
  const run = level.run; if (!run || !run.obstacles) return [];
  const stop = prevGateS - TABLET.front - ctx.dStop;
  return run.obstacles.map((spec) => {
    const s = stop + runDist(spec.t, run.speed);
    const ob = createObstacle({ ...spec, motionMul: run.motion || 1 }, ctx.route, s, ctx.mats, run.motion || 1);
    ob.contactS = s;
    return ob;
  });
}

/** banyan: buttressed trunk, aerial roots, broad canopy (static, merged) */
function banyan(A, s, x, scale = 1, seed = 1) {
  const r = rng(seed), m = A.at(s, x, r.range(0, TAU));
  const parts = [], roots = [];
  const H = 13 * scale;
  parts.push(tube([[0, -0.5, 0], [0.3, H * 0.4, 0.2], [0, H * 0.75, -0.2], [0.4, H, 0]], 1.3 * scale, 12, 12, (t) => 1 - t * 0.55));
  for (let k = 0; k < 7; k++) { const a = k / 7 * TAU; parts.push(tube([[0, 2.5 * scale, 0], [Math.cos(a) * 1.6 * scale, 1.0, Math.sin(a) * 1.6 * scale], [Math.cos(a) * 3.2 * scale, -0.2, Math.sin(a) * 3.2 * scale]], 0.55 * scale, 6, 7, (t) => 1 - t * 0.7)); }
  const branchEnds = [];
  for (let k = 0; k < 6; k++) {
    const a = k / 6 * TAU + 0.4, L = r.range(5, 8) * scale, y0 = H * r.range(0.65, 0.85);
    const e = [Math.cos(a) * L, y0 + r.range(1, 2.5), Math.sin(a) * L]; branchEnds.push(e);
    parts.push(tube([[0, y0, 0], [Math.cos(a) * L * 0.5, y0 + 1.5, Math.sin(a) * L * 0.5], e], 0.45 * scale, 8, 7, (t) => 1 - t * 0.6));
    for (let j = 0; j < 3; j++) { const t = r.range(0.35, 0.95), px = Math.cos(a) * L * t, pz = Math.sin(a) * L * t, py = y0 + 1.5 * t; roots.push(tube([[px, py, pz], [px + r.range(-0.3, 0.3), py * 0.5, pz + r.range(-0.3, 0.3)], [px, -0.1, pz]], 0.06 * scale + r.range(0, 0.05), 6, 5)); }
  }
  const tg = merge([...parts, ...roots]); contactAO(tg, 0, 3, 0.4); tg.applyMatrix4(m); A.b.add('bark', tg);
  const blobs = [...branchEnds, [0, H + 1.5, 0]].map((p, i) => xf(foliageBlob(r.range(3.6, 4.8) * scale, 1, (a, b2, c) => noise3(a + i * 3, b2, c), 0x86b04a, 0x20431c, 0.55), p));
  const cg = merge(blobs); swayByHeight(cg, H * 0.6, H * 1.5, 1.5, 0.3); cg.applyMatrix4(m); A.b.add('foliage', cg);
}

/** steps that follow the route (curves included): solid treads from y0 to y1 over [s0, s1] */
function routeStairs(A, s0, s1, width = 6.4) {
  const { route } = A, n = Math.max(2, Math.round((route.y(s1) - route.y(s0)) / 0.2));
  const ds = (s1 - s0) / n, base = route.y(s0) - 0.6;
  for (let i = 0; i < n; i++) {
    const sm = s0 + ds * (i + 0.5), top = route.y(s0) + (route.y(s1) - route.y(s0)) * (i + 1) / n;
    const g = rbox(width, top - base, ds + 0.06, 0.03, 1);
    xf(g, [0, (top - base) / 2, 0]);
    g.applyMatrix4(route.matrix(sm, 0, 0, 0, M4()).multiply(new THREE.Matrix4().makeTranslation(0, base - route.y(sm), 0)));
    A.b.add('stoneClean', g);
  }
}

function waterPlane(route, s0, s1, x0, x1, yOff, matOpts) {
  const rows = Math.max(2, Math.ceil((s1 - s0) / 2)), pos = [], uv = [], idx = [];
  const f = {};
  for (let i = 0; i <= rows; i++) {
    const s = s0 + (s1 - s0) * i / rows; route.frame(s, f);
    for (const x of [x0, x1]) { pos.push(f.pos.x + f.right.x * x, f.pos.y + yOff, f.pos.z + f.right.z * x); uv.push(x, s); }
    if (i < rows) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  edgeAttr(g, (i) => i % 2, Math.abs(x1 - x0)); // foam lapping along both long banks (edge: metres, 0 = none)
  const mat = waterSurfaceMaterial({ edge: 0.55, ...matOpts }); mat.userData.owned = true;
  const m = new THREE.Mesh(g, mat); m.receiveShadow = false; m.renderOrder = 1;
  return m;
}

/** water planes inside the roofed halls reflect warm stone, not the open sky */
function indoorWater(mesh) {
  const u = mesh.material.uniforms; u.uSky.value.set(0x2f7a70); u.uSunDir.value.set(0.2, 0.9, 0.3).normalize();
  return mesh;
}

/** a stepped stone channel along the route with water sliding down it from sTop to sBot.
 *  level(s) is the absolute, stepped water height; beds and kerbs are cut where the level changes. */
function slideChannel(A, mat, { sTop, sBot, xc, half = 0.5, level, kerb = 0.22, depth = 1.5, rim = 0.3, bedKey = 'stoneDark', kerbKey = 'stoneClean', piece = 2.6, bedRange = null }) {
  const { route } = A;
  const pointAt = (s, y) => { const p = route.at(s, xc, 0); p.y = y; return p; };
  const film = new THREE.Mesh(slideGeo(stepFlow(pointAt, level, sTop, sBot, 0.25), { halfW: half, segX: 6 }), mat);
  film.renderOrder = 2; A.group.add(film);
  const lo = bedRange ? bedRange[0] : Math.min(sTop, sBot), hi = bedRange ? bedRange[1] : Math.max(sTop, sBot), kx = half + 0.06 + kerb / 2;
  let a = lo;
  while (a < hi - 0.02) {
    const La = level(a + 0.01);
    let b = Math.min(hi, a + piece);
    for (let s = a + 0.1; s <= b + 1e-6; s += 0.1) {
      if (Math.abs(level(s) - La) > 0.02) { let x = s - 0.1, y = s; for (let k = 0; k < 12; k++) { const m = (x + y) / 2; if (Math.abs(level(m) - La) > 0.02) y = m; else x = m; } b = x; break; }
    }
    if (b - a < 0.05) b = Math.min(hi, a + 0.1);
    const sm = (a + b) / 2, len = b - a + 0.03, m = route.matrix(sm, xc, 0, 0, M4()), y0 = route.y(sm);
    A.b.add(bedKey, xf(rbox(half * 2 + 0.2, depth, len, 0.03, 1), [0, La - 0.03 - depth / 2 - y0, 0]).applyMatrix4(m));
    for (const sx of [-1, 1]) A.b.add(kerbKey, xf(rbox(kerb, depth + rim, len, 0.04, 1), [sx * kx, La + rim - (depth + rim) / 2 - y0, 0]).applyMatrix4(m));
    a = b;
  }
}

/** a solid profile swept along the route (follows its curves and slope). prof: [[x, y], ...] clockwise, relative to the path */
function routeSweep(route, s0, s1, prof, ds = 0.5) {
  const n = Math.max(2, Math.ceil((s1 - s0) / ds)), RN = prof.length, pos = [], idx = [], f = {};
  for (let i = 0; i <= n; i++) {
    const s = s0 + (s1 - s0) * i / n; route.frame(s, f);
    for (const [x, y] of prof) pos.push(f.pos.x + f.right.x * x, f.pos.y + y, f.pos.z + f.right.z * x);
    if (i) { const a = (i - 1) * RN, c = i * RN; for (let k = 0; k < RN; k++) { const k2 = (k + 1) % RN; idx.push(a + k, a + k2, c + k, a + k2, c + k2, c + k); } }
  }
  // end caps
  const cap = (base, flip) => { for (let k = 1; k < RN - 1; k++) flip ? idx.push(base, base + k + 1, base + k) : idx.push(base, base + k, base + k + 1); };
  cap(0, true); cap(n * RN, false);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  const ng = g.toNonIndexed(); g.dispose(); ng.computeVertexNormals();
  return ng;
}

/** a carved stone chute: water slides from a spout down a curved half-pipe into the pool below.
 *  m: route matrix of the frame; pts: local [x, y, z]; ground(x, z): local ground height for the supports. */
function chute(A, mat, m, pts, { w = 0.4, key = 'carve', ground = () => 0, spout = true } = {}) {
  const P = pts.map((p) => new THREE.Vector3(...p));
  let len = 0; for (let i = 1; i < P.length; i++) len += P[i].distanceTo(P[i - 1]);
  const { geo, samples } = troughGeo(P, { w, t: 0.15, seg: Math.max(18, Math.round(len * 7)) });
  contactAO(geo, -9, 1, 0.3); A.b.add(key, geo.applyMatrix4(m));
  const n = samples.length;
  const flow = samples.map((sm, i) => ({ p: sm.p.clone().applyMatrix4(m), f: i < 3 ? 0.3 - i * 0.08 : i > n - 6 ? 0.15 + (i - (n - 6)) * 0.17 : 0.05 }));
  const film = new THREE.Mesh(slideGeo(flow, { halfW: w * 0.74, segX: 6, sag: w * 0.36 }), mat); film.renderOrder = 2; A.group.add(film);
  // posts carry the trough (two, at a third and two thirds of the way)
  for (const u of [0.38, 0.7]) {
    const sm = samples[Math.round(u * (n - 1))], base = sm.p.clone().addScaledVector(sm.n, -0.2);
    const gy = ground(base.x, base.z) - 0.2, h = base.y - gy;
    if (h > 0.3) A.b.add('stone', contactAO(xf(rbox(0.34, h, 0.34, 0.04, 1), [base.x, gy + h / 2, base.z]), gy + 0.2, 1, 0.5).applyMatrix4(m));
  }
  if (spout) {
    const p0 = P[0], q = P[1].clone().sub(p0).setY(0).normalize(), yaw = Math.atan2(-q.x, -q.z);
    const blk = xf(rbox(0.9, 1.0, 0.9, 0.06), [0, 0.05, 0.18]); blk.rotateY(yaw); blk.translate(p0.x, p0.y, p0.z);
    A.b.add('stone', contactAO(blk, p0.y - 0.45, 1, 0.4).applyMatrix4(m));
    const cap = xf(rbox(1.1, 0.22, 1.05, 0.04), [0, 0.62, 0.18]); cap.rotateY(yaw); cap.translate(p0.x, p0.y, p0.z);
    A.b.add('carve', cap.applyMatrix4(m));
  }
}

// =========================================================================== 0: ridge, waterfall, valley, stairs
function buildEntry(ctx) {
  const { route } = ctx;
  const valley = bankProfile({ left: 9, right: 8, width: 30, amp: 2.2, seed: 1 });
  const height = (s, x) => {
    let h = valley(s, x);
    const ridge = smooth((-47.5 - s) / 4.5);
    if (ridge > 0) {
      let top = 20 + fbm2(s * 0.05, x * 0.05, 3) * 1.2;
      if (x > -9.5 && x < -2.5) top -= 0.9 * smooth((3.5 - Math.abs(x + 6)) / 1.2);
      h = lerp(h, top, ridge);
    }
    if (s > -51.5 && s < -38 && x > -15 && x < 0.5) h = lerp(h, -1.1, smooth(Math.min(s + 51.5, -38 - s, x + 15, 0.5 - x) / 2.5));
    if (s > -16.5 && Math.abs(x) < 4.6) h = 0.02 - (Math.abs(x) > 3.8 ? 0.1 : 0);
    return h;
  };
  const A = area(ctx, 0, { s0: -40, s1: -16.6, height, groundS0: -96, groundS1: 1 });
  const { b, at } = A;
  K.stairs(b, route.matrix(-STAIR_LEN, 0, 0, 0, M4()), { width: 7.4, z0: 0, z1: -STAIR_LEN, y0: 0, y1: LANDING_Y, walls: true });
  for (const sx of [-1, 1]) {
    K.guardian(b, at(-19.1, sx * 4.3, sx > 0 ? -0.3 : 0.3, 0), { h: 2.4, pose: sx > 0 ? 1 : 0 });
    K.umbrella(b, at(-19.5, sx * 6.2, 0, 0), { h: 4.2, cloth: sx > 0 ? 'clothGold' : 'clothWhite' });
    K.penjor(b, at(-22, sx * 3.9, sx > 0 ? Math.PI : 0, 0), { h: 9.5, lean: 2.6 });
    K.lantern(b, at(-26, sx * 3.7, 0, 0));
    K.lantern(b, at(-32, sx * 3.7, 0, 0));
  }
  // water sliding down stepped gutters beside the great stair, from spouts at the landing into basins at the foot
  const slide0 = slideMaterial({ speed: 0.9 }); A.owned.push(slide0);
  const STEP = STAIR_LEN / 10, RISE = LANDING_Y / 10;
  const gutterLevel = (s) => (s < -STAIR_LEN ? 0.3 : RISE * (Math.min(9, Math.floor((s + STAIR_LEN) / STEP)) + 1) + 0.12);
  for (const sx of [-1, 1]) {
    const xc = sx * 5.0;
    slideChannel(A, slide0, { sTop: 0.1, sBot: -17.2, xc, half: 0.45, level: gutterLevel, bedRange: [-STAIR_LEN, 0.1] });
    K.basinRim(b, at(-17.4, xc, 0, 0), { w: 1.9, d: 1.8, h: 0.45, groundY: 0 });
    A.group.add(waterPlane(route, -18.2, -16.6, xc - 0.75, xc + 0.75, 0.3, { flow: [0.2, 0.3], deep: 0x1d5a52, shallow: 0x5aa592, ...SKY_WATER, edge: 0.25 }));
    b.add('stone', contactAO(xf(rbox(1.5, 1.2, 0.7, 0.06), [0, 0.55, 0]), 0, 1, 0.4).applyMatrix4(route.matrix(0.4, xc, LANDING_Y - route.y(0.4) + 0.2 - 0.12, 0, M4())));
    b.add('carve', xf(rbox(1.7, 0.24, 0.85, 0.04), [0, 1.25, 0]).applyMatrix4(route.matrix(0.4, xc, LANDING_Y - route.y(0.4) + 0.2 - 0.12, 0, M4())));
  }
  const gutterAvoid = [{ s: -8.3, ds: 9.6, x: 5, dx: 1.1 }, { s: -8.3, ds: 9.6, x: -5, dx: 1.1 }, { s: -17.4, ds: 1.4, x: 5, dx: 1.3 }, { s: -17.4, ds: 1.4, x: -5, dx: 1.3 }];
  // ridge: title stele on its own clean stepped plinth (part of makeStele), beside the river lip
  const steleS = -60, steleX = 2.4, gy = height(steleS, steleX);
  const stele = makeStele(ctx, at(steleS, steleX, 0, gy + 0.35));
  // broken pillars flank the plinth just outside the title framing (the title shot stays clean)
  for (const sx of [-1, 1]) { K.umbrella(b, at(steleS - 0.6, steleX + sx * 5.2, 0, gy), { h: 3.6, r: 0.8, cloth: sx > 0 ? 'clothGold' : 'clothWhite' }); }
  // river on the ridge and the waterfall into the pool
  A.group.add(waterPlane(route, -96, -51.6, -8.8, -3.2, 19.45, { flow: [0, -0.5], ...SKY_WATER }));
  const fallMat = fallMaterial({ speed: 1.5 }); A.owned.push(fallMat);
  const fall = new THREE.Mesh(waterfallGeo(5.6, 20.4, 1.6), fallMat);
  fall.position.copy(route.at(-51.6, -6, 19.5)); fall.rotation.y = Math.PI; fall.renderOrder = 2; A.group.add(fall);
  const fall2 = new THREE.Mesh(waterfallGeo(3.2, 20.6, 2.2), fallMat);
  fall2.position.copy(route.at(-51.4, -6.4, 19.4)); fall2.rotation.y = Math.PI + 0.1; fall2.renderOrder = 2; A.group.add(fall2);
  A.group.add(waterPlane(route, -51, -38.5, -14.5, 0, -0.35, { flow: [0.3, 0.2], ...SKY_WATER }));
  const mist = new Mist(46, [8, 3, 5], 0xffffff, 4.5); mist.points.position.copy(route.at(-49.5, -6, 0)); A.group.add(mist.points);
  A.fx.push({ object: new THREE.Group(), update: (t) => mist.update(t), dispose: () => mist.points.geometry.dispose() });
  // cliff dressing: big boulders along the ridge face and pool
  const r = rng(77);
  for (let i = 0; i < 26; i++) {
    const s = r.range(-53, -47), x = r.range(-30, 30); if (x > -9.5 && x < -2.5) continue;
    const g = K.rockGeo(r.range(2, 4.2), r.range(0, 9), 0.9); contactAO(g, -1, 2, 0.5);
    g.applyMatrix4(route.matrix(s, x, r.range(4, 17), r.range(0, 6), M4())); b.add('stone', g);
  }
  for (let i = 0; i < 12; i++) { const g = K.rockGeo(r.range(0.7, 1.6), i, 0.6); g.applyMatrix4(route.matrix(r.range(-50, -39), r.range(-15, 0.5), -0.6, r.range(0, 6), M4())); b.add('stoneDark', g); }
  for (let i = 0; i < 10; i++) { const g = K.rockGeo(r.range(0.5, 1.1), i + 30, 0.6); g.applyMatrix4(route.matrix(r.range(-90, -53), r.sign() > 0 ? -9.6 : -2.4, 19.2, r.range(0, 6), M4())); b.add('stoneDark', g); }
  // vegetation: a dense valley canopy (flown over in the intro) and a sparser ridge
  const avoidRidge = [{ s: -64, ds: 11, x: 4, dx: 7.5 }, { s: -70, ds: 25, x: -6, dx: 3.8 }];
  dress(A, { s0: -47, s1: -2, trees: 46, tall: 16, palms: 8, banana: 18, ferns: 50, bush: 30, grass: 60, rocks: 16, flower: 6, seed: 10, xMin: 6, avoid: [{ s: -45, ds: 7, x: -7, dx: 8 }, ...gutterAvoid] });
  A.scatterPlant('tree', { s0: -95, s1: -55, xMin: 4, xMax: 40, count: 18, seed: 31, avoid: avoidRidge, minGap: 6 });
  A.scatterPlant('palm', { s0: -95, s1: -54, xMin: 8, xMax: 26, count: 6, seed: 32, avoid: avoidRidge });
  A.scatterPlant('frangipani', { s0: -80, s1: -54, xMin: 6, xMax: 16, count: 5, seed: 33, avoid: avoidRidge });
  A.scatterPlant('fern', { s0: -95, s1: -53, xMin: 1, xMax: 18, count: 30, seed: 34, avoid: avoidRidge });
  A.scatterPlant('grass', { s0: -95, s1: -53, xMin: 0, xMax: 14, count: 50, seed: 35, avoid: [{ s: -60, ds: 3, x: 2.4, dx: 3.6 }, { s: -70, ds: 25, x: -6, dx: 3.4 }] });
  A.fx.push(FX.birds({ center: route.at(-30, -10, 24), radius: 34, count: 7, seed: 5 }));
  A.fx.push(FX.shafts([{ p: route.at(-26, -6, 22), w: 4, h: 24, rx: 0.35, ry: 0.5 }, { p: route.at(-12, 7, 20), w: 3, h: 20, rx: 0.4, ry: -0.4 }], ctx.mats));
  // the lost temple valley: layered jungle, far forested hills, ruined temples, more falls (js/world/valley.js)
  buildValley(A, ctx, height);
  return finish(A, { stele });
}

/** title stele: clean dressed sandstone (no texture, no moss) with crisp brass trim around a deep jade panel.
 *  The logo and the Play button themselves are DOM (crisp at any resolution: js/ui/title.js), seated on this
 *  panel every frame from the anchors in userData. A 3D copy of the logo stays hidden until the title is left,
 *  so the intro fly-over still sees the logo inlaid. */
const STELE = { W: 5.0, H: 3.7, D: 0.6, logoW: 4.1, logoTop: 3.35, discY: 0.84, discR: 0.41 };
function makeStele(ctx, m) {
  const g = new THREE.Group(); g.applyMatrix4(m);
  const A = ctx.assets || {};
  const { W, H, D, logoW, logoTop, discY, discR: R } = STELE;
  const std = (o) => { const mt = new THREE.MeshStandardMaterial(o); mt.userData.owned = true; return mt; };
  // flat colours, no maps: the stele faces away from the low sun, so a little warm emissive stands in for bounce light
  const sand = std({ color: 0xeee5cc, roughness: 0.8, metalness: 0, vertexColors: true, emissive: 0x3a3424, emissiveIntensity: 1 });
  const jade = std({ color: 0x14514b, roughness: 0.42, metalness: 0.05, vertexColors: true, emissive: 0x0a2826, emissiveIntensity: 1 });
  const brass = std({ color: 0xe8b25a, roughness: 0.34, metalness: 0.6, emissive: 0x5c4012, emissiveIntensity: 1 });
  const add = (geo, mat, shade = 0xffffff) => {
    if (mat !== brass) { paint(geo, shade); contactAO(geo, -0.95, 1.6, 0.72); }
    const o = new THREE.Mesh(geo, mat); o.castShadow = o.receiveShadow = true; g.add(o); return o;
  };
  const F = D / 2; // the front face
  // stepped plinth (reaches below the ground for the slope), base course, block, brass band and a plain cornice
  add(xf(rbox(6.6, 0.8, 4.0, 0.05), [0, -0.55, 0]), sand, 0xa99d86);
  add(xf(rbox(6.0, 0.15, 3.5, 0.04), [0, -0.075, 0]), sand, 0xc2b59b);
  add(xf(rbox(W + 0.24, 0.24, D + 0.2, 0.05), [0, 0.12, 0]), sand, 0xe2d4b8);
  add(xf(rbox(W, H, D, 0.05), [0, H / 2, 0]), sand);
  add(xf(rbox(W + 0.08, 0.08, D + 0.08, 0.02), [0, H - 0.02, 0]), brass);
  add(xf(rbox(W + 0.34, 0.3, D + 0.24, 0.05), [0, H + 0.17, 0]), sand);
  add(xf(rbox(W + 0.1, 0.12, D + 0.08, 0.04), [0, H + 0.38, 0]), sand, 0xe6d9be);
  // the jade panel, framed by a crisp brass bead with studs at the corners
  const PW = W - 0.6, PB = 0.3, PH = H - 0.3 - PB, PY = PB + PH / 2, t = 0.085;
  add(xf(rbox(PW, PH, 0.04, 0.015), [0, PY, F + 0.005]), jade);
  for (const sy of [-1, 1]) add(xf(rbox(PW + 2 * t, t, 0.06, 0.02), [0, PY + sy * (PH / 2 + t / 2), F + 0.02]), brass);
  for (const sx of [-1, 1]) add(xf(rbox(t, PH, 0.06, 0.02), [sx * (PW / 2 + t / 2), PY, F + 0.02]), brass);
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) add(new THREE.SphereGeometry(0.075, 16, 10).translate(sx * (PW / 2 + t / 2), PY + sy * (PH / 2 + t / 2), F + 0.05), brass);
  // the Play button's socket: a dark jade recess ringed in brass (the DOM button sits in it)
  const sock = new THREE.Mesh(new THREE.CircleGeometry(R + 0.06, 48), std({ color: 0x0a302c, roughness: 0.9, metalness: 0 }));
  sock.position.set(0, discY, F + 0.027); g.add(sock);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(R + 0.065, 0.024, 10, 64), brass);
  ring.position.set(0, discY, F + 0.03); g.add(ring);
  // anchors read by js/ui/title.js
  const disc = new THREE.Group(); disc.position.set(0, discY, F + 0.03); g.add(disc);
  // a 3D stand-in for the button (brass rim, jade face, ivory triangle), shown once the DOM title has gone
  const basic = (color) => { const mt = new THREE.MeshBasicMaterial({ color, toneMapped: false }); mt.userData.owned = true; return mt; };
  const btn3d = new THREE.Group(); btn3d.position.copy(disc.position); btn3d.visible = false; g.add(btn3d);
  btn3d.add(new THREE.Mesh(new THREE.CylinderGeometry(R, R, 0.06, 48).rotateX(Math.PI / 2).translate(0, 0, 0.03), brass));
  const jf = new THREE.Mesh(new THREE.CircleGeometry(R * 0.76, 48), std({ color: 0x23a08b, roughness: 0.35, metalness: 0, emissive: 0x0e4a42, emissiveIntensity: 1 })); jf.position.z = 0.061; btn3d.add(jf);
  const k = R * 2 * 0.0056, tri = new THREE.Shape([new THREE.Vector2(-15 * k, -30 * k), new THREE.Vector2(34 * k, 0), new THREE.Vector2(-15 * k, 30 * k)]);
  const tm = new THREE.Mesh(new THREE.ShapeGeometry(tri), basic(0xfff7e1)); tm.position.z = 0.063; btn3d.add(tm);
  const logoAt = new THREE.Group(); g.add(logoAt);
  let logo = null, logoH = logoW * 760 / 1400;
  if (A.logo) {
    logoH = logoW * A.logo.image.height / A.logo.image.width;
    const lm = new THREE.MeshBasicMaterial({ map: A.logo, transparent: true, alphaTest: 0.02, depthWrite: false, toneMapped: false });
    lm.userData.owned = true;
    logo = new THREE.Mesh(new THREE.PlaneGeometry(logoW, logoH), lm);
    logo.renderOrder = 3; logo.visible = false; logoAt.add(logo);
  }
  logoAt.position.set(0, logoTop - logoH / 2, F + 0.035);
  g.userData = { disc, discR: R, logoAt, logoW, logoH, inlay: [logo, btn3d].filter(Boolean) };
  return g;
}

// =========================================================================== 1: Split Stone landing
function buildChamber1(ctx) {
  const { route } = ctx, S = GATE1_S;
  const prof = bankProfile({ pathHalf: 6.6, left: 9, right: 10, width: 24, amp: 1.8, seed: 2 });
  const height = (s, x) => (s < 0.4 && Math.abs(x) > 3.8 ? Math.max(prof(s, x), -0.05) : prof(s, x));
  const A = area(ctx, 1, { s0: 0.2, s1: S + 2.5, height, pathHalf: 6.6, groundS0: -2, groundS1: S + 8 });
  const { b, at } = A;
  for (const sx of [-1, 1]) {
    K.balustrade(b, at(0, sx * 6.9, 0, 0), { x: 0, z0: -0.6, z1: -12.5 });
    K.guardian(b, at(1.2, sx * 5.4, sx > 0 ? -0.35 : 0.35, 0), { h: 2.4, pose: sx > 0 ? 0 : 1 });
    K.umbrella(b, at(4.5, sx * 5.9, 0, 0), { h: 4.0 });
    K.lantern(b, at(9.5, sx * 5.8, 0, 0));
    K.urn(b, at(13.2, sx * 5.6, 0, 0));
  }
  K.pavilion(b, at(8, -12.5, Math.PI / 2), { w: 4.4, d: 3.2 });
  K.tieredRoof(b, at(10, 14.5, 0), { base: 3.4, tiers: 3, baseH: 2.0 });
  const gate = new Gate({ route, s: S, level: LEVELS[0], index: 0, mats: ctx.mats, builder: b });
  // practice pane between the practice stop and the gate
  const practice = createPracticePane(route, S - TABLET.front - ctx.dStop - 0.2, ctx.mats);
  dress(A, { s0: -2, s1: S + 6, trees: 16, tall: 6, palms: 4, banana: 8, ferns: 20, bush: 12, grass: 18, rocks: 8, flower: 5, seed: 20, xMin: 9, avoid: [-1, 1].map((sx) => ({ s: S - 2.55, ds: 2.4, x: sx * 5.25, dx: 1.6 })) }); // the guardians stand clear
  A.fx.push(FX.motes({ center: route.at(S - 6, 0, 0.5), area: [12, 5, 14], count: 90 }));
  // two guardian beasts flank the first door, in front of the towers, turned toward the arriving player
  const gd = guardians(ctx, { area: 1, gate, plinth: 0.85, statues: [-1, 1].map((sx) => ({ s: S - 2.55, x: sx * 5.25, y: 0, yaw: -sx * 0.44 })) });
  return attachGuardians(finish(A, { gate, practice, objects: [gd.group], updates: [gd.update] }), gd);
}

// =========================================================================== 2: Root Court (temple hall, roots through the roof)
function buildChamber2(ctx) {
  const { route } = ctx, S0 = route.gates[0], S = route.gates[1];
  const W = 7.6, H = 10.5, Hg = 15.2, sF = S0 + 2.3, sB = S - 4.5;
  const prof = sunkFloor(bankProfile({ left: 7, right: 7.5, width: 22, amp: 2.4, seed: 3 }), { s0: sF, s1: S + 1.2, WL: W, WR: W });
  const A = area(ctx, 2, { s0: S0 - 0.5, s1: S + 2.5, height: prof, groundS0: S0 + 1.15, groundS1: S + 1.15 });
  const { b, at } = A;
  const T = new Temple(A, { seed: 2 });
  const P = stations(sF + 2.3, sB, 4.5);
  // the temple front behind the split gate, then the hall: walls, coffered roof, raised bay over gate 2
  T.frontage(sF, { WL: W, WR: W, H });
  T.shell({ s0: sF + 0.4, s1: S + 1.15, roofEnd: sB + 0.4, WL: W, WR: W, H, pillars: P });
  T.gateBay(sB, S + 1.15, { WL: W, WR: W, H, Hg });
  T.endWall(S, { WL: W, WR: W, Hg });
  for (const sx of [-1, 1]) {
    T.channel(sF + 0.8, S + 0.4, sx, { W });
    T.sconceAt(route.matrix(S + 0.45, sx * 6.3, 3.0, 0, M4()), 0.5);
    K.guardian(templeKeys(b), at(S - 5, sx * 4.25, sx > 0 ? -0.4 : 0.4), { h: 2.2 });
    K.lantern(templeKeys(b), at(S0 + 8, sx * 3.8, 0));
  }
  // bays between the pillars: water spouts alternate with guardian niches (warm torch, cool water)
  const bays = P.slice(1).map((p, i) => (P[i] + p) / 2);
  bays.forEach((c, i) => {
    for (const sx of [-1, 1]) {
      if ((i + (sx > 0 ? 1 : 0)) % 2 === 0) { T.spout(c, sx, W); T.panel(c, sx, W, { y: 3.7, w: 1.5, h: 1.0 }); }
      else T.niche(c, sx, W, { h: 2.2, pose: sx > 0 ? 1 : 0 });
    }
  });
  // the forest has broken in: roots pour through cracks in the roof and down the walls
  [[bays[0], -1], [bays[1], 1], [bays[3], -1], [bays[4], 1]].forEach(([c, sx], i) => c && hallRoots(A, c + (i % 2 ? 0.9 : -0.9), sx, W, H, 31 + i));
  for (const sx of [-1, 1]) T.plants({ s0: sF + 1, s1: S - 0.5, sx, W, H, avoid: bays });
  const obstacles = runObstacles(ctx, LEVELS[1], S0);
  const gate = new Gate({ route, s: S, level: LEVELS[1], index: 1, mats: ctx.mats, builder: b });
  A.fx.push(FX.motes({ center: route.at(S0 + 18, 0, 0.5), area: [10, 6, 30], count: 110, color: 0xfff0c8 }));
  // guardian griffins on piers in the channels (in front of the pillars), busts high on the walls
  const gst = { y: -0.1, scale: 0.8 };
  const gd = guardians(ctx, { area: 2, gate, q: 0.7, statues: [...statuePair(P[2], 5.625, gst), ...statuePair(P[5], 5.625, gst)], busts: bustPair(bays[2], W, { y: 6.2 }) });
  T.finish();
  return attachGuardians(finish(A, withGuardians({ gate, obstacles }, gd)), gd);
}

/** roots pouring through cracks in the roof, down the wall face and into the floor (indoor Root Court) */
function hallRoots(A, s, sx, W, H, seed) {
  const r = rng(seed), m = A.route.matrix(s, 0, 0, 0, M4()), roots = [];
  for (let k = 0; k < 6; k++) {
    const z0 = r.range(-1.1, 1.1), x0 = sx * (W - r.range(0.8, 2.6)), xw = sx * (W - r.range(0.12, 0.3)), xe = sx * (W - r.range(0.35, 1.0)), ze = z0 + r.range(-0.9, 0.9);
    const pts = [[x0, H + 0.5, z0], [x0 + (xw - x0) * 0.7, H - 0.9, z0 * 0.9], [xw, H * 0.68, z0 + r.range(-0.3, 0.3)], [xw, H * 0.34, z0 + r.range(-0.4, 0.4)], [xw - sx * 0.12, 0.9, ze * 0.6 + z0 * 0.4], [xe, -0.05, ze]];
    roots.push(tube(pts, r.range(0.12, 0.25), 30, 7, (t) => 1 - t * 0.45));
    if (r() < 0.6) { const pa = pts[3]; roots.push(tube([pa, [pa[0] - sx * r.range(0.1, 0.3), pa[1] * 0.5, pa[2] + r.range(-0.5, 0.5)], [pa[0] - sx * r.range(0.3, 0.8), -0.05, pa[2] + r.range(-0.8, 0.8)]], 0.07, 12, 5, (t) => 1 - t * 0.6)); }
  }
  for (let k = 0; k < 5; k++) { const x = sx * (W - r.range(1, 3)), z = r.range(-1.2, 1.2), L = r.range(2.2, 4.5); roots.push(tube([[x, H + 0.3, z], [x + r.range(-0.2, 0.2), H - L * 0.5, z + r.range(-0.2, 0.2)], [x + r.range(-0.3, 0.3), H - L, z]], 0.04, 10, 4, (t) => 1 - t * 0.7)); }
  const g = merge(roots); contactAO(g, 0, 2.5, 0.5); g.applyMatrix4(m); A.b.add('bark', g);
}

// =========================================================================== 3: Sky Bridge (gallery above an abyss inside the temple, gorge at the gate)
function buildChamber3(ctx) {
  const { route } = ctx, S0 = route.gates[1], S = route.gates[2];
  const WL = 7.6, WR = 15, H = 11, Hg = 12.8, sB = S - 4.5, deep = -47;
  const base = bankProfile({ left: 14, right: 2, width: 18, amp: 2.0, seed: 5, dropRight: { x: 5.2, depth: -46, w: 3.5 } });
  const height = sunkFloor(base, { s0: S0 + 1.1, s1: S + 1.2, WL, WR: 4.9 });
  const A = area(ctx, 3, { s0: S0 - 0.5, s1: S - 0.6, height, groundS0: S0 + 1.15, groundS1: S - 0.6, skipCurb: (s, sx) => sx > 0 && (Math.floor(s / 1.25) % 4 === 0) });
  const { b, at } = A;
  const T = new Temple(A, { seed: 3 });
  const P = stations(S0 + 3.4, sB, 4.5);
  T.endWall(S0, { WL, WR, Hg: H, bottom: deep, z0: 1.15, z1: 1.6, face: false, ow: 3.7, oh: 7.2 });
  T.shell({ s0: S0 + 1.15, s1: S + 1.15, roofEnd: sB + 0.4, WL, WR, H, bottom: deep, pillars: P, pillarSides: [-1] });
  T.gateBay(sB, S + 1.15, { WL, WR, H, Hg, bottom: deep });
  T.endWall(S, { WL, WR, Hg, bottom: deep });
  // great columns rise out of the abyss to carry the beams; sconces on the far wall glow across the void
  P.forEach((s) => T.column(s, 10.4, -46, H - 0.75, { r: 0.72 }));
  P.slice(1).forEach((p, i) => T.sconce((P[i] + p) / 2, 1, WR, 0, 2.75));
  // left: water channel with spouts and guardian niches; right: a floor ledge, the parapet and the lip of the abyss
  T.channel(S0 + 1.6, S + 0.4, -1, { W: WL });
  T.band('tFloor', S0 + 1.15, S - 0.6, 1, 3.19, 5.05, -0.35, 0.02, { xs: [4.1] }, 1);
  T.band(DK, S0 + 1.15, S - 0.6, 1, 5.05, 5.45, -3.2, 0.1, {}, 1.5);
  for (let s = S0 + 2; s < S - 2; s += 3.4) K.wall(templeKeys(b), at(s, 3.55, 0, 0), { x0: -0.3, x1: 0.3, z: 0, h: 0.95, t: 2.6, key: 'stone' });
  const bays = P.slice(1).map((p, i) => (P[i] + p) / 2);
  bays.forEach((c, i) => { if (i % 2 === 0) { T.spout(c, -1, WL); T.panel(c, -1, WL, { y: 3.7, w: 1.5, h: 1.0 }); } else T.niche(c, -1, WL, { h: 2.2, pose: i % 4 === 1 ? 0 : 1 }); });
  for (const sx of [-1, 1]) T.sconceAt(route.matrix(S + 0.45, sx * 6.2, 3.0, 0, M4()), 0.5);
  K.guardian(templeKeys(b), at(S - 4, -4.15, 0.4), { h: 2.3 });
  // the gorge under the gate: cliff faces down into the dark
  for (const [s, yaw] of [[S - 0.35, 0], [S + 6.75, Math.PI]]) { const g = rbox(9, 44, 1.4, 0.1); xf(g, [0, -22, 0]); g.applyMatrix4(route.matrix(s, 0, 0, yaw, M4())); b.add('stoneDark', g); }
  for (let i = 0; i < 8; i++) { const g = K.rockGeo(2.5, i * 1.7 + 4, 1.2); g.applyMatrix4(route.matrix(S + 3.2, (i - 3.5) * 2.6, -8 - (i % 3) * 9, i, M4())); b.add('stoneDark', g); }
  const r = rng(9);
  for (let i = 0; i < 10; i++) { const g = K.rockGeo(r.range(1.5, 3.2), i * 2.3, 0.8); g.applyMatrix4(route.matrix(r.range(S0 + 3, S - 3), r.range(7, 14), -46.2, r.range(0, 6), M4())); b.add(DK, g); }
  const mist = new Mist(36, [8, 6, 8], 0xffffff, 6); mist.points.position.copy(route.at(S + 3.2, 0, -26)); A.group.add(mist.points);
  A.fx.push({ object: new THREE.Group(), update: (t) => mist.update(t), dispose: () => mist.points.geometry.dispose() });
  const obstacles = runObstacles(ctx, LEVELS[2], S0);
  const gate = new Gate({ route, s: S, level: LEVELS[2], index: 2, mats: ctx.mats, builder: b });
  T.plants({ s0: S0 + 1.6, s1: S - 0.5, sx: -1, W: WL, H, avoid: bays });
  for (let s = S0 + 2.6; s < S - 2; s += 2.9) A.forest.add(r() < 0.7 ? 'fern' : 'grass', route.matrix(s + r.range(-0.6, 0.6), r.range(4.3, 4.9), 0.03, r.range(0, TAU), M4()).scale(new THREE.Vector3(0.55, 0.55, 0.55)));
  // guardian sphinxes on piers in the left channel; busts on the left wall answer busts on the far wall across the abyss
  const gd = guardians(ctx, { area: 3, gate, q: 0.7, statues: [P[2], P[6]].map((s) => ({ s, x: -5.625, y: -0.1, yaw: Math.PI / 2, scale: 0.8 })),
    busts: [bays[2], bays[5]].flatMap((s) => [{ s, sx: -1, W: WL, y: 6.4 }, { s, sx: 1, W: WR, y: 5.6, scale: 1.35 }]) });
  T.finish();
  return attachGuardians(finish(A, withGuardians({ gate, obstacles }, gd)), gd);
}

// =========================================================================== 4: Wind Gallery (starts with the fallen-door bridge over the gorge)
function buildChamber4(ctx) {
  const { route } = ctx, S0 = route.gates[2], S = route.gates[3];
  const W = 8.6, H = 11.5, Hg = 13.0, deep = -47;
  const prof = bankProfile({ left: 6, right: 6, width: 26, amp: 1.6, seed: 6 });
  const height = sunkFloor(prof, { s0: S0 + 6.4, s1: S + 1.2, WL: W, WR: W });
  const A = area(ctx, 4, { s0: S0 + 6.4, s1: S + 2.5, height, groundS0: S0 + 6.4, groundS1: S + 1.15 });
  const { b, at } = A;
  const T = new Temple(A, { seed: 4 });
  const g0 = S0 + 9.5, g1 = S - 5, P = [];
  for (let s = g0; s <= g1 + 1e-6; s += 4.2) P.push(s);
  const sB = P[P.length - 1];
  T.endWall(S0, { WL: W, WR: W, Hg: H, bottom: deep, z0: 1.15, z1: 1.6, face: false, ow: 3.7, oh: 7.2 });
  T.shell({ s0: S0 + 1.15, s1: S + 1.15, roofEnd: sB + 0.4, WL: W, WR: W, H, bottom: deep, pillars: [S0 + 3.6, S0 + 6.9, ...P], skipPillar: (s) => s < S0 + 6.6 });
  T.gateBay(sB, S + 1.15, { WL: W, WR: W, H, Hg, bottom: deep });
  T.endWall(S, { WL: W, WR: W, Hg });
  // the gorge under the bridge: far face and a floor deep below, all inside the hall
  T.put(DK, xf(rbox(2 * (W + 0.9), 46.95, 0.7, 0.05), [0, -23.5, 0]), T.m(S0 + 6.4));
  T.put(DK, xf(rbox(2 * (W + 0.9), 1, 8.6, 0.05), [0, -46.5, 0]), T.m(S0 + 2.6));
  // the inner colonnade with its stone lintels (the old thatch is gone: the roof is overhead now)
  for (const sx of [-1, 1]) {
    for (const s of P) K.pillar(templeKeys(b), at(s, sx * 4.3, 0, 0), { h: 4.4, r: 0.3, key: 'stoneClean' });
    for (let i = 0; i + 1 < P.length; i++) { const beam = rbox(0.75, 0.5, P[i + 1] - P[i] + 0.05, 0.04); xf(beam, [0, 5.32, -(P[i + 1] - P[i]) / 2]); beam.applyMatrix4(at(P[i], sx * 4.3, 0, 0)); b.add(CL, contactAO(beam, 5, 1, 0.8)); }
    for (let s = g0 + 4.2; s < g1; s += 8.4) { for (let k = 0; k < 4; k++) { const ch = new THREE.CylinderGeometry(0.025, 0.025, 0.5 + k * 0.12, 6); xf(ch, [k * 0.09 - 0.13, 4.6 - k * 0.06, 0]); ch.applyMatrix4(at(s, sx * 3.8, 0, 0)); b.add('bronze', ch); } }
    T.channel(S0 + 6.8, S + 0.4, sx, { xa: 5.1, xb: 6.9, W });
    T.sconceAt(route.matrix(S + 0.45, sx * 7.2, 3.0, 0, M4()), 0.5);
  }
  // aisle bays: banners stirring in the draught, water spouts and guardian niches
  const bays = P.slice(1).map((p, i) => (P[i] + p) / 2);
  bays.forEach((c, i) => {
    for (const sx of [-1, 1]) {
      if (i % 2 === 0) { const ban = FX.banner({ height: 8.6, length: 5.2, color: sx > 0 ? 0x9a7650 : 0x7a4a3c, trim: 0xb8ad94 }); route.place(ban.object, c, sx * 7.75, 0, sx > 0 ? Math.PI : 0); A.fx.push(ban); T.panel(c, sx, W, { y: 2.0, w: 1.6, h: 1.1 }); }
      else if ((i + (sx > 0 ? 1 : 0)) % 4 === 1) T.niche(c, sx, W, { h: 2.2, pose: sx > 0 ? 1 : 0 });
      else T.spout(c, sx, W, { land: 6.0 });
    }
  });
  const obstacles = runObstacles(ctx, LEVELS[3], S0);
  const gate = new Gate({ route, s: S, level: LEVELS[3], index: 3, mats: ctx.mats, builder: b });
  for (const sx of [-1, 1]) T.plants({ s0: S0 + 7, s1: S - 0.5, sx, W, H, avoid: bays });
  A.fx.push(FX.motes({ center: route.at((S0 + S) / 2, 0, 0.6), area: [8, 5, 34], count: 80 }));
  // guardian chimeras on piers in the channels behind the colonnade, busts high on the walls
  const gst = { y: -0.1, scale: 0.8 };
  const gd = guardians(ctx, { area: 4, gate, q: 0.7, statues: [...statuePair(bays[2], 6.0, gst), ...statuePair(bays[4], 6.0, gst)], busts: bustPair(bays[3], W, { y: 6.6 }) });
  T.finish();
  return attachGuardians(finish(A, withGuardians({ gate, obstacles }, gd)), gd);
}

// =========================================================================== 5: Sun Wheel hall (a hypostyle hall with the bronze sun on its wall)
function buildChamber5(ctx) {
  const { route } = ctx, S0 = route.gates[3], S = route.gates[4];
  const W = 14, H = 13.5, mid = (S0 + S) / 2, pyS = mid + 2;
  const prof = sunkFloor(bankProfile({ pathHalf: 9, left: 7, right: 7, width: 22, amp: 1.4, seed: 7 }), { s0: S0 + 1.1, s1: S + 1.2, WL: W, WR: W, pathHalf: 9 });
  const A = area(ctx, 5, { s0: S0 - 0.5, s1: S + 2.5, height: prof, pathHalf: 9, groundS0: S0 + 1.15, groundS1: S + 1.15 });
  const { b, at } = A;
  const T = new Temple(A, { seed: 5 });
  const P = stations(S0 + 3.4, S - 2.4, 5.6);
  T.endWall(S0, { WL: W, WR: W, Hg: H, z0: 1.15, z1: 1.6, face: false, ow: 3.7, oh: 7.2 });
  T.shell({ s0: S0 + 1.15, s1: S + 1.15, WL: W, WR: W, H, pillars: P, skipPillar: (s, sx) => sx < 0 && Math.abs(s - pyS) < 3.4 });
  T.endWall(S, { WL: W, WR: W, Hg: H });
  // hypostyle: two rows of great columns carry every other beam across the 28 m span
  P.forEach((s, i) => { if (i % 2 === 1) for (const sx of [-1, 1]) T.column(s, sx * 6.9, 0, H - 0.75, { r: 0.78 }); });
  // floor strips beside the court, channels close to the walls (the left one parts around the sun pylon)
  for (const sx of [-1, 1]) {
    const runs = sx < 0 ? [[S0 + 1.6, pyS - 1.7], [pyS + 1.7, S + 0.4]] : [[S0 + 1.6, S + 0.4]];
    runs.forEach(([a, c]) => T.channel(a, c, sx, { xa: 11.3, xb: 13.0, W, xPath: 9.3 }));
    if (sx < 0) T.band('tFloor', pyS - 1.7, pyS + 1.7, -1, 9.3, W + 0.2, -0.35, 0.02, { xs: [11, 12.5] }, 1);
  }
  // inlaid rings in the paving around the hall centre
  for (const R of [3.5, 6, 8.4]) { const g = new THREE.TorusGeometry(R, 0.12, 4, 72).rotateX(Math.PI / 2); g.scale(1, 0.25, 1); g.applyMatrix4(at(mid, 0, 0, 0.03)); b.add('bronze', paint(g, 0xffffff)); }
  for (let k = 0; k < 12; k++) { const g = rbox(0.22, 0.05, 4.6, 0.02, 1); xf(g, [0, 0.03, -6.1], [0, 0, 0]); g.rotateY(k * TAU / 12); g.applyMatrix4(at(mid, 0, 0, 0)); b.add(CL, g); }
  // braziers (the hall's fires) where broken columns stood
  for (const sx of [-1, 1]) for (const s of [S0 + 12, mid + 6, S - 4]) T.brazier(s, sx * 8.3);
  // the sun wheel: bronze disc on a pylon against the left wall, turning slowly
  const pylon = at(pyS, -12.6, Math.PI / 2, 0);
  b.add(ST, contactAO(xf(rbox(2.6, 9.5, 2.2, 0.08), [0, 4.75, 0]), 0, 1.5, 0.5).applyMatrix4(pylon));
  b.add(CV, xf(rbox(3, 0.7, 2.6, 0.06), [0, 9.8, 0]).applyMatrix4(pylon));
  const wheel = new THREE.Group(); wheel.applyMatrix4(pylon); wheel.position.y += 7.4; wheel.translateZ(1.25); A.group.add(wheel);
  const disc = new THREE.Group(); wheel.add(disc);
  disc.add(new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.4, 0.3, 64).rotateX(Math.PI / 2), ctx.mats.bronzeMove));
  for (let k = 0; k < 16; k++) { const ray = new THREE.Mesh(xf(rbox(0.32, 1.6, 0.18, 0.04), [0, 4.1, 0]), ctx.mats.bronzeMove); ray.rotation.z = k * TAU / 16; disc.add(ray); }
  disc.add(new THREE.Mesh(new THREE.TorusGeometry(2.3, 0.14, 8, 48).translate(0, 0, 0.18), ctx.mats.tDark));
  disc.add(new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 0.5, 32).rotateX(Math.PI / 2), ctx.mats.tCarve));
  disc.traverse((o) => { if (o.isMesh) { paint(o.geometry, 0xffffff); o.castShadow = true; } });
  T.flame(route.at(pyS - 2.2, -11.6, 2.9), 0.0, null, 1.4); T.flame(route.at(pyS + 2.2, -11.6, 2.9), 0.0, null, 1.4);
  for (const ds of [-2.2, 2.2]) T.brazier(pyS + ds, -10.4, { h: 1.6, size: 0.6 });
  const bays = P.slice(1).map((p, i) => (P[i] + p) / 2);
  bays.forEach((c, i) => {
    for (const sx of [-1, 1]) {
      if (sx < 0 && Math.abs(c - pyS) < 4) continue;
      if ((i + (sx > 0 ? 1 : 0)) % 2 === 0) { T.spout(c, sx, W, { land: 12.15 }); T.panel(c, sx, W, { y: 4.2, w: 2.2, h: 1.4 }); }
      else T.niche(c, sx, W, { h: 2.5, pose: sx > 0 ? 1 : 0 });
    }
  });
  const obstacles = runObstacles(ctx, LEVELS[4], S0);
  const gate = new Gate({ route, s: S, level: LEVELS[4], index: 4, mats: ctx.mats, builder: b });
  for (const sx of [-1, 1]) T.plants({ s0: S0 + 2, s1: S - 0.5, sx, W, H, avoid: [...bays, pyS - 1, pyS + 1] });
  // guardian lion-griffins on piers in the channels, big busts high on the far walls
  const gst = { y: -0.1, scale: 0.9 }, gbu = { y: 7.3, scale: 1.3 };
  const gd = guardians(ctx, { area: 5, gate, q: 0.55, qb: 0.4, statues: [...statuePair(P[1], 12.15, gst), ...statuePair(P[6], 12.15, gst)], busts: [...bustPair(bays[2], W, gbu), ...bustPair(bays[5], W, gbu)] });
  T.finish();
  return attachGuardians(finish(A, withGuardians({ gate, obstacles, updates: [(t) => { disc.rotation.z = t * 0.12; }] }, gd)), gd);
}

// =========================================================================== 6: Lotus Vault (now roofed: a coffered vault over the lotus ponds)
function buildChamber6(ctx) {
  const { route } = ctx, S0 = route.gates[4], S = route.gates[5];
  const W = 9.3, H = 11.0, a0 = S0 + 3, a1 = S - 4;
  const prof = bankProfile({ left: 12, right: 12, width: 10, amp: 0.8, seed: 8 });
  const height = (s, x) => {
    const ax = Math.abs(x);
    if (ax > 3.4 && ax < 8.8 && s > a0 && s < a1) return -1.0;
    if (s > S0 + 1 && s < S + 1.2 && ax > 3.15 && ax < W + 1.2) return Math.min(prof(s, x), -0.45);
    return prof(s, x);
  };
  const A = area(ctx, 6, { s0: S0 - 0.5, s1: S + 2.5, height, groundS0: S0 + 1.15, groundS1: S + 1.15 });
  const { b, at } = A;
  const T = new Temple(A, { seed: 6 });
  const PW = []; for (let s = a0; s < a1; s += 5.5) PW.push(s);
  const wEnd = PW[PW.length - 1] + 5.6;
  for (const sx of [-1, 1]) {
    for (const s of PW) {
      b.add('brick', contactAO(xf(rbox(1.2, 10, 5.6, 0.05), [0, 5, -2.75]), 0, 1, 0.5).applyMatrix4(at(s, sx * 9.6, 0, 0)));
      b.add(CV, xf(rbox(1.5, 0.8, 5.7, 0.05), [0, 6.4, -2.75]).applyMatrix4(at(s, sx * 9.5, 0, 0)));
      b.add(ST, xf(rbox(1.7, 1.2, 1.7, 0.06), [0, 0.6, 0]).applyMatrix4(at(s, sx * 9.0, 0, 0)));
      K.pillar(templeKeys(b), at(s, sx * 8.9, 0, 0), { h: 9, r: 0.42 });
      T.sconce(s, sx, 8.9, 0.45, 2.95);
    }
    // pond rims along the causeway
    b.add(ST, xf(rbox(0.45, 0.55, a1 - a0, 0.05), [0, 0.05, -(a1 - a0) / 2]).applyMatrix4(at(a0, sx * 3.35, 0, 0)));
    A.group.add(indoorWater(waterPlane(route, a0, a1, sx > 0 ? 3.4 : -8.8, sx > 0 ? 8.8 : -3.4, -0.35, { deep: 0x0b4f4a, shallow: 0x23917f, flow: [0.05, 0.02] })));
    // stone floors where there is no pond (by the doors)
    for (const [p, q] of [[S0 + 1.15, a0 + 0.05], [a1 - 0.05, S + 0.45]]) T.band('tFloor', p, q, sx, 3.19, W + 0.2, -0.35, 0.02, { xs: [4.5, 6, 7.5] }, 1);
    T.band(DK, a0, a1, sx, 8.8, W + 0.2, -1.1, 0.06, {}, 1.5);
    for (const s of [(a1 + S) / 2 + 0.6, (S0 + a0) / 2 + 0.6]) T.sconce(s, sx, W, 0, 2.95);
    T.sconceAt(route.matrix(S + 0.45, sx * 7.9, 3.2, 0, M4()), 0.5);
  }
  // the roof: cornices on the vault walls, a beam over every pillar, coffered panels with lotus medallions
  T.endWall(S0, { WL: W, WR: W, Hg: H, z0: 1.15, z1: 1.6, face: false, ow: 3.7, oh: 7.2 });
  T.shell({ s0: S0 + 1.15, s1: S + 1.15, WL: W, WR: W, H, pillars: [S0 + 1.9, ...PW, wEnd], pillarSides: [], frieze: true });
  T.endWall(S, { WL: W, WR: W, Hg: H });
  // water pours from carved lion-head spouts in the vault walls into the ponds
  for (const cs of [a0 + 8.25, a0 + 19.25, a0 + 30.25]) for (const sx of [-1, 1]) if (cs < a1 - 1 && !(sx < 0 && cs === a0 + 19.25)) T.spout(cs, sx, 9.0, { y: 2.3, land: 7.4, yW: -0.35 });
  // lotus pads and flowers on the ponds
  const pads = [], flowers = [], r = rng(61), P = new THREE.Vector3();
  for (let i = 0; i < 90; i++) {
    const s = r.range(a0 + 1, a1 - 1), x = r.sign() * r.range(3.9, 8.4); route.at(s, x, -0.3, P);
    const q = new THREE.PlaneGeometry(1, 1); const uv = q.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setXY(k, 0.5 + (uv.getX(k) ? 0.246 : 0.004), uv.getY(k) ? 0.496 : 0.004);
    const sc = r.range(0.7, 1.3); xf(q, [P.x, P.y, P.z], [-Math.PI / 2, 0, r.range(0, TAU)], [sc, sc, 1]); paint(q, 0xffffff); swayByHeight(q, 0, 1, 1, 0); pads.push(q);
    if (r() < 0.3) { const f = lathe([[0.001, 0], [0.12, 0.04], [0.2, 0.16], [0.13, 0.3], [0.001, 0.22]], 6); xf(f, [P.x + 0.2, P.y + 0.02, P.z], [0, r.range(0, 3), 0]); paint(f, 0xf2a6b8); flowers.push(f); }
  }
  A.b.add('leafStill', merge(pads)); A.b.add('clothWhite', merge(flowers));
  // landmark: a stone lotus fountain whose bronze petals turn
  const fpos = at((a0 + a1) / 2, -6.1, 0, -0.35);
  b.add(ST, xf(lathe([[1.2, 0], [1.25, 0.3], [0.5, 0.5], [0.4, 1.6], [0.9, 1.9], [0.001, 2]], 20), [0, 0, 0]).applyMatrix4(fpos));
  const lotus = new THREE.Group(); lotus.applyMatrix4(fpos); lotus.position.y += 2; A.group.add(lotus);
  for (let k = 0; k < 10; k++) { const p = new THREE.Mesh(xf(K.finialGeo(1.3, 0.38), [0, 0, 0], [0.55, 0, 0]), ctx.mats.bronzeMove); paint(p.geometry, 0xffffff); const piv = new THREE.Group(); piv.rotation.y = k * TAU / 10; piv.add(p); p.position.z = 0.5; lotus.add(piv); }
  const jetMat = fallMaterial({ speed: 2.2 }); A.owned.push(jetMat);
  const jets = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.9, 2.2, 16, 4, true).translate(0, 1.1, 0), jetMat); lotus.add(jets);
  const obstacles = runObstacles(ctx, LEVELS[5], S0);
  const gate = new Gate({ route, s: S, level: LEVELS[5], index: 5, mats: ctx.mats, builder: b });
  for (const sx of [-1, 1]) {
    T.plants({ s0: S0 + 1.6, s1: a0, sx, W, H, vines: 99 });
    T.plants({ s0: a1, s1: S - 0.5, sx, W, H, vines: 99 });
    T.plants({ s0: a0, s1: a1, sx, W: 9.0, H, x0: 8.9, y: 0.06, every: 2.6, vines: 6 });
  }
  // guardian griffins on pedestals in the ponds (in front of the vault pillars), busts on the vault walls
  const gst = { y: -0.35, scale: 0.8 };
  const gd = guardians(ctx, { area: 6, gate, q: 0.7, statues: [...statuePair(PW[2], 6.0, gst), ...statuePair(PW[5], 6.0, gst)], busts: bustPair(PW[2] + 2.75, 9.0, { y: 4.4 }) });
  T.finish();
  return attachGuardians(finish(A, withGuardians({ gate, obstacles, updates: [(t) => { lotus.rotation.y = t * 0.25; }] }, gd)), gd);
}

// =========================================================================== 7: River Steps (the river and the slide inside a descending hall)
function buildChamber7(ctx) {
  const { route } = ctx, S0 = route.gates[5], S = route.gates[6];
  const WL = 10.4, WR = 13.4, H = 11, Hg = 14.2, sB = S - 4.5;
  const prof = bankProfile({ left: 3, right: 1.5, width: 20, amp: 1.2, seed: 9 });
  const F0 = route.slide.s0, F1 = route.slide.s1, wS = (S0 + S) / 2 - 6;
  const height = (s, x) => {
    let h = prof(s, x);
    if (x < -3.2 && x > -7.8) h = Math.min(h, -1.65);
    else if (x <= -7.8 && x > -WL - 1.2 && s > S0 + 1 && s < S + 1.2) h = Math.min(h, -0.45);
    if (x > 4.5) { const tier = Math.floor((x - 4.5) / 4.2); h = -0.25 - tier * 0.9 + fbm2(s * 0.1, x * 0.1, 2) * 0.05; }
    return h;
  };
  const A = area(ctx, 7, { s0: S0 - 0.5, s1: S + 2.5, height, path: true, groundS0: S0 + 1.15, groundS1: S + 1.15, skipCurb: (s) => s > F0 - 0.6 && s < F1 + 0.6 });
  const { b, at } = A;
  const T = new Temple(A, { seed: 7 });
  const P = stations(S0 + 3.4, sB, 4.6);
  T.endWall(S0, { WL, WR, Hg: H, bottom: -3.5, z0: 1.15, z1: 1.6, face: false, ow: 3.7, oh: 7.2 });
  T.shell({ s0: S0 + 1.15, s1: S + 1.15, roofEnd: sB + 0.4, WL, WR, H, bottom: -3.5, pillars: P, skipPillar: (s, sx) => sx < 0 && Math.abs(s - wS) < 3.8 });
  T.gateBay(sB, S + 1.15, { WL, WR, H, Hg, bottom: -3.5 });
  T.endWall(S, { WL, WR, Hg, bottom: -3.5 });
  // the water slide: a carved flume down the hill; the path itself becomes the slide and the explorer rides it
  const flume = slideMaterial({ speed: 1.6, deep: 0x17504a, tint: 0x84cbbd }); A.owned.push(flume);
  for (const sx of [-1, 1]) {
    const wall = [[3.0, -0.4], [3.0, 0.78], [3.62, 0.78], [3.62, -0.4]].map(([x, y]) => [sx * x, y]);
    if (sx < 0) wall.reverse();
    b.add(CL, contactAO(routeSweep(route, F0 - 0.4, F1 + 0.6, wall, 0.5), -99, 1, 0));
    const lip = [[2.92, 0.76], [2.92, 0.92], [3.7, 0.92], [3.7, 0.76]].map(([x, y]) => [sx * x, y]);
    if (sx < 0) lip.reverse();
    b.add(CV, contactAO(routeSweep(route, F0 - 0.5, F1 + 0.7, lip, 0.5), -99, 1, 0));
    for (const fs of [F0 - 0.5, F1 + 0.7]) b.add(ST, contactAO(xf(rbox(0.9, 1.5, 0.9, 0.08), [0, 0.6, 0]), -0.2, 1, 0.5).applyMatrix4(route.matrix(fs, sx * 3.3, -0.1, 0, M4())));
  }
  const fpts = [];
  for (let s = F0 - 2.2; s <= F1 + 2.6; s += 0.35) {
    const into = s - F0, out = s - F1;
    fpts.push({ p: route.at(s, 0, 0.05), f: into < 0.3 ? 0.4 : out > 0 ? 0.25 + Math.min(1, out / 2) * 0.6 : 0.02 + 0.4 * Math.exp(-into / 1.2), w: out > 0 ? 2.95 + out * 0.25 : 2.95 });
  }
  const flumeMesh = new THREE.Mesh(slideGeo(fpts, { halfW: 2.95, segX: 10, sag: 0.05 }), flume); flumeMesh.renderOrder = 2; A.group.add(flumeMesh);
  A.group.add(indoorWater(waterPlane(route, F0 - 3.6, F0 - 1.4, -2.95, 2.95, 0.04, { flow: [0, 0.4], deep: 0x1f5d55, shallow: 0x5aa592 })));
  A.group.add(indoorWater(waterPlane(route, F1 + 0.4, F1 + 4.2, -3.6, 3.6, 0.035, { flow: [0, 0.3], deep: 0x1f5d55, shallow: 0x5aa592 })));
  for (const sx of [-1, 1]) K.guardian(templeKeys(b), at(F0 - 2.6, sx * 3.75, sx > 0 ? -0.5 : 0.5, 0), { h: 2.0, pose: sx > 0 ? 1 : 0 });
  // the river slides down beside the steps: stone weirs, each lip foaming into the pool below
  const slide7 = slideMaterial({ speed: 1.05, deep: 0x15564e, tint: 0xa8dccf }); A.owned.push(slide7);
  const yLow = route.y(S), riverLevel = (s) => yLow - 0.75 + 0.6 * Math.floor((route.y(s) - yLow + 0.05) / 0.6);
  slideChannel(A, slide7, { sTop: S0 + 2, sBot: S - 4, xc: -5.5, half: 2.0, level: riverLevel, depth: 1.25, rim: 0.32, kerb: 0.26, bedKey: DK, kerbKey: CL });
  T.band('tFloor', S0 + 1.15, S + 0.45, -1, 7.76, WL + 0.2, -0.45, 0.02, { xs: [8.6, 9.5] }, 1);
  T.band('tFloor', S - 4, S + 0.45, -1, 3.19, 7.76, -0.45, 0.02, { xs: [4.5, 6] }, 1); // the river drains under the gate-court paving
  // stepped temple pools on the right (two tiers inside the hall), a ledge along the right wall
  for (let tier = 0; tier < 2; tier++) {
    const x0 = 4.6 + tier * 4.2, x1 = x0 + 4.0;
    A.group.add(indoorWater(waterPlane(route, S0 + 1.2, S + 0.4, x0, x1, -0.32 - tier * 0.9, { deep: 0x0d5550, shallow: 0x2b9a88, flow: [0.02, 0.01] })));
    { const y0 = -tier * 0.9 - 0.95, y1 = -tier * 0.9 - 0.05; b.add(DK, contactAO(routeSweep(route, S0 + 1.15, S + 0.45, [[x0 - 0.4, y0], [x0 - 0.4, y1], [x0, y1], [x0, y0]], 0.6), -99, 1, 0)); }
    A.scatterPlant('grass', { s0: S0 + 2, s1: S, xMin: x0 + 0.3, xMax: x1 - 0.3, count: 14, seed: 160 + tier, side: 1 }, 0.7);
  }
  T.band(DK, S0 + 1.15, S + 0.45, 1, 12.6, WR + 0.2, -2.2, -0.9, {}, 1.5);
  // the water wheel landmark
  const wm = at(wS, -8.6, Math.PI / 2, 0);
  const wheel = new THREE.Group(); wheel.applyMatrix4(wm); wheel.position.y += 2.4; A.group.add(wheel);
  const rot = new THREE.Group(); wheel.add(rot);
  rot.add(new THREE.Mesh(new THREE.TorusGeometry(2.8, 0.12, 8, 40), ctx.mats.woodDark));
  rot.add(new THREE.Mesh(new THREE.TorusGeometry(2.8, 0.12, 8, 40).translate(0, 0, 0.9), ctx.mats.woodDark));
  for (let k = 0; k < 12; k++) { const sp = new THREE.Mesh(xf(rbox(0.12, 2.8, 0.12, 0.02), [0, 1.4, 0.45]), ctx.mats.woodDark); sp.rotation.z = k * TAU / 12; rot.add(sp); const pad = new THREE.Mesh(xf(rbox(0.7, 0.08, 1.0, 0.02), [0, 2.85, 0.45]), ctx.mats.wood); pad.rotation.z = k * TAU / 12 + 0.26; rot.add(pad); }
  rot.add(new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 1.4, 12).rotateX(Math.PI / 2).translate(0, 0, 0.45), ctx.mats.bronzeMove));
  rot.traverse((o) => { if (o.isMesh) { paint(o.geometry, 0xffffff); o.castShadow = true; } });
  for (const sx of [-1, 1]) b.add(ST, contactAO(xf(rbox(0.6, 3.2, 0.6, 0.05), [0, 1.6, sx * 0.9 + 0.45]), 0, 1, 0.5).applyMatrix4(wm));
  for (const s of [S0 + 4, S - 8]) T.brazier(s, 4.1, { h: 1.2, size: 0.5 });
  K.guardian(templeKeys(b), at(S - 4.5, 4.5, -0.4), { h: 2.3 });
  // wall bays: spouts feed the upper pool on the right, guardian niches on the left
  const bays = P.slice(1).map((p, i) => (P[i] + p) / 2);
  bays.forEach((c, i) => {
    if (Math.abs(c - wS) > 4) { if (i % 2) T.niche(c, -1, WL, { h: 2.3, pose: 0 }); else T.panel(c, -1, WL, { y: 2.6, w: 2.0, h: 1.4 }); }
    if (i % 2 === 0) T.spout(c, 1, WR, { y: 0.9, land: 11.4, yW: -1.22 }); else T.niche(c, 1, WR, { h: 2.3, pose: 1 });
  });
  for (const sx of [-1, 1]) T.sconceAt(route.matrix(S + 0.45, sx * 12.2, 2.0, 0, M4()), 0.5);
  const obstacles = runObstacles(ctx, LEVELS[6], S0);
  const gate = new Gate({ route, s: S, level: LEVELS[6], index: 6, mats: ctx.mats, builder: b });
  T.plants({ s0: S0 + 1.6, s1: S - 0.5, sx: -1, W: WL, H, avoid: [...bays, wS - 1.5, wS, wS + 1.5] });
  T.plants({ s0: S0 + 1.6, s1: S - 0.5, sx: 1, W: WR, H, x0: 12.9, y: -0.95, avoid: bays });
  // guardian sphinxes beyond the river (left floor) and in the upper pool (right), clear of the slide; busts on the walls
  const gd = guardians(ctx, { area: 7, gate, q: 0.7, statues: [P[5], P[8]].flatMap((s) => [{ s, x: -8.8, y: 0.02, yaw: Math.PI / 2, scale: 0.75 }, { s, x: 6.6, y: -0.32, yaw: -Math.PI / 2, scale: 0.8 }]),
    busts: [{ s: bays[2], sx: -1, W: WL, y: 6.4 }, { s: bays[2], sx: 1, W: WR, y: 6.4, scale: 1.15 }] });
  T.finish();
  return attachGuardians(finish(A, withGuardians({ gate, obstacles, updates: [(t) => { rot.rotation.z = -t * 0.6; }] }, gd)), gd);
}

// =========================================================================== 8: Dawn Sanctuary (a tall sanctuary nave lined with guardians and fire bowls)
function buildChamber8(ctx) {
  const { route } = ctx, S0 = route.gates[6], S = route.gates[7];
  const W = 9.4, H = 12.5, Hg = 17.6, sB = S - 5;
  const prof = sunkFloor(bankProfile({ pathHalf: 4, left: 6, right: 6, width: 24, amp: 1.4, seed: 10 }), { s0: S0 + 1.1, s1: S + 1.2, WL: W, WR: W, pathHalf: 4 });
  const A = area(ctx, 8, { s0: S0 - 0.5, s1: S + 2.5, height: prof, pathHalf: 4, groundS0: S0 + 1.15, groundS1: S + 1.15 });
  const { b, at } = A;
  const T = new Temple(A, { seed: 8 });
  const P = stations(S0 + 3.4, sB, 4.6);
  T.endWall(S0, { WL: W, WR: W, Hg: H, z0: 1.15, z1: 1.6, face: false, ow: 3.7, oh: 7.2 });
  T.shell({ s0: S0 + 1.15, s1: S + 1.15, roofEnd: sB + 0.4, WL: W, WR: W, H, pillars: P, torchEvery: 2 });
  T.gateBay(sB, S + 1.15, { WL: W, WR: W, H, Hg });
  T.endWall(S, { WL: W, WR: W, Hg });
  for (const sx of [-1, 1]) T.channel(S0 + 1.6, S + 0.4, sx, { xa: 5.75, xb: 7.45, W, xPath: 4.3 });
  // guardians line the way, fire bowls between them
  let k = 0;
  for (let s = S0 + 6; s < S - 6; s += 6.5, k++) {
    for (const sx of [-1, 1]) {
      K.guardian(templeKeys(b), at(s, sx * 4.9, sx > 0 ? -Math.PI / 2 : Math.PI / 2, 0), { h: 2.1, pose: sx > 0 ? 1 : 0 });
      T.brazier(s + 3.2, sx * 4.85, { h: 1.25, size: 0.48 });
    }
  }
  const bays = P.slice(1).map((p, i) => (P[i] + p) / 2);
  bays.forEach((c, i) => {
    for (const sx of [-1, 1]) {
      if ((i + (sx > 0 ? 1 : 0)) % 2 === 0) { T.spout(c, sx, W, { land: 6.6 }); T.panel(c, sx, W, { y: 3.9, w: 1.7, h: 1.2 }); }
      else T.niche(c, sx, W, { h: 2.6, pose: sx > 0 ? 1 : 0 });
    }
  });
  for (const sx of [-1, 1]) T.sconceAt(route.matrix(S + 0.45, sx * 7.9, 3.4, 0, M4()), 0.55);
  const obstacles = runObstacles(ctx, LEVELS[7], S0);
  const gate = new Gate({ route, s: S, level: LEVELS[7], index: 7, mats: ctx.mats, builder: b });
  for (const sx of [-1, 1]) T.plants({ s0: S0 + 1.6, s1: S - 0.5, sx, W, H, avoid: bays });
  // guardian chimeras on piers in the channels (between the fire bowls and the next robed guardian), busts on the walls
  const gst = { y: -0.1, scale: 0.8 }, gbu = { y: 7.0 };
  const gd = guardians(ctx, { area: 8, gate, q: 0.7, statues: [...statuePair(S0 + 17.35, 6.6, gst), ...statuePair(S0 + 43.35, 6.6, gst)], busts: [...bustPair(bays[5], W, gbu), ...bustPair(bays[8], W, gbu)] });
  T.finish();
  return attachGuardians(finish(A, withGuardians({ gate, obstacles }, gd)), gd);
}

// =========================================================================== 9: the treasure vault behind gate 8 (the ending, js/world/vault.js)
function buildExit(ctx) {
  const { route } = ctx, S0 = route.gates[7];
  const prof = bankProfile({ left: 2, right: 2, width: 30, amp: 1.2, seed: 11 });
  const under = (s, x) => s > S0 + 1.6 && s < S0 + 20.2 && Math.abs(x) < 8.2; // ground sinks below the vault floor
  const A = area(ctx, 9, { s0: S0 - 0.5, s1: S0 + 30, height: (s, x) => (under(s, x) ? -0.6 : prof(s, x)), path: false, groundS0: S0 + 1.15, groundS1: S0 + 60 });
  // no forest: the vault is sealed (no sky, no windows), so nothing outside it is ever seen
  const vault = new Vault(ctx, S0);
  const a = finish(A, { life: false, objects: [vault.group], updates: [(t, dt) => vault.update(t, dt)] });
  const drop = a.dispose; a.vault = vault; a.dispose = () => { vault.dispose(); drop(); };
  return a;
}

export const BUILDERS = [buildEntry, buildChamber1, buildChamber2, buildChamber3, buildChamber4, buildChamber5, buildChamber6, buildChamber7, buildChamber8, buildExit];
void species; void clamp; void LANDING_Y;
