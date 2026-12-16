// =====================================================================
// DIAGRAMS - exact vector maths drawn as SVG for the ivory plaques of each gate.
// Every figure is computed from its true geometry (lengths, angles, coordinates), then fitted to the
// plaque. Units are plaque centimetres (viewBox = plaque size x 100). All words come from T().
// Parts the second hint lights up are drawn twice: once as ink, once in a hidden .hl group.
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
const centroid = (pts) => mul(pts.reduce((s, p) => add(s, p), [0, 0]), 1 / pts.length);

/** a new svg sized to a plaque (w, h in metres) */
export function svgFor(w, h) {
  const W = Math.round(w * 100), H = Math.round(h * 100);
  const s = el('svg', { viewBox: `0 0 ${W} ${H}`, 'aria-hidden': 'true', focusable: 'false' });
  s.W = W; s.H = H;
  return s;
}

/** fit math-space points (y up) into a box (y down) keeping proportions */
function fit(pts, box, pad) {
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const bw = box.w - pad.l - pad.r, bh = box.h - pad.t - pad.b;
  const k = Math.min(bw / (x1 - x0 || 1), bh / (y1 - y0 || 1));
  const ox = box.x + pad.l + (bw - (x1 - x0) * k) / 2, oy = box.y + pad.t + (bh - (y1 - y0) * k) / 2;
  const map = (p) => [ox + (p[0] - x0) * k, oy + (y1 - p[1]) * k];
  return { map, k };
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

// ------------------------------------------------------------------ marks
function tick(g, a, b, n = 1, size = 7, cls = 'ink') {
  const m = mid(a, b), d = norm(sub(b, a)), nrm = [-d[1], d[0]];
  for (let i = 0; i < n; i++) {
    const o = add(m, mul(d, (i - (n - 1) / 2) * 5));
    el('line', { x1: f(o[0] - nrm[0] * size), y1: f(o[1] - nrm[1] * size), x2: f(o[0] + nrm[0] * size), y2: f(o[1] + nrm[1] * size), class: cls }, g);
  }
}
function rightAngle(g, v, a, b, s = 11, cls = 'ink ink-soft') {
  const u = norm(sub(a, v)), w = norm(sub(b, v));
  const p1 = add(v, mul(u, s)), p2 = add(p1, mul(w, s)), p3 = add(v, mul(w, s));
  return el('polyline', { points: P([p1, p2, p3]), class: cls }, g);
}
function arc(g, v, a, b, r, cls = 'ink ink-soft') {
  const u = norm(sub(a, v)), w = norm(sub(b, v));
  const p1 = add(v, mul(u, r)), p2 = add(v, mul(w, r));
  const cross = u[0] * w[1] - u[1] * w[0];
  return el('path', { d: `M${f(p1[0])},${f(p1[1])} A${f(r)},${f(r)} 0 0 ${cross > 0 ? 1 : 0} ${f(p2[0])},${f(p2[1])}`, class: cls }, g);
}
/** approximate ink box of a label (Nunito 800 / serif): half width, half height */
const textHalf = (text, size) => [String(text).length * size * 0.29 + 2, size * 0.5 + 1];
/** distance from a line through `o` with unit normal `n` that clears a label box of half extents hw, hh */
const clearance = (n, hw, hh, gap) => Math.abs(n[0]) * hw + Math.abs(n[1]) * hh + gap;
/** label inside an angle at vertex v, along the bisector, pushed in until its box clears both arms and the arc */
function angleLabel(g, v, a, b, text, dist, size, cls = 'ink-text', arcR = 0) {
  const u = norm(sub(a, v)), w = norm(sub(b, v)), bis = norm(add(u, w));
  const [hw, hh] = textHalf(text, size), half = Math.acos(Math.max(-1, Math.min(1, u[0] * w[0] + u[1] * w[1]))) / 2;
  const need = Math.max(...[u, w].map((e) => clearance([-e[1], e[0]], hw, hh, 3) / Math.max(0.2, Math.sin(half))));
  const d = Math.max(dist, need, arcR + clearance(bis, hw, hh, 3));
  return label(g, add(v, mul(bis, d)), text, size, cls);
}
function label(g, p, text, size, cls = 'ink-text', anchor = 'middle') {
  const t = el('text', { x: f(p[0]), y: f(p[1]), 'font-size': f(size), 'text-anchor': anchor, 'dominant-baseline': 'central', class: cls }, g);
  t.textContent = text;
  return t;
}
/** a measurement: the number big, its unit smaller (from the localized unit pattern, e.g. "{n} cm") */
function measureParts(n, unit) {
  if (unit !== 'cm') return [String(n), ''];
  const s = cm('\u0001'), i = s.indexOf('\u0001');
  return i < 0 ? [cm(n), ''] : [s.slice(0, i) + n, s.slice(i + 1)];
}
const UNIT_K = 0.6;
const adv = (str) => [...String(str)].reduce((w, c) => w + (c === ' ' ? 0.26 : c === '.' || c === ',' ? 0.27 : c === '°' ? 0.4 : /[0-9]/.test(c) ? 0.57 : 0.56), 0); // Nunito 800, in em
const measureHalf = (n, unit, size) => { const [a, b] = measureParts(n, unit); return [(adv(a) * size + adv(b) * size * UNIT_K) / 2 + 1.5, size * 0.46 + 1]; };
function measureLabel(g, p, n, unit, size, cls = 'ink-text') {
  const [a, b] = measureParts(n, unit);
  const t = el('text', { x: f(p[0]), y: f(p[1]), 'font-size': f(size), 'text-anchor': 'middle', 'dominant-baseline': 'central', class: cls }, g);
  const ta = el('tspan', {}, t); ta.textContent = a;
  if (b) { const tb = el('tspan', { 'font-size': f(size * UNIT_K) }, t); tb.textContent = b; }
  return t;
}
/** where a measurement label sits outside side a-b (away from the centroid c0): [x0, y0, x1, y1] and its centre */
function measureBox(a, b, c0, n, unit, size, off) {
  const m = mid(a, b), d = norm(sub(b, a)); let nn = [-d[1], d[0]];
  if ((m[0] - c0[0]) * nn[0] + (m[1] - c0[1]) * nn[1] < 0) nn = mul(nn, -1);
  const [hw, hh] = measureHalf(n, unit, size), p = add(m, mul(nn, clearance(nn, hw, hh, Math.max(5, off * 0.45))));
  return { box: [p[0] - hw, p[1] - hh, p[0] + hw, p[1] + hh], p };
}
/** side label: outside the triangle at the side's midpoint */
function sideLabel(g, a, b, c0, text, size, off = 13, cls = 'ink-text') {
  const m = mid(a, b), d = norm(sub(b, a)); let n = [-d[1], d[0]];
  if ((m[0] - c0[0]) * n[0] + (m[1] - c0[1]) * n[1] < 0) n = mul(n, -1);
  const [hw, hh] = textHalf(text, size);
  const p = add(m, mul(n, clearance(n, hw, hh, Math.max(5, off * 0.45))));
  return label(g, p, text, size, cls);
}
/** where sideLabel would put its box (for fitting) */
function sideBox(a, b, c0, text, size, off = 13) {
  const m = mid(a, b), d = norm(sub(b, a)); let n = [-d[1], d[0]];
  if ((m[0] - c0[0]) * n[0] + (m[1] - c0[1]) * n[1] < 0) n = mul(n, -1);
  const [hw, hh] = textHalf(text, size), p = add(m, mul(n, clearance(n, hw, hh, Math.max(5, off * 0.45))));
  return [p[0] - hw, p[1] - hh, p[0] + hw, p[1] + hh];
}
function poly(g, pts, cls = 'ink') { return el('polygon', { points: P(pts), class: cls }, g); }
function line(g, a, b, cls = 'ink') { return el('line', { x1: f(a[0]), y1: f(a[1]), x2: f(b[0]), y2: f(b[1]), class: cls }, g); }
function hl(svg, key) { const g = el('g', { class: 'hl', 'data-hl': key }, svg); return g; }

const cm = (n) => T('unitCm', { n });
const deg = (n) => T('unitDeg', { n });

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

// ------------------------------------------------------------------ choice figures (layout "triple")
/** triangle with side labels, true proportions. tri = [a, b, c] lengths */
function choiceTri(svg, tri, unit) {
  const [s1, s2, s3] = tri;
  // put the longest side on the base for a stable look
  const order = [s1, s2, s3].sort((p, q) => q - p);
  const base = order[0], left = order[1], right = order[2];
  const v = triFromSides(right, left, base); // a = BC (right), b = CA (left), c = AB (base)
  // big, readable numbers; the figure fills the card, refitted until every label sits on the flat face
  const size = Math.round(Math.min(svg.W, svg.H) * 0.165), M = Math.round(Math.min(svg.W, svg.H) * 0.07);
  const sides = [[0, 1, base, 10], [2, 0, left, 6], [1, 2, right, 6]];
  const pad = svg.bare ? { l: svg.W * 0.2, r: svg.W * 0.2, t: svg.H * 0.05, b: svg.H * 0.17 } : { l: M, r: M, t: M, b: M };
  let p, c0, L;
  for (let it = 0; it < (svg.bare ? 1 : 10); it++) {
    const { map } = fit(v, { x: 0, y: 0, w: svg.W, h: svg.H }, pad);
    p = v.map(map); c0 = centroid(p);
    L = sides.map(([i, j, n, off]) => measureBox(p[i], p[j], c0, n, unit, size, off));
    const boxes = L.map((q) => q.box);
    const over = { l: M - Math.min(...boxes.map((q) => q[0])), t: M - Math.min(...boxes.map((q) => q[1])), r: Math.max(...boxes.map((q) => q[2])) - (svg.W - M), b: Math.max(...boxes.map((q) => q[3])) - (svg.H - M) };
    let done = true;
    for (const k of ['l', 'r', 't', 'b']) if (over[k] > 0.5) { pad[k] += over[k] + 1; done = false; }
    if (done) break;
  }
  const g = el('g', { class: 'fig-big' }, svg);
  svg.tri = p;
  if (!svg.bare) poly(g, p);
  sides.forEach(([, , n], k) => measureLabel(g, L[k].p, n, unit, size));
  const H = hl(svg, 'sides');
  poly(H, p, 'hl-stroke');
  return svg;
}
/** triangle drawn with its true angles, labelled at each vertex. A label sits inside its angle when its
 *  box fits there without touching an arm or another label; otherwise just outside the vertex. The figure
 *  is refitted until every label is on the plaque. */
/** labels for a bare (3D crystal) angle triangle: every label at the free spot inside the triangle closest to
 *  its own corner, clear of all three arcs and of the other labels; the most cramped corner is placed first.
 *  Returns the placements, or null when one does not fit at this size. */
function bareLabels(q, corners, sz, inTri, hit) {
  const xs = q.map((a) => a[0]), ys = q.map((a) => a[1]), step = 2;
  const info = corners.map(([i, j, k, a]) => {
    const text = deg(a), hw = adv(text) * sz / 2 + 2, hh = sz * 0.46 + 1, r = a > 70 ? 15 : 19;
    const u = norm(sub(q[j], q[i])), w = norm(sub(q[k], q[i])), bis = norm(add(u, w));
    return { i, j, k, a, text, hw, hh, r, bis };
  });
  const gap = (c, o, V, r) => { const dx = Math.max(c[0] - o.hw - V[0], 0, V[0] - c[0] - o.hw), dy = Math.max(c[1] - o.hh - V[1], 0, V[1] - c[1] - o.hh); return Math.hypot(dx, dy) - (r + 3); };
  const boxOf = (c, o) => [c[0] - o.hw, c[1] - o.hh, c[0] + o.hw, c[1] + o.hh];
  const inside = (bx) => [[bx[0], bx[1]], [bx[2], bx[1]], [bx[0], bx[3]], [bx[2], bx[3]]].every((pt) => inTri(pt, q));
  const cands = (o, placed) => { const out = [];
    for (let y = Math.min(...ys); y <= Math.max(...ys); y += step) for (let x = Math.min(...xs); x <= Math.max(...xs); x += step) {
      const c = [x, y], bx = boxOf(c, o);
      if (!inside(bx) || info.some((e) => gap(c, o, q[e.i], e.r) < 0) || placed.some((pp) => hit(pp.box, bx))) continue;
      const d = sub(c, q[o.i]), along = d[0] * o.bis[0] + d[1] * o.bis[1], off = Math.abs(d[0] * o.bis[1] - d[1] * o.bis[0]);
      const own = Math.hypot(d[0], d[1]);
      if (info.some((e) => e.i !== o.i && Math.hypot(c[0] - q[e.i][0], c[1] - q[e.i][1]) < own * 1.12)) continue; // must read as its own corner's
      out.push([Math.hypot(d[0], d[1]) + off * 0.35 + (along < 0 ? 999 : 0), c, bx]);
    } return out; };
  const order = info.slice().sort((m, n) => cands(m, []).length - cands(n, []).length);
  const placed = [];
  for (const o of order) {
    const cs = cands(o, placed); if (!cs.length) return null;
    cs.sort((m, n) => m[0] - n[0]); const [, c, box] = cs[0];
    placed.push({ i: o.i, j: o.j, k: o.k, r: o.r, text: o.text, c, box });
  }
  return corners.map(([i]) => placed.find((pp) => pp.i === i));
}

function choiceAngles(svg, angles) {
  // the largest angle at the apex (the same triangle, turned so its longest side is the base: a steady hang)
  const top = angles.indexOf(Math.max(...angles)), [A, B] = angles.filter((_, i) => i !== top), C = angles[top];
  const v = triFromAngles(A, B), size = Math.round(Math.min(svg.W, svg.H) * (svg.bare ? 0.12 : 0.15)), M = Math.round(Math.min(svg.W, svg.H) * 0.08);
  const inTri = (q, T) => { const s0 = Math.sign((T[1][0] - T[0][0]) * (T[2][1] - T[0][1]) - (T[1][1] - T[0][1]) * (T[2][0] - T[0][0]));
    for (let i = 0; i < 3; i++) { const a = T[i], b = T[(i + 1) % 3]; if (Math.sign((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0])) !== s0) return false; } return true; };
  const hit = (P, Q) => P[0] < Q[2] && Q[0] < P[2] && P[1] < Q[3] && Q[1] < P[3];
  const pad = svg.bare ? { l: svg.W * 0.08, r: svg.W * 0.08, t: svg.H * 0.08, b: svg.H * 0.06 } : { l: M, r: M, t: M, b: M };
  // bare (a 3D crystal under the overlay): its ivory rim runs ~5 units inside the outline, so the arcs and
  // labels work from the inner corners; labels shrink a step at a time until all three sit inside
  const inset = (P, d) => P.map((a, i) => { const u = norm(sub(P[(i + 1) % 3], a)), w = norm(sub(P[(i + 2) % 3], a)), bis = norm(add(u, w));
    const half = Math.acos(Math.max(-1, Math.min(1, u[0] * w[0] + u[1] * w[1]))) / 2; return add(a, mul(bis, d / Math.max(0.2, Math.sin(half)))); });
  if (svg.bare) { // a hanging crystal: hang it from whichever corner lets all three labels sit inside at full size
    const tops = [0, 1, 2].sort((m, n) => angles[n] - angles[m]); // the largest angle on top first (the steadiest look)
    for (const kz of [1, 0.92, 0.85]) for (const t of tops) {
      const [a0, a1] = angles.filter((_, i) => i !== t), a2 = angles[t], vv = triFromAngles(a0, a1);
      const pp = vv.map(fit(vv, { x: 0, y: 0, w: svg.W, h: svg.H }, pad).map), qq = inset(pp, 6), s2 = Math.round(size * kz);
      const res = bareLabels(qq, [[0, 1, 2, a0], [1, 2, 0, a1], [2, 0, 1, a2]], s2, inTri, hit);
      if (!res) continue;
      const g = el('g', {}, svg), H = hl(svg, 'angles');
      svg.tri = pp;
      for (const o of res) { arc(g, qq[o.i], qq[o.j], qq[o.k], o.r); arc(H, qq[o.i], qq[o.j], qq[o.k], o.r, 'hl-stroke'); label(g, o.c, o.text, s2); }
      return svg;
    }
  }
  let p, q, place, sz = size;
  for (let it = 0; it < (svg.bare ? 1 : 8); it++) {
    const { map } = fit(v, { x: 0, y: 0, w: svg.W, h: svg.H }, pad);
    p = v.map(map); q = svg.bare ? inset(p, 6) : p;
    for (const kz of (svg.bare ? [1, 0.9, 0.8, 0.72, 0.64] : [1])) {
      sz = Math.round(size * kz); place = []; let allIn = true;
      if (svg.bare) { // search the inside for each label's nearest free spot to its own corner
        const res = bareLabels(q, [[0, 1, 2, A], [1, 2, 0, B], [2, 0, 1, C]], sz, inTri, hit);
        if (res) { place = res; break; }
        if (kz > 0.65) continue;
      }
      for (const [i, j, k, a] of [[0, 1, 2, A], [1, 2, 0, B], [2, 0, 1, C]]) {
        const r = a > 70 ? 15 : 19, text = deg(a), [hw, hh] = svg.bare ? [adv(text) * sz / 2 + 2, sz * 0.46 + 1] : textHalf(text, sz);
        const u = norm(sub(q[j], q[i])), w = norm(sub(q[k], q[i])), bis = norm(add(u, w)), half = Math.acos(Math.max(-1, Math.min(1, u[0] * w[0] + u[1] * w[1]))) / 2;
        const need = Math.max(r + clearance(bis, hw, hh, 3), ...[u, w].map((e) => clearance([-e[1], e[0]], hw, hh, 3) / Math.max(0.2, Math.sin(half))));
        // nearest point of a box to the vertex must stay outside the arc
        const gapToArc = (cc) => { const dx = Math.max(cc[0] - hw - q[i][0], 0, q[i][0] - cc[0] - hw), dy = Math.max(cc[1] - hh - q[i][1], 0, q[i][1] - cc[1] - hh); return Math.hypot(dx, dy) - (r + 4); };
        let dd = svg.bare ? r + 4 : need, c = add(q[i], mul(bis, dd)); // bare: start at the corner and walk in to the first clear spot
        for (let n = 0; n < 20 && gapToArc(c) < 0; n++) { dd += 2; c = add(q[i], mul(bis, dd)); }
        let box = [c[0] - hw, c[1] - hh, c[0] + hw, c[1] + hh];
        const fits = (bx) => [[bx[0], bx[1]], [bx[2], bx[1]], [bx[0], bx[3]], [bx[2], bx[3]]].every((pt) => inTri(pt, q)) && !place.some((o) => hit(o.box, bx));
        // on a big crystal: walk further in along the bisector until the label sits inside, clear of the others
        for (let n = 0; svg.bare && n < 50 && !fits(box); n++) { dd += 1.5; c = add(q[i], mul(bis, dd)); box = [c[0] - hw, c[1] - hh, c[0] + hw, c[1] + hh]; }
        if (!fits(box)) {
          allIn = false;
          // no room inside: sit right beside the vertex (base corners to the side; the apex beside it - a chain hangs above)
          const isApex = i === 2;
          c = isApex ? (svg.bare ? [p[i][0] + hw + 10, p[i][1] + hh * 0.6] : [p[i][0], p[i][1] - hh - 7]) : [p[i][0] + (p[i][0] < (p[0][0] + p[1][0]) / 2 ? -1 : 1) * (hw + 8), p[i][1] - hh * 0.15];
          box = [c[0] - hw, c[1] - hh, c[0] + hw, c[1] + hh];
        }
        place.push({ i, j, k, r, text, c, box });
      }
      if (allIn) break;
    }
    const bx = place.map((o) => o.box);
    const over = { l: M - Math.min(...bx.map((b) => b[0])), t: M - Math.min(...bx.map((b) => b[1])), r: Math.max(...bx.map((b) => b[2])) - (svg.W - M), b: Math.max(...bx.map((b) => b[3])) - (svg.H - M) };
    let done = true;
    for (const key of ['l', 'r', 't', 'b']) if (over[key] > 0.5) { pad[key] += over[key] + 1; done = false; }
    if (done) break;
  }
  const g = el('g', {}, svg);
  svg.tri = p;
  if (!svg.bare) poly(g, p);
  const H = hl(svg, 'angles');
  for (const o of place) {
    arc(g, q[o.i], q[o.j], q[o.k], o.r);
    arc(H, q[o.i], q[o.j], q[o.k], o.r, 'hl-stroke');
    label(g, o.c, o.text, sz);
  }
  return svg;
}

// ------------------------------------------------------------------ main diagrams (layout "single")
const DIAGRAMS = {
  /** right triangle with sides named A, B, C; B is opposite the right angle */
  hypotenuse(svg) {
    const v = [[0, 0], [4, 0], [0, 3]]; // right angle at v0
    const { map } = fit(v, { x: 0, y: 0, w: svg.W, h: svg.H }, { l: 40, r: 30, t: 24, b: 40 });
    const p = v.map(map), c0 = centroid(p), g = el('g', {}, svg);
    poly(g, p); rightAngle(g, p[0], p[1], p[2], 16);
    const s = 24;
    sideLabel(g, p[0], p[2], c0, T('letter.0'), s, 15, 'ink-serif');
    sideLabel(g, p[1], p[2], c0, T('letter.1'), s, 15, 'ink-serif');
    sideLabel(g, p[0], p[1], c0, T('letter.2'), s, 15, 'ink-serif');
    rightAngle(hl(svg, 'rightAngle'), p[0], p[1], p[2], 16, 'hl-stroke');
    line(hl(svg, 'sideB'), p[1], p[2], 'hl-stroke');
  },
  /** isosceles triangle: apex 40 deg, equal sloping sides (ticks), base angles x */
  isoscelesApex(svg) {
    const v = triFromAngles(70, 70);
    const { map } = fit(v, { x: 0, y: 0, w: svg.W, h: svg.H }, { l: 40, r: 40, t: 18, b: 22 });
    const p = v.map(map), g = el('g', {}, svg);
    poly(g, p);
    tick(g, p[0], p[2], 1); tick(g, p[1], p[2], 1);
    // a narrow triangle: 40 deg sits mid-way down inside; each x sits just outside its base corner (no crowding)
    const hT = Math.abs(p[0][1] - p[2][1]), L0 = p[0][0] < p[1][0] ? 0 : 1, R0 = 1 - L0;
    arc(g, p[2], p[0], p[1], 26); angleLabel(g, p[2], p[0], p[1], deg(40), Math.max(50, hT * 0.52), 19);
    arc(g, p[0], p[1], p[2], 20); arc(g, p[1], p[2], p[0], 20);
    label(g, [p[L0][0] - 22, p[L0][1] - 9], T('varX'), 22, 'ink-serif');
    label(g, [p[R0][0] + 22, p[R0][1] - 9], T('varX'), 22, 'ink-serif');
    const t = hl(svg, 'ticks'); line(t, p[0], p[2], 'hl-stroke'); line(t, p[1], p[2], 'hl-stroke');
    const b = hl(svg, 'baseAngles'); arc(b, p[0], p[1], p[2], 20, 'hl-stroke'); arc(b, p[1], p[2], p[0], 20, 'hl-stroke');
  },
  /** equilateral triangle: one side 9 cm, matching ticks on all sides */
  equilateralTicks(svg) {
    const v = triFromSides(1, 1, 1);
    const { map } = fit(v, { x: 0, y: 0, w: svg.W, h: svg.H }, { l: 44, r: 44, t: 18, b: 46 });
    const p = v.map(map), c0 = centroid(p), g = el('g', {}, svg);
    poly(g, p);
    tick(g, p[0], p[1], 1); tick(g, p[1], p[2], 1); tick(g, p[2], p[0], 1);
    sideLabel(g, p[0], p[1], c0, cm(9), 20, 16);
    const t = hl(svg, 'ticks'); poly(t, p, 'hl-stroke');
  },
  /** Gate 6: A(0,0), B(0,2), D(sqrt3,1), C(2sqrt3,0). Right angle at A; AB = BD = AD; x = angle DAC */
  rightSplit(svg) {
    const r3 = Math.sqrt(3);
    const A = [0, 0], B = [0, 2], D = [r3, 1], C = [2 * r3, 0];
    const { map, k } = fit([A, B, C, D], { x: 0, y: 0, w: svg.W, h: svg.H }, { l: 30, r: 30, t: 20, b: 24 });
    const a = map(A), b = map(B), c = map(C), d = map(D), g = el('g', {}, svg);
    // marks sized to the figure, kept apart: small right-angle box, ticks at the side midpoints, and the x arc
    // drawn beyond the tick on AD with its label out in the open part of the 30 degree wedge
    poly(g, [a, b, c]); line(g, a, d);
    const AD = 2 * k, box = Math.max(8, AD * 0.12), tk = Math.max(5, AD * 0.075);
    rightAngle(g, a, c, b, box);
    tick(g, a, b, 1, tk); tick(g, b, d, 1, tk); tick(g, a, d, 1, tk);
    arc(g, a, c, d, AD * 0.66); angleLabel(g, a, c, d, T('varX'), AD * 0.86, 19, 'ink-serif');
    const s = 18;
    label(g, add(a, [-13, 11]), 'A', s, 'ink-serif'); label(g, add(b, [-13, -6]), 'B', s, 'ink-serif');
    label(g, add(c, [12, 10]), 'C', s, 'ink-serif'); label(g, add(d, [9, -13]), 'D', s, 'ink-serif');
    const h1 = hl(svg, 'abd'); poly(h1, [a, b, d], 'hl-fill'); poly(h1, [a, b, d], 'hl-stroke');
    rightAngle(hl(svg, 'rightAngle'), a, c, b, box, 'hl-stroke');
  },
  /** right triangle legs 6 cm and 8 cm, hypotenuse x */
  pythagorasHyp(svg) {
    const v = [[0, 0], [8, 0], [0, 6]];
    const { map } = fit(v, { x: 0, y: 0, w: svg.W, h: svg.H }, { l: 54, r: 26, t: 20, b: 42 });
    const p = v.map(map), c0 = centroid(p), g = el('g', {}, svg);
    poly(g, p); rightAngle(g, p[0], p[1], p[2], 14);
    sideLabel(g, p[0], p[1], c0, cm(8), 20, 15);
    sideLabel(g, p[0], p[2], c0, cm(6), 20, 22);
    sideLabel(g, p[1], p[2], c0, T('varX'), 24, 14, 'ink-serif');
    const L = hl(svg, 'legs'); line(L, p[0], p[1], 'hl-stroke'); line(L, p[0], p[2], 'hl-stroke');
    rightAngle(hl(svg, 'rightAngle'), p[0], p[1], p[2], 14, 'hl-stroke');
  },
  /** right triangle: one leg 5 cm, hypotenuse 13 cm, the other leg x (= 12 cm, drawn to scale) */
  pythagorasLeg(svg) {
    const v = [[0, 0], [12, 0], [0, 5]];
    const { map } = fit(v, { x: 0, y: 0, w: svg.W, h: svg.H }, { l: 50, r: 22, t: 34, b: 44 });
    const p = v.map(map), c0 = centroid(p), g = el('g', {}, svg);
    poly(g, p); rightAngle(g, p[0], p[1], p[2], 13);
    sideLabel(g, p[0], p[1], c0, T('varX'), 24, 15, 'ink-serif');
    sideLabel(g, p[0], p[2], c0, cm(5), 20, 22);
    sideLabel(g, p[1], p[2], c0, cm(13), 20, 14);
    const L = hl(svg, 'legs'); line(L, p[0], p[1], 'hl-stroke'); line(L, p[0], p[2], 'hl-stroke');
    line(hl(svg, 'hyp'), p[1], p[2], 'hl-stroke');
  },
};

export function drawDiagram(id, w, h) {
  const svg = svgFor(w, h);
  if (DIAGRAMS[id]) DIAGRAMS[id](svg);
  return svg;
}

/** choice plaque content: figure, value or label */
export function drawChoice(choice, w, h, index, opts = {}) {
  const svg = svgFor(w, h);
  svg.bare = !!opts.bare; // labels only: the shape itself is the 3D crystal
  if (choice.tri) choiceTri(svg, choice.tri, choice.unit);
  else if (choice.angles) choiceAngles(svg, choice.angles);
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
