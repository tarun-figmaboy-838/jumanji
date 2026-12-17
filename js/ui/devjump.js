// =====================================================================
// DEV JUMP - a developer panel that jumps straight to any screen of the game. Only with ?dev=1 on the
// address: js/main.js imports this module then (and it adds css/devjump.css); otherwise nothing here loads.
//
// Every jump first calls reset() (timers, tweens, narration, gate UI, banners, cards, trap, FX, the vault
// and every built area, so gates come back closed and panes whole), then sets the target up the way a real
// playthrough reaches it, through the game's own flow methods wherever one exists:
//   Title · Intro (play) · Practice (beginLanding) · Run n (afterPractice / afterOpen) · Gate n (beginGate)
//   Wrong / Right (answer at the current gate) · Finale (afterOpen after gate 8) · Card (the finale's end card)
// Words: locales/locales.json (btnDev* / devRow* keys). Motion: js/ui/motion.js (transform / opacity only).
// =====================================================================
import { LEVELS } from '../content/levels.js';
import { PRESET } from '../game/game.js';
import { audio } from '../audio/audio.js';
import { settings } from '../core/settings.js';
import { tween, kill } from './motion.js';

const NS = 'http://www.w3.org/2000/svg';
const LAST = LEVELS.length - 1; // the last gate (0-based)

// the panel: one row per group; number rows get one button per gate (1..8)
const ROWS = [
  { label: 'devRowStart', items: [['title', 'btnDevTitle'], ['intro', 'btnDevIntro'], ['practice', 'btnDevPractice']] },
  { label: 'devRowRun', each: 'run', aria: 'btnDevRun' },
  { label: 'devRowGate', each: 'gate', aria: 'btnDevGate' },
  { label: 'devRowAnswer', items: [['wrong', 'btnDevWrong'], ['right', 'btnDevRight']] },
  { label: 'devRowEnd', items: [['finale', 'btnDevFinale'], ['card', 'btnDevCard']] },
];

// ------------------------------------------------------------------ reset: a clean slate before every jump
function reset(g, keep) {
  const W = g.world, hud = g.hud, $ = (id) => document.getElementById(id);
  if (g.paused) g.setPaused(false);
  g.timers.clear();
  g.narr.stop(false); g.narr.last = null;
  killTweens(keep); // every game tween (badge flight, gem flights, banners, fades) without its onComplete
  g.ui.unmount();
  g.title.hide();
  hud.hideFinale(); hud.setSkip(false); hud.setReplay(false);
  hud.setStreak(0); g.streak = 0;
  const tb = $('try-banner'), pop = $('badge-pop');
  tb.hidden = true; pop.hidden = true;
  document.querySelectorAll('.gem-fly, .coin-spark').forEach((e) => e.remove());
  hud.clearCoinPop(); hud.coinQueue = [];
  plain([tb, tb.querySelector('.try-banner__icon'), pop, ...pop.children, g.veil, g.wveil, hud.flashEl, hud.badgeTally, hud.gemTally]);
  pop.style.transformOrigin = '';
  // the world: nothing in flight, no trap, no FX; every area disposed (the vault, its light and overlay with it)
  W.boom.end(); g.queued = null; g.pendingThrow = null; g.returnSfx = false;
  Object.assign(W.arm, { state: 'ready', t: 0, held: true });
  W.trap.reset();
  W.shards.items.forEach((it) => { it.alive = false; it.mesh.visible = false; });
  W.debris.t = 99; W.stoneBreak.t = 99;
  W.spray.P.forEach((d) => { d.life = 0; });
  { const a = W.spray.pts.geometry.attributes.position; a.array.fill(-9999); a.needsUpdate = true; }
  W.disposeAll();
  const ex = W.explorer; ex.setVisible(false); ex.ready = 0; ex.gaze = 0;
  if (ex.sprite) { ex.sprite.setClip('walk'); ex.sprite.mesh.scale.setScalar(1); } // the intro hero's cheer pops the sprite's scale
  W.arm.setVisible(true);
  Object.assign(g, {
    move: null, speed: 0, sliding: false, fin: null, trapFx: null, trapping: false, solved: false, wrong: 0,
    leaving: false, demoHit: false, needDemo: false, quietSince: null, solvedAt: null, lens: 0, lensTarget: 0,
    drone: null, presentedGate: null, _heroEnd: false, // the gate-arrival drone shot; the intro's hero shot
  });
  audio.duck(false);
}

/** kill every running GSAP tween except the panel's own (onComplete callbacks do not fire) */
function killTweens(keep) {
  const gsap = window.gsap; if (!gsap) return;
  gsap.globalTimeline.getChildren(true, true, false).forEach((t) => {
    if (!t.targets().some((e) => e instanceof Node && keep.contains(e))) t.kill();
  });
}
/** drop the inline transform / opacity a killed tween left behind (back to the stylesheet) */
function plain(els) {
  const list = els.filter(Boolean);
  if (window.gsap) window.gsap.set(list, { clearProps: 'transform,opacity' });
  list.forEach((e) => { e.style.transform = ''; e.style.opacity = ''; });
}

/** n gates passed: n coins; the gem count starts again only at the very beginning */
function progress(g, n, current) {
  const hud = g.hud;
  g.earned = n; g.badged = new Set(Array.from({ length: n }, (_, i) => i));
  hud.setBadges(n);
  if (n === 0) { g.gems = 0; hud.setGems(0); }
}
function sound() { audio.init(); audio.setMuted(settings.muted); }

/** after the target is set: camera, light and sound snap to where the player now stands */
function settle(g) {
  const fp = g.state !== 'title' && g.state !== 'intro';
  if (g.state === 'finale') g.finaleCam(g.st, 0);
  else if (fp) g.fpCam(g.s, 0);
  const c = g.cam; c.position.copy(g.camPos); c.quaternion.copy(g.camQuat); c.updateMatrixWorld(true);
  const id = fp ? g.route.chamberAt(g.s + 2) : 0;
  g.areaId = id; g.w3d.setPreset(PRESET[id], true); audio.setScene(PRESET[id], 0.5);
  g.w3d.setLensShift(fp ? g.lens : 0);
  if (g.ui.gate) g.ui.layout(c, g.w3d.width, g.w3d.height);
  g.world.compile();
}

/** a gate that has opened cannot close again: rebuilt fresh by reset(), the one behind a run is opened here */
function openBehind(g, k) { const gt = g.world.gate(k); if (gt) gt.finishOpen(); g.gateIdx = k; g.s = g.stopS(k); }

// ------------------------------------------------------------------ the targets
const JUMPS = {
  title(g, keep, quiet) {
    reset(g, keep); progress(g, 0, 0);
    const W = g.world, ex = W.explorer;
    W.ensure(0); g.stele = W.area(0).stele;
    ex.setVisible(true); ex.pose(g.route, 0, (n) => g.plant(n), 0.016, {});
    W.arm.setVisible(false);
    g.hud.show(false);
    g.s = -66; g.gateIdx = 0;
    g.setState('title'); g.titleCam();
    g.title.enter(W.gate(0), quiet || g.reduced);
    audio.music('title');
    settle(g);
  },
  intro(g, keep) { JUMPS.title(g, keep, true); g.play(); },
  practice(g, keep) {
    reset(g, keep); progress(g, 0, 0); sound();
    g.world.ensure(0); g.stele = g.world.area(0).stele;
    g.hud.show(true); g.gateIdx = 0;
    audio.music('run');
    g.beginLanding(g.practiceStopS() - 0.01, true); // as Skip intro does: straight to the practice stop
    settle(g);
  },
  /** the run that leads to gate k (0-based) */
  run(g, keep, k) {
    reset(g, keep); progress(g, k, k ? -1 : 0); sound();
    g.hud.show(true); audio.music('run');
    if (k === 0) { // after the practice: the crystal is smashed, then the game walks on to gate 1 (and its demo)
      g.world.ensure(0); g.stele = g.world.area(0).stele;
      const pp = g.practicePane(); if (pp) pp.parts.forEach((p) => { p.broken = true; p.group.visible = false; });
      g.gateIdx = 0; g.s = g.practiceStopS();
      g.setState('practice'); g.afterPractice();
    } else { // gate k-1 has just opened: its run instruction, then the run through it to gate k
      g.world.ensure(k);
      openBehind(g, k - 1);
      g.afterOpen();
    }
    settle(g);
  },
  gate(g, keep, k) {
    reset(g, keep); progress(g, k, k); sound();
    g.hud.show(true);
    g.world.ensure(k + 1);
    g.beginGate(k, true);
    settle(g);
  },
  wrong(g, keep) { answerHere(g, keep, (gt, lv) => { const i = [0, 1, 2].find((j) => j !== lv.answer && !gt.discs[j].broken); return i == null ? -1 : i; }); },
  right(g, keep) { answerHere(g, keep, (gt, lv) => (gt.discs[lv.answer].broken ? -1 : lv.answer)); },
  finale(g, keep) {
    reset(g, keep); progress(g, LAST + 1, -1); sound();
    g.hud.show(true); audio.music('run');
    g.world.ensure(LAST + 1);
    openBehind(g, LAST);
    g.afterOpen(); // after the last gate: beginFinale (the vault walk and the golden gem)
    settle(g);
  },
  card(g, keep) {
    JUMPS.finale(g, keep);
    g.st = g.fin.cardAt; // the finale's clock at the end card: the walk, the lift and the hold are done
    g.fin.lookSet = false; // aim the camera at once (no ease from the walk's first look)
    settle(g);
  },
};

/** the gate the player is at (or heading for) */
function gateNow(g) {
  switch (g.state) {
    case 'run': return g.move ? g.move.k : g.gateIdx;
    case 'finale': return LAST;
    case 'gate': case 'demo': case 'trap': case 'opening': return g.gateIdx;
    default: return 0;
  }
}
/** answer at the current gate: in place when its question is up, else from a fresh arrival there.
 *  pick(gate, level) -> choice index, or -1 when no such stone is left */
function answerHere(g, keep, pick) {
  const k = gateNow(g);
  const ready = g.state === 'gate' && g.gateIdx === k && !g.solved && !g.trapping && g.curGate() && pick(g.curGate(), LEVELS[k]) >= 0;
  if (!ready) JUMPS.gate(g, keep, k);
  if (g.arriving()) { g.skipArrive(); g.drone = null; } // the arrival (drone shot, god, reveal) to its end, as Skip does
  g.narr.stop(false); // the real player can only answer once the question has been read
  g.ui.setEnabled(true);
  g.answer(pick(g.curGate(), LEVELS[k]));
}

/** the button that matches what is on screen now */
function currentKey(g) {
  switch (g.state) {
    case 'title': return 'title';
    case 'intro': return 'intro';
    case 'landing': case 'practice': case 'landing-wait': return 'practice';
    case 'run': return 'run:' + (g.move ? g.move.k : g.gateIdx);
    case 'gate': case 'demo': return 'gate:' + g.gateIdx;
    case 'trap': return 'wrong';
    case 'opening': return 'right';
    case 'finale': return g.fin && g.fin.card ? 'card' : 'finale';
    default: return '';
  }
}

// ------------------------------------------------------------------ the panel
function h(tag, attrs = {}, kids = []) {
  const e = tag === 'svg' || tag === 'path' ? document.createElementNS(NS, tag) : document.createElement(tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  kids.forEach((c) => e.appendChild(c));
  return e;
}

export function initDevJump(game) {
  if (!game || document.getElementById('devjump')) return;
  const root = h('nav', { class: 'devjump', id: 'devjump', 'data-i18n-aria-label': 'btnDevJump' });
  root.hidden = true; // shown once its stylesheet is in
  const css = h('link', { rel: 'stylesheet', href: new URL('../../css/devjump.css', import.meta.url).href });
  css.onload = css.onerror = () => { root.hidden = false; };
  document.head.appendChild(css);

  // the toggle: a round jade and brass button (an arc hopping over the path)
  const toggle = h('button', { class: 'devjump__toggle', type: 'button', 'aria-expanded': 'false', 'aria-controls': 'devjump-panel', 'data-i18n-aria-label': 'btnDevJump', 'data-i18n-title': 'btnDevJump' }, [
    h('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true', focusable: 'false' }, [h('path', { d: 'M3.5 19.5h17' }), h('path', { d: 'M5.5 16C7 9.5 14 8.2 17.6 12.6' }), h('path', { d: 'M18.4 8.4l-.6 4.4-4.3-.9' })]),
  ]);
  const panel = h('div', { class: 'devjump__panel', id: 'devjump-panel' });
  panel.hidden = true;
  ROWS.forEach((r, ri) => {
    const lid = 'devjump-l' + ri, btns = h('div', { class: 'devjump__btns' });
    const items = r.items || LEVELS.map((_, k) => [r.each, null, k]);
    items.forEach(([jump, key, k]) => {
      const b = h('button', { class: 'devjump__btn', type: 'button', 'data-jump': jump });
      if (key) b.setAttribute('data-i18n', key);
      else { b.dataset.k = String(k); b.textContent = String(k + 1); b.setAttribute('data-i18n-aria-label', r.aria); b.setAttribute('data-i18n-vars', JSON.stringify({ n: k + 1 })); }
      btns.appendChild(b);
    });
    panel.appendChild(h('div', { class: 'devjump__row', role: 'group', 'aria-labelledby': lid }, [h('span', { class: 'devjump__label', id: lid, 'data-i18n': r.label }), btns]));
  });
  root.append(toggle, panel); // column-reverse: the toggle sits in the corner, the panel opens above it
  document.body.appendChild(root);
  window.I18n.applyStatic(root);

  let open = false;
  const setOpen = (on) => {
    open = on; toggle.setAttribute('aria-expanded', String(on));
    kill(panel);
    if (settings.reducedMotion) { plain([panel]); panel.hidden = !on; return; }
    if (on) { panel.hidden = false; tween(panel, { opacity: 1, y: 0 }, { from: { opacity: 0, y: 10 }, duration: 0.2, ease: 'power2.out', ui: true }); }
    else tween(panel, { opacity: 0, y: 8 }, { duration: 0.15, ease: 'power2.in', ui: true, onComplete: () => { panel.hidden = true; plain([panel]); } });
  };
  toggle.addEventListener('click', (e) => { setOpen(!open); if (e.detail > 0) toggle.blur(); });

  const sync = () => {
    const cur = currentKey(game);
    panel.querySelectorAll('.devjump__btn').forEach((b) => {
      const on = (b.dataset.k != null ? b.dataset.jump + ':' + b.dataset.k : b.dataset.jump) === cur;
      b.classList.toggle('is-current', on);
      if (on) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
    });
  };
  panel.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-jump]'); if (!b) return;
    const fn = JUMPS[b.dataset.jump];
    try { fn(game, root, b.dataset.k != null ? +b.dataset.k : undefined); } catch (err) { console.error('[devjump] ' + b.dataset.jump, err); }
    sync();
    // out of the way: the screen jumped to is left clear (on a phone the open panel would cover its buttons)
    setOpen(false);
    if (e.detail > 0) b.blur(); // a pointer jump hands the keyboard back to the game (Space throws, 1-3 answer)
    else toggle.focus({ preventScroll: true }); // a keyboard jump: Enter opens the panel again
  });
  // the panel keeps only its own activation keys (and Escape while open); every other key still reaches the game
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); setOpen(false); toggle.focus({ preventScroll: true }); return; }
    if (e.key === 'Enter' || e.key === ' ') e.stopPropagation();
  });
  new MutationObserver(sync).observe(document.body, { attributes: true, attributeFilter: ['data-state'] });
  sync();
}
