// =====================================================================
// COIN - the symbol coin: every opened gate gives a gold coin stamped with its god's symbol (EMBLEMS[k]).
// The coin is one image (assets/images/ui/coin.webp: the Figma AI blank coin, tools/process_coin.py); the
// symbol is SVG over its plain face, raised gold lit from the upper left (as the art is) with an enamel line
// in the god's gem colour. Vector over a 512 px image, so it is crisp from the HUD tally to the award pop.
// =====================================================================
import { EMBLEMS, EMBLEM_GEMS } from '../content/emblems.js';

export const COIN_SRC = 'assets/images/ui/coin.webp';
const NS = 'http://www.w3.org/2000/svg';
let uid = 0;

function svgEl(tag, attrs = {}) {
  const e = document.createElementNS(NS, tag);
  for (const a in attrs) e.setAttribute(a, attrs[a]);
  return e;
}

/** a coin: <span class="coin"> holding the art and gate k's symbol (k < 0: a blank coin).
 *  shade: a dark wash for the edge-on moments of a spin; gleam: a light band to sweep across the face. */
export function makeCoin(k = -1, { cls = '', shade = false, gleam = false } = {}) {
  const el = document.createElement('span');
  el.className = 'coin' + (cls ? ' ' + cls : '');
  const img = document.createElement('img');
  img.className = 'coin__art'; img.src = COIN_SRC; img.alt = ''; img.width = img.height = 512; img.decoding = 'async'; img.draggable = false;
  el.appendChild(img);
  el.appendChild(svgEl('svg', { class: 'coin__sym', viewBox: '0 0 24 24', 'aria-hidden': 'true', focusable: 'false' }));
  if (shade) { const s = document.createElement('span'); s.className = 'coin__shade'; el.appendChild(s); }
  if (gleam) { const g = document.createElement('span'); g.className = 'coin__gleam'; g.appendChild(document.createElement('i')); el.appendChild(g); }
  setSymbol(el, k);
  return el;
}

/** stamp gate k's symbol on a coin from makeCoin (k < 0: a blank face) */
export function setSymbol(coin, k) {
  const svg = coin.querySelector('.coin__sym');
  svg.textContent = '';
  const blank = !(k >= 0 && k < EMBLEMS.length);
  coin.classList.toggle('is-blank', blank);
  if (blank) return;
  coin.style.setProperty('--gem', EMBLEM_GEMS[k]);
  // the raised metal: bright where it faces the light (upper left), deep gold below
  const id = 'coin-metal-' + (++uid);
  const grad = svgEl('linearGradient', { id, gradientUnits: 'userSpaceOnUse', x1: 5, y1: 3, x2: 19, y2: 21 });
  [['0', '#fff7d6'], ['0.45', '#f8cd52'], ['1', '#c48612']].forEach(([o, c]) => grad.appendChild(svgEl('stop', { offset: o, 'stop-color': c })));
  const defs = svgEl('defs'); defs.appendChild(grad); svg.appendChild(defs);
  // the struck recess, the cast shadow (lower right), the lit edge (upper left), the raised gold, the enamel in its channel
  const d = EMBLEMS[k];
  [['sink'], ['lo', 'translate(.42 .56)'], ['hi', 'translate(-.3 -.4)'], ['body'], ['channel'], ['inlay']].forEach(([c, t]) => {
    const p = svgEl('path', { d, class: 'coin__sym-' + c });
    if (t) p.setAttribute('transform', t);
    if (c === 'body') p.setAttribute('stroke', `url(#${id})`);
    svg.appendChild(p);
  });
}

/** a four-point sparkle (gold), for the award's burst and trail; parent decides fixed or absolute placing */
export function makeSpark(parent, size) {
  const s = document.createElement('i');
  s.className = 'coin-spark';
  if (size) { s.style.width = s.style.height = size + 'px'; s.style.margin = (-size / 2) + 'px 0 0 ' + (-size / 2) + 'px'; }
  parent.appendChild(s);
  return s;
}
