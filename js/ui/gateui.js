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
    textBlock(qs, window.T(L.question), { x: qs.W / 2, y: qs.H / 2, width: qs.W - 40, size: 36, maxLines: 1, cls: 'ink-text ink-q' });
    this.noteEl = null;
    add('question', qs);

    if (L.diagram && P.diagram) { this.diagram = add('diagram', drawDiagram(L.diagram, P.diagram.w / 1.2, P.diagram.h / 1.2)); }
    this.choices = L.choices.map((c, i) => add('choice' + i, drawChoice(c, P['choice' + i].w, P['choice' + i].h, i, { bare: P['choice' + i].bare })));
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
