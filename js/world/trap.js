// =====================================================================
// TRAP - the wrong-answer trapdoor and the underground river below it.
// A stone hatch opens under the explorer at the gate; the camera drops into the dark shaft and lands in
// a flowing river in a brick cave, then the game returns to the same gate. Built once (shared materials,
// a few meshes), placed at the player's spot when it springs, hidden otherwise.
// =====================================================================
import * as THREE from '../vendor/three/three.module.min.js';
import { rbox, xf, paint } from './geo.js';
import { waterSurfaceMaterial, edgeAttr } from './water.js';
import { clamp, smooth } from '../core/util.js';

const HW = 1.2, HL = 2.4, FLOOR_TOP = 0.035;          // hatch half-width (two leaves) and length along the path
export const RIVER_DEPTH = 42;     // the cave sits this far below the gate floor
const CAVE = { w: 6.4, h: 5.2, len: 46 };
export const ROPE = { x: 0.28, z: -4.6 };   // where the rescue rope comes down (cave-local), through a lit shaft
const GAPS = [[-0.9, 0.9], [ROPE.z - 0.8, ROPE.z + 0.8]]; // openings in the ceiling: the fall shaft and the rope shaft

const canvasTex = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; };

export class Trap {
  constructor(scene, mats, route) {
    this.route = route; this.mats = mats; this.owned = [];
    const own = (m) => { this.owned.push(m); return m; };
    this.root = new THREE.Group(); this.root.visible = false; scene.add(this.root);
    // ---- the hatch (floor-aligned frame at the player's feet)
    this.hatch = new THREE.Group(); this.root.add(this.hatch);
    // the shaft seen from above: a square well of dark bricks falling away into black
    const shaft = canvasTex(256, 256, (g, w, h) => {
      g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
      for (let k = 0; k < 9; k++) {
        const m = k * 13, a = 0.55 * Math.pow(1 - k / 9, 1.6);
        g.strokeStyle = `rgba(150,120,80,${a.toFixed(3)})`; g.lineWidth = 2; g.strokeRect(m, m, w - 2 * m, h - 2 * m);
        g.fillStyle = `rgba(70,55,38,${(a * 0.8).toFixed(3)})`; g.fillRect(m, m, w - 2 * m, 6); g.fillRect(m, h - m - 6, w - 2 * m, 6); g.fillRect(m, m, 6, h - 2 * m); g.fillRect(w - m - 6, m, 6, h - 2 * m);
      }
      const gr = g.createRadialGradient(w / 2, h / 2, 8, w / 2, h / 2, w * 0.45); gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
    });
    this.holeMat = own(new THREE.MeshBasicMaterial({ map: shaft, transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
    this.owned.push(shaft);
    const hole = new THREE.Mesh(new THREE.PlaneGeometry(HW * 2, HL).rotateX(-Math.PI / 2).translate(0, 0.015, 0), this.holeMat); hole.renderOrder = 2; this.hatch.add(hole);
    // the real pit under the hatch. The floor is one continuous mesh, so the opening is cut in the depth buffer:
    // after the floor, a quad over the hatch resets depth to "far" (no colour), then the shaft (an open brick box,
    // inner faces, darkening to black with depth) draws into it and the leaves after that. Outside the hatch the
    // floor's depth still hides the shaft.
    this.punch = new THREE.Mesh(new THREE.PlaneGeometry(HW * 2 - 0.02, HL - 0.02).rotateX(-Math.PI / 2).translate(0, 0.004, 0), own(new THREE.ShaderMaterial({
      vertexShader: 'void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'void main(){ gl_FragDepth = 1.0; gl_FragColor = vec4(0.0); }',
      colorWrite: false, depthWrite: true, depthFunc: THREE.AlwaysDepth })));
    this.punch.renderOrder = 20; this.punch.visible = false; this.hatch.add(this.punch);
    const PD = 7.5, pit = new THREE.BoxGeometry(HW * 2 - 0.02, PD, HL - 0.02, 1, 6, 1).translate(0, -PD / 2 + 0.003, 0);
    { const pp = pit.attributes.position, c = new Float32Array(pp.count * 3);
      for (let i = 0; i < pp.count; i++) { const k = Math.pow(Math.max(0, 1 + pp.getY(i) / PD), 2.2) * 0.9; c[i * 3] = c[i * 3 + 1] = c[i * 3 + 2] = k; }
      pit.setAttribute('color', new THREE.BufferAttribute(c, 3)); }
    this.pitMat = own(mats.brick.clone()); this.pitMat.side = THREE.BackSide; this.pitMat.vertexColors = true;
    if (this.pitMat.map) { const t = this.pitMat.map.clone(); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(2.2, 6.5); t.needsUpdate = true; this.pitMat.map = t; this.owned.push(t); } // brick-sized courses down the shaft
    this.pit = new THREE.Mesh(pit, this.pitMat); this.pit.renderOrder = 21; this.pit.visible = false; this.hatch.add(this.pit);
    const gold = own(new THREE.MeshStandardMaterial({ color: 0xe0a24a, metalness: 0.55, roughness: 0.36, emissive: 0x3a2406 }));
    this.leaves = [-1, 1].map((sx) => {
      const pivot = new THREE.Group(); pivot.position.set(sx * HW, 0, 0); this.hatch.add(pivot);
      const slab = xf(rbox(HW - 0.02, 0.1, HL - 0.04, 0.02), [-sx * HW / 2, 0.0, 0]); paint(slab, 0xd8d0c0);
      const lm = new THREE.Mesh(slab, this.leafMat || (this.leafMat = own(new THREE.MeshStandardMaterial({ color: 0x6e604c, roughness: 0.75, vertexColors: true })))); // clean carved stone, no noise lm.renderOrder = 22; pivot.add(lm);
      const trim = xf(rbox(0.05, 0.03, HL - 0.1, 0.01), [-sx * (HW - 0.05), 0.055, 0]); const tm = new THREE.Mesh(trim, gold); tm.renderOrder = 22; pivot.add(tm);
      return pivot;
    });
    // ---- the river cave (cave-local: water at y = 0, flowing toward -z)
    this.cave = new THREE.Group(); this.root.add(this.cave);
    const W = CAVE.w, H = CAVE.h, L = CAVE.len;
    const wall = (g) => { paint(g, 0xffffff); const o = new THREE.Mesh(g, mats.brick); o.receiveShadow = true; this.cave.add(o); return o; };
    for (const sx of [-1, 1]) wall(xf(rbox(0.6, H + 1.5, L, 0.05), [sx * (W / 2 + 0.3), H / 2 - 1.0, -L / 2 + 6]));
    // a coffered ceiling: a slab with heavy cross beams resting on the walls
    { const z0 = 6, z1 = -L + 6, cuts = [z0, ...GAPS.flatMap(([a, b]) => [b, a]), z1]; // ceiling slabs between the openings
      for (let k = 0; k < cuts.length; k += 2) { const a = cuts[k], b = cuts[k + 1]; wall(xf(rbox(W + 1.2, 0.4, a - b, 0.03), [0, H + 0.2, (a + b) / 2])); } }
    // a short square shaft above each opening, lit warm from above (no sky: the light of the gate hall)
    for (const [a, b] of GAPS) {
      const zc = (a + b) / 2, sw = b - a, side = (W + 1.2) / 2 - sw / 2;
      for (const sx of [-1, 1]) wall(xf(rbox(side, 0.4, sw, 0.03), [sx * (sw / 2 + side / 2), H + 0.2, zc])); // close the slot beside the shaft (no sky)
      for (const sx of [-1, 1]) wall(xf(rbox(0.3, 7, sw + 0.6), [sx * (sw / 2 + 0.15), H + 3.5, zc]));
      for (const sz of [-1, 1]) wall(xf(rbox(sw, 7, 0.3), [0, H + 3.5, zc + sz * (sw / 2 + 0.15)]));
    }
    const shaftLight = own(new THREE.MeshBasicMaterial({ color: 0xffe6b0 }));
    for (const [a, b] of GAPS) this.cave.add(new THREE.Mesh(new THREE.PlaneGeometry(b - a, b - a).rotateX(Math.PI / 2).translate(0, H + 6.8, (a + b) / 2), shaftLight));
    for (let z = 5; z > -L + 6; z -= 2.4) { if (GAPS.some(([a, b]) => z > a - 0.3 && z < b + 0.3)) continue; const bm = xf(rbox(W + 0.2, 0.36, 0.42, 0.04), [0, H - 0.16, z]); paint(bm, 0xcfc6b4); this.cave.add(new THREE.Mesh(bm, mats.stoneDark)); }
    // end walls: behind (dark) and a bright archway far ahead (the way on)
    wall(xf(rbox(W + 1.2, H + 2, 0.5), [0, H / 2 - 1.0, 6.5]));
    wall(xf(rbox(W + 1.2, H + 2, 0.5), [0, H / 2 - 1.0, -L + 5.5]));
    const exitMat = own(new THREE.MeshBasicMaterial({ color: 0xffe2a8 }));
    this.cave.add(new THREE.Mesh(new THREE.CircleGeometry(1.4, 32, 0, Math.PI).translate(0, 0.9, -L + 5.74), exitMat));
    this.cave.add(new THREE.Mesh(new THREE.PlaneGeometry(2.8, 0.9).translate(0, 0.45, -L + 5.74), exitMat));
    // the river
    this.waterMat = waterSurfaceMaterial({ deep: 0x041c22, shallow: 0x0d4a50, flow: [0, -0.9], wall: 0xb07a45, roof: 0x0d0c0a, edge: 0.5 }); this.waterMat.userData.owned = true; this.owned.push(this.waterMat);
    const wg = new THREE.PlaneGeometry(W + 0.2, L, 1, 1).rotateX(-Math.PI / 2).translate(0, 0, -L / 2 + 6); edgeAttr(wg, (i) => wg.attributes.uv.getX(i), W + 0.2);
    const water = new THREE.Mesh(wg, this.waterMat); this.cave.add(water);
    // light falling from the hole above, and torch glows along the walls
    const beamMat = own(new THREE.MeshBasicMaterial({ color: 0xfff0c8, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    this.cave.add(new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.6, H + 4, 20, 1, true).translate(0, (H + 4) / 2 - 0.2, 0), beamMat));
    const glowTex = canvasTex(64, 64, (g, w, h) => { const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2); gr.addColorStop(0, 'rgba(255,200,110,0.9)'); gr.addColorStop(0.3, 'rgba(255,150,50,0.5)'); gr.addColorStop(1, 'rgba(255,120,30,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); });
    this.owned.push(glowTex);
    const glowMat = own(new THREE.SpriteMaterial({ map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.torches = [];
    for (let z = -2; z > -L + 8; z -= 6) for (const sx of [-1, 1]) {
      const sp = new THREE.Sprite(glowMat); sp.position.set(sx * (W / 2 - 0.15), 2.3, z + (sx > 0 ? 3 : 0)); sp.scale.setScalar(1.6); this.cave.add(sp); this.torches.push(sp);
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.08, 0.2, 10).translate(sx * (W / 2 - 0.12), 2.05, z + (sx > 0 ? 3 : 0)), gold); this.cave.add(cup);
    }
    // the rescue rope: twisted hemp with a loop at the end, lowered down the rope shaft
    const ropeTex = canvasTex(64, 64, (g, w, h) => {
      g.fillStyle = '#9a7442'; g.fillRect(0, 0, w, h);
      for (let k = -2; k < 6; k++) { g.fillStyle = k % 2 ? '#c49a5c' : '#6e4f28'; g.beginPath(); g.moveTo(k * 16, 0); g.lineTo(k * 16 + 16, 0); g.lineTo(k * 16 + 48, h); g.lineTo(k * 16 + 32, h); g.closePath(); g.fill(); }
    });
    ropeTex.wrapS = ropeTex.wrapT = THREE.RepeatWrapping; ropeTex.repeat.set(1, 60); this.owned.push(ropeTex);
    const ropeMat = own(new THREE.MeshStandardMaterial({ map: ropeTex, roughness: 0.9, color: 0xffffff, emissive: 0x2a1a08, emissiveIntensity: 1 }));
    this.rope = new THREE.Group(); this.cave.add(this.rope);
    const rp = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0.25, 0), new THREE.Vector3(0.02, 4, 0.01), new THREE.Vector3(-0.01, 9, 0), new THREE.Vector3(0, 16, 0)]);
    const rg = new THREE.TubeGeometry(rp, 40, 0.045, 8, false); paint(rg, 0xffffff); this.rope.add(new THREE.Mesh(rg, ropeMat));
    const loop = new THREE.TorusGeometry(0.17, 0.045, 8, 20).translate(0, 0.08, 0); paint(loop, 0xffffff); this.rope.add(new THREE.Mesh(loop, ropeMat));
    const knot = new THREE.SphereGeometry(0.075, 10, 8).translate(0, 0.27, 0); paint(knot, 0xffffff); this.rope.add(new THREE.Mesh(knot, ropeMat));
    this.rope.position.set(ROPE.x, 14, ROPE.z); this.rope.visible = false;
    // splash: a burst of droplets (pooled points)
    this.N = 90;
    const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.N * 3), 3));
    this.dropMat = own(new THREE.PointsMaterial({ color: 0xd8f6ff, size: 0.14, map: glowTex, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.drops = new THREE.Points(pg, this.dropMat); this.drops.frustumCulled = false; this.cave.add(this.drops);
    this.dv = []; this.splashT = 99;
    this.cave.traverse((o) => { if (o.isMesh) o.castShadow = false; });
  }

  /** place the hatch at route position s and the cave straight below it */
  place(s) {
    this.route.place(this.hatch, s); this.hatch.position.y += FLOOR_TOP; // the paved floor sits just above the path line
    this.route.place(this.cave, s);
    this.cave.position.y -= RIVER_DEPTH;
    this.root.visible = true; this.open = 0; this.setOpen(0); this.splashT = 99;
    this.root.updateMatrixWorld(true);
  }
  /** 0 closed .. 1 hanging open */
  setOpen(u) {
    this.open = u;
    this.leaves.forEach((p, i) => { p.rotation.z = (i === 0 ? -1 : 1) * u * 1.6; }); // the leaves drop down into the pit
    this.holeMat.opacity = 0;
    this.punch.visible = this.pit.visible = u > 0.001;
  }
  /** world point in the cave (cave-local coords) */
  caveAt(x, y, z, out = new THREE.Vector3()) { return out.set(x, y, z).applyMatrix4(this.cave.matrixWorld); }
  caveQuat(out = new THREE.Quaternion()) { return this.cave.getWorldQuaternion(out); }
  /** the rope's lower end at height y (cave-local); swing: a small sideways sway */
  setRope(y, swing = 0) { this.rope.visible = y < 13; this.rope.position.y = y; this.rope.rotation.z = swing; }
  splash(x = 0, z = 0, k = 1) {
    const pos = this.drops.geometry.attributes.position;
    this.drops.position.set(x, 0, z);
    this.dv = [];
    for (let i = 0; i < this.N; i++) {
      const a = Math.random() * Math.PI * 2, r = Math.random() * 0.6, up = (2.2 + Math.random() * 3.2) * k;
      pos.setXYZ(i, Math.cos(a) * r, 0.05, Math.sin(a) * r);
      this.dv.push(new THREE.Vector3(Math.cos(a) * (0.6 + Math.random() * 1.6), up, Math.sin(a) * (0.6 + Math.random() * 1.6)));
    }
    pos.needsUpdate = true; this.splashT = 0;
  }
  update(t, dt) {
    if (!this.root.visible) return;
    for (const [i, sp] of this.torches.entries()) sp.scale.setScalar(1.5 + Math.sin(t * 9 + i * 1.7) * 0.08 + Math.sin(t * 23 + i) * 0.04);
    if (this.splashT < 2) {
      this.splashT += dt;
      const pos = this.drops.geometry.attributes.position;
      for (let i = 0; i < this.N; i++) { const v = this.dv[i]; v.y -= 9.8 * dt; pos.setXYZ(i, pos.getX(i) + v.x * dt, Math.max(0.02, pos.getY(i) + v.y * dt), pos.getZ(i) + v.z * dt); }
      pos.needsUpdate = true;
      this.dropMat.opacity = clamp(1 - this.splashT / 1.4, 0, 1) * 0.9;
    }
  }
  reset() { this.setOpen(0); this.setRope(14); this.root.visible = false; this.dropMat.opacity = 0; this.splashT = 99; }
  dispose() { this.root.traverse((o) => { if (o.geometry && !o.isSprite) o.geometry.dispose(); }); this.owned.forEach((m) => m.dispose()); this.root.removeFromParent(); }
}

