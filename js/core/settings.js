// =====================================================================
// SETTINGS - sound, captions, reduced motion, device voice. Persisted in localStorage.
// Reduced motion follows the system preference until the player changes it.
// =====================================================================

const KEY = 'prismBreak.settings.v1';
const listeners = new Set();
const mq = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

const defaults = { muted: false, captions: true, reducedMotion: null, deviceVoice: false, playedOnce: false, tourDone: false, seen: [] }; // tourDone: the UI tour has been shown; seen: the obstacle and option kinds already described (js/ui/tour.js)
let state = { ...defaults };
try { Object.assign(state, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* private mode */ }

function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* private mode */ } }

export const settings = {
  get muted() { return !!state.muted; },
  get captions() { return state.captions !== false; },
  get deviceVoice() { return !!state.deviceVoice; },
  get playedOnce() { return !!state.playedOnce; },
  get tourDone() { return !!state.tourDone; },
  /** the kinds already described once (obs:<kind>, opt:<kind>): never described again */
  get seen() { return Array.isArray(state.seen) ? state.seen.slice() : []; },
  /** true when motion should be reduced (player choice, else the system setting) */
  get reducedMotion() { return state.reducedMotion == null ? !!(mq && mq.matches) : !!state.reducedMotion; },
  set(key, value) {
    if (!(key in defaults)) return;
    state[key] = value;
    save();
    listeners.forEach((fn) => fn(key, value));
  },
  onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
};
if (mq && mq.addEventListener) mq.addEventListener('change', () => listeners.forEach((fn) => fn('reducedMotion', settings.reducedMotion)));
