// =====================================================================
// BOOMERANG - carved wooden boomerang geometry/material and its flight: outward to a target-local
// contact point (re-evaluated every frame so moving glass is hit where it was touched), one impact
// on the outward trip only, an off-centre return to the hand, a catch. Short tapered trail.
// =====================================================================
import * as THREE from '../vendor/three/three.module.min.js';
import { clamp, lerp, easeInOut, TAU, rng } from '../core/util.js';

let GEO = null, MAT = null;

/** chevron boomerang: offset bezier centreline with rounded tips, bevelled extrusion */
export function boomerangGeo() {
  if (GEO) return GEO;
  const P0 = new THREE.Vector2(-0.235, -0.15), P1 = new THREE.Vector2(0, 0.13), P2 = new THREE.Vector2(0.235, -0.15);
  const N = 18, L = [], R = [];
  const pt = (t) => new THREE.Vector2().addScaledVector(P0, (1 - t) * (1 - t)).addScaledVector(P1, 2 * (1 - t) * t).addScaledVector(P2, t * t);
  for (let i = 0; i <= N; i++) {
    const t = i / N, p = pt(t), d = pt(Math.min(1, t + 0.01)).sub(pt(Math.max(0, t - 0.01))).normalize(), n = new THREE.Vector2(-d.y, d.x);
    const w = 0.026 * (0.78 + 0.32 * Math.sin(Math.PI * t));
    L.push(p.clone().addScaledVector(n, w)); R.push(p.clone().addScaledVector(n, -w));
  }
  const sh = new THREE.Shape();
  sh.moveTo(L[0].x, L[0].y);
  for (let i = 1; i <= N; i++) sh.lineTo(L[i].x, L[i].y);
  sh.quadraticCurveTo(P2.x + 0.03, P2.y - 0.035, R[N].x, R[N].y);
  for (let i = N - 1; i >= 0; i--) sh.lineTo(R[i].x, R[i].y);
  sh.quadraticCurveTo(P0.x - 0.03, P0.y - 0.035, L[0].x, L[0].y);
  const g = new THREE.ExtrudeGeometry(sh, { depth: 0.008, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.006, bevelSegments: 2, curveSegments: 6 });
  g.translate(0, -0.02, -0.004);
  g.computeVertexNormals();
  GEO = g;
  return g;
}

/** wood with carved chevron bands and dotted inlay (generated) */
export function boomerangMaterial() {
  if (MAT) return MAT;
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, S, S); gr.addColorStop(0, '#9a6236'); gr.addColorStop(0.5, '#b57a46'); gr.addColorStop(1, '#8a5530');
  g.fillStyle = gr; g.fillRect(0, 0, S, S);
  const r = rng(5);
  for (let i = 0; i < 70; i++) { g.strokeStyle = `rgba(60,30,12,${r.range(0.05, 0.16)})`; g.lineWidth = r.range(0.6, 2); g.beginPath(); const y = r.range(0, S); g.moveTo(0, y); g.bezierCurveTo(S * 0.3, y + r.range(-8, 8), S * 0.7, y + r.range(-8, 8), S, y + r.range(-6, 6)); g.stroke(); }
  // carved bands: chevrons and dots, darkened grooves with a light lip
  for (let band = 0; band < 4; band++) {
    const y0 = 20 + band * 62;
    for (let x = -20; x < S + 20; x += 18) {
      g.strokeStyle = 'rgba(40,18,6,.75)'; g.lineWidth = 3; g.beginPath(); g.moveTo(x, y0); g.lineTo(x + 9, y0 + 12); g.lineTo(x + 18, y0); g.stroke();
      g.strokeStyle = 'rgba(255,220,170,.35)'; g.lineWidth = 1; g.beginPath(); g.moveTo(x, y0 + 2); g.lineTo(x + 9, y0 + 14); g.lineTo(x + 18, y0 + 2); g.stroke();
      g.fillStyle = 'rgba(236,190,110,.85)'; g.beginPath(); g.arc(x + 9, y0 + 24, 2.2, 0, TAU); g.fill();
    }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3.2, 3.2);
  MAT = new THREE.MeshStandardMaterial({ map: t, roughness: 0.55, metalness: 0 });
  return MAT;
}

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();

export class BoomerangFlight {
  constructor(scene) {
    this.scene = scene;
    this.mesh = new THREE.Mesh(boomerangGeo(), boomerangMaterial());
    this.mesh.visible = false; this.mesh.castShadow = true;
    scene.add(this.mesh);
    // trail ribbon
    this.T = 14;
    this.hist = Array.from({ length: this.T }, () => new THREE.Vector3());
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.T * 2 * 3), 3).setUsage(THREE.DynamicDrawUsage));
    const a = new Float32Array(this.T * 2); for (let i = 0; i < this.T; i++) { a[i * 2] = a[i * 2 + 1] = 1 - i / (this.T - 1); }
    g.setAttribute('aA', new THREE.BufferAttribute(a, 1));
    const idx = []; for (let i = 0; i < this.T - 1; i++) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); } g.setIndex(idx);
    this.trailMat = new THREE.ShaderMaterial({
      uniforms: { uO: { value: 0 } },
      vertexShader: 'attribute float aA; varying float vA; void main(){ vA = aA; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform float uO; varying float vA; void main(){ gl_FragColor = vec4(1.0, 0.95, 0.82, vA * vA * 0.42 * uO); }',
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    this.trail = new THREE.Mesh(g, this.trailMat); this.trail.frustumCulled = false; this.trail.visible = false;
    scene.add(this.trail);
    this.busy = false; this.phase = 'idle';
  }

  /**
   * target: { obj, local } (homing to obj-local point) or { point } (world point)
   * cb: { impact(worldPoint), caught() } ; side: +1 throws curve right
   */
  start(hand, target, cb, camRight, side = 1) {
    this.busy = true; this.phase = 'out'; this.t = 0; this.cb = cb; this.target = target; this.side = side;
    this.start0 = hand.clone(); this.right = camRight.clone();
    const tp = this.targetWorld(_a);
    const d = this.start0.distanceTo(tp);
    this.dist = d;
    this.Tout = clamp(0.25 + d * 0.004, 0.27, 0.33);
    this.Tret = clamp(0.32 + d * 0.007, 0.34, 0.46);
    this.mesh.visible = true; this.trail.visible = true;
    this.hist.forEach((h) => h.copy(hand));
    this.spin = 0; this.impacted = false;
    this.mesh.position.copy(hand);
  }

  targetWorld(out) {
    const t = this.target;
    if (t.obj && t.obj.parent && !t.dead) { t.obj.updateMatrixWorld(); out.copy(t.local).applyMatrix4(t.obj.matrixWorld); t.last = (t.last || new THREE.Vector3()).copy(out); return out; }
    return out.copy(t.last || t.point);
  }

  update(dt, hand) {
    if (!this.busy) return;
    this.t += dt;
    const P = this.mesh.position;
    if (this.phase === 'out') {
      const u = clamp(this.t / this.Tout, 0, 1), e = 1 - Math.pow(1 - u, 1.35);
      const tgt = this.targetWorld(_a);
      P.lerpVectors(this.start0, tgt, e);
      const arc = Math.sin(Math.PI * u) * Math.min(0.55, this.dist * 0.06);
      P.addScaledVector(this.right, arc * this.side); P.y += Math.sin(Math.PI * u) * Math.min(0.35, this.dist * 0.03);
      if (u >= 1) {
        this.phase = 'back'; this.t = 0; this.hit = tgt.clone();
        if (!this.impacted) { this.impacted = true; this.cb && this.cb.impact && this.cb.impact(this.hit); }
      }
    } else if (this.phase === 'back') {
      const v = clamp(this.t / this.Tret, 0, 1), e = easeInOut(v);
      P.lerpVectors(this.hit, hand, e);
      P.addScaledVector(this.right, -this.side * Math.sin(Math.PI * v) * Math.min(0.9, this.dist * 0.09));
      P.y += Math.sin(Math.PI * v) * Math.min(0.5, this.dist * 0.04) - Math.sin(Math.PI * v * 0.5) * 0.05;
      if (v >= 1) { this.end(); this.cb && this.cb.caught && this.cb.caught(); return; }
    }
    this.spin += dt * (this.phase === 'out' ? 26 : 21) * TAU;
    this.mesh.rotation.set(-1.25, 0.25 * this.side, this.spin);
    // trail history (newest first)
    for (let i = this.T - 1; i > 0; i--) this.hist[i].lerp(this.hist[i - 1], 0.85);
    this.hist[0].copy(P);
    this.updateTrail();
  }

  updateTrail() {
    const pos = this.trail.geometry.attributes.position, cam = this.scene.userData.camera;
    const view = _b;
    for (let i = 0; i < this.T; i++) {
      const p = this.hist[i], q = this.hist[Math.min(this.T - 1, i + 1)];
      const dir = _c.subVectors(p, q); if (dir.lengthSq() < 1e-8) dir.set(1, 0, 0);
      view.subVectors(cam ? cam.position : p, p).normalize();
      const side = _d.crossVectors(dir, view).normalize().multiplyScalar(0.07 * (1 - i / this.T));
      pos.setXYZ(i * 2, p.x + side.x, p.y + side.y, p.z + side.z); pos.setXYZ(i * 2 + 1, p.x - side.x, p.y - side.y, p.z - side.z);
    }
    pos.needsUpdate = true;
    this.trailMat.uniforms.uO.value = 1;
  }

  /** abort (e.g. restart): hide immediately */
  end() { this.busy = false; this.phase = 'idle'; this.mesh.visible = false; this.trail.visible = false; }
}
void lerp;
