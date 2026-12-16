// =====================================================================
// KIT - original Bali-inspired architecture pieces. Each function builds geometry in local space
// (ground at y = 0, facing -Z), bakes contact shading, applies matrix m and adds it to Builder b.
// =====================================================================
import * as THREE from '../vendor/three/three.module.min.js';
import { rbox, xf, paint, contactAO, lathe, tube, extrude, merge, swayByHeight, swayConst } from './geo.js';
import { rng, noise3, TAU } from '../core/util.js';

const put = (b, key, g, m, ao = true, groundY = 0) => { if (ao) contactAO(g, groundY); else if (!g.attributes.color) paint(g, 0xffffff); if (m) g.applyMatrix4(m); return b.add(key, g); };

/** a small flame-like finial (lathe) */
function finialGeo(h = 0.6, r = 0.16) {
  return lathe([[0, 0], [r, 0.02], [r * 0.9, h * 0.18], [r * 0.45, h * 0.26], [r * 0.85, h * 0.42], [r * 0.55, h * 0.62], [r * 0.25, h * 0.82], [0.02, h]], 10);
}

/** one half of a split gate tower: inner face flush at x = 0, extends to +x (mirror with sx = -1) */
export function splitTower(b, m, { w = 3.2, d = 2.6, h = 9.5, sx = 1, tiers = 6, ruin = true } = {}) {
  const parts = [], R = rng(Math.round(w * 97 + h * 13 + tiers * 7 + (sx > 0 ? 3 : 0)));
  const keep = ruin ? tiers - R.int(1, 3) : tiers;
  const add = (key, g, x0, x1, y0, y1, dz = d) => {
    // box spanning [x0,x1] in half-space, y from y0 to y1
    const ww = x1 - x0, hh = y1 - y0;
    xf(g || rbox(ww, hh, dz, 0.035), [sx * (x0 + ww / 2), y0 + hh / 2, 0]);
    parts.push([key, g || null]);
  };
  const box = (key, x0, x1, y0, y1, dz = d, r = 0.035) => { const g = rbox(x1 - x0, y1 - y0, dz, r); xf(g, [sx * (x0 + (x1 - x0) / 2), y0 + (y1 - y0) / 2, 0]); put(b, key, g, m); };
  void add;
  box('stoneDark', 0, w / 2 + 0.25, 0, 0.55, d + 0.5);           // plinth
  box('stone', 0, w / 2 + 0.12, 0.55, 0.85, d + 0.25);           // base moulding
  box('brick', 0, w / 2, 0.85, 3.6, d);                           // body
  box('carve', 0.02, w / 2 + 0.05, 2.1, 2.9, d + 0.1);           // carved frieze band
  box('stone', 0, w / 2 + 0.16, 3.6, 3.85, d + 0.32);            // cornice
  let y = 3.85, ww = w / 2 + 0.02, dd = d - 0.1;
  const th = (h - 3.85 - 0.6) / tiers;
  for (let i = 0; i < keep; i++) {
    box(i % 2 ? 'stone' : 'brick', 0, ww, y, y + th * 0.8, dd);
    box('stone', 0, ww + 0.08, y + th * 0.8, y + th, dd + 0.16, 0.025);
    // corner finials on the outer corners
    for (const zz of [-1, 1]) { const f = finialGeo(th * 0.9, 0.12); xf(f, [sx * (ww - 0.05), y + th, zz * (dd / 2 - 0.05)]); put(b, 'stone', f, m); }
    y += th; ww -= (w / 2) / (tiers + 2); dd -= d / (tiers + 3);
  }
  if (!ruin) { const top = finialGeo(0.9, 0.22); xf(top, [sx * 0.25, y, 0]); put(b, 'stone', top, m); return; }
  // a broken crown block, tilted where it cracked; its fallen pieces lie at the foot
  const cg = rbox(ww * R.range(0.5, 0.8), th * R.range(0.5, 0.9), dd * R.range(0.6, 0.9), 0.06);
  xf(cg, [sx * ww * 0.45, y + th * 0.3, R.range(-0.3, 0.3)], [R.range(-0.12, 0.12), R.range(-0.3, 0.3), sx * R.range(0.08, 0.22)]); put(b, 'stone', cg, m);
  for (let k = 0; k < 5; k++) { const q = R.range(0.3, 0.75), g = rbox(q * 1.4, q, q, 0.05); xf(g, [sx * (w / 2 + R.range(0.3, 1.6)), q * 0.35, R.range(-d, d) * 0.7], [R.range(-0.6, 0.6), R.range(0, 3), R.range(-0.6, 0.6)]); put(b, k % 2 ? 'stoneDark' : 'brick', g, m); }
}

/** broad stairs climbing along -Z from (z0, y0) to (z1, y1) with low side walls */
export function stairs(b, m, { width = 7, z0 = 0, z1 = -10, y0 = 0, y1 = 3, walls = true, key = 'stoneClean' } = {}) {
  const run = z0 - z1, rise = y1 - y0, n = Math.max(1, Math.round(rise / 0.18)), tz = run / n, ty = rise / n;
  for (let i = 0; i < n; i++) {
    const g = rbox(width, ty * (i + 1) + 0.25, tz + 0.02, 0.025, 1);
    xf(g, [0, y0 + (ty * (i + 1) - 0.25) / 2, z0 - tz * (i + 0.5)]);
    put(b, key, g, m, false);
  }
  if (walls) {
    for (const sx of [-1, 1]) {
      for (let i = 0; i < n; i += 3) {
        const hh = ty * (i + 3) + 0.75, g = rbox(0.6, hh, tz * 3 + 0.02, 0.05);
        xf(g, [sx * (width / 2 + 0.3), y0 + hh / 2 - 0.2, z0 - tz * (i + 1.5)]);
        put(b, 'stone', g, m, false);
      }
    }
  }
}

/** low wall with a cap, from local x0..x1 at z, height h */
export function wall(b, m, { x0 = -5, x1 = 5, z = 0, h = 1.6, t = 0.6, key = 'brick', groundY = 0, ruin = true, seed = 0 } = {}) {
  const len = x1 - x0;
  if (!ruin || len < 1.2) {
    const g = rbox(len, h, t, 0.04); xf(g, [(x0 + x1) / 2, groundY + h / 2, z]); put(b, key, g, m, true, groundY);
    const c = rbox(len + 0.1, 0.18, t + 0.16, 0.04); xf(c, [(x0 + x1) / 2, groundY + h + 0.09, z]); put(b, 'stone', c, m, false);
    return;
  }
  // a ruined wall: segments of uneven height, broken gaps, a few blocks tumbled at the foot
  const r = rng(Math.round((x0 * 13.1 + z * 7.7 + h * 3.3 + seed) * 100) | 0);
  let x = x0;
  while (x < x1 - 0.05) {
    const w = Math.min(x1 - x, r.range(0.9, 2.2));
    const gap = r() < 0.14;
    const hh = gap ? r.range(0.15, 0.45) * h : h * r.range(0.55, 1.0);
    const g = rbox(w + 0.02, hh, t * r.range(0.92, 1.04), 0.06); xf(g, [x + w / 2, groundY + hh / 2, z], [0, 0, r.range(-0.015, 0.015)]); put(b, key, g, m, true, groundY);
    if (!gap && r() < 0.7) { const c = rbox(w * r.range(0.6, 1.02), 0.16, t + 0.12, 0.05); xf(c, [x + w / 2 + r.range(-0.1, 0.1), groundY + hh + 0.07, z + r.range(-0.04, 0.04)], [r.range(-0.04, 0.04), 0, r.range(-0.05, 0.05)]); put(b, 'stone', c, m, false); }
    if (r() < 0.45) rubble(b, m, x + w / 2 + r.range(-0.5, 0.5), z + (r() < 0.5 ? -1 : 1) * (t / 2 + r.range(0.3, 0.9)), r, groundY, r.int(1, 3));
    x += w;
  }
}

/** a few tumbled stone blocks half sunk in the ground */
export function rubble(b, m, x, z, r, groundY = 0, n = 2, key = 'stone') {
  for (let i = 0; i < n; i++) {
    const s = r.range(0.25, 0.6), g = rbox(s * r.range(1, 1.8), s, s * r.range(0.9, 1.4), 0.05);
    xf(g, [x + r.range(-0.5, 0.5), groundY + s * 0.32, z + r.range(-0.4, 0.4)], [r.range(-0.5, 0.5), r.range(0, 3), r.range(-0.5, 0.5)]);
    put(b, i % 2 ? 'stoneDark' : key, g, m, true, groundY);
  }
}

/** a fallen column: drum segments lying in a broken line */
export function fallenColumn(b, m, { r = 0.32, segs = 3, seed = 1 } = {}) {
  const R = rng(seed);
  let x = 0;
  for (let i = 0; i < segs; i++) {
    const L = R.range(0.6, 1.1), g = new THREE.CylinderGeometry(r * R.range(0.92, 1), r, L, 14).rotateZ(Math.PI / 2);
    xf(g, [x + L / 2, r * 0.9, R.range(-0.15, 0.15)], [R.range(-0.2, 0.2), R.range(-0.25, 0.25), R.range(-0.06, 0.06)]);
    put(b, 'stone', g, m);
    x += L + R.range(0.05, 0.35);
  }
  put(b, 'stoneDark', xf(rbox(r * 2.8, 0.4, r * 2.8, 0.05), [-0.5, 0.15, 0.2], [0.1, 0.4, 0.15]), m);
}

/** carved pillar with base and capital */
export function pillar(b, m, { h = 4, r = 0.32, key = 'stone', broken = false, seed = 0 } = {}) {
  const R = rng(seed + Math.round(h * 100));
  put(b, 'stoneDark', xf(rbox(r * 2.8, 0.4, r * 2.8, 0.04), [0, 0.2, 0], [0, 0, R.range(-0.02, 0.02)]), m);
  const hh = broken ? h * R.range(0.35, 0.7) : h, lean = R.range(-0.025, 0.025);
  put(b, key, xf(lathe([[r * 1.15, 0], [r, 0.2], [r * 0.92, hh * 0.5], [r, hh - 0.4], [r * (broken ? 0.95 : 1.25), hh - 0.2], [r * (broken ? 0.8 : 1.3), hh]], 16), [0, 0.4, 0], [lean, 0, lean * 0.6]), m);
  if (!broken) put(b, 'carve', xf(rbox(r * 2.9, 0.36, r * 2.9, 0.04), [0, h + 0.58, 0], [0, 0, lean]), m, false);
  else rubble(b, m, R.range(-0.6, 0.6), R.range(0.5, 1.0), R, 0, 2);
}

/** tiered thatched roof tower (original take on a multi-tier shrine roof) */
export function tieredRoof(b, m, { base = 4.2, tiers = 5, baseH = 2.6, tierH = 0.9, gap = 0.5, posts = true } = {}) {
  put(b, 'stoneDark', xf(rbox(base + 0.8, 0.6, base + 0.8, 0.05), [0, 0.3, 0]), m);
  put(b, 'brick', xf(rbox(base * 0.72, baseH, base * 0.72, 0.04), [0, 0.6 + baseH / 2, 0]), m);
  put(b, 'carve', xf(rbox(base * 0.76, 0.5, base * 0.76, 0.04), [0, 0.6 + baseH * 0.62, 0]), m, false);
  let y = 0.6 + baseH, w = base;
  for (let i = 0; i < tiers; i++) {
    // four-sided flared roof: lathe with 4 segments rotated 45 degrees
    const r = w * 0.71;
    const g = lathe([[0.001, tierH + 0.02], [r * 0.38, tierH * 0.9], [r * 0.86, tierH * 0.28], [r, 0], [r * 0.98, -0.12], [r * 0.3, -0.05], [0.001, 0]], 4, Math.PI / 4);
    g.computeVertexNormals();
    xf(g, [0, y, 0]); put(b, 'thatch', g, m, false);
    if (i < tiers - 1) { put(b, 'woodDark', xf(rbox(w * 0.3, gap, w * 0.3, 0.02), [0, y + tierH, 0]), m, false); }
    y += tierH + (i < tiers - 1 ? gap * 0.6 : 0);
    w *= 0.8;
  }
  put(b, 'bronze', xf(finialGeo(0.9, 0.14), [0, y - 0.05, 0]), m, false);
  if (posts) for (const [px, pz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) put(b, 'woodDark', xf(rbox(0.16, baseH * 0.9, 0.16, 0.02), [px * base * 0.38, 0.6 + baseH * 0.45, pz * base * 0.38]), m, false);
}

/** open pavilion on a platform with a hipped thatch roof */
export function pavilion(b, m, { w = 4, d = 3, h = 2.4 } = {}) {
  put(b, 'stoneDark', xf(rbox(w + 0.6, 0.7, d + 0.6, 0.05), [0, 0.35, 0]), m);
  for (const [px, pz] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, -1], [0, 1]]) put(b, 'woodDark', xf(rbox(0.2, h, 0.2, 0.03), [px * (w / 2 - 0.2), 0.7 + h / 2, pz * (d / 2 - 0.2)]), m, false);
  put(b, 'wood', xf(rbox(w + 0.2, 0.22, d + 0.2, 0.03), [0, 0.7 + h, 0]), m, false);
  const r = Math.hypot(w, d) * 0.62, g = lathe([[0.001, 1.7], [r * 0.4, 1.35], [r * 0.9, 0.3], [r, 0], [r * 0.3, 0.05], [0.001, 0.04]], 4, Math.PI / 4);
  g.computeVertexNormals(); xf(g, [0, 0.7 + h + 0.1, 0], [0, 0, 0], [w / Math.hypot(w, d) * 1.41, 1, d / Math.hypot(w, d) * 1.41]);
  put(b, 'thatch', g, m, false);
}

/** ceremonial umbrella: pole, layered canopy and fringe */
/** (ruins) where a ceremonial umbrella once stood: a broken, moss-capped column */
export function umbrella(b, m, { h = 3.6 } = {}) {
  const R = rng(Math.round(h * 131));
  put(b, 'stoneDark', xf(rbox(0.8, 0.3, 0.8, 0.05), [0, 0.15, 0], [0, R.range(0, 1), R.range(-0.04, 0.04)]), m);
  const hh = h * R.range(0.3, 0.6);
  put(b, 'stone', xf(new THREE.CylinderGeometry(0.2, 0.24, hh, 12), [0, 0.3 + hh / 2, 0], [R.range(-0.05, 0.05), 0, R.range(-0.05, 0.05)]), m);
  rubble(b, m, R.range(-0.6, 0.6), R.range(0.3, 0.9), R, 0, 2);
}

/** tall arching bamboo pole with hanging ornament (sways) */
/** (ruins) a leaning, cracked stele where a festival pole once stood */
export function penjor(b, m, { h = 8, seed = 1 } = {}) {
  const R = rng(seed * 17 + Math.round(h * 10));
  put(b, 'stoneDark', xf(rbox(0.9, 0.3, 0.6, 0.05), [0, 0.15, 0]), m);
  put(b, 'carve', xf(rbox(0.7, 1.6, 0.25, 0.05), [0, 1.0, 0], [R.range(-0.08, 0.08), 0, R.range(0.06, 0.16) * R.sign()]), m);
}

/** benevolent forest guardian statue (fictional): plinth, robed body in a checked wrap, leaf crown */
export function guardian(b, m, { h = 2.2, pose = 0 } = {}) {
  put(b, 'stoneDark', xf(rbox(1.1, 0.6, 1.1, 0.05), [0, 0.3, 0]), m);
  put(b, 'carve', xf(rbox(0.95, 0.3, 0.95, 0.04), [0, 0.75, 0]), m, false);
  const s = h / 2.2;
  // robe (stone) and checked wrap (cloth)
  put(b, 'stone', xf(lathe([[0.42, 0], [0.46, 0.25], [0.38, 0.8], [0.3, 1.15], [0.34, 1.3], [0.26, 1.45], [0.001, 1.5]], 16), [0, 0.9, 0], [0, 0, 0], [s, s, s]), m, false);
  const wrap = lathe([[0.47, 0], [0.48, 0.2], [0.42, 0.62], [0.001, 0.63]], 16); xf(wrap, [0, 0.95, 0], [0, 0, 0], [s, s, s]);
  wrap.computeVertexNormals(); contactAO(wrap, 0); if (m) wrap.applyMatrix4(m); b.add('stoneDark', wrap);
  // head and leaf crown
  put(b, 'stone', xf(new THREE.SphereGeometry(0.2, 14, 10), [0, 0.9 + 1.66 * s, 0.02], [0, 0, 0], [s, s * 1.12, s]), m, false);
  for (let k = 0; k < 7; k++) {
    const a = (k / 6 - 0.5) * 2.2;
    const leaf = new THREE.ConeGeometry(0.06, 0.34, 4); xf(leaf, [Math.sin(a) * 0.16 * s, 0.9 + 1.9 * s + Math.cos(a) * 0.05, -Math.cos(a) * 0.02], [-0.25, 0, -a * 0.9], [s, s, s * 0.5]);
    put(b, 'stone', leaf, m, false);
  }
  // arms resting on a staff
  const staffX = pose ? -0.42 : 0.42;
  put(b, 'stone', xf(new THREE.CylinderGeometry(0.035, 0.04, 1.3 * s, 8), [staffX * s, 0.9 + 0.65 * s, -0.25 * s]), m, false);
  put(b, 'stone', xf(new THREE.CapsuleGeometry(0.075, 0.42, 4, 8), [staffX * 0.62 * s, 0.9 + 1.12 * s, -0.16 * s], [0.9, 0, staffX > 0 ? -0.5 : 0.5], [s, s, s]), m, false);
}

/** stone lantern */
export function lantern(b, m, { h = 1.5 } = {}) {
  put(b, 'stoneDark', xf(rbox(0.6, 0.25, 0.6, 0.04), [0, 0.12, 0]), m);
  put(b, 'stone', xf(new THREE.CylinderGeometry(0.12, 0.16, h * 0.55, 10), [0, 0.25 + h * 0.27, 0]), m, false);
  put(b, 'stone', xf(rbox(0.5, 0.36, 0.5, 0.05), [0, 0.25 + h * 0.55 + 0.18, 0]), m, false);
  const roof = lathe([[0.001, 0.32], [0.24, 0.16], [0.42, 0], [0.38, -0.05], [0.001, -0.04]], 4, Math.PI / 4); roof.computeVertexNormals();
  put(b, 'stone', xf(roof, [0, 0.25 + h * 0.55 + 0.4, 0]), m, false);
}

/** woven offering tray with petals */
/** (ruins) a few loose stones */
export function offering(b, m, { r = 0.17 } = {}) {
  const rr = rng(Math.floor(r * 1000) + 5);
  for (let i = 0; i < 3; i++) { const g = rbox(rr.range(0.12, 0.25), rr.range(0.08, 0.16), rr.range(0.12, 0.22), 0.03); xf(g, [rr.range(-0.25, 0.25), 0.05, rr.range(-0.25, 0.25)], [rr.range(-0.4, 0.4), rr.range(0, 3), 0]); put(b, 'stoneDark', g, m); }
}

/** jagged rock cluster (displaced icosphere) */
export function rockGeo(r = 1, seed = 1, squash = 0.7) {
  const g = new THREE.IcosahedronGeometry(r, 2), p = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const n = noise3(v.x * 1.4 + seed, v.y * 1.4, v.z * 1.4 - seed); v.multiplyScalar(1 + n * 0.35); v.y = v.y * squash; if (v.y < -r * 0.2) v.y = -r * 0.2; p.setXYZ(i, v.x, v.y, v.z); }
  g.computeVertexNormals();
  return g;
}

/** a carved stone balustrade post row along local z (x fixed) */
export function balustrade(b, m, { x = 0, z0 = 0, z1 = -10, h = 0.9, groundY = 0 } = {}) {
  const n = Math.max(2, Math.round(Math.abs(z1 - z0) / 1.6));
  for (let i = 0; i <= n; i++) { const z = z0 + (z1 - z0) * i / n; put(b, 'stone', xf(rbox(0.32, h, 0.32, 0.04), [x, groundY + h / 2, z]), m, true, groundY); put(b, 'stone', xf(finialGeo(0.32, 0.1), [x, groundY + h, z]), m, false); }
  const rail = rbox(0.24, 0.16, Math.abs(z1 - z0), 0.04); xf(rail, [x, groundY + h * 0.78, (z0 + z1) / 2]); put(b, 'stone', rail, m, false);
}

/** brass bowl on a stand (fire bowl without fire) */
export function urn(b, m, { h = 1 } = {}) {
  put(b, 'stoneDark', xf(rbox(0.5, 0.2, 0.5, 0.03), [0, 0.1, 0]), m);
  put(b, 'bronze', xf(lathe([[0.08, 0], [0.1, h * 0.6], [0.32, h * 0.75], [0.36, h * 0.92], [0.3, h], [0.001, h * 0.9]], 18), [0, 0.2, 0]), m, false);
}

/** a long rectangular pool edge / water basin rim */
export function basinRim(b, m, { w = 8, d = 6, h = 0.45, t = 0.5, groundY = 0 } = {}) {
  for (const [px, pz, sw, sd] of [[0, -d / 2, w + t, t], [0, d / 2, w + t, t], [-w / 2, 0, t, d], [w / 2, 0, t, d]]) {
    put(b, 'stone', xf(rbox(sw, h, sd, 0.06), [px, groundY + h / 2 - 0.1, pz]), m, true, groundY - 0.1);
  }
}

export { finialGeo };
void TAU;
