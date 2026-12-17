// =====================================================================
// DIAGRAMS - exact vector maths drawn as SVG for the plaques of each gate.
// Every figure is computed from its true geometry (lengths, angles, coordinates), then fitted to the
// plaque. Units: the svg viewBox is the plaque size x 100 (gateui draws the board at 1/1.2 of that).
// All words come from T(). Parts the second hint lights up are drawn twice: once as ink, once in a
// hidden .hl group.
// Layout: each figure is a list of drawn parts (lines, arcs, ticks, right-angle marks) plus labels.
// Every label searches for the free spot nearest to what it names, clear of every line and of the
// other labels by a fixed gap (measured on the glyphs' real ink box); the figure is then scaled until
// figure + labels fill the board (or the hanging card), and centred.
// =====================================================================

const NS = 'http://www.w3.org/2000/svg';
const T = (k, v) => window.T(k, v);

function el(name, attrs = {}, parent = null) {
  const e = document.createElementNS(NS, name);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(e);
  return e;
}
const f = (n) => Math.round(n * 100) / 100;
const P = (pts) => pts.map((p) => `${f(p[0])},${f(p[1])}`).join(' ');
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
const mul = (a, k) => [a[0] * k, a[1] * k];
const len = (a) => Math.hypot(a[0], a[1]);
const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l]; };
const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const centroid = (pts) => mul(pts.reduce((s, p) => add(s, p), [0, 0]), 1 / pts.length);

/** a new svg sized to a plaque (w, h in metres) */
export function svgFor(w, h) {
  const W = Math.round(w * 100), H = Math.round(h * 100);
  const s = el('svg', { viewBox: `0 0 ${W} ${H}`, 'aria-hidden': 'true', focusable: 'false' });
  s.W = W; s.H = H;
  return s;
}

/** triangle vertices from three side lengths: base c on the x axis, third vertex above */
export function triFromSides(a, b, c) {
  // sides: a = BC, b = CA, c = AB ; A at origin, B on +x
  const x = (b * b + c * c - a * a) / (2 * c), y = Math.sqrt(Math.max(0, b * b - x * x));
  return [[0, 0], [c, 0], [x, y]];
}
/** triangle vertices from three angles (degrees) at A, B, C with base AB = 1 */
export function triFromAngles(A, B) {
  const r = Math.PI / 180, C = 180 - A - B;
  const b = Math.sin(B * r) / Math.sin(C * r); // side CA by the sine rule (AB = 1)
  return [[0, 0], [1, 0], [b * Math.cos(A * r), b * Math.sin(A * r)]];
}

// ------------------------------------------------------------------ marks (geometry + ink)
function tickLines(a, b, n, size) {
  const m = mid(a, b), d = norm(sub(b, a)), nrm = [-d[1], d[0]], out = [];
  for (let i = 0; i < n; i++) { const o = add(m, mul(d, (i - (n - 1) / 2) * 5)); out.push([sub(o, mul(nrm, size)), add(o, mul(nrm, size))]); }
  return out;
}
function rightPts(v, a, b, s) {
  const u = norm(sub(a, v)), w = norm(sub(b, v)), p1 = add(v, mul(u, s));
  return [p1, add(p1, mul(w, s)), add(v, mul(w, s))];
}
function arcPts(v, a, b, r, n = 18) {
  const u = norm(sub(a, v)), w = norm(sub(b, v)), a0 = Math.atan2(u[1], u[0]);
  let da = Math.atan2(w[1], w[0]) - a0; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
  const out = []; for (let i = 0; i <= n; i++) { const t = a0 + da * i / n; out.push([v[0] + Math.cos(t) * r, v[1] + Math.sin(t) * r]); }
  return out;
}
function rightAngle(g, v, a, b, s = 11, cls = 'ink ink-soft') { return el('polyline', { points: P(rightPts(v, a, b, s)), class: cls }, g); }
function arc(g, v, a, b, r, cls = 'ink ink-soft') {
  const u = norm(sub(a, v)), w = norm(sub(b, v));
  const p1 = add(v, mul(u, r)), p2 = add(v, mul(w, r));
  const cross = u[0] * w[1] - u[1] * w[0];
  return el('path', { d: `M${f(p1[0])},${f(p1[1])} A${f(r)},${f(r)} 0 0 ${cross > 0 ? 1 : 0} ${f(p2[0])},${f(p2[1])}`, class: cls }, g);
}
function label(g, p, text, size, cls = 'ink-text', anchor = 'middle') {
  const t = el('text', { x: f(p[0]), y: f(p[1]), 'font-size': f(size), 'text-anchor': anchor, 'dominant-baseline': 'central', class: cls }, g);
  t.textContent = text;
  return t;
}
function poly(g, pts, cls = 'ink') { return el('polygon', { points: P(pts), class: cls }, g); }
function line(g, a, b, cls = 'ink') { return el('line', { x1: f(a[0]), y1: f(a[1]), x2: f(b[0]), y2: f(b[1]), class: cls }, g); }
function hl(parent, key) { return el('g', { class: 'hl', 'data-hl': key }, parent); }

const cm = (n) => T('unitCm', { n });
const deg = (n) => T('unitDeg', { n });

/** a measurement: the number big, its unit smaller (from the localized unit pattern, e.g. "{n} cm") */
function measureParts(n, unit) {
  if (unit !== 'cm') return [String(n), ''];
  const s = cm('\u0001'), i = s.indexOf('\u0001');
  return i < 0 ? [cm(n), ''] : [s.slice(0, i) + n, s.slice(i + 1)];
}
const UNIT_K = 0.6;

// ------------------------------------------------------------------ text ink metrics
// Calibrated in Chromium (canvas measureText): advance per character, cap / x height and descent, in em.
// With dominant-baseline central the alphabetic baseline sits `bl` em below the anchor y.
const FONTS = {
  sans: { bl: 0.33, cap: 0.716, xh: 0.501, desc: 0.011, digit: 0.6, other: 0.64,
    adv: { ' ': 0.279, '.': 0.26, ',': 0.26, '°': 0.384, c: 0.478, m: 0.889, x: 0.559, A: 0.753, B: 0.695, C: 0.684, D: 0.774 } },
  serif: { bl: 0.345, cap: 0.715, xh: 0.51, desc: 0.015, digit: 0.81, other: 0.72,
    adv: { ' ': 0.3, '°': 0.286, c: 0.505, m: 0.884, x: 0.523, A: 0.678, B: 0.561, C: 0.677, D: 0.714 } },
};
const INK_PAD = 1.2; // the 2.2-unit outline of .plq-crystal .ink-text, plus a hair
/** ink box of a label around its anchor (text-anchor middle, central baseline): {l, t, r, b} offsets */
function inkBox(parts, size, font, pad = INK_PAD) {
  const F = FONTS[font]; let w = 0, top = Infinity, bot = -Infinity;
  for (const [s, k] of parts) {
    const sz = size * k;
    for (const ch of s) w += (F.adv[ch] ?? (/[0-9]/.test(ch) ? F.digit : F.other)) * sz;
    if (!s.trim()) continue;
    const asc = /[0-9A-Z°]/.test(s) ? F.cap : F.xh;
    top = Math.min(top, (F.bl - asc) * sz); bot = Math.max(bot, (F.bl + F.desc) * sz);
  }
  return { l: -w / 2 - pad, r: w / 2 + pad, t: top - pad, b: bot + pad };
}
function lab(text, size, font = 'sans') { const parts = [[String(text), 1]]; return { parts, size, font, box: inkBox(parts, size, font) }; }
function labMeasure(n, unit, size) {
  const [a, b] = measureParts(n, unit), parts = b ? [[a, 1], [b, UNIT_K]] : [[a, 1]];
  return { parts, size, font: 'sans', box: inkBox(parts, size, 'sans') };
}
function drawLab(g, L) {
  const t = el('text', { x: f(L.x), y: f(L.y), 'font-size': f(L.size), 'text-anchor': 'middle', 'dominant-baseline': 'central', class: L.font === 'serif' ? 'ink-serif' : 'ink-text' }, g);
  if (L.parts.length === 1) t.textContent = L.parts[0][0];
  else L.parts.forEach(([s, k]) => { const sp = el('tspan', k === 1 ? {} : { 'font-size': f(L.size * k) }, t); sp.textContent = s; });
  return t;
}

// ------------------------------------------------------------------ layout engine
const GAP = 7.5;   // from a label's ink box to a line's edge region (the line's half width is added on top)
const GAP_L = 12;  // between two labels' ink boxes
const corners = (B) => [[B[0], B[1]], [B[2], B[1]], [B[2], B[3]], [B[0], B[3]]];
const boxAt = (B, x, y) => [x + B.l, y + B.t, x + B.r, y + B.b];
function ptSeg(p, a, b) { const ab = sub(b, a), l2 = dot(ab, ab), t = l2 ? Math.max(0, Math.min(1, dot(sub(p, a), ab) / l2)) : 0; return len(sub(p, add(a, mul(ab, t)))); }
function ptBox(p, B) { return Math.hypot(Math.max(B[0] - p[0], 0, p[0] - B[2]), Math.max(B[1] - p[1], 0, p[1] - B[3])); }
function boxBox(A, B) { return Math.hypot(Math.max(A[0] - B[2], 0, B[0] - A[2]), Math.max(A[1] - B[3], 0, B[1] - A[3])); }
const inBox = (p, B) => p[0] >= B[0] && p[0] <= B[2] && p[1] >= B[1] && p[1] <= B[3];
function crosses(a, b, c, d) {
  const o = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  return o(a, b, c) !== o(a, b, d) && o(c, d, a) !== o(c, d, b);
}
/** shortest distance from segment a-b to box B (0 when they meet) */
function segBox(a, b, B) {
  if (inBox(a, B) || inBox(b, B)) return 0;
  const C = corners(B);
  for (let i = 0; i < 4; i++) if (crosses(a, b, C[i], C[(i + 1) % 4])) return 0;
  return Math.min(ptBox(a, B), ptBox(b, B), ...C.map((c) => ptSeg(c, a, b)));
}
function inPoly(p, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c; }
  return c;
}
/** a triangle offset by d (d > 0 inward, d < 0 outward): mitred like the crystal's own outline */
function offsetTri(p, d) {
  const c = centroid(p);
  const L = p.map((a, i) => { const u = norm(sub(p[(i + 1) % 3], a)); let n = [-u[1], u[0]]; if (dot(sub(c, a), n) < 0) n = mul(n, -1); return { o: add(a, mul(n, d)), u }; });
  return p.map((_, i) => { const A = L[(i + 2) % 3], B = L[i], den = A.u[0] * B.u[1] - A.u[1] * B.u[0]; const t = ((B.o[0] - A.o[0]) * B.u[1] - (B.o[1] - A.o[1]) * B.u[0]) / den; return add(A.o, mul(A.u, t)); });
}

/** drawn parts: one description gives both the ink and the collision segments */
const OP = {
  poly: (pts, cls = 'ink') => ({ k: 'poly', pts, cls }),
  line: (a, b, cls = 'ink') => ({ k: 'line', a, b, cls }),
  arc: (v, a, b, r, cls = 'ink ink-soft') => ({ k: 'arc', v, a, b, r, cls }),
  tick: (a, b, n = 1, size = 8, cls = 'ink') => ({ k: 'tick', a, b, n, size, cls }),
  right: (v, a, b, s, cls = 'ink ink-soft') => ({ k: 'right', v, a, b, s, cls }),
  seg: (a, b, w = 0, nobox = false) => ({ k: 'seg', a, b, w, nobox }), // not drawn: the 3D crystal's edges, its chain
  ring: (pts, w = 0, nobox = false) => ({ k: 'ring', pts, w, nobox }),
  wedge: (v, a, b, r) => ({ k: 'wedge', v, a, b, r }), // an angle's shaded sector (drawn under its arc; no collision)
};
const DUO = { under: 6, top: 2.8 }; // 'ink-duo': an ivory line on a dark outline (like the values' own outline)
const halfW = (cls) => (/hl-/.test(cls) ? 3.5 : /ink-duo/.test(cls) ? DUO.under / 2 : /ink-soft/.test(cls) ? 0.9 : 1.3);
function opSegs(o) {
  const w = o.w ?? halfW(o.cls), out = [], S = (a, b) => out.push({ a, b, w, nobox: !!o.nobox });
  if (o.k === 'poly' || o.k === 'ring') o.pts.forEach((a, i) => S(a, o.pts[(i + 1) % o.pts.length]));
  else if (o.k === 'line' || o.k === 'seg') S(o.a, o.b);
  else if (o.k === 'tick') tickLines(o.a, o.b, o.n, o.size).forEach(([a, b]) => S(a, b));
  else if (o.k === 'right') { const q = rightPts(o.v, o.a, o.b, o.s); S(q[0], q[1]); S(q[1], q[2]); }
  else if (o.k === 'arc') { const q = arcPts(o.v, o.a, o.b, o.r); for (let i = 1; i < q.length; i++) S(q[i - 1], q[i]); }
  return out;
}
/** draw one part; returns its elements. style: inline style for each (the board's own look) */
function drawOp(g, o, style = null) {
  if (/ink-duo/.test(o.cls || '')) {
    drawOp(g, { ...o, cls: 'ink' }, `stroke: var(--ink-dark, #04302b); stroke-width: ${DUO.under}px`);
    return drawOp(g, { ...o, cls: 'ink' }, `stroke-width: ${DUO.top}px`);
  }
  const out = [];
  if (o.k === 'poly') out.push(poly(g, o.pts, o.cls));
  else if (o.k === 'line') out.push(line(g, o.a, o.b, o.cls));
  else if (o.k === 'tick') tickLines(o.a, o.b, o.n, o.size).forEach(([a, b]) => out.push(line(g, a, b, o.cls)));
  else if (o.k === 'right') out.push(rightAngle(g, o.v, o.a, o.b, o.s, o.cls));
  else if (o.k === 'arc') out.push(arc(g, o.v, o.a, o.b, o.r, o.cls));
  else if (o.k === 'wedge') {
    const q = arcPts(o.v, o.a, o.b, o.r, 24);
    out.push(el('path', { d: `M${f(o.v[0])},${f(o.v[1])} ` + q.map((z) => `L${f(z[0])},${f(z[1])}`).join(' ') + ' Z', class: 'ang-wedge', style: 'fill: rgba(214, 120, 12, .32); stroke: none' }, g));
  }
  if (style) out.forEach((e) => e.setAttribute('style', style));
  return out;
}

// ---- where a label may go: each generator lists candidate anchors with a cost (lower = nearer to what it names)
/** beside side a-b, on the side away from `inner`; slides along the side and outward when something is in the way */
function genSide(a, b, inner, w0 = 1.3) {
  return (B, push) => {
    const d = norm(sub(b, a)), L = len(sub(b, a)); let n = [-d[1], d[0]];
    if (dot(sub(mid(a, b), inner), n) < 0) n = mul(n, -1);
    const sup = Math.max(...corners([B.l, B.t, B.r, B.b]).map((c) => -dot(c, n)));
    for (let t = 0.2; t <= 0.8001; t += 0.02) for (let e = 0; e <= 40; e += 1) {
      const p = add(lerp(a, b, t), mul(n, GAP + w0 + sup + e));
      push(p[0], p[1], Math.abs(t - 0.5) * L * 0.7 + e * 1.4);
    }
  };
}
/** around vertex v (outside the figure), preferring direction `pref` (radians, svg axes) */
function genVertex(v, pref, dMax = 80) {
  return (B, push) => {
    for (let ai = 0; ai < 72; ai++) {
      const th = ai * Math.PI / 36, u = [Math.cos(th), Math.sin(th)];
      let dA = Math.abs(th - pref) % (2 * Math.PI); if (dA > Math.PI) dA = 2 * Math.PI - dA;
      for (let d = 2; d <= dMax; d += 1) { const p = add(v, mul(u, d)); push(p[0], p[1], ptBox(v, boxAt(B, p[0], p[1])) + dA * 7); }
    }
  };
}
/** inside the angle at v (arms toward a and b), within `region`, beyond the arc of radius r; with a `zone`, the
 *  label's centre stays in it (the corner's own zone) */
function genAngle(v, a, b, region, r, step = 1, zone = null) {
  return (B, push) => {
    const bis = norm(add(norm(sub(a, v)), norm(sub(b, v))));
    const xs = (zone || region).map((p) => p[0]), ys = (zone || region).map((p) => p[1]);
    for (let y = Math.min(...ys); y <= Math.max(...ys); y += step) for (let x = Math.min(...xs); x <= Math.max(...xs); x += step) {
      if (zone && !inPoly([x, y], zone)) continue;
      const bx = boxAt(B, x, y);
      if (!corners(bx).every((c) => inPoly(c, region))) continue;
      const nd = ptBox(v, bx); if (nd < r + GAP) continue;
      const d = [x - v[0], y - v[1]]; if (dot(d, bis) <= 0) continue;
      push(x, y, nd + Math.abs(d[0] * bis[1] - d[1] * bis[0]) * 0.35);
    }
  };
}
/** the mirror image of an already placed label (symmetric figures stay symmetric) */
const genMirror = (i, ax) => (B, push, placed) => { const q = placed[i]; if (q) push(2 * ax - q.x, q.y, 0); };

// ---- what makes a spot acceptable besides clearance
/** a side label must sit nearer its own side than any other */
const okSide = (sides, own) => (bx, c) => { const d = ptSeg(c, ...sides[own]); return sides.every((s, i) => i === own || ptSeg(c, s[0], s[1]) > d); };
/** outside polygon `poly` and nearer vertex v than any other point in `others` (by a clear margin) */
const okOutV = (poly, v, others, kf = 1.3) => (bx) => corners(bx).every((c) => !inPoly(c, poly)) && !poly.some((p) => inBox(p, bx)) &&
  others.every((o) => ptBox(o, bx) > ptBox(v, bx) * kf);
/** the corner zones of a triangle: the incircle's touch points cut it into three kites, one per corner */
function kite(p, i) {
  const A = p[i], B = p[(i + 1) % 3], C = p[(i + 2) % 3], a = len(sub(C, B)), b = len(sub(A, C)), c = len(sub(B, A)), s = (a + b + c) / 2;
  const I = mul(add(add(mul(A, a), mul(B, b)), mul(C, c)), 1 / (a + b + c));
  return [A, add(A, mul(norm(sub(B, A)), s - a)), I, add(A, mul(norm(sub(C, A)), s - a))];
}
/** an angle label inside: its centre in its own corner's zone */
const okKite = (p, i) => { const K = kite(p, i); return (bx, c) => inPoly(c, K); };
/** inside: in its own corner's zone; outside (fallback): clear of the figure and nearest its own corner */
const okAngleOr = (poly, p, i) => { const a = okKite(p, i), b = okOutV(poly, p[i], p.filter((_, j) => j !== i)); return (bx, c) => (inPoly(c, poly) ? a(bx, c) : b(bx, c)); };

/** place every label at its cheapest clear spot; null when one finds none */
function placeLabels(segs, labels, fb, wH, wV, maxOut = 9) {
  const placed = [];
  let outs = 0;
  for (const L0 of labels) {
    // a label may step down through smaller sizes (alt) before it gives up
    let hit = null;
    for (const L of [L0, ...(L0.alt || []).map((s) => ({ ...L0, size: s, box: inkBox(L0.parts, s, L0.font, L0.pad) }))]) {
    const B = L.box, cands = [];
    L.gens.forEach((gen, gi) => gen(B, (x, y, c) => {
      const bx = boxAt(B, x, y);
      const over = wH * (Math.max(0, fb[0] - bx[0]) + Math.max(0, bx[2] - fb[2])) + wV * (Math.max(0, fb[1] - bx[1]) + Math.max(0, bx[3] - fb[3]));
      cands.push([c + over + gi * 1e5, x, y, bx, gi]);
    }, placed));
    cands.sort((p, q) => p[0] - q[0]);
    for (const [, x, y, bx, gi] of cands) {
      if (L.ok && !L.ok(bx, [x, y])) continue;
      if (placed.some((p) => boxBox(p.bx, bx) < GAP_L)) continue;
      if (segs.some((s) => segBox(s.a, s.b, bx) < GAP + s.w)) continue;
      hit = { ...L, x, y, bx, out: gi > 0 }; break;
    }
    if (hit) break;
    }
    if (!hit) return null;
    if (hit.out && ++outs > maxOut) return null;
    placed.push(hit);
  }
  return placed;
}
function solveAt(build, k, wH, wV, maxOut) {
  const sc = build(k), segs = sc.ops.flatMap(opSegs);
  const fb = [Infinity, Infinity, -Infinity, -Infinity];
  for (const s of segs) if (!s.nobox) for (const p of [s.a, s.b]) { fb[0] = Math.min(fb[0], p[0] - s.w); fb[1] = Math.min(fb[1], p[1] - s.w); fb[2] = Math.max(fb[2], p[0] + s.w); fb[3] = Math.max(fb[3], p[1] + s.w); }
  const placed = placeLabels(segs, sc.labels, fb, wH, wV, maxOut);
  if (!placed) return null;
  if (sc.post) sc.post(placed); // marks that follow their labels (an arc reaching out to its value)
  const U = fb.slice();
  for (const p of placed) { U[0] = Math.min(U[0], p.bx[0]); U[1] = Math.min(U[1], p.bx[1]); U[2] = Math.max(U[2], p.bx[2]); U[3] = Math.max(U[3], p.bx[3]); }
  return { k, sc, fb, placed, U };
}
/** the largest scale at which figure + labels fit tw x th; null when the labels cannot all be placed */
function fitScale(build, tw, th, { wH = 0.4, wV = 2, maxOut = 9 } = {}) {
  // the figure alone at a probe scale (fixed-size marks are small beside it) gives the scale that fills the box
  const kp = 100, r1 = solveAt((k) => ({ ...build(k), labels: [] }), kp, wH, wV, 0);
  const kMax = kp * Math.min(tw / (r1.fb[2] - r1.fb[0]), th / (r1.fb[3] - r1.fb[1])) * 1.05;
  let k = kMax / 1.05, best = null;
  for (let it = 0; it < 24; it++) {
    const r = solveAt(build, k, wH, wV, maxOut);
    if (!r) { if (best) break; k *= 1.08; if (k > kMax) return null; continue; }
    const Uw = r.U[2] - r.U[0], Uh = r.U[3] - r.U[1], Fw = r.fb[2] - r.fb[0], Fh = r.fb[3] - r.fb[1];
    const fits = Uw <= tw + 0.01 && Uh <= th + 0.01;
    if (fits && (!best || k > best.k)) best = r;
    const ratio = Math.max(0.6, Math.min(1.5, Math.min((tw - (Uw - Fw)) / Fw, (th - (Uh - Fh)) / Fh)));
    if (fits && ratio < 1.002) break;
    k *= fits ? ratio : Math.min(ratio, 0.997);
  }
  return best;
}
/** draw a solved figure centred on point (cx, cy) */
function render(parent, r, cx, cy, cls) {
  const dx = cx - (r.U[0] + r.U[2]) / 2, dy = cy - (r.U[1] + r.U[3]) / 2;
  const g = el('g', { transform: `translate(${f(dx)} ${f(dy)})`, ...(cls ? { class: cls } : {}) }, parent);
  r.sc.ops.forEach((o) => drawOp(g, o));
  r.placed.forEach((L) => drawLab(g, L));
  (r.sc.hl || []).forEach(({ key, ops }) => { const H = hl(g, key); ops.forEach((o) => drawOp(H, o)); });
  return [dx, dy];
}

// ------------------------------------------------------------------ text on plaques
/** wrap text to lines that fit width (approximate advance for Nunito 800) */
export function wrap(text, width, size) {
  const words = String(text).split(/\s+/), lines = []; let cur = '';
  const adv = (s) => s.length * size * 0.54;
  for (const w of words) { const t = cur ? cur + ' ' + w : w; if (adv(t) > width && cur) { lines.push(cur); cur = w; } else cur = t; }
  if (cur) lines.push(cur);
  return lines;
}
/** a block of wrapped lines; returns the <text> element */
export function textBlock(svg, text, { x, y, width, size, cls = 'ink-text', anchor = 'middle', lh = 1.22, maxLines = 4 }) {
  let s = size, lines = wrap(text, width, s);
  while (lines.length > maxLines && s > size * 0.6) { s *= 0.92; lines = wrap(text, width, s); }
  const t = el('text', { x: f(x), y: f(y), 'font-size': f(s), 'text-anchor': anchor, class: cls }, svg);
  lines.forEach((ln, i) => { const sp = el('tspan', { x: f(x), dy: i === 0 ? f(s * 0.36) : f(s * lh) }, t); sp.textContent = ln; });
  t.lineCount = lines.length; t.size = s;
  return t;
}

// ------------------------------------------------------------------ choice figures (layout "triple": hanging crystals)
// The crystal itself is 3D (gate.js builds it from svg.tri): a dark edge 2.4 cm outside the outline, an
// ivory rim 5 cm inside it, a gold cap on the top corner and a chain straight up from there.
const EDGE_OUT = 2.4, RIM_IN = 5, CHAIN_R = 5.2, CAP_R = 5.6, CARD_M = 6;
const toSvg = (k) => (q) => [q[0] * k, -q[1] * k];
/** the crystal's outline, cap and chain as collision parts (not drawn when bare) */
function crystalParts(p, bare) {
  const apex = p[2], out = offsetTri(p, -EDGE_OUT);
  return [
    ...(bare ? [] : [OP.poly(p)]),
    OP.ring(out, 0), // the dark outer edge
    OP.seg(apex, apex, CAP_R), // the gold cap
    OP.seg(apex, [apex[0], apex[1] - 600], CHAIN_R, true), // the chain up to the beam
  ];
}
const LAYOUTS = new Map(); // both gate.js (the crystal) and the overlay (the ink) ask for the same layout
function cached(key, solve) { if (!LAYOUTS.has(key)) LAYOUTS.set(key, solve()); return LAYOUTS.get(key); }

/** side-length triangle at one label size: true proportions, each length outside its own side (null: no fit) */
function triLayout(tri, unit, W, H, bare, size) {
  return cached(JSON.stringify(['tri', tri, unit, W, H, bare, size]), () => {
    const [base, left, right] = tri.slice().sort((p, q) => q - p); // longest side on the base: a steady hang
    const v = triFromSides(right, left, base); // a = BC (right), b = CA (left), c = AB (base)
    const build = (k) => {
      const p = v.map(toSvg(k)), c0 = centroid(p), sides = [[p[0], p[1]], [p[2], p[0]], [p[1], p[2]]];
      const labels = [[0, base], [1, left], [2, right]].map(([i, n]) => ({ ...labMeasure(n, unit, size), gens: [genSide(sides[i][0], sides[i][1], c0, EDGE_OUT)], ok: okSide(sides, i) }));
      return { p, ops: crystalParts(p, bare), labels, hl: [{ key: 'sides', ops: [OP.poly(p, 'hl-stroke')] }] };
    };
    return fitScale(build, W - 2 * CARD_M, H - 2 * CARD_M, { wH: 1.6, wV: 0.3 });
  });
}
/** Angle triangles (gate 2): each stands upright, its longest side a level base and its largest angle on top (it
 *  hangs from that corner). Every corner has the same mark: a shaded wedge with an arc on its edge (one radius for
 *  all), so the mark meets both sides. One rule for every triangle: the top value sits inside, just past its arc;
 *  each base value sits under the base at its own corner's end (its outer edge level with the corner), so it is
 *  read with that corner and never drifts toward the next crystal. null: no fit. */
const NARROW = 45, CL = 5.5, CL_L = 16; // clearances: label to crystal / arc, label to label (well apart: no doubt whose)
function uprightTri(angles, b) {
  const top = angles.indexOf(Math.max(...angles)), rest = [0, 1, 2].filter((i) => i !== top).sort((m, n) => angles[m] - angles[n]);
  const [al, ar] = rest.map((i) => angles[i] * Math.PI / 180), ax = b * Math.tan(ar) / (Math.tan(al) + Math.tan(ar));
  return { p: [[0, 0], [b, 0], [ax, -ax * Math.tan(al)]], A: [angles[rest[0]], angles[rest[1]], angles[top]] };
}
function angUpright(angles, b, size, bare, R, down = 0) {
  const { p, A } = uprightTri(angles, b), rim = offsetTri(p, RIM_IN), q = offsetTri(p, RIM_IN + 1), out = offsetTri(p, -EDGE_OUT);
  const parts = crystalParts(p, bare), rimSegs = opSegs(OP.ring(rim, 0)), outSegs = parts.flatMap(opSegs);
  const clear = (bx, segs) => segs.every((sg) => segBox(sg.a, sg.b, bx) >= CL + sg.w);
  const rot = (v, a) => [v[0] * Math.cos(a) - v[1] * Math.sin(a), v[0] * Math.sin(a) + v[1] * Math.cos(a)];
  const placed = [], hw = DUO.under / 2; // R: the one arc radius; each inside value sits just past its own arc
  const free = (bx) => placed.every((o) => boxBox(o.bx, bx) >= CL_L);
  for (const i of [2, 1, 0]) { // the top corner first (its value can only go inside: the chain is above it), then the wider base corner
    const L = lab(deg(A[i]), size), j = (i + 1) % 3, k = (i + 2) % 3;
    const u = norm(add(norm(sub(q[j], q[i])), norm(sub(q[k], q[i]))));
    let hit = null;
    if (i !== 2) { // a base corner: under the base, at this corner's end, clear of the crystal's dark edge
      const B = L.box, gap = CL + 0.8, y = EDGE_OUT + gap - B.t, left = p[i][0] < p[j === 2 ? k : j][0];
      const x = left ? p[i][0] - 3 - B.l : p[i][0] + 3 - B.r, bx = boxAt(B, x, y);
      if (clear(bx, outSegs) && free(bx)) hit = { ...L, x, y, bx, corner: i, out: true };
      if (!hit) return null;
      placed.push(hit); continue;
    }
    if (A[i] >= NARROW) { // inside: the nearest clear spot to the corner, on or near the bisector
      const cands = [];
      for (let dev = -12; dev <= 12; dev += 2) { // on the bisector if it can; turned off it only a little
        const v = rot(u, dev * Math.PI / 180);
        for (let d = 8; d < 400; d += 1) {
          const c = add(q[i], mul(v, d)), bx = boxAt(L.box, c[0], c[1]);
          if (!inPoly(c, rim)) break;
          if (ptBox(q[i], bx) >= R + CL + hw && corners(bx).every((z) => inPoly(z, rim)) && clear(bx, rimSegs)) { cands.push([d + 0.8 * Math.abs(dev), c, bx]); break; }
        }
      }
      cands.sort((m, n) => m[0] - n[0]);
      const ok = cands.find(([, , bx]) => free(bx));
      if (ok) hit = { ...L, x: ok[1][0], y: ok[1][1], bx: ok[2], corner: i, out: false };
    }
    if (!hit && i !== 2) { // outside, on the outward bisector, just clear of the crystal's dark edge (never the top corner:
      // the chain). down: turned that many degrees toward straight below the corner when the card has no room beside
      // it (past 90: tucked under the base, still beside its own corner)
      const w = mul(norm(add(norm(sub(p[j], p[i])), norm(sub(p[k], p[i])))), -1), a0 = Math.atan2(w[1], w[0]), sg = Math.sign(Math.PI / 2 - a0), D = Math.PI / 180;
      const a1 = down <= 90 ? a0 + sg * Math.min(Math.abs(Math.PI / 2 - a0), down * D) : Math.PI / 2 + sg * (down - 90) * D, v = [Math.cos(a1), Math.sin(a1)];
      for (let d = 4; d < 200 && !hit; d += 0.5) {
        const c = add(p[i], mul(v, d)), bx = boxAt(L.box, c[0], c[1]);
        if (corners(bx).some((z) => inPoly(z, out)) || out.some((z) => inBox(z, bx)) || !clear(bx, outSegs)) continue;
        if (free(bx)) hit = { ...L, x: c[0], y: c[1], bx, corner: i, out: true };
      }
    }
    if (!hit) return null;
    placed.push(hit);
  }
  const arcs = [0, 1, 2].map((i) => OP.arc(q[i], q[(i + 1) % 3], q[(i + 2) % 3], R, 'ink ink-duo'));
  const wedges = [0, 1, 2].map((i) => OP.wedge(q[i], q[(i + 1) % 3], q[(i + 2) % 3], R));
  const arcSegs = arcs.flatMap(opSegs);
  if (!placed.every((L) => clear(L.bx, arcSegs))) return null;
  const ops = [...parts, OP.ring(rim, 0), ...wedges, ...arcs];
  const fb = [Infinity, Infinity, -Infinity, -Infinity];
  for (const sg of ops.flatMap(opSegs)) if (!sg.nobox) for (const z of [sg.a, sg.b]) { fb[0] = Math.min(fb[0], z[0] - sg.w); fb[1] = Math.min(fb[1], z[1] - sg.w); fb[2] = Math.max(fb[2], z[0] + sg.w); fb[3] = Math.max(fb[3], z[1] + sg.w); }
  const U = fb.slice();
  for (const L of placed) { U[0] = Math.min(U[0], L.bx[0]); U[1] = Math.min(U[1], L.bx[1]); U[2] = Math.max(U[2], L.bx[2]); U[3] = Math.max(U[3], L.bx[3]); }
  return { sc: { p, ops, hl: [{ key: 'angles', ops: arcs.map((o) => ({ ...o, cls: 'hl-stroke' })) }] }, fb, placed, U, b, size };
}
const TRI_SIZES = [36, 33, 30, 27], ANG_SIZES = [24, 22];
const area = (p) => Math.abs((p[1][0] - p[0][0]) * (p[2][1] - p[0][1]) - (p[2][0] - p[0][0]) * (p[1][1] - p[0][1])) / 2;
/** the three crystals of a gate share one label size. Side lengths: the largest size at which all three fit.
 *  Angles: upright triangles (angUpright) with one base width and one label size, the biggest the cards allow. */
function choiceShape(svg, choice, set) {
  const W = svg.W, H = svg.H, bare = !!svg.bare, sib = (set || [choice]).filter((c) => (choice.tri ? c.tri : c.angles));
  if (choice.tri) {
    const size = cached(JSON.stringify(['triSize', sib, W, H, bare]), () => TRI_SIZES.find((s) => sib.every((c) => triLayout(c.tri, c.unit, W, H, bare, s))) || TRI_SIZES.at(-1));
    return drawShape(svg, triLayout(choice.tri, choice.unit, W, H, bare, size));
  }
  // angles: one label size for all three; the base widths as equal as the cards allow. A triangle with a value
  // outside needs room beside it, so its base is shorter; the others match it, or come as close as their own three
  // values inside allow (the smallest base at which they fit)
  const plan = cached(JSON.stringify(['angUp', sib, W, H, bare]), () => {
    const aw = W - 2 * CARD_M, ah = H - 2 * CARD_M, bMax = Math.floor(aw - 2 * EDGE_OUT);
    const fits = (r) => r && r.U[2] - r.U[0] <= aw && r.U[3] - r.U[1] <= ah;
    const order = sib.map((c, i) => i).sort((m, n) => sib[m].angles.filter((a) => a < NARROW).length - sib[n].angles.filter((a) => a < NARROW).length);
    // a value outside sits on its corner's outward bisector, or turned toward straight below the corner when the
    // card has no room beside it (the least turn that fits)
    const at = (c, b, size, R) => {
      for (const down of [0, 45, 90, 110, 125]) { const r = angUpright(c.angles, b, size, bare, R, down); if (fits(r)) return r; }
      return null;
    };
    for (const size of ANG_SIZES) {
      for (let b = bMax; b >= 130; b -= 4) { // one base width and one arc radius for all three: the biggest that fit
        for (const R of [24, 21, 18, 15]) {
          const rs = [];
          for (const i of order) { rs[i] = at(sib[i], b, size, R); if (!rs[i]) break; }
          if (order.every((i) => rs[i])) return sib.map((c, i) => ({ key: JSON.stringify(c.angles), r: rs[i] }));
        }
      }
    }
    return [];
  });
  const mine = plan.find((q) => q.key === JSON.stringify(choice.angles));
  return drawShape(svg, mine && mine.r);
}
function drawShape(svg, r) {
  if (!r) return svg;
  const [dx, dy] = render(svg, r, svg.W / 2, svg.H / 2);
  svg.tri = r.sc.p.map((q) => [q[0] + dx, q[1] + dy]);
  return svg;
}

// ------------------------------------------------------------------ main diagrams (layout "single")
// The board's gold frame (panel_board art, 9-slice) covers this much of the plaque's edge, in svg units
// (the board svg is drawn at 1/1.2 scale: 1 unit = 1.2 cm): sides and top 8.6 cm, bottom 9.8 cm.
const FRAME_IN = { x: 7.2, t: 7.2, b: 8.2 };
const FILL = 0.88; // figure + labels fill this share of the board's inner height (or width, whichever binds)
const S_NAME = 35, S_MEASURE = 30, S_VAR = 37, S_ANGLE = 30, S_POINT = 33; // label sizes, svg units
const sideLabels = (p, c0, defs) => { const sides = defs.map((d) => [d[0], d[1]]); return defs.map(([a, b, L], i) => ({ ...L, gens: [genSide(a, b, c0)], ok: okSide(sides, i) })); };

const DIAGRAMS = {
  /** right triangle with sides named A, B, C; B is opposite the right angle */
  hypotenuse: (k) => {
    const p = [[0, 0], [4, 0], [0, 3]].map(toSvg(k)), c0 = centroid(p), rs = Math.min(18, Math.max(12, 0.13 * (p[1][0] - p[0][0])));
    return {
      ops: [OP.poly(p), OP.right(p[0], p[1], p[2], rs)],
      labels: sideLabels(p, c0, [[p[0], p[2], lab(T('letter.0'), S_NAME, 'serif')], [p[1], p[2], lab(T('letter.1'), S_NAME, 'serif')], [p[0], p[1], lab(T('letter.2'), S_NAME, 'serif')]]),
      hl: [{ key: 'rightAngle', ops: [OP.right(p[0], p[1], p[2], rs, 'hl-stroke')] }, { key: 'sideB', ops: [OP.line(p[1], p[2], 'hl-stroke')] }],
    };
  },
  /** isosceles triangle: apex 40 deg, equal sloping sides (ticks), base angles x. The 40 deg apex is narrow (its
   *  value would fit inside only far down, nearer the base corners), so every value sits just outside its own
   *  corner, beside that corner's arc: 40 deg by the apex, each x by its base corner */
  isoscelesApex: (k) => {
    const p = triFromAngles(70, 70).map(toSvg(k)), rA = 28, rB = 20; // p0 left base, p1 right base, p2 apex
    return {
      ops: [OP.poly(p), OP.tick(p[0], p[2]), OP.tick(p[1], p[2]), OP.arc(p[2], p[0], p[1], rA), OP.arc(p[0], p[1], p[2], rB), OP.arc(p[1], p[2], p[0], rB)],
      labels: [
        { ...lab(deg(40), S_ANGLE), gens: [genVertex(p[2], -Math.PI / 3)], ok: okOutV(p, p[2], [p[0], p[1]]) },
        { ...lab(T('varX'), S_VAR, 'serif'), gens: [genVertex(p[0], Math.PI)], ok: okOutV(p, p[0], [p[1], p[2]]) },
        { ...lab(T('varX'), S_VAR, 'serif'), gens: [genMirror(1, p[2][0]), genVertex(p[1], 0)], ok: okOutV(p, p[1], [p[0], p[2]]) },
      ],
      hl: [{ key: 'ticks', ops: [OP.line(p[0], p[2], 'hl-stroke'), OP.line(p[1], p[2], 'hl-stroke')] },
        { key: 'baseAngles', ops: [OP.arc(p[0], p[1], p[2], rB, 'hl-stroke'), OP.arc(p[1], p[2], p[0], rB, 'hl-stroke')] }],
    };
  },
  /** equilateral triangle: one side 9 cm, matching ticks on all sides */
  equilateralTicks: (k) => {
    const p = triFromSides(1, 1, 1).map(toSvg(k)), c0 = centroid(p), sides = [[p[2], p[0]], [p[0], p[1]], [p[1], p[2]]];
    return {
      ops: [OP.poly(p), OP.tick(p[0], p[1]), OP.tick(p[1], p[2]), OP.tick(p[2], p[0])],
      // the length beside the left side: the board is wide and short, so it costs no height
      labels: [{ ...labMeasure(9, 'cm', S_MEASURE), gens: [genSide(p[2], p[0], c0)], ok: okSide(sides, 0) }],
      hl: [{ key: 'ticks', ops: [OP.poly(p, 'hl-stroke')] }],
    };
  },
  /** Gate 6: A(0,0), B(0,2), D(sqrt3,1), C(2sqrt3,0). Right angle at A; AB = BD = AD; x = angle DAC */
  rightSplit: (k) => {
    const r3 = Math.sqrt(3), [a, b, d, c] = [[0, 0], [0, 2], [r3, 1], [2 * r3, 0]].map(toSvg(k));
    const AD = 2 * k, box = Math.min(16, Math.max(10, AD * 0.11)), rX = AD * 0.36, tri = [a, b, c];
    const pt = (i, v, pref, others) => ({ ...lab(T('point.' + i), S_POINT, 'serif'), gens: [genVertex(v, pref)], ok: okOutV(tri, v, others) });
    return {
      ops: [OP.poly(tri), OP.line(a, d), OP.right(a, c, b, box), OP.tick(a, b), OP.tick(b, d), OP.tick(a, d), OP.arc(a, c, d, rX)],
      labels: [
        // x: inside angle DAC, just beyond its arc
        { ...lab(T('varX'), S_VAR, 'serif'), gens: [genAngle(a, c, d, [a, c, d], rX)], ok: (bx, q) => len(sub(q, a)) < len(sub(q, c)) },
        pt(3, d, -Math.PI / 3, [a, b, c]), pt(0, a, Math.PI * 0.75, [b, c, d]), pt(1, b, Math.PI, [a, c, d]), pt(2, c, 0, [a, b, d]),
      ],
      hl: [{ key: 'abd', ops: [{ ...OP.poly([a, b, d], 'hl-fill') }, OP.poly([a, b, d], 'hl-stroke')] }, { key: 'rightAngle', ops: [OP.right(a, c, b, box, 'hl-stroke')] }],
    };
  },
  /** right triangle legs 6 cm and 8 cm, hypotenuse x */
  pythagorasHyp: (k) => {
    const p = [[0, 0], [8, 0], [0, 6]].map(toSvg(k)), c0 = centroid(p), rs = 15;
    return {
      ops: [OP.poly(p), OP.right(p[0], p[1], p[2], rs)],
      labels: sideLabels(p, c0, [[p[1], p[2], lab(T('varX'), S_VAR, 'serif')], [p[0], p[2], labMeasure(6, 'cm', S_MEASURE)], [p[0], p[1], labMeasure(8, 'cm', S_MEASURE)]]),
      hl: [{ key: 'legs', ops: [OP.line(p[0], p[1], 'hl-stroke'), OP.line(p[0], p[2], 'hl-stroke')] }, { key: 'rightAngle', ops: [OP.right(p[0], p[1], p[2], rs, 'hl-stroke')] }],
    };
  },
  /** right triangle: one leg 5 cm, hypotenuse 13 cm, the other leg x (= 12 cm, drawn to scale) */
  pythagorasLeg: (k) => {
    const p = [[0, 0], [12, 0], [0, 5]].map(toSvg(k)), c0 = centroid(p), rs = 14;
    return {
      ops: [OP.poly(p), OP.right(p[0], p[1], p[2], rs)],
      labels: sideLabels(p, c0, [[p[1], p[2], labMeasure(13, 'cm', S_MEASURE)], [p[0], p[2], labMeasure(5, 'cm', S_MEASURE)], [p[0], p[1], lab(T('varX'), S_VAR, 'serif')]]),
      hl: [{ key: 'legs', ops: [OP.line(p[0], p[1], 'hl-stroke'), OP.line(p[0], p[2], 'hl-stroke')] }, { key: 'hyp', ops: [OP.line(p[1], p[2], 'hl-stroke')] }],
    };
  },
};

// ---- the board's look: thick warm-gold lines with a soft glow in the god's own gem colour; ivory values with a dark
// halo (the god's dark tone); the second hint lights parts in a broad band of the gem colour, under the gold
const BOARD = { main: 5, mark: 3.8, halo: 5, hl: 13, gold: '#ffd98a' };
const HALO_PAD = BOARD.halo / 2 + 0.3; // a value's ink box includes its halo
const hex = (c) => '#' + (c >>> 0).toString(16).padStart(6, '0');
const towardWhite = (c, k) => { const m = (v) => Math.round(v + (255 - v) * k); return (m((c >> 16) & 255) << 16) | (m((c >> 8) & 255) << 8) | m(c & 255); };
const rgba = (c, a) => `rgba(${(c >> 16) & 255}, ${(c >> 8) & 255}, ${c & 255}, ${a})`;
const plen = (pts) => pts.reduce((s, q, i) => (i ? s + len(sub(q, pts[i - 1])) : 0), 0);
let boardN = 0; // unique ids for each board's filters
/** the board's parts at their drawn widths (labels with their halo), so the layout keeps them clear */
const boardBuild = (build) => (k) => {
  const sc = build(k);
  sc.ops.forEach((o) => { o.w = (o.k === 'poly' || o.k === 'line' ? BOARD.main : BOARD.mark) / 2; });
  sc.labels.forEach((L) => { L.pad = HALO_PAD; L.box = inkBox(L.parts, L.size, L.font, HALO_PAD); });
  return sc;
};
/** draw a solved board figure centred on (cx, cy). svg.anim lists its parts for the "god builds it" reveal
 *  (gateui.buildDiagram): the edges in tracing order, the marks, the values, the spark, the sparkles and the pulse */
function renderBoard(svg, r, cx, cy, theme) {
  const dx = cx - (r.U[0] + r.U[2]) / 2, dy = cy - (r.U[1] + r.U[3]) / 2, id = 'pbd' + (++boardN);
  const gem = theme ? theme.gem : 0xe9a21b, gemS = hex(gem), light = hex(towardWhite(gem, 0.55));
  const reg = { filterUnits: 'userSpaceOnUse', x: f(-dx - 40), y: f(-dy - 40), width: f(svg.W + 80), height: f(svg.H + 80) };
  const defs = el('defs', {}, svg);
  const glow = el('filter', { id: id + 'g', ...reg }, defs); // the lines' soft gem-coloured glow
  el('feGaussianBlur', { in: 'SourceAlpha', stdDeviation: 2.6, result: 'b' }, glow);
  el('feFlood', { 'flood-color': gemS, 'flood-opacity': 0.9 }, glow);
  el('feComposite', { in2: 'b', operator: 'in', result: 'c' }, glow);
  const gm = el('feMerge', {}, glow); el('feMergeNode', { in: 'c' }, gm); el('feMergeNode', { in: 'SourceGraphic' }, gm);
  const blur = el('filter', { id: id + 'p', ...reg }, defs); // the closing pulse
  el('feGaussianBlur', { stdDeviation: 4.5 }, blur);
  const sg = el('radialGradient', { id: id + 's' }, defs); // the spark
  [[0, '#ffffff', 1], [0.3, BOARD.gold, 0.95], [1, gemS, 0]].forEach(([o, c, a]) => el('stop', { offset: o, 'stop-color': c, 'stop-opacity': a }, sg));

  const g = el('g', { transform: `translate(${f(dx)} ${f(dy)})` }, svg);
  // the second hint's bands (gateui.highlight lights them), under everything
  (r.sc.hl || []).forEach(({ key, ops }) => {
    const H = hl(g, key);
    ops.forEach((o) => drawOp(H, o, /hl-fill/.test(o.cls) ? `fill: ${rgba(towardWhite(gem, 0.2), 0.38)}` : `stroke: ${hex(towardWhite(gem, 0.2))}; stroke-width: ${BOARD.hl}px`));
  });
  const pulse = el('g', { class: 'dg-fx', filter: `url(#${id}p)`, opacity: 0 }, g);
  const ink = el('g', { filter: `url(#${id}g)` }, g);
  const labs = el('g', {}, g), fx = el('g', { class: 'dg-fx' }, g);
  const anim = { main: [], marks: [], labels: [], pulse };
  const stroke = (w) => `stroke: ${BOARD.gold}; stroke-width: ${w}px`, pulseStyle = (w) => `stroke: ${light}; stroke-width: ${w + 3}px`;
  for (const o of r.sc.ops) {
    if (o.k === 'poly' || o.k === 'line') { // each edge on its own, in order round the figure: the spark traces them one by one
      const pts = o.k === 'poly' ? [...o.pts, o.pts[0]] : [o.a, o.b];
      for (let i = 1; i < pts.length; i++) {
        const [e] = drawOp(ink, OP.line(pts[i - 1], pts[i]), stroke(BOARD.main));
        anim.main.push({ el: e, a: pts[i - 1], b: pts[i], len: len(sub(pts[i], pts[i - 1])) });
        drawOp(pulse, OP.line(pts[i - 1], pts[i]), pulseStyle(BOARD.main));
      }
    } else if (o.k !== 'seg' && o.k !== 'ring') {
      const els = drawOp(ink, { ...o, cls: 'ink' }, stroke(BOARD.mark));
      const lens = o.k === 'tick' ? tickLines(o.a, o.b, o.n, o.size).map(([a, b]) => len(sub(b, a))) : [plen(o.k === 'arc' ? arcPts(o.v, o.a, o.b, o.r) : rightPts(o.v, o.a, o.b, o.s))];
      anim.marks.push(els.map((e, i) => ({ el: e, len: lens[i] })));
      drawOp(pulse, { ...o, cls: 'ink' }, pulseStyle(BOARD.mark));
    }
  }
  for (const L of r.placed) {
    const lg = el('g', {}, labs), t = drawLab(lg, L);
    t.setAttribute('style', `fill: #fffaf0; stroke: var(--ink-dark, #04302b); stroke-width: ${BOARD.halo}px; paint-order: stroke fill; stroke-linejoin: round`);
    const star = el('path', { d: 'M0,-10 L2.2,-2.2 L10,0 L2.2,2.2 L0,10 L-2.2,2.2 L-10,0 L-2.2,-2.2 Z', fill: '#fff8e0', opacity: 0 }, fx);
    anim.labels.push({ g: lg, x: L.x, y: L.y, star, sx: L.bx[2] + 4, sy: L.bx[1] - 1 }); // its sparkle twinkles at the top corner
  }
  const spark = el('g', { opacity: 0 }, fx);
  el('circle', { r: 20, fill: `url(#${id}s)` }, spark); el('circle', { r: 4.6, fill: '#ffffff' }, spark);
  anim.spark = spark;
  svg.anim = anim;
  return [dx, dy];
}

/** the board diagram. opts.theme: the gate's god (gem / dark colours) */
export function drawDiagram(id, w, h, opts = {}) {
  const svg = svgFor(w, h), build = DIAGRAMS[id];
  if (!build) return svg;
  const x0 = FRAME_IN.x, y0 = FRAME_IN.t, x1 = svg.W - FRAME_IN.x, y1 = svg.H - FRAME_IN.b;
  const r = fitScale(boardBuild(build), (x1 - x0) * FILL, (y1 - y0) * FILL, { wH: 0.4, wV: 2 });
  if (r) renderBoard(svg, r, (x0 + x1) / 2, (y0 + y1) / 2, opts.theme);
  return svg;
}

/** choice plaque content: figure, value or label. opts.bare: labels only (the shape is the 3D crystal);
 *  opts.set: all the gate's choices (the crystals share one label size) */
export function drawChoice(choice, w, h, index, opts = {}) {
  const svg = svgFor(w, h);
  svg.bare = !!opts.bare; // labels only: the shape itself is the 3D crystal
  if (choice.tri || choice.angles) choiceShape(svg, choice, opts.set); // opts.set: the gate's three choices
  else {
    const text = choice.key ? T(choice.key) : choice.unit === 'deg' ? deg(choice.value) : choice.unit === 'cm' ? cm(choice.value) : String(choice.value);
    label(svg, [svg.W / 2, svg.H / 2 + 1], text, Math.min(svg.H * 0.56, svg.W * 0.96 / Math.max(3, text.length * 0.56), 56), 'ink-text');
  }
  void index; // no letter marks: each plaque sits directly above its disc
  return svg;
}

/** plain text label for a choice (screen readers, captions) */
export function choiceText(choice) {
  if (choice.key) return T(choice.key);
  if (choice.tri) return choice.tri.map((n) => cm(n)).join(', ');
  if (choice.angles) return choice.angles.map((n) => deg(n)).join(', ');
  return choice.unit === 'deg' ? deg(choice.value) : choice.unit === 'cm' ? cm(choice.value) : String(choice.value);
}

export { el };
