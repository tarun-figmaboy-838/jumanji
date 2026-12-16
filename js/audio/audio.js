// =====================================================================
// AUDIO - the game's one sound engine. Everything is synthesized (js/audio/sfx.js, music.js,
// ambience.js): no files, no network.
//
//   master (mute) -> limiter -> speakers
//     <- sfx bus
//     <- music bus -> question duck -> voice duck
//     <- ambience bus ---------------> voice duck
//
// The game calls audio.update(dt, { speed }) once per frame from its single loop; music and ambience
// schedule ahead of ctx.currentTime there (no timers). Every call is a safe no-op before init().
// =====================================================================
import { SFX, Reaper, makeNoise, noise as noiseSrc, filter } from './sfx.js';
import { Music } from './music.js';
import { Ambience } from './ambience.js';

const MUSIC_LEVEL = 0.55;
const AMBIENCE_LEVEL = 0.6;
const SFX_LEVEL = 1;
const QUESTION_DUCK = 0.35;
const VOICE_DUCK = 0.5;
/** Semitone tint of the music per place (applied at the next bar). */
const TINT = { ridge: 0, c1: 0, c2: -2, c3: 3, c4: 5, c5: 2, c6: -3, c7: 0, c8: 7, exit: 5 };

/** @type {AudioContext|null} */
let ctx = null;
/** @type {any} */
let nodes = null;
let noise = null;
let sfxReaper = null;
/** @type {Music|null} */
let music = null;
/** @type {Ambience|null} */
let amb = null;
let muted = false;
let pausedByGame = false;
let pendingScene = 'ridge';
let pendingSceneSet = false;
let pendingMusic = 'off';
let ducked = false;
let voiceDucked = false;
let stepPhase = 0;

/** Ramps a gain param from its current value to v over sec seconds. */
function ramp(param, v, sec) {
  if (!ctx) return;
  const now = ctx.currentTime;
  param.cancelScheduledValues(now);
  param.setValueAtTime(param.value, now);
  param.linearRampToValueAtTime(v, now + Math.max(0.01, sec));
}

function build() {
  const c = /** @type {AudioContext} */ (ctx);
  const master = c.createGain();
  master.gain.value = muted ? 0 : 1;
  const comp = c.createDynamicsCompressor();
  comp.threshold.value = -10;
  comp.knee.value = 8;
  comp.ratio.value = 4;
  comp.attack.value = 0.004;
  comp.release.value = 0.25;
  const trim = c.createGain();
  trim.gain.value = 0.95;
  master.connect(comp);
  comp.connect(trim);
  trim.connect(c.destination);

  const voiceDuck = c.createGain();
  voiceDuck.connect(master);
  const qDuck = c.createGain();
  qDuck.connect(voiceDuck);
  const musicBus = c.createGain();
  musicBus.gain.value = MUSIC_LEVEL;
  musicBus.connect(qDuck);
  const ambBus = c.createGain();
  ambBus.gain.value = AMBIENCE_LEVEL;
  const ambDuck = c.createGain();
  ambBus.connect(ambDuck);
  ambDuck.connect(master);
  const sfxBus = c.createGain();
  sfxBus.gain.value = SFX_LEVEL;
  sfxBus.connect(master);

  // moving air: a quiet hiss that follows the camera's speed
  const airGain = c.createGain();
  airGain.gain.value = 0;
  airGain.connect(ambBus);
  const S = { ctx: c, out: airGain, noise, t: c.currentTime, end: 0, keep: (n) => n, until() {} };
  const hp = filter(/** @type {any} */ (S), 'bandpass', 1400, 0.4, airGain);
  noiseSrc(/** @type {any} */ (S), 'pink', c.currentTime, null, hp);

  nodes = { master, comp, voiceDuck, qDuck, musicBus, ambBus, ambDuck, sfxBus, airGain };
}

export const audio = {
  /** Creates the AudioContext (call from a user gesture). Idempotent; never throws. */
  init() {
    try {
      if (!ctx) {
        const AC = typeof window !== 'undefined' && (window.AudioContext || /** @type {any} */ (window).webkitAudioContext);
        if (!AC) return;
        ctx = new AC({ latencyHint: 'interactive' });
        noise = makeNoise(ctx);
        build();
        sfxReaper = new Reaper(24);
        music = new Music(ctx, nodes.musicBus, noise);
        amb = new Ambience(ctx, nodes.ambBus, noise);
        if (pendingSceneSet) { amb.setScene(pendingScene, 1.5, ctx.currentTime); music.setTint(TINT[pendingScene] ?? 0); }
        if (pendingMusic !== 'off') music.setMode(pendingMusic, ctx.currentTime);
        if (ducked) nodes.qDuck.gain.value = QUESTION_DUCK;
        if (voiceDucked) { nodes.voiceDuck.gain.value = VOICE_DUCK; nodes.ambDuck.gain.value = VOICE_DUCK; }
      }
      if (ctx.state === 'suspended' && !pausedByGame) ctx.resume().catch(() => { /* needs a gesture */ });
    } catch (e) {
      ctx = null; nodes = null;
    }
  },

  /** True once the context exists. */
  get ready() { return !!ctx && !!nodes; },

  /** Master mute with a short ramp. @param {boolean} on */
  setMuted(on) {
    muted = !!on;
    if (nodes) ramp(nodes.master.gain, muted ? 0 : 1, 0.15);
  },
  get muted() { return muted; },

  /** Game pause / tab hidden. */
  suspend() {
    pausedByGame = true;
    if (ctx && ctx.state === 'running') ctx.suspend().catch(() => {});
  },
  /** Game resume. */
  resume() {
    pausedByGame = false;
    if (ctx && ctx.state !== 'running' && ctx.state !== 'closed') ctx.resume().catch(() => {});
  },

  /** Music ducks to ~35% while a question is up. @param {boolean} on */
  duck(on) {
    ducked = !!on;
    if (nodes) ramp(nodes.qDuck.gain, ducked ? QUESTION_DUCK : 1, 0.6);
  },

  /** Music and ambience dip while narration plays. @param {boolean} on */
  duckVoice(on) {
    voiceDucked = !!on;
    if (!nodes) return;
    ramp(nodes.voiceDuck.gain, voiceDucked ? VOICE_DUCK : 1, voiceDucked ? 0.2 : 0.6);
    ramp(nodes.ambDuck.gain, voiceDucked ? VOICE_DUCK : 1, voiceDucked ? 0.2 : 0.6);
  },

  /** Crossfades the ambience (and tints the music) to a place. @param {string} id @param {number} [fade] */
  setScene(id, fade = 2.5) {
    pendingScene = id;
    pendingSceneSet = true;
    if (!ctx || !amb || !music) return;
    amb.setScene(id, fade, ctx.currentTime);
    music.setTint(TINT[id] ?? 0);
  },

  /** Music intensity: 'off' | 'title' | 'run' | 'gate' | 'finale'. @param {string} mode */
  music(mode) {
    pendingMusic = mode;
    if (!ctx || !music) return;
    music.setMode(mode, ctx.currentTime);
  },

  /**
   * Plays a one-shot sound. Unknown names are ignored.
   * @param {string} name @param {object} [opts]
   */
  sfx(name, opts = {}) {
    if (!ctx || !nodes || !sfxReaper) return;
    const fn = SFX[name];
    if (!fn) return;
    try {
      const S = sfxReaper.open(ctx, noise, nodes.sfxBus, ctx.currentTime + 0.005);
      fn(S, opts || {});
    } catch (e) { /* a sound must never break the game */ }
  },

  /**
   * Per-frame tick from the game loop.
   * @param {number} dt seconds since the last frame
   * @param {{ speed?: number, footsteps?: boolean }} [c] speed: camera speed m/s (0..6); footsteps: play soft steps at walking pace
   */
  update(dt, c = {}) {
    if (!ctx || !nodes || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    try {
      music.update(now);
      amb.update(now);
      sfxReaper.update(now);
      const speed = Math.max(0, Math.min(8, c.speed || 0));
      nodes.airGain.gain.setTargetAtTime((speed / 6) * 0.05, now, 0.35);
      if (c.footsteps && speed > 0.3) {
        stepPhase += (dt * speed) / 0.78;
        if (stepPhase >= 1) { stepPhase -= Math.floor(stepPhase); audio.sfx('step'); }
      } else stepPhase = 0;
    } catch (e) { /* keep the loop alive */ }
  },
};

/** Debug counts for tests (not part of the game API). */
export function audioDebug() {
  return {
    state: ctx ? ctx.state : 'none',
    sfxVoices: sfxReaper ? sfxReaper.count : 0,
    musicVoices: music ? music.reaper.count : 0,
    ambVoices: amb ? amb.reaper.count : 0,
    retiring: amb ? amb.retiring.length : 0,
    scene: amb && amb.current ? amb.current.id : null,
    musicMode: music ? music.mode : 'off',
    muted,
  };
}
