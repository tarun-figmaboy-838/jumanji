// =====================================================================
// FX - ambient life for the chambers: soaring birds, fluttering banners, rising lanterns,
// light shafts, drifting motes and cloud banks. Each returns { object, update(t, dt), dispose() }.
// =====================================================================
import * as THREE from '../vendor/three/three.module.min.js';
import * as TX from './textures.js';
import { uniforms } from './materials.js';
import { rng, TAU } from '../core/util.js';

/** a flock circling a centre; wings flap in the vertex shader */
export function birds({ center, radius = 30, height = 0, count = 9, seed = 3, color = 0x2b2a24 }) {
  const r = rng(seed);
  const wing = new THREE.BufferGeometry();
  // body, tail fan, and two jointed wings (inner + swept outer); aTip: 0 at the root, 0.45 at the wrist, 1 at the tip
  const W = (sx) => { const rf = [sx * 0.06, 0, -0.14], rb = [sx * 0.06, 0, 0.12], mf = [sx * 0.55, 0, -0.08], mb = [sx * 0.55, 0, 0.15], tp = [sx * 1.08, 0, 0.26];
    return { p: [...rf, ...mf, ...rb, ...rb, ...mf, ...mb, ...mf, ...tp, ...mb], t: [0, 0.45, 0, 0, 0.45, 0.45, 0.45, 1, 0.45] }; };
  const L = W(-1), Rw = W(1);
  const pos = [0, 0.02, -0.46, 0.08, 0, 0.06, -0.08, 0, 0.06, /* tail */ 0, 0, 0.04, 0.14, 0, 0.44, -0.14, 0, 0.44, ...L.p, ...Rw.p];
  const tip = [0, 0, 0, 0, 0, 0, ...L.t, ...Rw.t];
  wing.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  wing.setAttribute('aTip', new THREE.Float32BufferAttribute(tip, 1));
  wing.computeVertexNormals();
  const u = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uC: { value: new THREE.Color(color) } }]); u.uTime = uniforms.uTime;   // the shared clock (merge would freeze it)
  const mat = new THREE.ShaderMaterial({
    uniforms: u,
    vertexShader: `attribute float aTip; uniform float uTime;\n#include <fog_pars_vertex>\n
      void main(){ vec3 p = position; float ph = float(gl_InstanceID) * 1.7;
        // bursts of flapping, then long glides on slightly raised wings; the outer wing bends more than the inner
        float g = smoothstep(-0.1, 0.5, sin(uTime * 0.42 + ph * 2.3));
        float flap = sin(uTime * (7.5 + mod(ph, 2.5)) + ph) * 0.62 * g + (1.0 - g) * 0.1;
        p.y += (aTip * 0.45 + aTip * aTip * 0.55) * flap * 1.1;
        p.x *= 1.0 - aTip * abs(flap) * 0.12;
        vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mvPosition;\n#include <fog_vertex>\n}`,
    fragmentShader: `uniform vec3 uC;\n#include <fog_pars_fragment>\nvoid main(){ gl_FragColor = vec4(uC, 1.0);\n#include <colorspace_fragment>\n\n#include <fog_fragment>\n}`,
    side: THREE.DoubleSide, fog: true,
  });
  const im = new THREE.InstancedMesh(wing, mat, count);
  im.frustumCulled = false;
  const B = Array.from({ length: count }, () => ({ a: r.range(0, TAU), rr: radius * r.range(0.6, 1.1), h: height + r.range(-3, 3), sp: r.range(0.12, 0.2) * r.sign(), s: r.range(0.8, 1.3) }));
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), sc = new THREE.Vector3();
  return {
    object: im,
    update(t) {
      B.forEach((b, i) => {
        const a = b.a + t * b.sp;
        p.set(center.x + Math.cos(a) * b.rr, center.y + b.h + Math.sin(t * 0.7 + i) * 1.2, center.z + Math.sin(a) * b.rr);
        e.set(0.1, -a + (b.sp > 0 ? Math.PI : 0), Math.sign(b.sp) * 0.35); q.setFromEuler(e);
        m.compose(p, q, sc.setScalar(b.s * 1.4)); im.setMatrixAt(i, m);
      });
      im.instanceMatrix.needsUpdate = true;
    },
    dispose() { wing.dispose(); mat.dispose(); },
  };
}

/** a long banner on a pole: cloth waves along its length */
export function bannerMaterial(color) {
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.8, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uniforms.uTime;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float k = uv.y; float ph = (modelMatrix[3][0] + modelMatrix[3][2]) * 0.3;
        transformed.z += sin(uTime * 3.2 - k * 7.0 + ph) * 0.22 * k + sin(uTime * 5.1 - k * 13.0 + ph) * 0.06 * k;
        transformed.x += sin(uTime * 2.1 - k * 4.0 + ph) * 0.08 * k;`);
  };
  m.customProgramCacheKey = () => 'banner';
  m.userData.owned = true;
  return m;
}
export function banner({ height = 7, length = 4.5, width = 0.55, color = 0xd98d2a, trim = 0xf3ead2 }) {
  const g = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, height, 8).translate(0, height / 2, 0), new THREE.MeshStandardMaterial({ color: 0xc9b46a, roughness: 0.5 }));
  pole.material.userData.owned = true; pole.castShadow = true; g.add(pole);
  // the cloth hangs from the top, its free end flowing downwind (uv.y = 1 at the free end)
  const cloth = new THREE.PlaneGeometry(width, length, 1, 18);
  const uv = cloth.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
  cloth.translate(width / 2 + 0.05, height - length / 2 - 0.25, 0);
  const cm = new THREE.Mesh(cloth, bannerMaterial(color)); cm.castShadow = true; g.add(cm);
  const stripe = new THREE.PlaneGeometry(0.08, length, 1, 18); const uv2 = stripe.attributes.uv; for (let i = 0; i < uv2.count; i++) uv2.setY(i, 1 - uv2.getY(i));
  stripe.translate(width + 0.06, height - length / 2 - 0.25, 0.005);
  g.add(new THREE.Mesh(stripe, bannerMaterial(trim)));
  return { object: g, update() {}, dispose() { g.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); } };
}

/** warm floating lanterns rising slowly and looping */
export function lanterns({ center, area = [30, 20], count = 18, seed = 9 }) {
  const r = rng(seed), g = new THREE.Group();
  const body = new THREE.CylinderGeometry(0.16, 0.12, 0.34, 10);
  const mat = new THREE.MeshStandardMaterial({ color: 0xffd9a0, emissive: 0xffa040, emissiveIntensity: 1.4, roughness: 0.9 }); mat.userData.owned = true;
  const glowMat = new THREE.SpriteMaterial({ map: TX.blob(), color: 0xffc070, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }); glowMat.userData.owned = true;
  const L = [];
  for (let i = 0; i < count; i++) {
    const m = new THREE.Mesh(body, mat); const s = new THREE.Sprite(glowMat); s.scale.setScalar(1.2); m.add(s);
    const d = { m, x: center.x + r.range(-area[0] / 2, area[0] / 2), z: center.z + r.range(-area[1] / 2, area[1] / 2), y0: center.y + r.range(0, 14), sp: r.range(0.35, 0.6), ph: r.range(0, TAU) };
    g.add(m); L.push(d);
  }
  return {
    object: g,
    update(t) { L.forEach((d) => { const y = (d.y0 + t * d.sp) % 22; d.m.position.set(d.x + Math.sin(t * 0.3 + d.ph) * 0.8, center.y + y, d.z + Math.cos(t * 0.25 + d.ph) * 0.6); d.m.rotation.y = t * 0.2 + d.ph; }); },
    dispose() { body.dispose(); mat.dispose(); glowMat.dispose(); },
  };
}

/** angled god-ray planes (additive, soft) */
export function shafts(list, mats) {
  const g = new THREE.Group();
  const geo = new THREE.PlaneGeometry(1, 1).translate(0, -0.5, 0);
  list.forEach(({ p, w = 3, h = 16, rx = 0.35, ry = 0, op = 0.14 }) => {
    const m = new THREE.Mesh(geo, op === 0.14 ? mats.shaft : (() => { const mm = mats.shaft.clone(); mm.opacity = op; mm.userData.owned = true; return mm; })());
    m.position.copy(p); m.scale.set(w, h, 1); m.rotation.set(rx, ry, 0); m.renderOrder = 3; g.add(m);
  });
  return { object: g, update(t) { g.children.forEach((m, i) => { m.material.opacity = (m.material.userData.base || (m.material.userData.base = m.material.opacity)) * (0.8 + Math.sin(t * 0.4 + i) * 0.2); }); }, dispose() { geo.dispose(); g.children.forEach((m) => m.material.userData.owned && m.material.dispose()); } };
}

/** drifting motes in the light */
export function motes({ center, area = [16, 6, 30], count = 120, color = 0xfff1c8, size = 0.09 }) {
  const g = new THREE.BufferGeometry(), base = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) { base[i * 3] = (Math.random() - 0.5) * area[0]; base[i * 3 + 1] = Math.random() * area[1]; base[i * 3 + 2] = (Math.random() - 0.5) * area[2]; }
  g.setAttribute('position', new THREE.BufferAttribute(base.slice(), 3));
  const mat = new THREE.PointsMaterial({ color, size, map: TX.blob(), transparent: true, opacity: 0.75, depthWrite: false, blending: THREE.AdditiveBlending });
  const pts = new THREE.Points(g, mat); pts.position.copy(center); pts.frustumCulled = false;
  return {
    object: pts,
    update(t) { const p = g.attributes.position; for (let i = 0; i < count; i++) p.setXYZ(i, base[i * 3] + Math.sin(t * 0.3 + i) * 0.6, base[i * 3 + 1] + Math.sin(t * 0.2 + i * 1.3) * 0.4, base[i * 3 + 2] + Math.cos(t * 0.25 + i) * 0.6); p.needsUpdate = true; },
    dispose() { g.dispose(); mat.dispose(); },
  };
}

/** soft cloud puffs (camera-facing sprites) */
export function clouds({ center, area = [200, 20, 200], count = 24, seed = 4, scale = [18, 34], opacity = 0.55 }) {
  const r = rng(seed), g = new THREE.Group();
  const mat = new THREE.SpriteMaterial({ map: TX.blob(), color: 0xffffff, transparent: true, opacity, depthWrite: false, fog: true }); mat.userData.owned = true;
  const C = [];
  for (let i = 0; i < count; i++) {
    const s = new THREE.Sprite(mat), k = r.range(scale[0], scale[1]);
    s.scale.set(k * 1.8, k * 0.7, 1);
    const d = { s, x: r.range(-area[0] / 2, area[0] / 2), y: r.range(-area[1] / 2, area[1] / 2), z: r.range(-area[2] / 2, area[2] / 2), sp: r.range(0.3, 0.8) };
    g.add(s); C.push(d);
  }
  g.position.copy(center);
  return { object: g, update(t) { C.forEach((d) => { d.s.position.set(((d.x + t * d.sp + area[0] / 2) % area[0]) - area[0] / 2, d.y, d.z); }); }, dispose() { mat.dispose(); } };
}

// ------------------------------------------------------------------ living world (restrained)
/** leaves drifting down through the light: instanced, recycled, one draw call */
export function leaves({ center, area = [18, 10, 30], count = 36, yaw = 0, seed = 2 }) {
  const mat = new THREE.MeshStandardMaterial({ map: TX.leafAtlas(), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.8 }); mat.userData.owned = true;
  const geo = new THREE.PlaneGeometry(0.2, 0.14);
  const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.75 + uv.getX(i) * 0.25, 0.5 + uv.getY(i) * 0.5); // broad-leaf cell of the atlas
  const mesh = new THREE.InstancedMesh(geo, mat, count); mesh.frustumCulled = false;
  const r = rng(seed), C = new THREE.Color(), tones = [0x9bb84a, 0xc8b04a, 0xb07a3a, 0x7fa040, 0xd2a24c];
  for (let i = 0; i < count; i++) mesh.setColorAt(i, C.set(tones[Math.floor(r() * tones.length)]));
  const g = new THREE.Group(); g.add(mesh); g.position.copy(center); g.rotation.y = yaw;
  const P = [], M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), S = new THREE.Vector3(1, 1, 1), V = new THREE.Vector3();
  for (let i = 0; i < count; i++) P.push({ x: (Math.random() - 0.5) * area[0], y: Math.random() * area[1], z: (Math.random() - 0.5) * area[2], ph: Math.random() * 6.3, sp: 0.35 + Math.random() * 0.35, s: 0.7 + Math.random() * 0.8 });
  return {
    object: g,
    update(t, dt = 0.016) {
      for (let i = 0; i < count; i++) {
        const p = P[i]; p.y -= p.sp * dt; if (p.y < 0.05) { p.y = area[1]; p.x = (Math.random() - 0.5) * area[0]; p.z = (Math.random() - 0.5) * area[2]; }
        V.set(p.x + Math.sin(t * 0.9 + p.ph) * 0.6, p.y, p.z + Math.cos(t * 0.7 + p.ph) * 0.4);
        E.set(Math.sin(t * 1.7 + p.ph) * 1.2, t * 0.8 + p.ph, Math.cos(t * 1.3 + p.ph) * 0.9); Q.setFromEuler(E); S.setScalar(p.s);
        mesh.setMatrixAt(i, M.compose(V, Q, S));
      }
      mesh.instanceMatrix.needsUpdate = true;
    },
    dispose() { geo.dispose(); mat.dispose(); },
  };
}

/** low banks of mist that drift slowly (soft sprites, fogged) */
export function mist({ center, area = [24, 30], count = 9, color = 0xf4e6d6, opacity = 0.2, yaw = 0, seed = 3 }) {
  const r = rng(seed), g = new THREE.Group();
  const mat = new THREE.SpriteMaterial({ map: TX.blob(), color, transparent: true, opacity, depthWrite: false, fog: true }); mat.userData.owned = true;
  const C = [];
  for (let i = 0; i < count; i++) {
    const s = new THREE.Sprite(mat), k = r.range(7, 13); s.scale.set(k, k * 0.28, 1);
    const d = { s, x: r.sign() * r.range(4, area[0] / 2), z: r.range(-area[1] / 2, area[1] / 2), y: r.range(0.3, 1.1), sp: r.range(0.08, 0.2), ph: r.range(0, 6) };
    g.add(s); C.push(d);
  }
  g.position.copy(center); g.rotation.y = yaw;
  return { object: g, update(t) { C.forEach((d) => { d.s.position.set(d.x + Math.sin(t * d.sp + d.ph) * 2.5, d.y + Math.sin(t * 0.3 + d.ph) * 0.1, d.z); }); }, dispose() { mat.dispose(); } };
}

/** small insects dancing in clusters over the plants */
export function gnats({ center, area = [16, 2, 26], swarms = 5, per = 14, yaw = 0, seed = 8 }) {
  const r = rng(seed), n = swarms * per, base = [];
  for (let k = 0; k < swarms; k++) { const cx = r.range(-area[0] / 2, area[0] / 2), cy = r.range(0.6, 1.6), cz = r.range(-area[2] / 2, area[2] / 2); for (let i = 0; i < per; i++) base.push([cx, cy, cz, r.range(0, 6.3), r.range(0.15, 0.45)]); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  const mat = new THREE.PointsMaterial({ color: 0x1d1a12, size: 0.022, transparent: true, opacity: 0.8, depthWrite: false });
  const pts = new THREE.Points(g, mat); pts.position.copy(center); pts.rotation.y = yaw; pts.frustumCulled = false;
  return {
    object: pts,
    update(t) { const p = g.attributes.position; base.forEach((b, i) => { const ph = b[3], rr = b[4]; p.setXYZ(i, b[0] + Math.sin(t * 3.1 + ph) * rr, b[1] + Math.sin(t * 4.3 + ph * 2) * rr * 0.6, b[2] + Math.cos(t * 2.7 + ph) * rr); }); p.needsUpdate = true; },
    dispose() { g.dispose(); mat.dispose(); },
  };
}

/** dust and falling debris when a heavy stone door moves (pooled, one burst at a time) */
export class DebrisBurst {
  constructor(scene, stoneMat) {
    this.N = 70; this.C = 26; this.t = 99;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.N * 3), 3));
    this.dustMat = new THREE.PointsMaterial({ color: 0xcdbfa6, size: 0.9, map: TX.blob(), transparent: true, opacity: 0, depthWrite: false, fog: true });
    this.dust = new THREE.Points(g, this.dustMat); this.dust.frustumCulled = false; scene.add(this.dust);
    const cg = new THREE.DodecahedronGeometry(0.07, 0);
    // the stone materials read baked vertex colour (AO); without it every chunk renders black
    { const n = cg.attributes.position.count, c = new Float32Array(n * 3); for (let i = 0; i < n; i++) { const k = 0.78 + ((i * 37) % 11) / 50; c[i * 3] = c[i * 3 + 1] = c[i * 3 + 2] = k; } cg.setAttribute('color', new THREE.BufferAttribute(c, 3)); }
    this.chunks = new THREE.InstancedMesh(cg, stoneMat, this.C); this.chunks.frustumCulled = false; this.chunks.castShadow = true; scene.add(this.chunks);
    this.dp = []; this.cp = []; this.M = new THREE.Matrix4(); this.Q = new THREE.Quaternion(); this.V = new THREE.Vector3(); this.S = new THREE.Vector3();
    this.chunks.count = 0; this.dust.visible = this.chunks.visible = false;
  }
  /** m: gate world matrix; width of the doorway; top: lintel height */
  burst(m, { width = 6.6, top = 7.4, power = 1 } = {}) {
    const V = new THREE.Vector3();
    this.dp = Array.from({ length: this.N }, (_, i) => {
      const x = (Math.random() - 0.5) * width * 1.15, low = i < this.N * 0.7;
      const p = V.set(x, low ? 0.15 : top - Math.random() * 0.6, 0.2 + Math.random() * 0.8).clone().applyMatrix4(m);
      const v = new THREE.Vector3((Math.random() - 0.5) * 1.2, low ? 0.3 + Math.random() * 0.8 : -0.4, 0.6 + Math.random() * 1.4).transformDirection(m).multiplyScalar((low ? 1.4 : 0.9) * power);
      return { p, v };
    });
    this.cp = Array.from({ length: this.C }, () => {
      const p = V.set((Math.random() - 0.5) * width * 1.1, top + Math.random() * 0.4, 0.3 + Math.random() * 0.5).clone().applyMatrix4(m);
      const v = new THREE.Vector3((Math.random() - 0.5) * 0.8, Math.random() * 0.6, 0.4 + Math.random() * 1.0).transformDirection(m).multiplyScalar(power);
      return { p, v, gy: new THREE.Vector3(0, 0, 0).applyMatrix4(m).y + 0.06, s: 0.5 + Math.random() * 1.2, rot: Math.random() * 6, spin: (Math.random() - 0.5) * 12, bounced: false };
    });
    this.chunks.count = this.C; this.t = 0; this.dust.visible = this.chunks.visible = true;
  }
  /** an engraved block bursting toward the player: chunks fill the block's face, dust billows out.
   *  m: the block's world matrix (face at +z), w x h its size */
  block(m, w, h) {
    const V = new THREE.Vector3(), floorY = new THREE.Vector3(0, -h / 2, 0).applyMatrix4(m).y - 0.9;
    this.dp = Array.from({ length: this.N }, () => {
      const p = V.set((Math.random() - 0.5) * w, (Math.random() - 0.5) * h, 0.25).clone().applyMatrix4(m);
      const v = new THREE.Vector3((Math.random() - 0.5) * 1.6, (Math.random() - 0.3) * 1.0, 0.8 + Math.random() * 1.6).transformDirection(m);
      return { p, v };
    });
    this.cp = Array.from({ length: this.C }, () => {
      const p = V.set((Math.random() - 0.5) * w * 0.9, (Math.random() - 0.5) * h * 0.9, 0.15).clone().applyMatrix4(m);
      const v = new THREE.Vector3((Math.random() - 0.5) * 2.4, 0.6 + Math.random() * 1.8, 1.6 + Math.random() * 2.2).transformDirection(m);
      return { p, v, gy: floorY, s: 1.6 + Math.random() * 2.4, rot: Math.random() * 6, spin: (Math.random() - 0.5) * 14, bounced: false };
    });
    this.chunks.count = this.C; this.t = 0; this.dust.visible = this.chunks.visible = true;
  }
  /** a wrong hit: a little dust shaken off the block, no chunks */
  puff(m, w, h) {
    const V = new THREE.Vector3();
    this.dp = Array.from({ length: this.N }, (_, i) => {
      const edge = i % 2 ? h / 2 : -h / 2;
      const p = V.set((Math.random() - 0.5) * w, edge * Math.random(), 0.25).clone().applyMatrix4(m);
      const v = new THREE.Vector3((Math.random() - 0.5) * 0.6, -0.1 - Math.random() * 0.3, 0.3 + Math.random() * 0.5).transformDirection(m);
      return { p, v };
    });
    this.cp = []; this.chunks.count = 0; this.t = 1.2; this.dust.visible = true; this.chunks.visible = true;
  }
  update(dt) {
    if (this.t > 4) { if (this.chunks.visible) { this.chunks.count = 0; this.dustMat.opacity = 0; this.dust.visible = this.chunks.visible = false; } return; }
    this.t += dt;
    const pos = this.dust.geometry.attributes.position;
    this.dp.forEach((d, i) => { d.v.multiplyScalar(1 - dt * 0.9); d.v.y += dt * 0.12; d.p.addScaledVector(d.v, dt); pos.setXYZ(i, d.p.x, d.p.y, d.p.z); });
    pos.needsUpdate = true;
    this.dustMat.opacity = Math.max(0, Math.min(0.45, this.t * 3) * (1 - this.t / 4));
    this.dustMat.size = 0.9 + this.t * 0.7;
    this.cp.forEach((c, i) => {
      c.v.y -= 9.8 * dt; c.p.addScaledVector(c.v, dt); c.rot += c.spin * dt;
      if (c.p.y < c.gy) { c.p.y = c.gy; if (!c.bounced) { c.v.y = -c.v.y * 0.3; c.v.x *= 0.5; c.v.z *= 0.5; c.bounced = true; } else { c.v.set(0, 0, 0); c.spin = 0; } }
      this.Q.setFromAxisAngle(this.V.set(0.3, 1, 0.2).normalize(), c.rot); this.S.setScalar(c.s);
      this.chunks.setMatrixAt(i, this.M.compose(c.p, this.Q, this.S));
    });
    this.chunks.instanceMatrix.needsUpdate = true;
  }
}

/** spray thrown up beside the explorer while sliding down the flume (pooled points; game time) */
export class SlideSpray {
  constructor(scene, n = 90) {
    this.n = n; this.P = Array.from({ length: n }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), life: 0 }));
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3).fill(-9999), 3));
    this.mat = new THREE.PointsMaterial({ color: 0xeaf6f2, size: 0.11, map: TX.blob(), transparent: true, opacity: 0.85, depthWrite: false, fog: true });
    this.pts = new THREE.Points(g, this.mat); this.pts.frustumCulled = false; scene.add(this.pts);
    this.acc = 0; this.next = 0;
  }
  /** origin: water point under the explorer; fwd/right: unit path vectors; amt 0..1 */
  update(dt, origin, fwd, right, amt, speed) {
    if (dt <= 0) return;
    this.acc += dt * amt * 110;
    while (this.acc >= 1) {
      this.acc -= 1;
      const d = this.P[this.next]; this.next = (this.next + 1) % this.n;
      const side = Math.random() < 0.5 ? -1 : 1;
      d.p.copy(origin).addScaledVector(fwd, 0.5 + Math.random() * 1.2).addScaledVector(right, side * (0.35 + Math.random() * 0.5));
      d.v.copy(right).multiplyScalar(side * (0.8 + Math.random() * 1.4)).addScaledVector(fwd, speed * (0.55 + Math.random() * 0.3));
      d.v.y = 1.0 + Math.random() * 1.4; d.life = 0.45 + Math.random() * 0.35;
    }
    const pos = this.pts.geometry.attributes.position;
    this.P.forEach((d, i) => {
      if (d.life > 0) { d.life -= dt; d.v.y -= 9.8 * dt; d.p.addScaledVector(d.v, dt); if (d.p.y < origin.y - 0.2) d.life = 0; }
      if (d.life > 0) pos.setXYZ(i, d.p.x, d.p.y, d.p.z); else pos.setXYZ(i, 0, -9999, 0);
    });
    pos.needsUpdate = true;
  }
}
