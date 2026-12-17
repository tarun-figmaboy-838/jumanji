// =====================================================================
// MECHANISMS - the eight unique gate openings. Each builds its static portal into the chamber
// Builder (gate-local coords via matrix m) and its moving door parts under `door` (gate-local).
// update(t) poses everything for t seconds since the opening began (t <= 0: closed). Deterministic.
// Gate-local frame: x right, y up, door front face at z = 0, the player approaches from +z.
// =====================================================================
import * as THREE from '../vendor/three/three.module.min.js';
import { rbox, xf, contactAO, lathe, tube, extrude, merge, paint } from './geo.js';
import { splitTower, pillar, tieredRoof, umbrella, finialGeo, wall, penjor, guardian } from './kit.js';
import { fallMaterial } from './water.js';
import * as TX from './textures.js';
import { clamp, easeInOut, easeOut, easeIn, smooth, backOut, rng, TAU, invLerp } from '../core/util.js';

export const OW = 6.6, OH = 6.2; // door opening
const put = (b, key, g, m, ao = true, gy = 0) => { if (ao) contactAO(g, gy); else if (!g.attributes.color) paint(g, 0xffffff); g.applyMatrix4(m); b.add(key, g); };
const mesh = (g, mat, shadow = true) => { if (!g.attributes.color) paint(g, 0xffffff); const o = new THREE.Mesh(g, mat); o.castShadow = shadow; o.receiveShadow = true; return o; };
const seg = (t, a, b) => clamp((t - a) / (b - a), 0, 1);

/** a naga (temple serpent guardian) in relief on a door leaf: a tapering body that climbs the outer edge in
 *  gentle S-curves and arches inward, the crowned head facing the door's centre. sx: +1 right leaf, -1 left.
 *  Materials are created here (owned) so the gate can dispose them. */
export function naga(sx, { x0 = 2.75, top = 5.45, headX = 1.55, headY = 5.1, path = null, R0: r0 = 0.17, z: z0 = 0.12 } = {}) {
  const own = (m) => { m.userData.owned = true; return m; };
  const body = own(new THREE.MeshStandardMaterial({ color: 0x2f7a63, metalness: 0.55, roughness: 0.42, emissive: 0x08201a, emissiveIntensity: 1 }));
  const gold = own(new THREE.MeshStandardMaterial({ color: 0xe0a24a, metalness: 0.6, roughness: 0.34, emissive: 0x3a2406, emissiveIntensity: 1 }));
  const eye = own(new THREE.MeshStandardMaterial({ color: 0xffc24a, emissive: 0xffa21a, emissiveIntensity: 1.2, roughness: 0.3 }));
  const g = new THREE.Group(), z = z0;
  const pts = path ? path.map(([x, y]) => new THREE.Vector3(sx * x, y, z)) : [[x0 - 0.1, 0.35], [x0 + 0.25, 1.2], [x0 - 0.2, 2.1], [x0 + 0.25, 3.0], [x0 - 0.2, 3.9], [x0 + 0.15, 4.7], [x0 - 0.25, top], [headX + 0.55, top + 0.05], [headX + 0.15, headY + 0.12]]
    .map(([x, y]) => new THREE.Vector3(sx * x, y, z));
  if (path) { headX = path[path.length - 1][0] - 0.15; headY = path[path.length - 1][1] - 0.12; }
  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
  const TS = 90, RS = 12, R0 = r0;
  const tubeG = new THREE.TubeGeometry(curve, TS, R0, RS, false);
  { // taper: thin tail at the bottom, full body, slight neck before the head
    const p = tubeG.attributes.position, c = new THREE.Vector3(), v = new THREE.Vector3();
    for (let i = 0; i <= TS; i++) {
      const u = i / TS, k = u < 0.75 ? 0.3 + 0.7 * smooth(u / 0.75) : 1 - 0.15 * smooth((u - 0.75) / 0.25);
      curve.getPointAt(u, c);
      for (let j = 0; j <= RS; j++) { const n = i * (RS + 1) + j; v.fromBufferAttribute(p, n).sub(c).multiplyScalar(k); p.setXYZ(n, c.x + v.x, c.y + v.y, c.z + v.z * 0.7); }
    }
    tubeG.computeVertexNormals();
  }
  g.add(mesh(tubeG, body));
  // gold belly scales: small studs along the body's front
  for (let i = 1; i < 16; i++) { const u = i / 17, c = curve.getPointAt(u); const k = u < 0.75 ? 0.3 + 0.7 * smooth(u / 0.75) : 0.9; g.add(mesh(new THREE.SphereGeometry(0.05 * k + 0.02, 8, 6).scale(1, 0.7, 0.5).translate(c.x, c.y, c.z + R0 * k * 0.62), gold, false)); }
  // the head: a rounded wedge facing the centre, amber eyes, a three-point gold crown
  const H = new THREE.Group(); H.position.set(sx * headX, headY, z + 0.04); g.add(H);
  H.add(mesh(new THREE.SphereGeometry(0.26, 18, 12).scale(1.35, 0.85, 0.75).translate(-sx * 0.06, 0, 0), body));
  H.add(mesh(new THREE.SphereGeometry(0.17, 14, 10).scale(1.2, 0.7, 0.7).translate(-sx * 0.34, -0.05, 0), body)); // snout
  for (const ez of [0.13]) H.add(mesh(new THREE.SphereGeometry(0.05, 10, 8).translate(-sx * 0.16, 0.08, ez + 0.06), eye, false));
  [-0.12, 0, 0.12].forEach((cx, k) => H.add(mesh(new THREE.ConeGeometry(0.06, k === 1 ? 0.32 : 0.22, 8).translate(sx * cx * 0.8 + sx * 0.02, 0.28 + (k === 1 ? 0.05 : 0), 0), gold, false)));
  H.add(mesh(new THREE.TorusGeometry(0.17, 0.035, 6, 20).rotateX(Math.PI / 2).translate(sx * 0.02, 0.2, 0), gold, false));
  return g;
}

/** a door leaf built as real ashlar masonry: staggered courses of separate stone blocks (each a slightly
 *  different tone and depth) over a recessed dark mortar bed. Local coords; spans back..front in z. */
function ashlar(mats, w, h, { cx = 0, cy = h / 2, back = -0.5, front = 0, seed = 1, key = 'stone' } = {}) {
  const R = rng(seed), g = new THREE.Group(), d = front - back, gap = 0.05;
  g.add(mesh(xf(rbox(w, h, d - 0.07, 0.02, 1), [cx, cy, back + (d - 0.07) / 2]), mats.dark, false)); // mortar bed
  const rows = Math.max(3, Math.round(h / 0.6)), ch = h / rows, list = [];
  for (let r = 0; r < rows; r++) {
    const y = cy - h / 2 + (r + 0.5) * ch;
    let x = -w / 2, k = 0;
    while (x < w / 2 - 0.02) {
      let bw = k === 0 && r % 2 ? 0.42 + R() * 0.4 : 0.9 + R() * 0.7; // half-bond stagger
      if (w / 2 - x - bw < 0.45) bw = w / 2 - x; // no slivers at the edge
      const jd = R() * 0.035, bd = d - 0.02 - jd;
      const blk = xf(rbox(bw - gap, ch - gap, bd, 0.04, 1), [cx + x + bw / 2, y, front - jd - bd / 2], [0, 0, (R() - 0.5) * 0.01]);
      const t = 0.78 + R() * 0.22; paint(blk, new THREE.Color(t, t * 0.97, t * 0.91));
      list.push(blk); x += bw; k++;
    }
  }
  const blocks = mesh(merge(list), mats[key]); g.add(blocks);
  return g;
}

/** common heavy frame: two jambs and a lintel with a carved band */
function frame(b, m, { jw = 1.3, depth = 2.2, top = OH + 1.3, key = 'stone' } = {}) {
  for (const sx of [-1, 1]) {
    put(b, key, xf(rbox(jw, top, depth, 0.06), [sx * (OW / 2 + jw / 2), top / 2, -0.45]), m);
    put(b, 'stoneDark', xf(rbox(jw + 0.4, 0.6, depth + 0.4, 0.05), [sx * (OW / 2 + jw / 2), 0.3, -0.45]), m);
  }
  put(b, key, xf(rbox(OW + 0.1, top - OH, depth, 0.06), [0, OH + (top - OH) / 2, -0.45]), m, false);
  put(b, 'carve', xf(rbox(OW + 2 * jw + 0.3, 0.55, depth + 0.3, 0.05), [0, top + 0.27, -0.45]), m, false);
}

/** a slab with a circular hole (portal face) */
function ringSlab(w, h, cx, cy, r, depth, y0 = -1.2) {
  const s = new THREE.Shape([new THREE.Vector2(-w / 2, y0), new THREE.Vector2(w / 2, y0), new THREE.Vector2(w / 2, h), new THREE.Vector2(-w / 2, h)]);
  const hole = new THREE.Path(); hole.absarc(cx, cy, r, 0, TAU, true); s.holes.push(hole);
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.05, bevelSegments: 2, curveSegments: 48 });
  g.translate(0, 0, -depth / 2);
  return g;
}

// =====================================================================================
const BUILDERS = {
  // 1 ------------------------------------------------------------- Split Stone
  splitStone({ b, m, mats, door }) {
    for (const sx of [-1, 1]) {
      const tm = m.clone().multiply(new THREE.Matrix4().makeTranslation(sx * OW / 2, 0, -0.5));
      splitTower(b, tm, { w: 3.8, d: 3.0, h: 11.5, sx, tiers: 6 });
      wall(b, m, { x0: sx > 0 ? OW / 2 + 2.2 : -16, x1: sx > 0 ? 16 : -OW / 2 - 2.2, z: -0.5, h: 2.4, t: 0.7 });
    }
    // the split towers are joined above the door by a stone panel and a carved band, set back behind the leaves:
    // seen from high up (the arrival drone, the title) there is no slot looking into the hall beyond
    put(b, 'stone', xf(rbox(OW + 0.3, 2.2, 1.1, 0.05), [0, OH + 1.1, -1.3]), m, false);
    put(b, 'carve', xf(rbox(OW + 0.5, 0.45, 1.3, 0.05), [0, OH + 2.2 + 0.22, -1.3]), m, false);
    const slabs = [-1, 1].map((sx) => {
      const g = new THREE.Group();
      const s = ashlar(mats, OW / 2, OH, { cx: sx * OW / 4, seed: 11 + sx });
      g.add(s, naga(sx)); door.add(g); return g; // the snake door: a naga guards each leaf
    });
    // three equal bars meeting in a triangle on the upper door (centroid c, side L)
    const c = new THREE.Vector2(0, 5.32), L = 1.45, R = L / Math.sqrt(3);
    const P = [90, 210, 330].map((a) => new THREE.Vector2(c.x + Math.cos(a * Math.PI / 180) * R, c.y + Math.sin(a * Math.PI / 180) * R));
    const bars = [[0, 1], [1, 2], [2, 0]].map(([i, j], k) => {
      const a = P[i], q = P[j], mid = a.clone().add(q).multiplyScalar(0.5), ang = Math.atan2(q.y - a.y, q.x - a.x);
      const bar = mesh(rbox(L + 0.14, 0.13, 0.12, 0.04), mats.bronzeMove);
      bar.userData = { mid, ang, out: mid.clone().sub(c).normalize() };
      bar.rotation.z = ang;
      (k === 1 ? door : slabs[k === 0 ? 0 : 1]).add(bar);
      return bar;
    });
    return {
      duration: 3.4, clearAt: 2.35,
      cues: [[0.72, 'latch'], [1.1, 'heavy', { seconds: 2.2, weight: 0.85 }]],
      update(t) {
        const kIn = easeOut(seg(t, 0, 0.7));
        bars.forEach((bar) => { const d = (1 - kIn) * 0.8; bar.position.set(bar.userData.mid.x + bar.userData.out.x * d, bar.userData.mid.y + bar.userData.out.y * d, 0.06); });
        const open = easeInOut(seg(t, 1.1, 3.3));
        slabs[0].position.x = -open * (OW / 2 + 0.2); slabs[1].position.x = open * (OW / 2 + 0.2);
        bars[1].position.y -= easeIn(seg(t, 1.0, 1.5)) * 0.8; bars[1].position.z -= easeIn(seg(t, 1.0, 1.5)) * 0.7;
      },
    };
  },

  // 2 ------------------------------------------------------------- Root Court
  rootCourt({ b, m, mats, door }) {
    frame(b, m, { top: 13.6, depth: 2.4, key: 'stone' });
    const r = rng(42), roots = [];
    for (let k = 0; k < 16; k++) {
      const x0 = r.range(-6, 6), sx = x0 < 0 ? -1 : 1, ex = sx * r.range(3.4, 5.6);
      roots.push(tube([[x0 * 0.6, 14.2, 0.2], [x0, r.range(9, 12), 1.0 + r.range(0, 0.4)], [ex, r.range(4, 7), 1.05], [ex + sx * r.range(0.2, 1.2), 0.1, r.range(0.8, 1.8)]], r.range(0.12, 0.3), 18, 7, (t) => 1 - t * 0.55));
    }
    put(b, 'bark', merge(roots), m, false);
    // counterweight channel on the right jamb
    put(b, 'stoneDark', xf(rbox(1.2, 11.5, 0.3, 0.05), [OW / 2 + 1.75, 6, 0.95]), m);
    const pulley = mesh(new THREE.TorusGeometry(0.42, 0.09, 8, 20), mats.bronzeMove); pulley.position.set(OW / 2 + 1.75, 12.4, 1.3); door.add(pulley);
    const chain = mesh(new THREE.CylinderGeometry(0.035, 0.035, 1, 6), mats.bronzeMove, false); door.add(chain);
    const weight = mesh(xf(rbox(0.95, 1.35, 0.75, 0.06), [0, -0.68, 0]), mats.stoneDark); weight.position.set(OW / 2 + 1.75, 11.2, 1.3); door.add(weight);
    const slab = new THREE.Group(); door.add(slab);
    slab.add(mesh(xf(rbox(OW, OH, 0.5, 0.04), [0, OH / 2, -0.25]), mats.woodDark));
    for (const y of [0.6, 2.4, 4.2, 5.8]) slab.add(mesh(xf(rbox(OW - 0.2, 0.22, 0.08, 0.03), [0, y, 0.03]), mats.bronzeMove));
    // root latches: curled bronze-wood hooks pivoting at the jambs
    const latches = [-1, 1].flatMap((sx) => [5.0, 5.75].map((y, i) => {
      const piv = new THREE.Group(); piv.position.set(sx * (OW / 2 - 0.05), y, 0.12);
      const pts = []; for (let k = 0; k <= 8; k++) { const t = k / 8; pts.push([-sx * t * 3.0, Math.sin(t * Math.PI) * 0.25 * (i ? -1 : 1), 0]); }
      piv.add(mesh(tube(pts, 0.11, 16, 7, (t) => 1 - t * 0.5), mats.bark));
      piv.userData.sx = sx; door.add(piv); return piv;
    }));
    const topW = 11.2;
    return {
      duration: 3.9, clearAt: 2.9,
      cues: [[0.0, 'latch'], [1.1, 'heavy', { seconds: 2.6, weight: 0.9 }]],
      update(t) {
        const u = easeOut(seg(t, 0, 1.0));
        latches.forEach((p) => { p.rotation.z = p.userData.sx * u * 1.75; });
        const lift = easeInOut(seg(t, 1.1, 3.8)) * (OH + 0.4);
        slab.position.y = lift;
        weight.position.y = topW - lift * 1.0;
        const top = 12.3, len = top - weight.position.y;
        chain.scale.y = Math.max(0.01, len); chain.position.set(OW / 2 + 1.75, top - len / 2, 1.3);
        pulley.rotation.z = -lift / 0.42;
      },
    };
  },

  // 3 ------------------------------------------------------------- Sky Bridge
  skyBridge({ b, m, mats, door }) {
    for (const sx of [-1, 1]) {
      const pm = m.clone().multiply(new THREE.Matrix4().makeTranslation(sx * (OW / 2 + 0.75), 0, -0.4));
      pillar(b, pm, { h: OH + 0.6, r: 0.6, key: 'stone' });
      put(b, 'stoneDark', xf(rbox(2.2, 1.6, 2.4, 0.06), [sx * (OW / 2 + 0.9), 0.8 - 0.8, -0.4]), m);
    }
    // arch and crown
    const arch = ringSlab(OW + 3.4, 4.2, 0, 0.2, OW / 2 + 0.1, 1.4, 0); xf(arch, [0, OH - 0.1, -0.4]);
    put(b, 'stone', arch, m, false);
    put(b, 'carve', xf(rbox(OW + 3.8, 0.5, 1.8, 0.05), [0, OH + 4.3, -0.4]), m, false);
    for (let i = -2; i <= 2; i++) put(b, 'stone', xf(finialGeo(0.9 - Math.abs(i) * 0.12, 0.2), [i * 2.0, OH + 4.55, -0.4]), m, false);
    // the gorge lip beyond the door
    put(b, 'stoneDark', xf(rbox(OW + 2, 0.6, 0.8, 0.05), [0, -0.3, -0.85]), m, false);
    // a carved tympanum closes the arch above the door (it used to look through to empty space); set behind the
    // arch and beyond the falling slab's reach (radius ~6.7 m about the hinge)
    put(b, 'carve', xf(rbox(OW + 1.0, 3.7, 0.6, 0.05), [0, OH + 0.3 + 1.85, -1.5]), m, false);
    const brace = new THREE.Group(); brace.position.set(-OW / 2 + 0.3, 0.3, 0.14); door.add(brace);
    const blen = Math.hypot(OW - 0.6, OH - 2.6);   // kept low enough to stay behind the question tablet's arch
    brace.add(mesh(xf(rbox(blen, 0.26, 0.14, 0.04), [blen / 2, 0, 0]), mats.bronzeMove));
    brace.add(mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.3, 14).rotateX(Math.PI / 2), mats.bronzeMove));
    const ang0 = Math.atan2(OH - 2.6, OW - 0.6);
    brace.rotation.z = ang0;
    const hinge = new THREE.Group(); hinge.position.set(0, -0.45, -0.45); door.add(hinge);
    const slab = ashlar(mats, OW - 0.1, OH + 0.45, { back: 0, front: 0.45, seed: 23 }); hinge.add(slab);
    for (const y of [1.4, 3.4, 5.4]) hinge.add(mesh(xf(rbox(OW - 0.4, 0.16, 0.06), [0, y, 0.47]), mats.bronzeMove));
    return {
      duration: 3.0, clearAt: 2.55,
      cues: [[0.0, 'latch'], [0.9, 'heavy', { seconds: 1.6, weight: 0.7 }], [2.45, 'collide']],
      update(t) {
        brace.rotation.z = ang0 * (1 - easeIn(seg(t, 0, 0.8))); brace.position.y = 0.3 - seg(t, 0.8, 0.95) * 0.0;
        const f = seg(t, 0.95, 2.45), bounce = t > 2.45 ? Math.sin(seg(t, 2.45, 2.8) * Math.PI) * 0.05 : 0;
        hinge.rotation.x = -(easeIn(f) * Math.PI / 2) + bounce;
      },
    };
  },

  // 4 ------------------------------------------------------------- Wind Gallery
  windGallery({ b, m, mats, door }) {
    frame(b, m, { top: OH + 1.6, depth: 2.0, key: 'stoneClean' });
    for (const sx of [-1, 1]) {
      for (let k = 0; k < 3; k++) { const pm = m.clone().multiply(new THREE.Matrix4().makeTranslation(sx * (OW / 2 + 2.6 + k * 2.6), 0, 0.2)); pillar(b, pm, { h: 5.2, r: 0.34 }); }
      put(b, 'stoneClean', xf(rbox(8.2, 0.6, 1.0, 0.05), [sx * (OW / 2 + 5.0), 6.0, 0.2]), m, false);
      const pj = m.clone().multiply(new THREE.Matrix4().makeTranslation(sx * (OW / 2 + 1.6), 0, 1.4)).multiply(new THREE.Matrix4().makeRotationY(sx > 0 ? Math.PI : 0));
      penjor(b, pj, { h: 10.5, lean: 2.4 });
    }
    // pointed crown
    const crown = extrude([[-OW / 2 - 1.4, 0], [OW / 2 + 1.4, 0], [0.4, 3.3], [0, 3.9], [-0.4, 3.3]], 1.4, 0.06); xf(crown, [0, OH + 2.15, -0.45]);
    put(b, 'carve', crown, m, false);
    const wings = [-1, 1].map((sx) => {
      const hinge = new THREE.Group(); hinge.position.set(sx * OW / 2, 0, -0.18); door.add(hinge);
      hinge.add(mesh(xf(rbox(OW / 2 - 0.04, OH, 0.32, 0.04), [-sx * OW / 4, OH / 2, 0]), mats.wood));
      for (let k = 0; k < 7; k++) { const a = -0.15 + k * 0.24; const rib = mesh(xf(rbox(0.08, 2.9, 0.05, 0.02), [0, 1.45, 0]), mats.bronzeMove); rib.position.set(-sx * 0.35, 2.3, 0.18); rib.rotation.z = sx * a; hinge.add(rib); }
      hinge.add(mesh(xf(rbox(OW / 2 - 0.3, 0.14, 0.06, 0.02), [-sx * OW / 4, 0.5, 0.18]), mats.bronzeMove));
      return { hinge, sx };
    });
    return {
      duration: 2.9, clearAt: 1.85,
      cues: [[0.0, 'latch'], [0.35, 'heavy', { seconds: 2.0, weight: 0.45 }]],
      update(t) {
        const k = easeInOut(seg(t, 0.35, 2.7));
        wings.forEach(({ hinge, sx }) => { hinge.rotation.y = sx * -k * 1.62; });
      },
    };
  },

  // 5 ------------------------------------------------------------- Sun Wheel
  sunWheel({ b, m, mats, door }) {
    const R = 3.35, cy = 2.95;
    const face = ringSlab(22, 9.6, -3.6, cy, R + 0.08, 1.4); xf(face, [3.6, 0, -0.3]);
    put(b, 'brick', face, m, false);
    const trim = new THREE.TorusGeometry(R + 0.12, 0.16, 10, 64); xf(trim, [0, cy, 0.42]); put(b, 'bronze', trim, m, false);
    put(b, 'carve', xf(rbox(22.4, 0.6, 1.8, 0.05), [3.6, 9.9, -0.3]), m, false);
    put(b, 'stoneDark', xf(rbox(14, 0.3, 1.0, 0.04), [5, 0.02, -0.25]), m, false);
    for (const x of [-6.4, 6.6]) { const pm = m.clone().multiply(new THREE.Matrix4().makeTranslation(x, 0, 1.3)); umbrella(b, pm, { h: 4.2, r: 1.0 }); }
    const wheel = new THREE.Group(); wheel.position.set(0, cy, -0.3); door.add(wheel);
    const disc = mesh(new THREE.CylinderGeometry(R, R, 0.55, 64).rotateX(Math.PI / 2), mats.carve); wheel.add(disc);
    wheel.add(mesh(new THREE.CylinderGeometry(0.7, 0.8, 0.7, 32).rotateX(Math.PI / 2), mats.bronzeMove));
    for (let k = 0; k < 12; k++) { const ray = mesh(xf(rbox(0.16, R - 1.2, 0.08, 0.03), [0, 0.85 + (R - 1.2) / 2, 0.3]), mats.bronzeMove); ray.rotation.z = k * TAU / 12; wheel.add(ray); }
    const rims = [0, 1, 2].map((k) => { const g = new THREE.TorusGeometry(R - 0.3, 0.12, 8, 40, TAU / 3 - 0.18); const o = mesh(g, mats.bronzeMove); o.userData.base = k * TAU / 3 + 0.09; o.position.z = 0.32; wheel.add(o); return o; });
    return {
      duration: 3.7, clearAt: 2.75,
      cues: [[0.88, 'latch'], [1.1, 'heavy', { seconds: 2.4, weight: 0.8 }]],
      update(t) {
        const e = backOut(seg(t, 0, 0.9), 1.2);
        rims.forEach((o) => { o.rotation.z = o.userData.base + (1 - e) * 0.5; o.scale.setScalar(1 + (1 - e) * 0.12); });
        const x = easeInOut(seg(t, 1.1, 3.6)) * 7.6;
        wheel.position.x = x; wheel.rotation.z = -x / R;
      },
    };
  },

  // 6 ------------------------------------------------------------- Lotus Vault
  lotusVault({ b, m, mats, door }) {
    const R = 3.3, cy = 3.1;
    const face = ringSlab(13, 10, 0, cy, R + 0.05, 1.2); xf(face, [0, 0, -0.25]); put(b, 'stoneClean', face, m, false);
    for (let k = 0; k < 16; k++) {
      const a = k / 16 * TAU, pet = extrude([[0, 0], [0.45, 0.55], [0, 1.25], [-0.45, 0.55]], 0.25, 0.05);
      xf(pet, [Math.cos(a) * (R + 0.75), cy + Math.sin(a) * (R + 0.75), 0.4], [0, 0, a - Math.PI / 2]);
      put(b, k % 2 ? 'carve' : 'stone', pet, m, false);
    }
    put(b, 'bronze', xf(new THREE.TorusGeometry(R + 0.12, 0.13, 10, 64), [0, cy, 0.38]), m, false);
    put(b, 'carve', xf(rbox(13.4, 0.6, 1.6, 0.05), [0, 10.25, -0.25]), m, false);
    const hub = mesh(new THREE.CylinderGeometry(0.95, 0.95, 0.3, 3).rotateX(Math.PI / 2), mats.bronzeMove);
    hub.position.set(0, cy, 0.16); door.add(hub);
    const petals = [];
    for (let k = 0; k < 8; k++) {
      const a0 = k / 8 * TAU, a1 = (k + 1) / 8 * TAU, pts = [[0, 0]];
      for (let j = 0; j <= 8; j++) { const a = a0 + (a1 - a0) * j / 8, rr = R + 0.02 + Math.sin(j / 8 * Math.PI) * 0.1; pts.push([Math.cos(a) * rr, Math.sin(a) * rr]); }
      const g = extrude(pts, 0.22, 0.03);
      const p = mesh(g, k % 2 ? mats.bronzeMove : mats.stoneClean);
      const grp = new THREE.Group(); grp.position.set(0, cy, k % 2 ? -0.05 : -0.2); grp.add(p); door.add(grp);
      grp.userData.dir = new THREE.Vector2(Math.cos((a0 + a1) / 2), Math.sin((a0 + a1) / 2));
      petals.push(grp);
    }
    return {
      duration: 3.0, clearAt: 2.25,
      cues: [[0.0, 'latch'], [0.95, 'heavy', { seconds: 1.8, weight: 0.5 }]],
      update(t) {
        hub.rotation.z = easeInOut(seg(t, 0, 0.9)) * TAU / 3;
        const k = easeInOut(seg(t, 0.95, 2.8));
        petals.forEach((p, i) => { p.position.x = p.userData.dir.x * k * (R + 0.4); p.position.y = cy + p.userData.dir.y * k * (R + 0.4); p.rotation.z = k * 0.35; });
        hub.position.z = 0.16 - easeIn(seg(t, 0.9, 1.4)) * 0.9; hub.scale.setScalar(1 - seg(t, 1.2, 1.6) * 0.99);
      },
    };
  },

  // 7 ------------------------------------------------------------- River Steps
  riverSteps({ b, m, mats, door, chamber }) {
    for (const sx of [-1, 1]) {
      put(b, 'stone', xf(rbox(8.2, OH + 1.4, 1.5, 0.06), [sx * (OW / 2 + 4.1), (OH + 1.4) / 2, -0.4]), m);
      for (let k = 0; k < 4; k++) put(b, 'stoneDark', xf(rbox(1.0, 0.5, 2.4 - k * 0.3, 0.04), [sx * (OW / 2 + 1.0 + k * 1.0), OH + 1.6 + k * 0.5, -0.4]), m, false);
    }
    put(b, 'stone', xf(rbox(OW + 0.2, 1.4, 1.5, 0.06), [0, OH + 0.7, -0.4]), m, false);
    put(b, 'carve', xf(rbox(OW + 17, 0.5, 1.9, 0.05), [0, OH + 1.6, -0.4]), m, false);
    tieredRoof(b, m.clone().multiply(new THREE.Matrix4().makeTranslation(0, OH + 1.85, -0.4)), { base: 3.6, tiers: 3, baseH: 0.6, posts: false });
    // the water curtain behind the steps
    const curtainMat = fallMaterial({ speed: 1.9, part: true }); curtainMat.userData.owned = true;
    const curtain = new THREE.Mesh(new THREE.PlaneGeometry(OW, OH, 12, 8).translate(0, OH / 2, 0), curtainMat);
    curtain.position.z = -0.95; door.add(curtain);
    const blocks = [];
    for (let k = 0; k < 6; k++) {
      const h = OH / 6, z = (k % 3) * 0.08;
      const blk = mesh(xf(rbox(OW - 0.06, h - 0.05, 0.75, 0.05), [0, h * k + h / 2, -0.38 + z]), k % 2 ? mats.stoneClean : mats.stone);
      blk.userData.sx = k % 2 ? 1 : -1; blocks.push(blk); door.add(blk);
    }
    return {
      duration: 3.2, clearAt: 2.6, curtain: curtainMat,
      cues: [[0.0, 'latch'], [0.2, 'heavy', { seconds: 2.0, weight: 0.75 }]],
      update(t) {
        blocks.forEach((blk, k) => { const st = 0.2 + (5 - k) * 0.17; blk.position.x = blk.userData.sx * easeInOut(seg(t, st, st + 1.1)) * (OW + 0.4); });
        curtainMat.uniforms.uPart.value = smooth(seg(t, 1.5, 2.9));
      },
    };
  },

  // 8 ------------------------------------------------------------- Dawn Sanctuary
  dawnSanctuary({ b, m, mats, door, sealTex }) {
    frame(b, m, { top: OH + 1.8, depth: 2.6, key: 'stoneClean' });
    tieredRoof(b, m.clone().multiply(new THREE.Matrix4().makeTranslation(0, OH + 2.3, -0.45)), { base: 6.2, tiers: 5, baseH: 0.8, tierH: 1.0, posts: false });
    for (const sx of [-1, 1]) {
      const tm = m.clone().multiply(new THREE.Matrix4().makeTranslation(sx * (OW / 2 + 1.3), 0, -0.45));
      splitTower(b, tm, { w: 3.2, d: 2.8, h: 10.5, sx, tiers: 5 });
      const gm = m.clone().multiply(new THREE.Matrix4().makeTranslation(sx * (OW / 2 + 3.6), 0, 2.4));
      guardian(b, gm, { h: 2.6, pose: sx > 0 ? 1 : 0 });
      umbrella(b, m.clone().multiply(new THREE.Matrix4().makeTranslation(sx * (OW / 2 + 5.4), 0, 1.6)), { h: 4.6, r: 1.1, cloth: sx > 0 ? 'clothGold' : 'clothWhite' });
    }
    const slab = new THREE.Group(); door.add(slab);
    slab.add(ashlar(mats, OW, OH, { seed: 81, key: 'stoneClean' }));
    const cy = 3.1;
    slab.add(mesh(new THREE.CylinderGeometry(3.0, 3.0, 0.16, 64).rotateX(Math.PI / 2).translate(0, cy, 0.05), mats.bronzeMove));
    const rings = [0.75, 1.35, 1.95].map((r, i) => {
      const g = new THREE.Group(); g.position.set(0, cy, 0.18); slab.add(g);
      g.add(mesh(new THREE.TorusGeometry(r, 0.09, 8, 48), mats.stoneDark));
      const notch = mesh(rbox(0.16, 0.34, 0.12, 0.03), mats.ivory); notch.position.set(0, r, 0.05); g.add(notch);
      g.userData.start = [2.2, -1.7, 2.9][i]; return g;
    });
    const seals = [];
    for (let k = 0; k < 8; k++) {
      const a = Math.PI / 2 - k / 8 * TAU, x = Math.cos(a) * 2.5, y = cy + Math.sin(a) * 2.5;
      slab.add(mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.06, 28).rotateX(Math.PI / 2).translate(x, y, 0.16), mats.dark, false));
      const mat = new THREE.MeshStandardMaterial({ map: sealTex(k), emissiveMap: sealTex(k), emissive: 0xffc070, emissiveIntensity: 0, metalness: 0.6, roughness: 0.4 });
      mat.userData.owned = true;
      const s = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.08, 28).rotateX(Math.PI / 2).rotateZ(0), mat);
      s.geometry.attributes.uv && fixCapUV(s.geometry);
      s.position.set(x, y, 0.2); s.castShadow = false; slab.add(s); seals.push(s);
    }
    return {
      duration: 5.2, clearAt: 4.0,
      cues: [[1.7, 'latch'], [2.9, 'heavy', { seconds: 2.3, weight: 1 }]],
      update(t) {
        seals.forEach((s, k) => { const v = seg(t, 0.1 + k * 0.19, 0.3 + k * 0.19); s.material.emissiveIntensity = v * 1.6; s.scale.setScalar(1 + Math.sin(v * Math.PI) * 0.12); });
        rings.forEach((g) => { g.rotation.z = g.userData.start * (1 - easeInOut(seg(t, 1.6, 2.7))); });
        slab.position.y = -easeInOut(seg(t, 2.9, 5.1)) * (OH + 0.6);
      },
    };
  },
};

/** cylinder caps: remap UVs so the emblem texture sits upright on the front face (+z after rotateX) */
function fixCapUV(g) {
  const p = g.attributes.position, uv = g.attributes.uv, n = g.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    if (Math.abs(n.getZ(i)) > 0.9) { const r = 0.3; uv.setXY(i, p.getX(i) / (2 * r) + 0.5, p.getY(i) / (2 * r) + 0.5); }
  }
}

export function buildMechanism(type, ctx) {
  const f = BUILDERS[type];
  if (!f) throw new Error('unknown mechanism ' + type);
  return f(ctx);
}
export { fixCapUV };
void invLerp; void lathe; void TX;
