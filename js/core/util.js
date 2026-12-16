// =====================================================================
// UTIL - small math, seeded randomness, value noise, and the sim-time scheduler.
// Pure functions (no DOM, no three) so tools/tests can run them in Node.
// =====================================================================

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const invLerp = (a, b, v) => clamp((v - a) / (b - a), 0, 1);
export const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
export const smoother = (t) => { t = clamp(t, 0, 1); return t * t * t * (t * (t * 6 - 15) + 10); };
export const easeOut = (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
export const easeIn = (t) => Math.pow(clamp(t, 0, 1), 3);
export const easeInOut = (t) => { t = clamp(t, 0, 1); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
export const backOut = (t, s = 1.4) => { t = clamp(t, 0, 1) - 1; return 1 + t * t * ((s + 1) * t + s); };
/** frame-rate independent exponential approach */
export const damp = (cur, target, rate, dt) => lerp(cur, target, 1 - Math.exp(-rate * dt));
export const TAU = Math.PI * 2;
export const DEG = Math.PI / 180;

/** damped spring step for press travel and rebound: returns [x, v] */
export function spring(x, v, target, k, c, dt) {
  const a = -k * (x - target) - c * v;
  v += a * dt;
  x += v * dt;
  return [x, v];
}

/** mulberry32 seeded random in [0,1) */
export function rng(seed) {
  let a = seed >>> 0;
  const f = () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  f.range = (lo, hi) => lo + (hi - lo) * f();
  f.int = (lo, hi) => Math.floor(lo + (hi - lo + 1) * f());
  f.pick = (arr) => arr[Math.floor(f() * arr.length)];
  f.sign = () => (f() < 0.5 ? -1 : 1);
  return f;
}

// ---------------------------------------------------------------- value noise (2D/3D), deterministic
const PERM = new Uint8Array(512);
(() => { const r = rng(1337); const p = [...Array(256).keys()]; for (let i = 255; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; } for (let i = 0; i < 512; i++) PERM[i] = p[i & 255]; })();
const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const hash2 = (x, y) => PERM[(PERM[x & 255] + y) & 511] / 255;
const hash3 = (x, y, z) => PERM[(PERM[(PERM[x & 255] + y) & 511] + z) & 511] / 255;
export function noise2(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = fade(xf), v = fade(yf);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return lerp(lerp(a, b, u), lerp(c, d, u), v) * 2 - 1;
}
export function noise3(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi, u = fade(xf), v = fade(yf), w = fade(zf);
  const c000 = hash3(xi, yi, zi), c100 = hash3(xi + 1, yi, zi), c010 = hash3(xi, yi + 1, zi), c110 = hash3(xi + 1, yi + 1, zi);
  const c001 = hash3(xi, yi, zi + 1), c101 = hash3(xi + 1, yi, zi + 1), c011 = hash3(xi, yi + 1, zi + 1), c111 = hash3(xi + 1, yi + 1, zi + 1);
  return lerp(lerp(lerp(c000, c100, u), lerp(c010, c110, u), v), lerp(lerp(c001, c101, u), lerp(c011, c111, u), v), w) * 2 - 1;
}
export function fbm2(x, y, oct = 4) { let s = 0, a = 0.5, f = 1; for (let i = 0; i < oct; i++) { s += a * noise2(x * f, y * f); f *= 2.03; a *= 0.5; } return s; }
export function fbm3(x, y, z, oct = 3) { let s = 0, a = 0.5, f = 1; for (let i = 0; i < oct; i++) { s += a * noise3(x * f, y * f, z * f); f *= 2.03; a *= 0.5; } return s; }

// ---------------------------------------------------------------- sim-time scheduler (pauses with the game)
export class Timers {
  constructor() { this.t = 0; this.list = []; }
  /** run fn after `sec` seconds of game time; returns a cancel function */
  after(sec, fn) { const e = { at: this.t + sec, fn, dead: false }; this.list.push(e); return () => { e.dead = true; }; }
  update(dt) {
    this.t += dt;
    if (!this.list.length) return;
    const due = this.list.filter((e) => !e.dead && e.at <= this.t);
    this.list = this.list.filter((e) => !e.dead && e.at > this.t);
    due.sort((a, b) => a.at - b.at).forEach((e) => e.fn());
  }
  clear() { this.list.length = 0; }
}

/** reading time for a caption with no recording (silent fallback): seconds */
export function readSeconds(text) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean).length;
  return clamp(0.9 + words * 0.36, 1.6, 9);
}
