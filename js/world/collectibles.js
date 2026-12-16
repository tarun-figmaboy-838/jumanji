// =====================================================================
// COLLECTIBLES - trails of small purple gems hovering over the path on every run. The player rides
// through them: a gem is collected when the camera passes it (no aiming needed), pops up toward the
// view and vanishes. One instanced mesh + one point cloud per area: two draw calls, no allocation
// while playing. Laid out at run start, in the gaps between that run's obstacles.
// =====================================================================
import * as THREE from '../vendor/three/three.module.min.js';
import * as TX from './textures.js';

const MAX = 40, SPACING = 1.5, GROUP = 5, UP = 1.25;
let GEO = null, MAT = null;
/** set by the world: the Figma gem texture, and pixels per metre at 1 m (drawing-buffer height / (2 tan(fov/2))) */
function shared() {
  if (!GEO) {
    GEO = new THREE.OctahedronGeometry(0.17, 0); GEO.scale(1, 1.45, 1);
    MAT = new THREE.MeshStandardMaterial({ color: 0xc27bff, emissive: 0x8a3dff, emissiveIntensity: 0.85, roughness: 0.18, metalness: 0.15, flatShading: true });
  }
  return { GEO, MAT };
}

/** the Figma gem drawn as a camera-facing point sprite with its own size (pop) - one draw call */
function gemSpriteMaterial(map) {
  return new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { map: { value: map }, uScale: { value: 600 } }]),
    vertexShader: `attribute float aSize; uniform float uScale;
      #include <fog_pars_vertex>
      void main(){ vec4 mvPosition = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mvPosition;
        gl_PointSize = aSize * uScale / max(0.1, -mvPosition.z);
        #include <fog_vertex>
      }`,
    fragmentShader: `uniform sampler2D map;
      #include <fog_pars_fragment>
      void main(){ vec4 c = texture2D(map, vec2(gl_PointCoord.x, 1.0 - gl_PointCoord.y)); if (c.a < 0.03) discard; gl_FragColor = c;
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
    transparent: true, depthWrite: false, fog: true,
  });
}

export class GemTrail {
  constructor(route) {
    this.route = route;
    const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX * 3), 3));
    if (GemTrail.art) {
      // Figma AI gem sprites (the pop scales each sprite)
      pg.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(MAX), 1));
      this.glowMat = gemSpriteMaterial(GemTrail.art); this.sprite = true;
    } else {
      const { GEO: g, MAT: m } = shared();
      this.mesh = new THREE.InstancedMesh(g, m, MAX); this.mesh.count = 0; this.mesh.frustumCulled = false;
      this.glowMat = new THREE.PointsMaterial({ color: 0xc58bff, size: 0.75, map: TX.blob(), transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, fog: true });
    }
    this.glow = new THREE.Points(pg, this.glowMat); this.glow.frustumCulled = false; this.glow.renderOrder = 3;
    this.object = new THREE.Group(); if (this.mesh) this.object.add(this.mesh); this.object.add(this.glow);
    this.items = []; this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._s = new THREE.Vector3(); this._p = new THREE.Vector3();
    this._y = new THREE.Vector3(0, 1, 0);
  }

  /** lay out groups of gems between s0 and s1, keeping clear of the obstacle positions `avoid` */
  layout(s0, s1, avoid = []) {
    const free = (s) => avoid.every((a) => Math.abs(s - a) > 4.2);
    const out = [];
    let s = s0;
    while (s < s1 && out.length < MAX) {
      if (free(s)) {
        let k = 0; const start = s;
        while (k < GROUP && s < s1 && free(s) && out.length < MAX) { out.push({ s, wave: (s - start) / SPACING }); s += SPACING; k++; }
        s += SPACING * 2.5; // breathing room between groups
      } else s += 0.5;
    }
    this.items = out.map((o) => ({ s: o.s, y: UP + Math.sin(o.wave * 0.9) * 0.18, got: false, pop: -1, base: new THREE.Vector3() }));
    this.items.forEach((it) => this.route.at(it.s, 0, it.y, it.base));
    if (this.mesh) this.mesh.count = this.items.length;
    this.update(0, 0);
  }

  /** collect gems the eye has passed (s along the route); returns how many were taken this frame */
  collect(eyeS) {
    let n = 0;
    for (const it of this.items) if (!it.got && eyeS >= it.s - 0.35) { it.got = true; it.pop = 0; n++; }
    return n;
  }

  update(t, dt) {
    const pos = this.glow.geometry.attributes.position, size = this.glow.geometry.attributes.aSize;
    if (this.sprite) this.glowMat.uniforms.uScale.value = GemTrail.pixelScale || 600;
    this.items.forEach((it, i) => {
      let sc = 1, lift = 0;
      if (it.got) { if (it.pop >= 0) it.pop += dt; const u = Math.min(1, Math.max(0, it.pop) / 0.35); sc = u >= 1 ? 0 : 1 + u * 0.8; lift = u * 0.7; if (u >= 1) it.pop = 9; }
      this._p.copy(it.base); this._p.y += Math.sin(t * 2.2 + it.s) * 0.06 + lift;
      if (this.mesh) { this._q.setFromAxisAngle(this._y, t * 2.4 + it.s * 0.7); this.mesh.setMatrixAt(i, this._m.compose(this._p, this._q, this._s.setScalar(sc))); }
      if (size) size.setX(i, sc * (0.62 + Math.sin(t * 3.1 + it.s) * 0.04)); // gentle breathing
      if (sc > 0) pos.setXYZ(i, this._p.x, this._p.y, this._p.z); else pos.setXYZ(i, 0, -999, 0);
    });
    for (let i = this.items.length; i < MAX; i++) pos.setXYZ(i, 0, -999, 0);
    if (this.mesh) this.mesh.instanceMatrix.needsUpdate = true;
    pos.needsUpdate = true; if (size) size.needsUpdate = true;
  }

  dispose() { this.glow.geometry.dispose(); this.glowMat.dispose(); if (this.mesh) this.mesh.dispose(); }
}
