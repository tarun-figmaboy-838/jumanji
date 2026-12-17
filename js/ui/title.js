// =====================================================================
// TITLE - the logo and the icon-only Play button, mounted on gate 1's door (js/world/gate.js: the door panel's
// face is at gate-local z = TABLET.front). Both are DOM so they stay crisp at any render resolution; every frame
// they are placed over 3D points on the door, projected with that frame's camera, so they ride the door through
// the title camera's slow drift (js/game/game.js titleCam). Inner wrappers carry the motion (GSAP through
// js/ui/motion.js, transform + opacity only): a one-time pop-in, then a soft idle (a light glint across the logo,
// a breathing glow and a shine sweep on the button). Nothing waits on the motion: the button works from the first
// frame. Reduced motion: no pop, glint, pulse or sweep; everything simply shows.
// =====================================================================
import * as THREE from '../vendor/three/three.module.min.js';
import { TABLET } from '../world/gate.js';
import { tween, kill } from './motion.js';

const $ = (id) => document.getElementById(id);
const _c = new THREE.Vector3(), _e = new THREE.Vector3();
const MIN_TAP = 64;   // px: the smallest the Play button may ever be (children: above the 44-48 px platform minimum)
const HUD_PX = 64;    // px: the top strip kept clear for the HUD
/** where they sit on the door (gate-local metres; the door panel is 7.2 m wide, y 0.15 .. 5.45 at the arch's apex):
 *  the logo in the upper part, under the nagas' heads; the button centred below it */
export const DOOR_SEAT = { z: TABLET.front + 0.02, logo: { y: 3.8, w: 6.9 }, play: { y: 1.1, r: 0.92 } };

export class TitleScreen {
  constructor(btn) {
    this.btn = btn;
    this.btnPop = btn.querySelector('.seat-play__pop');
    this.glow = btn.querySelector('.seat-play__glow');
    this.band = btn.querySelector('.seat-play__band');
    this.seat = $('title-seat'); this.logoPop = $('title-pop'); this.logoImg = $('title-logo');
    this.glint = this.seat.querySelector('.title-seat__band');
    this.aspect = (+this.logoImg.getAttribute('width') || 1200) / (+this.logoImg.getAttribute('height') || 563);
    this.door = null; this.visible = false; this.loops = []; this.lw = 0; this.bs = 0;
    // press feedback that also works for touch (a sink on pointer-down, not on release)
    const up = () => btn.classList.remove('is-pressed');
    btn.addEventListener('pointerdown', () => btn.classList.add('is-pressed'));
    ['pointerup', 'pointercancel', 'pointerleave', 'blur'].forEach((n) => btn.addEventListener(n, up));
  }

  /** the motion targets (all transform / opacity) */
  get els() { return [this.logoPop, this.btnPop, this.logoImg, this.glow, this.band, this.glint].filter(Boolean); }

  /** show the title on the door (a Gate, js/world/gate.js): pop in (unless reduced), then idle */
  enter(door, reduced) {
    this.door = door; this.visible = true; this.lw = 0; this.bs = 0;
    this.btn.classList.remove('is-leaving', 'is-pressed');
    this.seat.hidden = false; this.btn.hidden = false;
    this.stopLoops();
    this.els.forEach(kill);
    this.els.forEach((el) => { el.style.opacity = ''; el.style.transform = ''; });
    if (reduced || !window.gsap) return;
    tween(this.logoPop, { opacity: 1, scale: 1, y: 0 }, { from: { opacity: 0, scale: 0.7, y: 14 }, duration: 0.7, delay: 0.3, ease: 'back.out(1.5)', ui: true, onComplete: () => this.idle() });
    tween(this.btnPop, { opacity: 1, scale: 1 }, { from: { opacity: 0, scale: 0.3 }, duration: 0.5, delay: 0.6, ease: 'back.out(2.2)', ui: true });
  }

  /** the soft idle: a glint crosses the logo now and then; the button's glow breathes and a shine sweeps it */
  idle() {
    if (!this.visible || this.btn.classList.contains('is-leaving')) return;
    if (this.glint) this.loops.push(tween(this.glint, { xPercent: 340, x: 0, repeat: -1, repeatDelay: 4.2 }, { from: { xPercent: -160, x: 0 }, duration: 1.3, delay: 0.4, ease: 'power1.inOut', ui: true }));
    this.loops.push(tween(this.glow, { opacity: 0.95, scale: 1.08, repeat: -1, yoyo: true }, { from: { opacity: 0.45, scale: 0.96 }, duration: 1.2, ease: 'sine.inOut', ui: true }));
    if (this.band) this.loops.push(tween(this.band, { xPercent: 240, x: 0, repeat: -1, repeatDelay: 2.4 }, { from: { xPercent: -140, x: 0 }, duration: 0.8, delay: 1.1, ease: 'power2.inOut', ui: true }));
  }

  /** Play pressed: the title eases out (ease-in), then is removed */
  leave(reduced) {
    if (!this.visible || this.btn.classList.contains('is-leaving')) return;
    this.btn.classList.add('is-leaving');
    this.btn.blur();
    this.stopLoops();
    if (reduced || !window.gsap) { this.hide(); return; }
    tween(this.btnPop, { opacity: 0, scale: 0.82 }, { duration: 0.2, ease: 'power2.in', ui: true });
    tween(this.logoPop, { opacity: 0, scale: 1.06 }, { duration: 0.3, ease: 'power2.in', ui: true, onComplete: () => this.hide() });
  }

  stopLoops() { this.loops.forEach((t) => t && t.kill()); this.loops = []; }

  /** clean up: no tweens left running, elements hidden */
  hide() {
    this.stopLoops();
    this.els.forEach(kill);
    this.visible = false; this.door = null; this.seat.hidden = true; this.btn.hidden = true;
    this.btn.classList.remove('is-pressed');
  }

  /** place the logo and the button over their points on the door (call after the camera is set for the frame) */
  layout(cam, W, H) {
    const grp = this.door && this.door.group; // a no-op while the door isn't built or the title is gone
    if (!this.visible || !grp || !grp.matrixWorld) return;
    const m = grp.matrixWorld, S = DOOR_SEAT;
    const px = (v) => [(v.x + 1) / 2 * W, (1 - v.y) / 2 * H];
    // logo: centre + half width, projected; never wider than the screen or up into the HUD strip
    _c.set(0, S.logo.y, S.z).applyMatrix4(m).project(cam);
    _e.set(S.logo.w / 2, S.logo.y, S.z).applyMatrix4(m).project(cam);
    const [cx, cy] = px(_c);
    let lw = Math.abs(_e.x - _c.x) * W;
    lw = Math.min(lw, W * 0.94, (cy - Math.min(HUD_PX, 0.1 * H)) * 2 * this.aspect);
    lw = Math.max(1, Math.round(lw));
    const lh = Math.round(lw / this.aspect);
    if (lw !== this.lw) { this.lw = lw; this.seat.style.width = lw + 'px'; this.seat.style.height = lh + 'px'; }
    this.seat.style.transform = `translate3d(${(cx - lw / 2).toFixed(1)}px, ${(cy - lh / 2).toFixed(1)}px, 0)`;
    // button: centre + radius, projected; never smaller than a comfortable tap target
    _c.set(0, S.play.y, S.z).applyMatrix4(m).project(cam);
    _e.set(S.play.r, S.play.y, S.z).applyMatrix4(m).project(cam);
    const [bx, by] = px(_c);
    const bs = Math.max(MIN_TAP, Math.round(Math.abs(_e.x - _c.x) * W));
    if (bs !== this.bs) { this.bs = bs; const s = this.btn.style; s.width = s.height = s.fontSize = bs + 'px'; }
    this.btn.style.transform = `translate3d(${(bx - bs / 2).toFixed(1)}px, ${(by - bs / 2).toFixed(1)}px, 0)`;
  }
}
