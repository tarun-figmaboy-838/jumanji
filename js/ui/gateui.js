// =====================================================================
// GATE UI - ink on the plaques of the current gate, plus keyboard/screen-reader handles for the discs.
// Each plaque gets an absolutely positioned SVG placed from its projected 3D corners (the camera is
// square to the door while stopped, so the plaque is an upright rectangle on screen: crisp vector ink).
// =====================================================================
import * as THREE from '../vendor/three/three.module.min.js';
import { svgFor, drawDiagram, drawChoice, textBlock, choiceText, el, wrap } from './diagrams.js';
import { tween, kill } from './motion.js';

const V = new THREE.Vector3();

export class GateUI {
  constructor(root, onChoose) {
    this.root = root;
    this.onChoose = onChoose;
    this.gate = null; this.items = []; this.buttons = []; this.visible = false;
    this.enabled = false;
  }

  mount(gate) {
    this.unmount();
    this.gate = gate;
    const L = gate.level, P = gate.plaques;
    const add = (id, svg) => {
      const d = document.createElement('div'); d.className = id === 'question' ? 'plq plq-jade' : 'plq plq-crystal'; d.appendChild(svg);
      this.root.appendChild(d);
      const it = { id, el: d, svg, w: -1, h: -1 }; this.items.push(it); return it;
    };
    // question plaque: question, given, and a note line (hints / worked explanation)
    const q = P.question, qs = svgFor(q.w, q.h);
    this.noteItem = null; this.noteShown = false;
    // the question alone, centred on the banner (the diagram carries every given fact)
    textBlock(qs, window.T(L.question), { x: qs.W / 2, y: qs.H / 2, width: qs.W - 64, size: 36, maxLines: 1, cls: 'ink-text ink-q' });
    this.noteEl = null;
    add('question', qs);

    if (L.diagram && P.diagram) { this.diagram = add('diagram', drawDiagram(L.diagram, P.diagram.w / 1.2, P.diagram.h / 1.2, { theme: gate.theme })); }
    this.choices = L.choices.map((c, i) => add('choice' + i, drawChoice(c, P['choice' + i].w, P['choice' + i].h, i, { bare: P['choice' + i].bare, set: L.choices })));
    // disc handles
    this.buttons = L.choices.map((c, i) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'disc-btn';
      b.setAttribute('aria-label', window.T('targetLabel', { letter: window.T('letter.' + i), choice: choiceText(c) }));
      b.setAttribute('aria-disabled', 'true');
      b.addEventListener('click', () => { if (this.enabled && !this.isGone(i)) this.onChoose(i, 'key'); });
      this.root.appendChild(b);
      return b;
    });
    // stones already shattered by a wrong answer stay gone (retry after the trap): no ink, no button
    this.choices.forEach((it, i) => { if (this.isGone(i)) { it.gone = true; this.buttons[i].hidden = true; } });
    this.root.hidden = false;
    if (gate.theme) this.root.style.setProperty('--ink-dark', '#' + gate.theme.dark.toString(16).padStart(6, '0')); // each god's gem: its own ink outline
    this.items.forEach((it) => { it.el.style.opacity = '0'; });
  }

  unmount() {
    if (this.build) { kill(this.build); this.build = null; }
    this.items.forEach((it) => { kill(it.el); it.el.remove(); });
    this.buttons.forEach((b) => b.remove());
    this.items = []; this.buttons = []; this.gate = null; this.visible = false; this.enabled = false; this.diagram = null;
    this.root.hidden = true;
  }

  /** place every plaque over its projected rectangle */
  layout(camera, W, H) {
    if (!this.gate) return;
    const proj = (p) => { V.copy(p).project(camera); return [(V.x + 1) / 2 * W, (1 - V.y) / 2 * H]; };
    for (const it of this.items) {
      const c = this.gate.plaqueCorners(it.id); if (!c) continue;
      const tl = proj(c[0]), tr = proj(c[1]), bl = proj(c[3]);
      // carried plaques (a swinging or floating crystal) can tilt: follow the top edge's angle
      const w = Math.max(1, Math.hypot(tr[0] - tl[0], tr[1] - tl[1])), h = Math.max(1, Math.hypot(bl[0] - tl[0], bl[1] - tl[1])), ang = Math.atan2(tr[1] - tl[1], tr[0] - tl[0]);
      if (Math.abs(w - it.w) > 0.4 || Math.abs(h - it.h) > 0.4) { it.el.style.width = w.toFixed(1) + 'px'; it.el.style.height = h.toFixed(1) + 'px'; it.w = w; it.h = h; }
      it.el.style.transform = `translate3d(${tl[0].toFixed(1)}px, ${tl[1].toFixed(1)}px, 0) rotate(${ang.toFixed(4)}rad)`;
    }
    this.buttons.forEach((b, i) => {
      const d = this.gate.discs[i], cw = this.gate.discWorld(i, new THREE.Vector3());
      const p = proj(cw), e = proj(cw.clone().add(new THREE.Vector3(d.r + 0.12, 0, 0).applyQuaternion(this.gate.group.quaternion)));
      const size = Math.max(44, Math.abs(e[0] - p[0]) * 2);
      b.style.width = b.style.height = size.toFixed(0) + 'px';
      b.style.transform = `translate3d(${(p[0] - size / 2).toFixed(1)}px, ${(p[1] - size / 2).toFixed(1)}px, 0)`;
    });
  }

  isGone(i) { const d = this.gate && this.gate.discs[i]; return !!(d && d.broken); }
  show(reduced) {
    this.visible = true;
    this.items.forEach((it, i) => { if ((it === this.noteItem && !this.noteShown) || it.gone) return; tween(it.el, { opacity: 1 }, { duration: reduced ? 0.01 : 0.45, delay: reduced ? 0 : i * 0.06, ease: 'power2.out' }); });
  }
  /** one plaque's ink fades in (the gate arrival shows them one by one, as each part appears) */
  showItem(id, reduced) {
    const it = this.items.find((x) => x.id === id); if (!it || it.gone) return;
    if (id === 'diagram' && this.buildDiagram(it, reduced)) return;
    tween(it.el, { opacity: 1 }, { duration: reduced ? 0.01 : 0.35, delay: reduced ? 0 : 0.08, ease: 'power2.out' });
  }
  /** the board's figure is built as if by the god's hand (about 1.25 s, on the game clock): a bright spark traces
   *  each edge in turn, leaving a glowing gold line; the ticks, arcs and right-angle mark draw in; the values pop in,
   *  each with a small sparkle; a soft glow runs over the whole figure and it settles. Only while the gate presents
   *  itself: on a Skip (the cue comes after the jump), a retry or with reduced motion the board simply shows, whole.
   *  Strokes draw with stroke-dashoffset; the spark, sparkles and values move by transform and opacity only. */
  buildDiagram(it, reduced) {
    const A = it.svg.anim, gate = this.gate;
    if (reduced || !A || !gate || !gate.asking || gate.presentDone) return false;
    if (this.build) kill(this.build);
    const st = this.build = { t: 0 }, END = 1.25, TRACE = 0.62;
    const seg = (t, a, b) => Math.min(1, Math.max(0, (t - a) / (b - a)));
    const out3 = (u) => 1 - (1 - u) ** 3, back = (u) => { const s = 2.2, v = u - 1; return 1 + (s + 1) * v ** 3 + s * v ** 2; };
    const total = A.main.reduce((s, m) => s + m.len, 0) || 1; let acc = 0; // the edges one after another, by length
    A.main.forEach((m) => { m.t0 = acc / total * TRACE; acc += m.len; m.t1 = acc / total * TRACE; });
    const markT = (i) => 0.5 + i * 0.05, labT = (i) => 0.72 + i * 0.06;
    const dash = (e, L, u) => {
      e.style.opacity = u > 0 ? '' : '0';
      if (u >= 1 || u <= 0) { e.style.strokeDasharray = ''; e.style.strokeDashoffset = ''; return; }
      e.style.strokeDasharray = `${L.toFixed(2)} ${(L + 4).toFixed(2)}`; e.style.strokeDashoffset = (L * (1 - u)).toFixed(2);
    };
    const xf = (x, y, s, r = 0) => `translate(${x.toFixed(2)} ${y.toFixed(2)}) rotate(${r.toFixed(1)}) scale(${s.toFixed(3)})`;
    const apply = (t) => {
      let head = null;
      for (const m of A.main) { const u = seg(t, m.t0, m.t1); dash(m.el, m.len, u); if (u > 0 && u < 1) head = [m.a[0] + (m.b[0] - m.a[0]) * u, m.a[1] + (m.b[1] - m.a[1]) * u]; }
      if (!head && t >= TRACE && A.main.length) head = A.main[A.main.length - 1].b;
      const sv = t < TRACE ? Math.min(1, t / 0.06) : 1 - seg(t, TRACE, TRACE + 0.12);
      A.spark.setAttribute('opacity', head ? sv.toFixed(3) : '0');
      if (head) A.spark.setAttribute('transform', xf(head[0], head[1], 0.9 + 0.2 * Math.sin(t * 47)));
      A.marks.forEach((els, i) => { const u = out3(seg(t, markT(i), markT(i) + 0.2)); els.forEach((m) => dash(m.el, m.len, u)); });
      A.labels.forEach((L, i) => {
        const u = seg(t, labT(i), labT(i) + 0.26), v = seg(t, labT(i), labT(i) + 0.36);
        L.g.setAttribute('opacity', Math.min(1, u * 3).toFixed(3));
        L.g.setAttribute('transform', u >= 1 ? '' : `translate(${L.x.toFixed(2)} ${L.y.toFixed(2)}) scale(${(0.3 + 0.7 * back(u)).toFixed(3)}) translate(${(-L.x).toFixed(2)} ${(-L.y).toFixed(2)})`);
        const k = Math.sin(Math.PI * v);
        L.star.setAttribute('opacity', (k * 0.95).toFixed(3));
        L.star.setAttribute('transform', xf(L.sx, L.sy, 0.15 + 0.85 * k, 90 * v));
      });
      A.pulse.setAttribute('opacity', (0.9 * Math.sin(Math.PI * seg(t, 1.0, END))).toFixed(3));
    };
    const finish = () => {
      if (this.build === st) this.build = null;
      kill(st); apply(END + 1);
      A.labels.forEach((L) => { L.g.removeAttribute('transform'); L.g.removeAttribute('opacity'); });
    };
    kill(it.el); it.el.style.opacity = '1';
    apply(0);
    tween(st, { t: END, onUpdate: () => { if (this.build !== st) return; if (!this.gate || this.gate.presentDone) finish(); else apply(st.t); } }, { duration: END, ease: 'none', onComplete: finish });
    return true;
  }
  hide(reduced, cb) {
    this.visible = false;
    this.setEnabled(false);
    let n = this.items.length; if (!n) { if (cb) cb(); return; }
    this.items.forEach((it) => tween(it.el, { opacity: 0 }, { duration: reduced ? 0.01 : 0.35, ease: 'power2.in', onComplete: () => { if (--n === 0 && cb) cb(); } }));
  }

  setEnabled(on) {
    this.enabled = on;
    if (this.gate) this.gate.inviting = on;
    this.buttons.forEach((b) => b.setAttribute('aria-disabled', on ? 'false' : 'true'));
  }
  focusFirst() { if (this.buttons[0]) this.buttons[0].focus({ preventScroll: true }); }

  /** replace the note line: kind 'hint' | 'ok' */
  setNote(text, kind, reduced) {
    const n = this.note; if (!n) return;
    if (this.noteItem && !this.noteShown) {
      this.noteShown = true; this.gate.showNote(reduced);
      tween(this.noteItem.el, { opacity: 1 }, { duration: reduced ? 0.01 : 0.3, delay: reduced ? 0 : 0.2, ease: 'power2.out' });
    }
    if (this.noteEl) { const old = this.noteEl; tween(old, { opacity: 0 }, { duration: 0.15, onComplete: () => old.remove() }); }
    const g = el('g', { opacity: '0' }, n.svg);
    const lines = n.centre ? Math.min(n.maxLines, wrap(text, n.width, n.size).length) : 1;
    textBlock(g, text, { x: n.x, y: n.y - (lines - 1) * n.size * 0.61, width: n.width, size: n.size, maxLines: n.maxLines, cls: kind === 'ok' ? 'ink-note ink-ok' : 'ink-note ink-hint' });
    this.noteEl = g;
    tween(g, { opacity: 1 }, { duration: reduced ? 0.01 : 0.35, delay: reduced ? 0 : 0.12, ease: 'power2.out' });
  }

  /** light diagram parts named by the second hint (on the diagram plaque, or on every choice) */
  highlight(keys, reduced) {
    const svgs = [this.diagram && this.diagram.svg, ...this.choices.map((c) => c.svg)].filter(Boolean);
    svgs.forEach((s) => s.querySelectorAll('.hl').forEach((g) => {
      if (!keys.includes(g.getAttribute('data-hl'))) return;
      if (g.parentNode.firstChild !== g) g.parentNode.insertBefore(g, g.parentNode.firstChild); // under the ink
      tween(g, { opacity: 1 }, { duration: reduced ? 0.01 : 0.5, ease: 'power2.out' });
    }));
  }
  clearHighlight() { this.items.forEach((it) => it.svg.querySelectorAll('.hl').forEach((g) => { kill(g); g.style.opacity = ''; g.setAttribute('opacity', '0'); })); }

  /** a wrong stone has shattered: its ink goes with it */
  fadeChoice(i, reduced) {
    const it = this.choices[i]; if (!it) return;
    it.gone = true; if (this.buttons[i]) this.buttons[i].hidden = true;
    tween(it.el, { opacity: 0 }, { duration: reduced ? 0.01 : 0.15, ease: 'power2.in' });
  }

  /** the solved disc has cracked open: its value on the panel turns to brass, with a soft pulse (no check mark) */
  breakChoice(i, reduced) {
    const it = this.choices[i]; if (!it) return;
    it.el.classList.add('is-solved');
    if (!reduced) tween(it.svg, { scale: 1 }, { from: { scale: 1.12 }, duration: 0.45, ease: 'back.out(2)' });
  }
}
