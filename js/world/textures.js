// =====================================================================
// TEXTURES - every surface texture is generated here at start-up (no image downloads).
// Tileable value noise -> albedo / height -> normal maps. Cached; disposed only on full teardown.
// =====================================================================
import * as THREE from '../vendor/three/three.module.min.js';
import { rng, clamp, lerp } from '../core/util.js';

const cache = new Map();
let ANISO = 4;
export function setAnisotropy(n) { ANISO = n; }

// ---------------------------------------------------------------- tileable noise
function makeTileNoise(seed) {
  const r = rng(seed);
  const N = 256, g = new Float32Array(N * N);
  for (let i = 0; i < g.length; i++) g[i] = r();
  // value noise at integer lattice with period p (p divides 256)
  return (x, y, p) => {
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    const x0 = ((xi % p) + p) % p, y0 = ((yi % p) + p) % p, x1 = (x0 + 1) % p, y1 = (y0 + 1) % p;
    const a = g[y0 * N + x0], b = g[y0 * N + x1], c = g[y1 * N + x0], d = g[y1 * N + x1];
    return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
  };
}
const TN = makeTileNoise(7), TN2 = makeTileNoise(99);
/** tileable fbm over a texture of size S: base period `p` cells across the tile */
function tfbm(n, x, y, S, p, oct = 5, gain = 0.5) {
  let s = 0, a = 0.5, per = p, norm = 0;
  for (let o = 0; o < oct; o++) { s += a * n((x / S) * per, (y / S) * per, per); norm += a; per *= 2; a *= gain; }
  return s / norm;
}

function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

function heightToNormal(hgt, S, strength) {
  const out = new Uint8ClampedArray(S * S * 4);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const l = hgt[y * S + ((x - 1 + S) % S)], r = hgt[y * S + ((x + 1) % S)];
      const u = hgt[((y - 1 + S) % S) * S + x], d = hgt[((y + 1) % S) * S + x];
      let nx = (l - r) * strength, ny = (u - d) * strength, nz = 1;
      const inv = 1 / Math.hypot(nx, ny, nz);
      const i = (y * S + x) * 4;
      out[i] = (nx * inv * 0.5 + 0.5) * 255; out[i + 1] = (ny * inv * 0.5 + 0.5) * 255; out[i + 2] = (nz * inv * 0.5 + 0.5) * 255; out[i + 3] = 255;
    }
  }
  return out;
}

function texFrom(data, S, srgb, H = S) {
  const t = new THREE.DataTexture(data, S, H, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
  t.anisotropy = ANISO;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.needsUpdate = true;
  return t;
}
function texFromCanvas(c, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = ANISO;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  return t;
}

function memo(key, fn) { if (!cache.has(key)) cache.set(key, fn()); return cache.get(key); }

// ---------------------------------------------------------------- stone (carved volcanic tuff)
export function stone() {
  return memo('stone', () => {
    const S = 512, col = new Uint8ClampedArray(S * S * 4), hgt = new Float32Array(S * S);
    const r = rng(3);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const big = tfbm(TN, x, y, S, 4, 4), mid = tfbm(TN2, x, y, S, 16, 4), fine = tfbm(TN, x + 31, y + 17, S, 64, 3);
      let pore = tfbm(TN2, x + 70, y + 3, S, 48, 2); pore = pore < 0.3 ? (0.3 - pore) * 3.2 : 0;
      const h = big * 0.45 + mid * 0.35 + fine * 0.2 - pore * 0.6;
      hgt[y * S + x] = h;
      const v = 0.62 + (big - 0.5) * 0.35 + (mid - 0.5) * 0.25 + (fine - 0.5) * 0.12 - pore * 0.35;
      const i = (y * S + x) * 4;
      col[i] = clamp(v * 205 + 8, 0, 255); col[i + 1] = clamp(v * 198 + 6, 0, 255); col[i + 2] = clamp(v * 184, 0, 255); col[i + 3] = 255;
    }
    void r;
    return { map: texFrom(col, S, true), normal: texFrom(heightToNormal(hgt, S, 7), S, false) };
  });
}

// ---------------------------------------------------------------- simple ashlar: clean tan-grey blocks, dark recessed mortar
/** readable rectangular blocks in staggered courses (6 courses x 3 blocks per tile), warm tan/grey volcanic
 *  stone, low noise, crisp dark mortar joints and slightly softened block edges. */
export function brick() {
  return memo('brick', () => {
    const S = 512, col = new Uint8ClampedArray(S * S * 4), hgt = new Float32Array(S * S);
    const rows = 6, cols = 3, bh = S / rows, bw = S / cols, J = 5; // joint half-width in px
    const r = rng(11), tint = [], hue = [];
    for (let i = 0; i < rows * cols; i++) { tint.push(r()); hue.push(r()); }
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const row = Math.floor(y / bh), off = (row % 2) * bw * 0.5;
      const xx = (x + off) % S, c = Math.floor(xx / bw);
      const lx = xx - c * bw, ly = y - row * bh;
      const edge = Math.min(lx, bw - lx, ly, bh - ly);
      const mortar = edge < J ? 1 : edge < J + 1.5 ? 1 - (edge - J) / 1.5 : 0;
      const bevel = clamp((edge - J) / 7, 0, 1);
      const n = tfbm(TN, x, y, S, 16, 3), f = tfbm(TN2, x + 40, y + 9, S, 64, 2);
      const id = row * cols + c, t = tint[id], hh = hue[id];
      hgt[y * S + x] = (1 - mortar) * (0.55 + 0.45 * Math.sqrt(bevel)) + (n - 0.5) * 0.08 + (f - 0.5) * 0.05;
      // block tone: tan to grey per block, gentle in-block variation
      const g2 = tfbm(TN, x + 91, y + 57, S, 128, 1);
      const v = 0.72 + (t - 0.5) * 0.18 + (n - 0.5) * 0.12 + (f - 0.5) * 0.08 + (g2 - 0.5) * 0.08 - (1 - bevel) * 0.06;
      const warm = hh; // 0 = grey tuff, 1 = warm tan
      const R = v * (178 + warm * 14), G = v * (172 + warm * 6), B = v * (162 - warm * 10);
      const i = (y * S + x) * 4;
      col[i] = lerp(R, 58, mortar); col[i + 1] = lerp(G, 52, mortar); col[i + 2] = lerp(B, 46, mortar); col[i + 3] = 255;
    }
    return { map: texFrom(col, S, true), normal: texFrom(heightToNormal(hgt, S, 4), S, false) };
  });
}

// ---------------------------------------------------------------- carved relief (floral scroll panel)
export function carve() {
  return memo('carve', () => {
    const S = 512, c = canvas(S, S), g = c.getContext('2d');
    g.fillStyle = '#000'; g.fillRect(0, 0, S, S);
    g.lineCap = 'round'; g.lineJoin = 'round';
    const scroll = (cx, cy, rad, dir, w) => {
      g.beginPath();
      for (let a = 0; a < Math.PI * 3.2; a += 0.08) { const rr = rad * (1 - a / (Math.PI * 3.6)); g.lineTo(cx + Math.cos(a * dir) * rr, cy + Math.sin(a * dir) * rr); }
      g.lineWidth = w; g.stroke();
    };
    const leaf = (x, y, ang, len, w) => {
      g.save(); g.translate(x, y); g.rotate(ang); g.beginPath(); g.moveTo(0, 0);
      g.quadraticCurveTo(len * 0.5, -w, len, 0); g.quadraticCurveTo(len * 0.5, w, 0, 0); g.fill(); g.restore();
    };
    g.filter = 'blur(2.2px)';
    for (let k = 0; k < 2; k++) {
      const oy = k * S / 2;
      g.strokeStyle = '#bbb'; g.fillStyle = '#ddd';
      g.lineWidth = 14; g.beginPath(); g.moveTo(-10, oy + S * 0.25);
      for (let x = -10; x <= S + 10; x += 8) g.lineTo(x, oy + S * 0.25 + Math.sin(x / S * Math.PI * 4) * S * 0.09);
      g.stroke();
      for (let i = 0; i < 4; i++) {
        const cx = (i + 0.5) * S / 4, up = i % 2 ? 1 : -1, cy = oy + S * 0.25 + up * S * 0.11;
        g.strokeStyle = '#fff'; scroll(cx, cy, 30, up, 9);
        g.fillStyle = '#e6e6e6'; leaf(cx - 6, oy + S * 0.25, -up * 0.9 - 1.6, 42, 13); leaf(cx + 6, oy + S * 0.25, up * 0.9 - 1.5 + Math.PI, -40, 12);
      }
      g.fillStyle = '#f4f4f4';
      for (let i = 0; i < 8; i++) { g.beginPath(); g.arc((i + 0.25) * S / 8, oy + S * 0.47, 5, 0, Math.PI * 2); g.fill(); g.beginPath(); g.arc((i + 0.25) * S / 8, oy + S * 0.03, 5, 0, Math.PI * 2); g.fill(); }
    }
    g.filter = 'none';
    const img = g.getImageData(0, 0, S, S).data;
    const hgt = new Float32Array(S * S), col = new Uint8ClampedArray(S * S * 4);
    for (let i = 0; i < S * S; i++) {
      const x = i % S, y = (i / S) | 0, n = tfbm(TN, x, y, S, 16, 3);
      const h = img[i * 4] / 255; hgt[i] = h * 1.0 + n * 0.12;
      const v = 0.55 + h * 0.25 + (n - 0.5) * 0.25;
      col[i * 4] = v * 210; col[i * 4 + 1] = v * 202; col[i * 4 + 2] = v * 186; col[i * 4 + 3] = 255;
    }
    return { map: texFrom(col, S, true), normal: texFrom(heightToNormal(hgt, S, 9), S, false) };
  });
}

// ---------------------------------------------------------------- bronze: albedo + roughness/metal (G=rough, B=metal)
export function bronze() {
  return memo('bronze', () => {
    const S = 256, col = new Uint8ClampedArray(S * S * 4), rm = new Uint8ClampedArray(S * S * 4);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const n = tfbm(TN, x, y, S, 8, 5), p = tfbm(TN2, x, y, S, 16, 4);
      const patina = clamp((p - 0.58) * 4, 0, 1);
      const i = (y * S + x) * 4, b = 0.85 + (n - 0.5) * 0.4;
      col[i] = lerp(216 * b, 96, patina); col[i + 1] = lerp(156 * b, 140, patina); col[i + 2] = lerp(69 * b, 112, patina); col[i + 3] = 255;
      rm[i] = 255; rm[i + 1] = clamp((0.32 + (n - 0.5) * 0.3 + patina * 0.5) * 255, 0, 255); rm[i + 2] = clamp((0.92 - patina * 0.7) * 255, 0, 255); rm[i + 3] = 255;
    }
    return { map: texFrom(col, S, true), rm: texFrom(rm, S, false) };
  });
}

// ---------------------------------------------------------------- ivory (fine grain)
export function ivory() {
  return memo('ivory', () => {
    const S = 256, col = new Uint8ClampedArray(S * S * 4);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const n = tfbm(TN, x, y, S, 8, 5), f = tfbm(TN2, x, y * 0.25, S, 64, 2);
      const v = 0.95 + (n - 0.5) * 0.08 + (f - 0.5) * 0.03, i = (y * S + x) * 4;
      col[i] = 255 * v; col[i + 1] = 247 * v; col[i + 2] = 225 * v; col[i + 3] = 255;
    }
    return { map: texFrom(col, S, true) };
  });
}

// ---------------------------------------------------------------- wood grain (and carved boomerang band)
export function wood() {
  return memo('wood', () => {
    const S = 256, col = new Uint8ClampedArray(S * S * 4), hgt = new Float32Array(S * S);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const n = tfbm(TN, x, y, S, 4, 4);
      const ring = Math.sin((x / S) * Math.PI * 2 * 9 + n * 9) * 0.5 + 0.5;
      const fine = tfbm(TN2, x, y * 0.08, S, 64, 2);
      const v = 0.72 + ring * 0.18 + (fine - 0.5) * 0.18, i = (y * S + x) * 4;
      hgt[y * S + x] = ring * 0.3 + fine * 0.3;
      col[i] = v * 160; col[i + 1] = v * 102; col[i + 2] = v * 58; col[i + 3] = 255;
    }
    return { map: texFrom(col, S, true), normal: texFrom(heightToNormal(hgt, S, 2.5), S, false) };
  });
}

// ---------------------------------------------------------------- black palm-fibre thatch
export function thatch() {
  return memo('thatch', () => {
    const S = 256, col = new Uint8ClampedArray(S * S * 4), hgt = new Float32Array(S * S);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const streak = tfbm(TN, x * 1, y * 0.06, S, 64, 3), layer = ((y / S) * 6) % 1;
      const h = streak * 0.7 + (1 - layer) * 0.5; hgt[y * S + x] = h;
      const v = 0.18 + streak * 0.22 + (1 - layer) * 0.06, i = (y * S + x) * 4;
      col[i] = v * 255 * 0.92; col[i + 1] = v * 255 * 0.86; col[i + 2] = v * 255 * 0.78; col[i + 3] = 255;
    }
    return { map: texFrom(col, S, true), normal: texFrom(heightToNormal(hgt, S, 4), S, false) };
  });
}

// ---------------------------------------------------------------- forest floor and paving
export function ground() {
  return memo('ground', () => {
    const S = 512, col = new Uint8ClampedArray(S * S * 4), hgt = new Float32Array(S * S);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const n = tfbm(TN, x, y, S, 6, 5), m = tfbm(TN2, x, y, S, 24, 4), f = tfbm(TN, x + 9, y + 3, S, 96, 2);
      const grass = clamp((n - 0.42) * 3, 0, 1), litter = clamp((m - 0.55) * 4, 0, 1);
      hgt[y * S + x] = n * 0.4 + m * 0.4 + f * 0.2;
      const i = (y * S + x) * 4;
      let rr = lerp(92, 74, grass), gg = lerp(76, 104, grass), bb = lerp(52, 46, grass);
      rr = lerp(rr, 128, litter * 0.6); gg = lerp(gg, 92, litter * 0.6); bb = lerp(bb, 50, litter * 0.6);
      const v = 0.85 + (f - 0.5) * 0.3;
      col[i] = rr * v; col[i + 1] = gg * v; col[i + 2] = bb * v; col[i + 3] = 255;
    }
    return { map: texFrom(col, S, true), normal: texFrom(heightToNormal(hgt, S, 4), S, false) };
  });
}

export function paving() {
  return memo('paving', () => {
    const S = 512, col = new Uint8ClampedArray(S * S * 4), hgt = new Float32Array(S * S);
    const r = rng(21);
    // irregular slabs: rows of random widths
    const rows = 4, rh = S / rows, cuts = [];
    for (let i = 0; i < rows; i++) { const xs = [0]; let x = 0; while (x < S - 60) { x += r.range(70, 150); if (x < S - 50) xs.push(x); } xs.push(S); cuts.push(xs); }
    const shade = []; for (let i = 0; i < 64; i++) shade.push(r());
    for (let y = 0; y < S; y++) {
      const row = Math.floor(y / rh), ly = y - row * rh, xs = cuts[row];
      for (let x = 0; x < S; x++) {
        let k = 0; while (k < xs.length - 2 && x >= xs[k + 1]) k++;
        const lx = x - xs[k], w = xs[k + 1] - xs[k];
        const edge = Math.min(lx, w - lx, ly, rh - ly);
        const n = tfbm(TN, x, y, S, 16, 5), f = tfbm(TN2, x, y, S, 64, 2);
        const groove = edge < 5 ? 1 - edge / 5 : 0;
        const bevel = edge < 12 ? (edge / 12) : 1;
        hgt[y * S + x] = bevel * 0.6 + n * 0.3 + f * 0.1 - groove * 0.4;
        const t = shade[(row * 13 + k) % 64], v = (0.6 + (t - 0.5) * 0.18 + (n - 0.5) * 0.25 + (f - 0.5) * 0.1) * (1 - groove * 0.55);
        const mossy = clamp((tfbm(TN2, x + 40, y, S, 8, 3) - 0.56) * 3, 0, 1) * groove;
        const i = (y * S + x) * 4;
        col[i] = lerp(v * 196, 70, mossy); col[i + 1] = lerp(v * 188, 96, mossy); col[i + 2] = lerp(v * 172, 44, mossy); col[i + 3] = 255;
      }
    }
    return { map: texFrom(col, S, true), normal: texFrom(heightToNormal(hgt, S, 6), S, false) };
  });
}

// ---------------------------------------------------------------- general noise (R: low, G: mid, B: high, A: cells) for shaders
export function noiseTex() {
  return memo('noise', () => {
    const S = 256, d = new Uint8ClampedArray(S * S * 4);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const i = (y * S + x) * 4;
      d[i] = tfbm(TN, x, y, S, 4, 4) * 255; d[i + 1] = tfbm(TN2, x, y, S, 16, 4) * 255; d[i + 2] = tfbm(TN, x + 50, y + 20, S, 64, 3) * 255; d[i + 3] = tfbm(TN2, x + 9, y + 77, S, 8, 2) * 255;
    }
    return texFrom(d, S, false);
  });
}

// ---------------------------------------------------------------- soft radial blob (contact shadows, glows)
export function blob() {
  return memo('blob', () => {
    const S = 128, c = canvas(S, S), g = c.getContext('2d');
    const gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.45, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, S, S);
    const t = texFromCanvas(c, false); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t;
  });
}

// ---------------------------------------------------------------- vertical light shaft gradient
export function shaft() {
  return memo('shaft', () => {
    const W = 64, H = 256, c = canvas(W, H), g = c.getContext('2d');
    const gx = g.createLinearGradient(0, 0, W, 0);
    gx.addColorStop(0, 'rgba(255,255,255,0)'); gx.addColorStop(0.5, 'rgba(255,255,255,1)'); gx.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gx; g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = 'destination-in';
    const gy = g.createLinearGradient(0, 0, 0, H);
    gy.addColorStop(0, 'rgba(0,0,0,0)'); gy.addColorStop(0.25, 'rgba(0,0,0,1)'); gy.addColorStop(0.8, 'rgba(0,0,0,0.6)'); gy.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gy; g.fillRect(0, 0, W, H);
    const t = texFromCanvas(c, false); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t;
  });
}

// ---------------------------------------------------------------- cloth: checked black-and-white wrap, woven ikat scarf
export function poleng() {
  return memo('poleng', () => {
    const S = 128, col = new Uint8ClampedArray(S * S * 4);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const ck = ((Math.floor(x / 32) + Math.floor(y / 32)) % 2), weave = ((x + y) % 4 < 2 ? 0.93 : 1) * (0.92 + TN(x / 4, y / 4, 32) * 0.08);
      const v = (ck ? 0.92 : 0.12) * weave, i = (y * S + x) * 4;
      col[i] = v * 250; col[i + 1] = v * 246; col[i + 2] = v * 236; col[i + 3] = 255;
    }
    return { map: texFrom(col, S, true) };
  });
}
export function ikat() {
  return memo('ikat', () => {
    const S = 128, col = new Uint8ClampedArray(S * S * 4);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const ux = x / S, uy = y / S;
      const dia = Math.abs(((ux * 4 + Math.abs((uy * 4) % 2 - 1)) % 1) - 0.5) < 0.12 + TN(x / 3, y / 3, 64) * 0.06;
      const band = Math.abs(uy - 0.5) > 0.42;
      const weave = ((x + y) % 3 === 0) ? 0.9 : 1;
      let r = 168, gg = 46, b = 38;
      if (dia) { r = 236; gg = 178; b = 92; }
      if (band) { r = 40; gg = 30; b = 28; }
      const i = (y * S + x) * 4;
      col[i] = r * weave; col[i + 1] = gg * weave; col[i + 2] = b * weave; col[i + 3] = 255;
    }
    return { map: texFrom(col, S, true) };
  });
}

// ---------------------------------------------------------------- leaf atlas (alpha): 4 cells across x 2 rows
// cells: 0 banana leaf, 1 fern frond, 2 palm frond, 3 broad leaf, 4 frangipani flower, 5 grass tuft, 6 lotus pad, 7 hanging vine
export function leafAtlas() {
  return memo('leaves', () => {
    const W = 1024, H = 512, c = canvas(W, H), g = c.getContext('2d');
    const cw = 256, ch = 256;
    const cell = (i, fn) => { g.save(); g.translate((i % 4) * cw, Math.floor(i / 4) * ch); g.beginPath(); g.rect(0, 0, cw, ch); g.clip(); fn(); g.restore(); };
    const leafPath = (x0, y0, x1, y1, w) => { const mx = (x0 + x1) / 2, my = (y0 + y1) / 2, dx = y1 - y0, dy = -(x1 - x0), l = Math.hypot(dx, dy); g.moveTo(x0, y0); g.quadraticCurveTo(mx + dx / l * w, my + dy / l * w, x1, y1); g.quadraticCurveTo(mx - dx / l * w, my - dy / l * w, x0, y0); };
    // 0 banana leaf: long paddle, torn edges, vertical (base at bottom)
    cell(0, () => {
      const gr = g.createLinearGradient(40, 0, 216, 0); gr.addColorStop(0, '#3f7a2c'); gr.addColorStop(0.5, '#69a23f'); gr.addColorStop(1, '#3a7030');
      g.fillStyle = gr; g.beginPath(); g.moveTo(128, 252);
      for (let y = 250; y > 8; y -= 6) { const w = Math.sin((250 - y) / 242 * Math.PI) * 92 + 8; const tear = (y % 36 < 6) ? 10 : 0; g.lineTo(128 - w + tear, y); }
      for (let y = 8; y < 250; y += 6) { const w = Math.sin((250 - y) / 242 * Math.PI) * 92 + 8; const tear = (y % 42 < 6) ? 12 : 0; g.lineTo(128 + w - tear, y); }
      g.closePath(); g.fill();
      g.strokeStyle = 'rgba(210,230,150,.55)'; g.lineWidth = 5; g.beginPath(); g.moveTo(128, 252); g.lineTo(128, 10); g.stroke();
      g.strokeStyle = 'rgba(30,60,20,.35)'; g.lineWidth = 1.5;
      for (let y = 240; y > 16; y -= 7) { g.beginPath(); g.moveTo(128, y); g.lineTo(40, y - 22); g.moveTo(128, y); g.lineTo(216, y - 22); g.stroke(); }
    });
    // 1 fern frond
    cell(1, () => {
      g.strokeStyle = '#3d6a28'; g.lineWidth = 4; g.beginPath(); g.moveTo(128, 254); g.quadraticCurveTo(122, 120, 128, 6); g.stroke();
      for (let y = 246; y > 14; y -= 9) {
        const t = (254 - y) / 240, w = Math.sin(t * Math.PI * 0.95 + 0.1) * 96 + 6;
        g.fillStyle = `hsl(${96 + t * 12}, ${48 + t * 10}%, ${24 + t * 14}%)`;
        g.beginPath(); leafPath(127, y, 127 - w, y - 14, 7); leafPath(129, y, 129 + w, y - 14, 7); g.fill();
      }
    });
    // 2 palm frond (pinnate, slender)
    cell(2, () => {
      g.strokeStyle = '#6b6a2a'; g.lineWidth = 5; g.beginPath(); g.moveTo(128, 255); g.lineTo(128, 2); g.stroke();
      for (let y = 250; y > 6; y -= 6) {
        const t = (255 - y) / 250, w = (Math.sin(t * Math.PI) * 0.8 + 0.2) * 118;
        g.fillStyle = `hsl(${78 + t * 14}, 46%, ${26 + t * 12}%)`;
        g.beginPath(); leafPath(127, y, 127 - w, y + 18, 4); leafPath(129, y, 129 + w, y + 18, 4); g.fill();
      }
    });
    // 3 broad tropical leaf (heart shape)
    cell(3, () => {
      const gr = g.createRadialGradient(128, 160, 10, 128, 140, 140); gr.addColorStop(0, '#78ad48'); gr.addColorStop(1, '#2f6127');
      g.fillStyle = gr; g.beginPath(); g.moveTo(128, 250);
      g.bezierCurveTo(20, 200, 10, 70, 128, 8); g.bezierCurveTo(246, 70, 236, 200, 128, 250); g.fill();
      g.strokeStyle = 'rgba(220,240,170,.5)'; g.lineWidth = 4; g.beginPath(); g.moveTo(128, 250); g.lineTo(128, 14); g.stroke();
      g.lineWidth = 2; for (let k = 0; k < 7; k++) { const y = 220 - k * 28; g.beginPath(); g.moveTo(128, y); g.quadraticCurveTo(80, y - 30, 44, y - 26 + k * 3); g.moveTo(128, y); g.quadraticCurveTo(176, y - 30, 212, y - 26 + k * 3); g.stroke(); }
    });
    // 4 frangipani flower (five petals, white with yellow heart)
    cell(4, () => {
      g.translate(128, 128);
      for (let k = 0; k < 5; k++) {
        g.save(); g.rotate(k * Math.PI * 2 / 5);
        const gr = g.createLinearGradient(0, 0, 0, -110); gr.addColorStop(0, '#f3c24a'); gr.addColorStop(0.35, '#fff6dc'); gr.addColorStop(1, '#fffdf4');
        g.fillStyle = gr; g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(-58, -40, -46, -112, 6, -112); g.bezierCurveTo(40, -100, 30, -40, 0, 0); g.fill(); g.restore();
      }
    });
    // 5 grass tuft
    cell(5, () => {
      const r = rng(5);
      for (let k = 0; k < 46; k++) {
        const x = r.range(40, 216), lean = r.range(-60, 60), h = r.range(120, 245);
        g.strokeStyle = `hsl(${80 + r.range(0, 26)}, 44%, ${22 + r.range(0, 22)}%)`; g.lineWidth = r.range(3, 6);
        g.beginPath(); g.moveTo(x, 256); g.quadraticCurveTo(x + lean * 0.3, 256 - h * 0.6, x + lean, 256 - h); g.stroke();
      }
    });
    // 6 lotus pad (top view, notch)
    cell(6, () => {
      const gr = g.createRadialGradient(128, 128, 6, 128, 128, 120); gr.addColorStop(0, '#87b552'); gr.addColorStop(1, '#3f7a35');
      g.fillStyle = gr; g.beginPath(); g.moveTo(128, 128); g.arc(128, 128, 118, -Math.PI / 2 + 0.14, Math.PI * 1.5 - 0.14); g.closePath(); g.fill();
      g.strokeStyle = 'rgba(220,240,170,.4)'; g.lineWidth = 2;
      for (let k = 0; k < 14; k++) { const a = -Math.PI / 2 + 0.3 + k * (Math.PI * 2 - 0.6) / 13; g.beginPath(); g.moveTo(128, 128); g.lineTo(128 + Math.cos(a) * 112, 128 + Math.sin(a) * 112); g.stroke(); }
    });
    // 7 hanging vine strand with small leaves
    cell(7, () => {
      g.strokeStyle = '#4a5f2a'; g.lineWidth = 4; g.beginPath(); g.moveTo(128, 0); g.bezierCurveTo(110, 80, 146, 170, 128, 256); g.stroke();
      for (let y = 10; y < 250; y += 16) { const x = 128 + Math.sin(y / 30) * 12; g.fillStyle = `hsl(${92 + (y % 3) * 8}, 45%, ${26 + (y % 5) * 3}%)`; g.beginPath(); leafPath(x, y, x + (y % 32 < 16 ? -38 : 38), y + 16, 9); g.fill(); }
    });
    const t = texFromCanvas(c, true);
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    t.premultiplyAlpha = false;
    return t;
  });
}

// ---------------------------------------------------------------- waterfall streaks (alpha foam)
export function foam() {
  return memo('foam', () => {
    const S = 256, d = new Uint8ClampedArray(S * S * 4);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const s = tfbm(TN, x, y * 0.12, S, 32, 4), f = tfbm(TN2, x, y, S, 32, 3);
      const v = clamp((s - 0.35) * 2.2 + (f - 0.5) * 0.5, 0, 1), i = (y * S + x) * 4;
      d[i] = 255; d[i + 1] = 255; d[i + 2] = 255; d[i + 3] = v * 255;
    }
    return texFrom(d, S, false);
  });
}

/** text drawn into a texture with a carved (engraved) look: returns { map, normal } sized w x h px */
export function carvedText(lines, w, h, opts = {}) {
  const c = canvas(w, h), g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.filter = `blur(${opts.blur || 2}px)`;
  lines.forEach((ln) => { g.font = ln.font; if (ln.spacing) g.letterSpacing = ln.spacing; g.fillText(ln.text, w / 2, ln.y * h); });
  g.filter = 'none';
  const img = g.getImageData(0, 0, w, h).data;
  const hgt = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) hgt[i] = -img[i * 4] / 255;
  // normal map (non-tiling edges are fine: the background is flat)
  const out = new Uint8ClampedArray(w * h * 4), col = new Uint8ClampedArray(w * h * 4);
  const s = opts.strength || 6;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    const l = hgt[y * w + Math.max(0, x - 1)], r = hgt[y * w + Math.min(w - 1, x + 1)], u = hgt[Math.max(0, y - 1) * w + x], d = hgt[Math.min(h - 1, y + 1) * w + x];
    // DataTexture rows run bottom-up: write row y to (h-1-y); green flips with it
    const nx = (l - r) * s, ny = -(u - d) * s, inv = 1 / Math.hypot(nx, ny, 1), o = ((h - 1 - y) * w + x) * 4;
    out[o] = (nx * inv * 0.5 + 0.5) * 255; out[o + 1] = (ny * inv * 0.5 + 0.5) * 255; out[o + 2] = (inv * 0.5 + 0.5) * 255; out[o + 3] = 255;
    const depth = -hgt[i];
    const sh = opts.ink || [70, 52, 30];
    col[o] = lerp(255, sh[0], depth); col[o + 1] = lerp(255, sh[1], depth); col[o + 2] = lerp(255, sh[2], depth); col[o + 3] = 255;
  }
  const mk = (data, srgb) => { const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = ANISO; t.needsUpdate = true; return t; };
  return { map: mk(col, true), normal: mk(out, false) };
}

export function disposeAll() { cache.forEach((v) => { if (v && v.isTexture) v.dispose(); else if (v) Object.values(v).forEach((t) => t && t.dispose && t.dispose()); }); cache.clear(); }

// ---------------------------------------------------------------- seal medallion faces (emblem engraved in brass)
import { EMBLEMS } from '../content/emblems.js';
export function emblemTexture(i) {
  return memo('emblem' + i, () => {
    const S = 256, c = canvas(S, S), g = c.getContext('2d');
    const gr = g.createRadialGradient(S * 0.42, S * 0.36, 10, S / 2, S / 2, S / 2);
    gr.addColorStop(0, '#f3cf8c'); gr.addColorStop(0.55, '#d89c45'); gr.addColorStop(1, '#7c5020');
    g.fillStyle = gr; g.beginPath(); g.arc(S / 2, S / 2, S / 2 - 2, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(70,40,10,.55)'; g.lineWidth = 6; g.beginPath(); g.arc(S / 2, S / 2, S / 2 - 16, 0, Math.PI * 2); g.stroke();
    g.save(); g.translate(S * 0.16, S * 0.16); g.scale(S * 0.68 / 24, S * 0.68 / 24);
    const p = new Path2D(EMBLEMS[i]);
    g.lineCap = 'round'; g.lineJoin = 'round';
    g.strokeStyle = 'rgba(255,240,200,.55)'; g.lineWidth = 2.6; g.translate(0.12, 0.12); g.stroke(p);
    g.translate(-0.24, -0.24); g.strokeStyle = '#0A2826'; g.lineWidth = 1.9; g.stroke(p);
    g.restore();
    const t = texFromCanvas(c, true); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t;
  });
}
