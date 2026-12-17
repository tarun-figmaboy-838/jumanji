// =====================================================================
// MOTION - the one place UI tweens are made (GSAP, bundled locally: js/vendor/gsap).
// GSAP is driven by the game loop (no second rAF); game tweens pause with the game.
// Only transform and opacity are animated.
// =====================================================================
const gsap = window.gsap;
const live = new Set();
let paused = false;

export function initMotion() {
  if (!gsap) return;
  gsap.ticker.remove(gsap.updateRoot);
  gsap.defaults({ overwrite: 'auto' });
}
let clock = 0;
/** called once per frame from the loop with real seconds */
export function stepMotion(dtReal) { if (!gsap) return; clock += dtReal; gsap.updateRoot(clock); }

/** tween transform/opacity. opts: duration, delay, ease, from, onUpdate, onComplete, ui (true = keeps running while paused) */
export function tween(target, vars, opts = {}) {
  if (!gsap) { Object.assign(target.style || {}, toCss(vars)); if (opts.onComplete) opts.onComplete(); return null; }
  const cfg = { ...vars, duration: opts.duration ?? 0.3, delay: opts.delay || 0, ease: opts.ease || 'power2.out' };
  if (opts.onUpdate) cfg.onUpdate = opts.onUpdate;
  let t;
  cfg.onComplete = () => { live.delete(t); if (opts.onComplete) opts.onComplete(); };
  t = opts.from ? gsap.fromTo(target, opts.from, cfg) : gsap.to(target, cfg);
  if (!opts.ui) { live.add(t); if (paused) t.pause(); }
  return t;
}
export function kill(target) { if (gsap) gsap.killTweensOf(target); }
/** kill tweens and drop the inline transform / opacity they left (back to the stylesheet) */
export function clear(els) {
  const list = els.filter(Boolean);
  if (gsap) { gsap.killTweensOf(list); gsap.set(list, { clearProps: 'transform,opacity' }); }
  list.forEach((e) => { e.style.transform = ''; e.style.opacity = ''; });
}
export function pauseMotion(on) { paused = on; live.forEach((t) => (on ? t.pause() : t.resume())); }
function toCss(v) { const o = {}; if ('opacity' in v) o.opacity = v.opacity; return o; }
