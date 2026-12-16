// =====================================================================
// TITLE - the logo and the Play button, seated on the 3D title stele (js/world/chambers.js makeStele).
// Both are DOM so they stay crisp at any render resolution; every frame they are placed over the stele's
// anchors. Inner wrappers carry the motion (GSAP through js/ui/motion.js, transform + opacity only):
// a one-time pop-in, then a soft idle float (logo) and a glow pulse (button). Nothing waits on the motion:
// the button works from the first frame. Reduced motion: no pop, float or pulse; everything simply shows.
// =====================================================================
import * as THREE from '../vendor/three/three.module.min.js';
import { tween, kill } from './motion.js';

const $ = (id) => document.getElementById(id);
const _c = new THREE.Vector3(), _e = new THREE.Vector3();
const MIN_TAP = 64; // px: the smallest the Play button may ever be

export class TitleScreen {
  constructor(btn) {
    this.btn = btn;
    this.btnPop = btn.querySelector('.seat-play__pop');
    this.glow = btn.querySelector('.seat-play__glow');
    this.seat = $('title-seat'); this.logoPop = $('title-pop'); this.logoImg = $('title-logo');
    this.stele = null; this.visible = false; this.loops = []; this.lw = 0; this.bs = 0;
  }

  /** show the title over the stele: pop in (unless reduced), then idle */
  enter(stele, reduced) {
    this.stele = stele; this.visible = true; this.lw = 0; this.bs = 0;
    stele.userData.inlay.forEach((o) => { o.visible = false; }); // the crisp DOM title stands in for the inlaid 3D one
    this.btn.classList.remove('is-leaving');
    this.seat.hidden = false; this.btn.hidden = false;
    const els = [this.logoPop, this.btnPop, this.logoImg, this.glow];
    els.forEach(kill);
    if (reduced || !window.gsap) { els.forEach((el) => { el.style.opacity = ''; el.style.transform = ''; }); return; }
    tween(this.logoPop, { opacity: 1, scale: 1 }, { from: { opacity: 0, scale: 0.62 }, duration: 0.7, delay: 0.35, ease: 'back.out(1.6)', ui: true, onComplete: () => this.idle() });
    tween(this.btnPop, { opacity: 1, scale: 1 }, { from: { opacity: 0, scale: 0.3 }, duration: 0.5, delay: 0.55, ease: 'back.out(2.2)', ui: true });
  }

  /** the soft idle: the logo floats and breathes, the button's glow pulses */
  idle() {
    if (!this.visible || this.btn.classList.contains('is-leaving')) return;
    this.loops.push(tween(this.logoImg, { yPercent: -2.4, scale: 1.015, repeat: -1, yoyo: true }, { from: { yPercent: 0, scale: 1 }, duration: 2.3, ease: 'sine.inOut', ui: true }));
    this.loops.push(tween(this.glow, { opacity: 1, scale: 1.1, repeat: -1, yoyo: true }, { from: { opacity: 0.5, scale: 0.96 }, duration: 1.1, ease: 'sine.inOut', ui: true }));
  }

  /** Play pressed: the inlaid 3D logo + button take over and the DOM title eases out (ease-in), then is removed */
  leave(reduced) {
    if (!this.visible || this.btn.classList.contains('is-leaving')) return;
    this.btn.classList.add('is-leaving');
    this.btn.blur();
    this.stopLoops();
    this.stele.userData.inlay.forEach((o) => { o.visible = true; });
    if (reduced || !window.gsap) { this.hide(); return; }
    tween(this.logoImg, { yPercent: 0, scale: 1 }, { duration: 0.2, ease: 'power2.out', ui: true });
    tween(this.btnPop, { opacity: 0, scale: 0.8 }, { duration: 0.2, ease: 'power2.in', ui: true });
    tween(this.logoPop, { opacity: 0 }, { duration: 0.35, ease: 'power2.in', ui: true, onComplete: () => this.hide() });
  }

  stopLoops() { this.loops.forEach((t) => t && t.kill()); this.loops = []; }

  /** clean up: no tweens left running, elements hidden */
  hide() {
    this.stopLoops();
    [this.logoPop, this.btnPop, this.logoImg, this.glow].forEach(kill);
    this.visible = false; this.seat.hidden = true; this.btn.hidden = true;
  }

  /** place the logo and the button over the stele's anchors (call after the camera is set for the frame) */
  layout(cam, W, H) {
    if (!this.visible || !this.stele) return;
    const u = this.stele.userData;
    // logo: centre + half width, projected
    u.logoAt.localToWorld(_c.set(0, 0, 0)).project(cam);
    u.logoAt.localToWorld(_e.set(u.logoW / 2, 0, 0)).project(cam);
    const lw = Math.max(1, Math.round(Math.abs(_e.x - _c.x) * W)), lh = Math.round(lw * u.logoH / u.logoW);
    if (lw !== this.lw) { this.lw = lw; this.seat.style.width = lw + 'px'; this.seat.style.height = lh + 'px'; }
    const lx = (_c.x + 1) / 2 * W - lw / 2, ly = (1 - _c.y) / 2 * H - lh / 2;
    this.seat.style.transform = `translate3d(${lx.toFixed(1)}px, ${ly.toFixed(1)}px, 0)`;
    // button: disc centre + radius, projected; never smaller than a comfortable tap target
    u.disc.localToWorld(_c.set(0, 0, 0)).project(cam);
    u.disc.localToWorld(_e.set(u.discR, 0, 0)).project(cam);
    const bs = Math.max(MIN_TAP, Math.round(Math.abs(_e.x - _c.x) * W));
    if (bs !== this.bs) { this.bs = bs; const s = this.btn.style; s.width = s.height = s.fontSize = bs + 'px'; }
    const bx = (_c.x + 1) / 2 * W - bs / 2, by = (1 - _c.y) / 2 * H - bs / 2;
    this.btn.style.transform = `translate3d(${bx.toFixed(1)}px, ${by.toFixed(1)}px, 0)`;
  }
}
