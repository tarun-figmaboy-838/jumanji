// =====================================================================
// EXPLORER - the scarf-wearing explorer (intro, third person) and the first-person arm (gameplay).
// Procedural rig: legs use analytic two-bone IK so feet plant on the treads; the scarf tails are a
// small verlet chain. The first-person arm reuses the same arm chain, hand and boomerang geometry.
// Character faces -Z; root sits on the ground between the feet.
// =====================================================================
import * as THREE from '../vendor/three/three.module.min.js';
import { SpriteCharacter } from './sprite.js';
import { rbox, xf, lathe } from './geo.js';
import { boomerangGeo, boomerangMaterial } from './boomerang.js';
import { clamp, lerp, smooth, easeInOut, damp } from '../core/util.js';

const THIGH = 0.46, SHIN = 0.45, ANKLE = 0.075, HIP_W = 0.1;
const UPPER = 0.29, FORE = 0.27;

function cap(r, len, mat) { const g = new THREE.CapsuleGeometry(r, len, 4, 10); g.translate(0, -len / 2 - r * 0.3, 0); const m = new THREE.Mesh(g, mat); m.castShadow = true; return m; }

/** a right or left arm chain: shoulder -> elbow -> wrist -> hand (+ boomerang in the right hand) */
export function makeArm(mats, side = 1, withBoomerang = true) {
  const shoulder = new THREE.Group();
  const upper = cap(0.058, UPPER - 0.07, mats.linen); shoulder.add(upper);
  const elbow = new THREE.Group(); elbow.position.y = -UPPER; shoulder.add(elbow);
  const fore = cap(0.05, FORE - 0.08, mats.linen); elbow.add(fore);
  const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.018, 6, 14).rotateX(Math.PI / 2).translate(0, -FORE * 0.52, 0), mats.linen); elbow.add(cuff);
  const skinFore = cap(0.04, FORE * 0.38, mats.skin); skinFore.position.y = -FORE * 0.5; elbow.add(skinFore);
  const wrist = new THREE.Group(); wrist.position.y = -FORE; elbow.add(wrist);
  // hand: palm, curled fingers block, thumb
  const palm = new THREE.Mesh(xf(rbox(0.078, 0.092, 0.032, 0.015), [0, -0.05, 0]), mats.skin); palm.castShadow = true; wrist.add(palm);
  const heel = new THREE.Mesh(xf(new THREE.SphereGeometry(0.024, 10, 8), [side * 0.018, -0.02, 0.006], [0, 0, 0], [1, 0.8, 0.7]), mats.skin); wrist.add(heel);
  const wrap = new THREE.Mesh(new THREE.TorusGeometry(0.038, 0.007, 5, 16).rotateX(Math.PI / 2).translate(0, 0.004, 0), mats.leather); wrist.add(wrap);
  const fingers = new THREE.Group(); fingers.position.set(0, -0.094, 0.0); wrist.add(fingers);
  // four fingers: three phalanges each (proportions ~ 1 : 0.65 : 0.5), curled around the grip, slightly fanned
  [[-0.028, 0.04, 0.0095], [-0.0095, 0.046, 0.01], [0.0095, 0.044, 0.0098], [0.027, 0.035, 0.0088]].forEach(([x, L, r], i) => {
    let parent = new THREE.Group(); parent.position.set(x * side, 0, 0.004); parent.rotation.set(0.55, 0, (x * side) * -1.2); fingers.add(parent);
    [L, L * 0.65, L * 0.5].forEach((len, j) => {
      const seg = new THREE.Mesh(xf(new THREE.CapsuleGeometry(r * (1 - j * 0.12), len - r, 3, 8), [0, -len / 2, 0]), mats.skin); seg.castShadow = true; parent.add(seg);
      const joint = new THREE.Group(); joint.position.y = -len; joint.rotation.x = 0.75 + j * 0.1 - i * 0.03; parent.add(joint); parent = joint;
    });
  });
  const thumb = new THREE.Group(); thumb.position.set(-side * 0.034, -0.03, 0.016); thumb.rotation.set(0.5, side * 0.35, side * 0.85); wrist.add(thumb);
  const t1 = new THREE.Mesh(xf(new THREE.CapsuleGeometry(0.0125, 0.028, 3, 8), [0, -0.022, 0]), mats.skin); thumb.add(t1);
  const tj = new THREE.Group(); tj.position.y = -0.042; tj.rotation.x = 0.45; thumb.add(tj);
  tj.add(new THREE.Mesh(xf(new THREE.CapsuleGeometry(0.011, 0.02, 3, 8), [0, -0.016, 0]), mats.skin));
  let boom = null;
  if (withBoomerang) {
    boom = new THREE.Mesh(boomerangGeo(), boomerangMaterial(mats));
    boom.castShadow = true;
    boom.position.set(0, -0.12, 0.03); boom.rotation.set(0.25, 0.35, -2.2);
    wrist.add(boom);
  }
  return { shoulder, elbow, wrist, fingers, boom };
}

/** two-bone IK in the plane of hip->target with the knee bending toward `bend` */
function ik2(hip, target, l1, l2, out) {
  const d = Math.min(hip.distanceTo(target), l1 + l2 - 1e-4);
  const a = Math.acos(clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1));
  const knee = Math.PI - Math.acos(clamp((l1 * l1 + l2 * l2 - d * d) / (2 * l1 * l2), -1, 1));
  out.a = a; out.knee = knee; out.d = d;
  return out;
}

export class Explorer {
  constructor(mats) {
    this.mats = mats;
    const root = this.root = new THREE.Group();
    const body = this.body = new THREE.Group(); root.add(body);
    // hips and torso
    this.hips = new THREE.Group(); body.add(this.hips);
    const torso = new THREE.Mesh(lathe([[0.16, 0], [0.175, 0.12], [0.17, 0.28], [0.2, 0.45], [0.21, 0.52], [0.15, 0.58], [0.06, 0.62]], 18), mats.linen);
    torso.scale.z = 0.62; torso.castShadow = true; this.hips.add(torso);
    const belt = new THREE.Mesh(new THREE.TorusGeometry(0.168, 0.025, 6, 22).rotateX(Math.PI / 2), mats.leather); belt.scale.z = 0.64; belt.position.y = 0.05; this.hips.add(belt);
    const pelvis = new THREE.Mesh(xf(new THREE.SphereGeometry(0.17, 14, 10), [0, -0.02, 0], [0, 0, 0], [1, 0.6, 0.66]), mats.olive); pelvis.castShadow = true; this.hips.add(pelvis);
    // satchel on the left hip, strap across the back
    const sat = new THREE.Mesh(xf(rbox(0.2, 0.17, 0.08, 0.025), [-0.2, -0.02, 0.06], [0, 0.3, 0.1]), mats.leather); sat.castShadow = true; this.hips.add(sat);
    const strap = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.014, 4, 30).rotateY(Math.PI / 2).rotateX(0.62), mats.leather); strap.position.set(0, 0.3, 0); strap.scale.set(1, 1.25, 0.72); this.hips.add(strap);
    this.chest = new THREE.Group(); this.chest.position.y = 0.5; this.hips.add(this.chest);
    this.neck = new THREE.Group(); this.neck.position.y = 0.12; this.chest.add(this.neck);
    this.head = new THREE.Group(); this.head.position.y = 0.11; this.neck.add(this.head);
    const skull = new THREE.Mesh(xf(new THREE.SphereGeometry(0.105, 18, 14), [0, 0.06, 0], [0, 0, 0], [0.92, 1.08, 1]), mats.skin); skull.castShadow = true; this.head.add(skull);
    const hair = new THREE.Mesh(xf(new THREE.SphereGeometry(0.112, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.62), [0, 0.075, 0.012], [-0.35, 0, 0], [0.96, 1.05, 1.04]), mats.hair); hair.castShadow = true; this.head.add(hair);
    const bun = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8).translate(0, 0.1, 0.1), mats.hair); this.head.add(bun);
    for (const sx of [-1, 1]) { const ear = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6).scale(0.5, 1, 0.8).translate(sx * 0.098, 0.05, 0.005), mats.skin); this.head.add(ear); }
    // scarf: wrap around the neck + two tails (dynamic ribbons)
    const wrap = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.038, 8, 22).rotateX(Math.PI / 2 + 0.15), mats.scarf); wrap.scale.z = 0.9; wrap.position.y = 0.04; this.neck.add(wrap);
    this.tails = [0, 1].map((k) => this._makeTail(k));
    // arms
    this.armR = makeArm(mats, 1, true); this.armL = makeArm(mats, -1, false);
    this.armR.shoulder.position.set(0.2, 0.43 - 0.5, 0); this.armL.shoulder.position.set(-0.2, 0.43 - 0.5, 0);
    this.chest.add(this.armR.shoulder, this.armL.shoulder);
    // legs
    this.legs = [-1, 1].map((sx) => {
      const hip = new THREE.Group(); hip.position.set(sx * HIP_W, -0.04, 0); this.hips.add(hip);
      const th = cap(0.07, THIGH - 0.1, mats.olive); hip.add(th);
      const knee = new THREE.Group(); knee.position.y = -THIGH; hip.add(knee);
      const sh = cap(0.058, SHIN - 0.1, mats.olive); knee.add(sh);
      const ankle = new THREE.Group(); ankle.position.y = -SHIN; knee.add(ankle);
      const boot = new THREE.Mesh(xf(rbox(0.1, 0.1, 0.25, 0.035), [0, -0.035, -0.055]), mats.leather); boot.castShadow = true; ankle.add(boot);
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.058, 0.14, 10).translate(0, 0.03, 0), mats.leather); ankle.add(shaft);
      return { hip, knee, ankle, sx, foot: new THREE.Vector3(), planted: true };
    });
    // soft contact shadow
    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.8).rotateX(-Math.PI / 2), mats.shadow); this.shadow.renderOrder = 1;
    root.add(this.shadow);
    this.gait = 0; this.ready = 0; this.gaze = 0;
    this._v = new THREE.Vector3(); this._w = new THREE.Vector3(); this._ik = {};
    this.tmpM = new THREE.Matrix4();
  }

  _makeTail(k) {
    const N = 10, seg = 0.085;
    const pts = [], prev = [];
    for (let i = 0; i < N; i++) { pts.push(new THREE.Vector3()); prev.push(new THREE.Vector3()); }
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(N * 2 * 3), uv = new Float32Array(N * 2 * 2), idx = [];
    for (let i = 0; i < N; i++) { uv[i * 4] = 0; uv[i * 4 + 1] = i / (N - 1) * 2; uv[i * 4 + 2] = 1; uv[i * 4 + 3] = i / (N - 1) * 2; if (i < N - 1) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); } }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(idx);
    const mesh = new THREE.Mesh(g, this.mats.scarf); mesh.frustumCulled = false; mesh.castShadow = true;
    return { N, seg, pts, prev, mesh, k, init: false };
  }

  /** add to a scene (tails live in world space) */
  addTo(scene) { scene.add(this.root); this.tails.forEach((t) => scene.add(t.mesh)); }
  setVisible(v) { this.root.visible = v; this.tails.forEach((t) => { t.mesh.visible = v && !this.sprite; }); }

  /** draw the explorer with the Figma sprite frames: the 3D rig keeps moving (and gives the eye point) but is hidden */
  useSprite(tex, data) {
    this.sprite = new SpriteCharacter(tex, data);
    this.root.add(this.sprite.mesh);
    this.body.traverse((o) => { if (o.isMesh && o !== this.shadow) o.visible = false; });
    this.tails.forEach((t) => { t.mesh.visible = false; });
  }

  /** per frame, after pose(): face the camera and pick the frame */
  updateSprite(camera) {
    if (!this.sprite || !this.root.visible) return;
    this.sprite.gait = this.gait;
    this.root.updateMatrixWorld(true);
    const fwd = (this._sf || (this._sf = new THREE.Vector3())).set(0, 0, -1).applyQuaternion(this.root.quaternion); fwd.y = 0; fwd.normalize();
    this.sprite.update(camera, fwd);
  }

  /**
   * Pose for walking/climbing. ground(s) -> y, stepAt(n) -> [s, y] foot plant for step n.
   * route: path frames; gaitPos: continuous step index; heading from route.
   */
  pose(route, gaitPos, stepAt, dt, opts = {}) {
    this.gait = gaitPos;
    const n = Math.floor(gaitPos), u = gaitPos - n;
    const f = route.frame(0, this._fr || (this._fr = {}));
    const feet = [];
    for (const leg of this.legs) {
      const parity = leg.sx < 0 ? 0 : 1;
      let from, to, swing = 0;
      if (n % 2 === parity) { from = to = stepAt(n); }
      else { from = stepAt(n - 1); to = stepAt(n + 1); swing = u; }
      const e = easeInOut(swing);
      const s = lerp(from[0], to[0], e), y = lerp(from[1], to[1], e) + Math.sin(swing * Math.PI) * (0.11 + Math.max(0, to[1] - from[1]) * 0.6);
      feet.push({ s, y, leg });
    }
    // hips over the feet, leaning into the climb
    const sMid = (feet[0].s + feet[1].s) / 2 + 0.06, yFeet = (feet[0].y + feet[1].y) / 2;
    const climb = opts.climb ? 1 : 0;
    const bob = Math.abs(Math.sin(gaitPos * Math.PI)) * 0.025;
    route.frame(sMid, f);
    this.root.position.copy(f.pos); this.root.position.y = yFeet;
    this.root.rotation.set(0, -f.heading, 0);
    const hipY = 0.9 + bob - climb * 0.04;
    this.hips.position.set(0, hipY + Math.max(feet[0].y, feet[1].y) - yFeet - climb * 0.05, 0);
    this.hips.rotation.set(-0.06 - climb * 0.12, Math.sin(gaitPos * Math.PI) * 0.06, 0);
    this.chest.rotation.set(0.04 + climb * 0.06 - this.gaze * 0.12, -Math.sin(gaitPos * Math.PI) * 0.08, 0);
    this.neck.rotation.set(-this.gaze * 0.18 + climb * 0.05, 0, 0);
    this.root.updateMatrixWorld(true);
    // legs: IK from hip joint to ankle target (in hip-parent space)
    for (const ft of feet) {
      const leg = ft.leg;
      const tgt = route.at(ft.s, leg.sx * 0.11, 0, this._w); tgt.y = ft.y + ANKLE;
      this.hips.worldToLocal(tgt);
      const hp = leg.hip.position;
      const dx = tgt.x - hp.x, dy = tgt.y - hp.y, dz = tgt.z - hp.z;
      const dist = Math.hypot(dy, dz);
      const r = ik2(this._v.set(0, 0, 0), this._w.set(0, -dist, 0), THIGH, SHIN, this._ik);
      const pitch = Math.atan2(-dz, -dy); // forward swing of the leg (toward -z)
      leg.hip.rotation.set(pitch + r.a, 0, Math.atan2(dx, -dy) * 0.6);
      leg.knee.rotation.set(-r.knee, 0, 0);
      leg.ankle.rotation.set(-(leg.hip.rotation.x + leg.knee.rotation.x) - this.hips.rotation.x, 0, 0);
    }
    // arms swing opposite to legs; the right arm eases into the ready pose
    const sw = Math.sin(gaitPos * Math.PI);
    const rd = this.ready;
    this.armL.shoulder.rotation.set(sw * 0.38 + climb * 0.1, 0, -0.12);
    this.armL.elbow.rotation.set(0.35 + climb * 0.2, 0, 0);
    this.armR.shoulder.rotation.set(lerp(-sw * 0.38, 1.0, rd), lerp(0, 0.2, rd), lerp(0.12, 0.12, rd));
    this.armR.elbow.rotation.set(lerp(0.4, 1.35, rd), 0, 0);
    this.armR.wrist.rotation.set(lerp(0, -0.2, rd), 0, 0);
    this.shadow.position.set(0, 0.03 + (Math.min(feet[0].y, feet[1].y) - yFeet), 0);
    this.updateTails(dt, f.fwd);
  }

  /** world position of the eyes and the gaze direction */
  eye(out = new THREE.Vector3()) { this.head.updateMatrixWorld(true); return out.set(0, 0.07, -0.07).applyMatrix4(this.head.matrixWorld); }

  updateTails(dt, fwd) {
    this.neck.updateMatrixWorld(true);
    const M = this.neck.matrixWorld;
    dt = Math.min(dt, 1 / 30);
    for (const t of this.tails) {
      const anchor = this._v.set(t.k ? 0.035 : -0.03, 0.02, 0.085).applyMatrix4(M);
      if (!t.init) { for (let i = 0; i < t.N; i++) { t.pts[i].copy(anchor).addScaledVector(fwd, i * t.seg * 0.7); t.pts[i].y -= i * t.seg * 0.7; t.prev[i].copy(t.pts[i]); } t.init = true; }
      t.pts[0].copy(anchor); t.prev[0].copy(anchor);
      const wind = this._w.copy(fwd).multiplyScalar(-0.9);
      for (let i = 1; i < t.N; i++) {
        const p = t.pts[i], q = t.prev[i];
        const vx = (p.x - q.x) * 0.95, vy = (p.y - q.y) * 0.95, vz = (p.z - q.z) * 0.95;
        q.copy(p);
        p.x += vx + wind.x * dt * dt * 6; p.y += vy - 9.8 * dt * dt * 0.55; p.z += vz + wind.z * dt * dt * 6;
        p.x += Math.sin(performance.now() * 0.004 + i + t.k * 2) * 0.0009;
      }
      for (let it = 0; it < 3; it++) for (let i = 1; i < t.N; i++) {
        const a = t.pts[i - 1], b = t.pts[i], d = b.distanceTo(a) || 1e-4, k = (d - t.seg) / d;
        if (i === 1) b.addScaledVector(this._v.subVectors(b, a), -k); else { const corr = this._v.subVectors(b, a).multiplyScalar(k * 0.5); a.add(corr); b.sub(corr); }
      }
      // ribbon: width across the character's right axis
      const pos = t.mesh.geometry.attributes.position, right = this._w.set(1, 0, 0).applyQuaternion(this.root.quaternion);
      for (let i = 0; i < t.N; i++) { const w = 0.055 * (1 - i / t.N * 0.35), p = t.pts[i]; pos.setXYZ(i * 2, p.x - right.x * w, p.y, p.z - right.z * w); pos.setXYZ(i * 2 + 1, p.x + right.x * w, p.y, p.z + right.z * w); }
      pos.needsUpdate = true; t.mesh.geometry.computeVertexNormals(); t.mesh.geometry.computeBoundingSphere();
    }
  }
}

/** the first-person arm: attached to the camera, animated for throw and catch */
export class FirstPersonArm {
  constructor(mats, camera) {
    this.arm = makeArm(mats, 1, true);
    this.root = new THREE.Group();
    this.root.add(this.arm.shoulder);
    camera.add(this.root);
    this.root.position.set(0.22, -0.26, -0.05);
    this.state = 'ready'; this.t = 0; this.lower = 0; this.lowerTarget = 0; this.bob = 0;
    this.root.visible = false;
    this.root.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.renderOrder = 5; } });
    // nothing held on screen: the rig still animates the throw (it places the launch and catch points),
    // but neither hand nor held boomerang is drawn - only the thrown boomerang shows, in flight
    this.root.traverse((o) => { if (o.isMesh) o.visible = false; });
    this.held = true;
    this.pose(0);
  }
  setVisible(v) { this.root.visible = v; }
  get holding() { return this.held; }
  /** joint angles: a = 0 ready, throw phases via this.state */
  pose(dt) {
    this.t += dt;
    // positive x swings a joint forward. ready: forearm raised in the lower right of view
    let sh = [1.15, 0.2, 0.12], el = 1.4, wr = -0.2, fing = 0;
    if (this.state === 'throw') {
      const t = this.t;
      if (t < 0.07) { const k = smooth(t / 0.07); sh = [1.15 - k * 0.5, 0.2 - k * 0.35, 0.12 + k * 0.2]; el = 1.4 + k * 0.6; wr = -0.2 - k * 0.7; }
      else if (t < 0.15) { const k = (t - 0.07) / 0.08; sh = [0.65 + k * 1.0, -0.15 + k * 0.55, 0.32 - k * 0.2]; el = 2.0 - k * 1.55; wr = -0.9 + k * 1.5; fing = k; }
      else if (t < 0.42) { const k = smooth((t - 0.15) / 0.27); sh = [1.65 - k * 0.5, 0.4 - k * 0.2, 0.12]; el = 0.45 + k * 0.95; wr = 0.6 - k * 0.8; fing = 1 - k * 0.5; }
      else { this.state = 'empty'; this.t = 0; }
    } else if (this.state === 'empty') { fing = 0.5; sh = [1.1, 0.2, 0.12]; el = 1.3; wr = -0.1; }
    else if (this.state === 'catch') {
      const k = Math.min(1, this.t / 0.22), j = Math.sin(k * Math.PI);
      sh = [1.15 - j * 0.18, 0.2, 0.12]; el = 1.4 - j * 0.3; wr = -0.2 + j * 0.25; fing = 0.5 * (1 - k);
      if (k >= 1) { this.state = 'ready'; this.t = 0; }
    }
    this.lower = damp(this.lower, this.lowerTarget, 6, dt || 0.016);
    const a = this.arm;
    a.shoulder.rotation.set(sh[0] - this.lower * 0.6, sh[1], sh[2]);
    a.elbow.rotation.set(el - this.lower * 0.5, 0, 0);
    a.wrist.rotation.set(wr, 0, 0);
    a.fingers.rotation.x = fing * 0.9;
    this.root.position.y = -0.26 - this.lower * 0.2 + this.bob;
    this.root.position.x = 0.22 + this.lower * 0.1;
  }
  throwStart() { this.state = 'throw'; this.t = 0; }
  release() { this.held = false; }
  catchIt() { this.held = true; this.state = 'catch'; this.t = 0; }
  /** world position of the held boomerang (launch / catch point) */
  handWorld(out = new THREE.Vector3()) { this.arm.wrist.updateMatrixWorld(true); return out.set(0, -0.12, 0.03).applyMatrix4(this.arm.wrist.matrixWorld); }
}
void smooth; void rbox;
