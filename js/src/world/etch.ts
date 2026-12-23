// What a gate wall has engraved in its crystal: the top line (the question, a hint or the working), the drawings'
// lines and labels, and the drawings' frosted areas. Each is a canvas laid over a rectangle of the wall in wall-local
// metres (x across from the centre, y up from the floor) and baked only when its content or the layout changes.
// A texel stores coverage in red, the element's id times coverage in blue (id = blue / red, in buckets of 4 so the
// soft edges still decode to the right element) and the progress along a stroke times coverage in green. A small
// state texture holds each element's colour, opacity and how far its stroke has drawn, refreshed every frame from
// the layout it mirrors (js/src/ui/etchPainter.ts), so colours, fades and drawn-in strokes animate without a bake.
// At each bake a coarse map of the nearest element is also made (read where each is drawn fully, so it is exact): the
// light and the soft bed round a mark take their element from it, since a blurred lookup is too faint to name it.
// The shader (ETCH_GLSL) cuts each element into the face as a groove: a light core in its colour, the wall of the cut
// toward the light in shade and the far wall catching it; the frosted areas tint the glass under them.
import * as THREE from 'three'

/** elements per namespace (the top line uses ids 0..63, the drawings 64..127) */
export const ETCH_IDS = 64
const W = ETCH_IDS * 2

export interface EtchLayer {
  canvas: HTMLCanvasElement
  ctx: CanvasRenderingContext2D
  tex: THREE.CanvasTexture
  /** the wall-local rectangle the canvas covers: x0, y0, x1, y1 */
  rect: THREE.Vector4
  texel: THREE.Vector2
  /** the nearest element's id over the layer (red: id in buckets of 4, green: 255 where one was found) */
  ids: THREE.DataTexture
}

/** a canvas (a stand-in without a page, so the walls can be built headless: the engine tests run in Node) */
export function makeCanvas(w: number, h: number): HTMLCanvasElement {
  if (typeof document === 'undefined') return { width: w, height: h, getContext: () => null } as unknown as HTMLCanvasElement
  const c = document.createElement('canvas')
  c.width = w; c.height = h
  return c
}
function layer(): EtchLayer {
  const canvas = makeCanvas(4, 4)
  const ctx = canvas.getContext('2d', { willReadFrequently: false })!
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.NoColorSpace
  // mipmapped: a blurred lookup gives the soft light round a crystal line
  tex.minFilter = THREE.LinearMipmapLinearFilter
  tex.magFilter = THREE.LinearFilter
  tex.generateMipmaps = true
  tex.anisotropy = 4
  return { canvas, ctx, tex, rect: new THREE.Vector4(0, 0, 0, 0), texel: new THREE.Vector2(0.25, 0.25), ids: idTexture(new Uint8Array(4), 1, 1) }
}
function idTexture(data: Uint8Array, w: number, h: number): THREE.DataTexture {
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat)
  t.colorSpace = THREE.NoColorSpace
  t.minFilter = t.magFilter = THREE.NearestFilter
  t.generateMipmaps = false
  t.needsUpdate = true
  return t
}
let small: { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null = null
/** the nearest element's id at every cell of a coarse grid over a baked layer (the layer scaled down on the GPU, so
 *  only a small copy is read back): a cell mostly inside one element reads its id exactly, then every cell takes the
 *  id of the nearest such cell (two chamfer passes). Rows run bottom-up, as the canvas texture is sampled. */
function nearestIds(src: HTMLCanvasElement): { data: Uint8Array; cw: number; ch: number } | null {
  const w = src.width, h = src.height
  const q = Math.max(1, Math.ceil(Math.max(w, h) / 1024))
  const cw = Math.ceil(w / q), ch = Math.ceil(h / q), n = cw * ch
  if (!small) {
    const canvas = makeCanvas(cw, ch), ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return null
    small = { canvas, ctx }
  }
  const { canvas, ctx } = small
  if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch }
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.imageSmoothingEnabled = true
  // plain bilinear: a sharper filter rings past full coverage at an edge, and the id read there would be wrong
  ctx.imageSmoothingQuality = 'low'
  ctx.drawImage(src, 0, 0, w, h, 0, 0, cw, ch)
  const px = ctx.getImageData(0, 0, cw, ch).data
  const id = new Int16Array(n).fill(-1)
  for (let i = 0; i < n; i++) {
    const r = px[i * 4]
    if (r < 150) continue
    // an id reads as id + 0.5: a cell that mixes two elements reads between, and stays unnamed
    const x = (px[i * 4 + 2] / r) * 63.75
    if (Math.abs(x - Math.floor(x) - 0.5) < 0.3) id[i] = Math.floor(x)
  }
  const d = new Float32Array(n)
  for (let i = 0; i < n; i++) d[i] = id[i] >= 0 ? 0 : 1e9
  const take = (i: number, j: number, cost: number) => { if (d[j] + cost < d[i]) { d[i] = d[j] + cost; id[i] = id[j] } }
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
    const i = y * cw + x
    if (x > 0) take(i, i - 1, 1)
    if (y > 0) { take(i, i - cw, 1); if (x > 0) take(i, i - cw - 1, 1.414); if (x < cw - 1) take(i, i - cw + 1, 1.414) }
  }
  for (let y = ch - 1; y >= 0; y--) for (let x = cw - 1; x >= 0; x--) {
    const i = y * cw + x
    if (x < cw - 1) take(i, i + 1, 1)
    if (y < ch - 1) { take(i, i + cw, 1); if (x < cw - 1) take(i, i + cw + 1, 1.414); if (x > 0) take(i, i + cw - 1, 1.414) }
  }
  const data = new Uint8Array(n * 4)
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
    const i = y * cw + x, o = ((ch - 1 - y) * cw + x) * 4
    if (id[i] >= 0) { data[o] = (id[i] % ETCH_IDS) * 4 + 2; data[o + 1] = 255 }
  }
  return { data, cw, ch }
}

/** the screen-to-wall map of one layout: wall x = ax * sx + bx, wall y = ay * sy + by (sx, sy in CSS px) */
export interface WallMap { ax: number; bx: number; ay: number; by: number }

/** the id's colour in the canvas (a stroke's progress t in 0..1 goes in green) */
export const idStyle = (id: number, t = 0) => `rgb(255,${Math.round(t * 255)},${(id % ETCH_IDS) * 4 + 2})`

export class Etch {
  /** 0: the top line, 1: the drawings' lines and labels, 2: the drawings' frosted areas (same rectangle as 1) */
  readonly layers: EtchLayer[] = [layer(), layer(), layer()]
  readonly state: THREE.DataTexture
  private data = new Uint8Array(W * 2 * 4)
  private dirty = false
  readonly uniforms: Record<string, THREE.IUniform>

  constructor() {
    this.state = new THREE.DataTexture(this.data, W, 2, THREE.RGBAFormat)
    this.state.colorSpace = THREE.NoColorSpace
    this.state.minFilter = this.state.magFilter = THREE.NearestFilter
    this.state.needsUpdate = true
    const [a, b, c] = this.layers
    this.uniforms = {
      uEtch0: { value: a.tex }, uEtchRect0: { value: a.rect }, uEtchTexel0: { value: a.texel },
      uEtch1: { value: b.tex }, uEtchRect1: { value: b.rect }, uEtchTexel1: { value: b.texel },
      uEtch2: { value: c.tex },
      uEtchIds0: { value: a.ids }, uEtchIds1: { value: b.ids },
      uEtchState: { value: this.state },
      uEtchOn: { value: 0 },
      uDrain: { value: 0 },
      uEtchBoost: { value: 0 },
    }
  }

  /** size a layer for a wall rectangle at a density (canvas px per metre, at most 4096 px a side), clear it and set
   *  its transform so the caller can draw in screen CSS px through the layout's map */
  begin(i: number, x0: number, y0: number, x1: number, y1: number, ppm: number, map: WallMap): CanvasRenderingContext2D {
    const L = this.layers[i]
    const k = Math.min(ppm, 4096 / Math.max(1e-3, x1 - x0), 4096 / Math.max(1e-3, y1 - y0))
    const w = Math.max(4, Math.ceil((x1 - x0) * k)), h = Math.max(4, Math.ceil((y1 - y0) * k))
    if (L.canvas.width !== w || L.canvas.height !== h) {
      L.canvas.width = w; L.canvas.height = h
      L.tex.dispose() // a new size needs a new GPU texture
    }
    L.rect.set(x0, y0, x0 + w / k, y0 + h / k)
    L.texel.set(1 / w, 1 / h)
    const ctx = L.ctx
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.globalCompositeOperation = 'source-over'
    ctx.fillStyle = '#000'
    ctx.fillRect(0, 0, w, h)
    // canvas x = (wall x - x0) * k, canvas y = (top - wall y) * k
    const top = y0 + h / k
    ctx.setTransform(map.ax * k, 0, 0, -map.ay * k, (map.bx - x0) * k, (top - map.by) * k)
    return ctx
  }
  end(i: number): void {
    const L = this.layers[i]
    L.tex.needsUpdate = true
    const m = i < 2 && L.ctx ? nearestIds(L.canvas) : null
    if (m) {
      L.ids.dispose()
      L.ids = idTexture(m.data, m.cw, m.ch)
      this.uniforms['uEtchIds' + i].value = L.ids
    }
  }
  /** an empty layer (nothing engraved there) */
  blank(i: number): void { this.layers[i].rect.set(0, 0, 0, 0) }

  /** one element's look: its colour (0..1), opacity and how far its stroke has drawn (0..1). under: the element a
   *  mark was copied from (where the mark is hidden or not drawn yet, the part under it shows), or -1. style: 0 a cut
   *  (words), 1 a crystal line (the drawing's lines, angles and squares) */
  set(ns: 0 | 1, id: number, r: number, g: number, b: number, a: number, trace = 1, under = -1, style = 0): void {
    const j = ((ns * ETCH_IDS) + (id % ETCH_IDS)) * 4, d = this.data
    const v = [r * 255, g * 255, b * 255, a * 255, trace * 255, under + 1, style * 255]
    for (let c = 0; c < 7; c++) {
      const q = Math.round(Math.min(255, Math.max(0, v[c]))), at = c < 4 ? j + c : W * 4 + j + (c - 4)
      if (d[at] !== q) { d[at] = q; this.dirty = true }
    }
  }
  /** every element hidden */
  clear(): void { this.data.fill(0); this.dirty = true; this.flush() }
  flush(): void { if (this.dirty) { this.state.needsUpdate = true; this.dirty = false } }
  set on(v: number) { this.uniforms.uEtchOn.value = v }
  /** the screen's pixel ratio at the bake: the light and the bed round a mark are blurred over a set size on screen,
   *  not a set number of texels (a denser layer would shrink them to nothing) */
  set density(dpr: number) { this.uniforms.uEtchBoost.value = Math.log2(Math.max(1, dpr)) }
  set drain(v: number) { this.uniforms.uDrain.value = v }

  dispose(): void { for (const L of this.layers) { L.tex.dispose(); L.ids.dispose() } this.state.dispose() }
}

/** the shader side: uniforms and etchAll(p, col) for a wall-local point p */
export const ETCH_GLSL = /* glsl */ `
uniform sampler2D uEtch0; uniform vec4 uEtchRect0; uniform vec2 uEtchTexel0;
uniform sampler2D uEtch1; uniform vec4 uEtchRect1; uniform vec2 uEtchTexel1;
uniform sampler2D uEtch2;
uniform sampler2D uEtchIds0; uniform sampler2D uEtchIds1;
uniform sampler2D uEtchState;
uniform float uEtchOn;
uniform float uDrain;
uniform float uEtchBoost;
// a layer holds 1.5 texels per screen pixel: read a little up its mip chain so its edges are filtered, never aliased
const float ETCH_LOD = 0.58;
// a blurred read: four taps half a mip texel apart round p, so a coarse level never shows its texels as steps
vec4 etchSoft(sampler2D tex, vec2 uv, vec2 texel, float lod) {
  vec2 o = texel * exp2(lod) * 0.5;
  return 0.25 * (textureLod(tex, uv + vec2(-o.x, -o.y), lod) + textureLod(tex, uv + vec2(o.x, -o.y), lod)
    + textureLod(tex, uv + vec2(-o.x, o.y), lod) + textureLod(tex, uv + vec2(o.x, o.y), lod));
}
vec4 etchState(float id, float row) { return textureLod(uEtchState, vec2((id + 0.5) / ${W.toFixed(1)}, row), 0.0); }
vec2 etchUv(vec4 rect, vec2 p) { return (p - rect.xy) / max(rect.zw - rect.xy, vec2(1e-4)); }
bool etchIn(vec2 uv) { return uv.x > 0.0 && uv.y > 0.0 && uv.x < 1.0 && uv.y < 1.0; }
// an element's colour and opacity at progress t along it (zero past its drawn end); a hidden mark shows its part
vec4 etchLook(float base, float id, float t) {
  vec4 c = etchState(base + id, 0.25), r = etchState(base + id, 0.75);
  c.a *= step(t, r.r + 0.004);
  if (c.a <= 0.0 && r.g > 0.0) {
    float u = floor(r.g * 255.0 + 0.5) - 1.0;
    c = etchState(base + u, 0.25);
    c.a *= step(t, etchState(base + u, 0.75).r + 0.004);
  }
  return c;
}
// one cut layer, lit from up and to the left (a soft dark bed under it all). A word is a groove: its upper wall in shade, its lower wall catching the
// light, a soft shadow round it on the face, so it reads over any part of the crystal. A drawing's line is a crystal
// rod set in the face: a bright core, its facet toward the light white, the far facet in a deeper tint, a fine dark
// edge that keeps it crisp and a faint light in the crystal round it. glow: the drain's bright front passing through
void etchCut(sampler2D tex, sampler2D ids, vec4 rect, vec2 texel, float base, vec2 p, float keep, float glow, vec3 tint, inout vec3 col) {
  vec2 uv = etchUv(rect, p);
  if (!etchIn(uv)) return;
  // explicit levels: inside these branches the screen derivatives that pick a mip level are not defined
  vec4 s = textureLod(tex, uv, ETCH_LOD);
  vec4 a = textureLod(tex, uv + texel * vec2(-1.6, 1.6), ETCH_LOD);
  vec4 b = textureLod(tex, uv + texel * vec2(1.6, -1.6), ETCH_LOD);
  vec4 g = etchSoft(tex, uv, texel, 2.6 + uEtchBoost);
  // the bed: a faint, tight darkening of the crystal that follows every mark's shape (never a box), so pale marks keep
  // their contrast where the wall is bright; it comes and goes with its element
  vec4 bd = etchSoft(tex, uv, texel, 3.0 + uEtchBoost);
  // the nearest element, exact (see nearestIds), or -1 where the layer has none
  vec4 nn = textureLod(ids, uv, 0.0);
  float near = nn.g > 0.5 ? floor(nn.r * 63.75) : -1.0;
  if (bd.r > 0.004 && keep > 0.0) {
    float bid = near >= 0.0 ? near : floor(bd.b / bd.r * 63.75);
    // faded out toward the layer's own edges (in texels), so it never shows a straight cut
    vec2 te = min(uv, 1.0 - uv) / texel;
    float edge = smoothstep(0.0, 14.0 * exp2(uEtchBoost), min(te.x, te.y));
    col *= 1.0 - 0.16 * smoothstep(0.0, 0.32, bd.r) * etchLook(base, bid, 1.0).a * keep * edge; // faint and tight: a wide one reads as blur
  }
  if (max(max(s.r, g.r), max(a.r, b.r)) < 0.004 || keep <= 0.0) return;
  // which element a pixel belongs to, read where it is drawn most fully: on a line's soft edge the 8-bit id is too faint
  // to read (it would name another element there, dropping or darkening that pixel into a stepped edge), so it comes
  // from the strongest of the pixel and its neighbours on both diagonals
  vec4 m = s;
  if (a.r > m.r) m = a;
  if (b.r > m.r) m = b;
  vec4 e = textureLod(tex, uv + texel * vec2(1.6, 1.6), ETCH_LOD), f = textureLod(tex, uv + texel * vec2(-1.6, -1.6), ETCH_LOD);
  if (e.r > m.r) m = e;
  if (f.r > m.r) m = f;
  float mid = floor(m.b / max(m.r, 1e-3) * 63.75), mt = m.g / max(m.r, 1e-3);
  if (s.r < 0.6) {
    // round the mark, on the face: a fine shadow, and for a crystal line its light spreading into the glass
    vec4 n = a.r > b.r ? a : b;
    if (n.r > 0.02) {
      float nid = mid;
      vec4 cn = etchLook(base, nid, mt);
      float line = etchState(base + nid, 0.75).b;
      // words keep a fine shadow; a crystal rod is set in a crisp dark outline (its bevel's foot)
      col *= 1.0 - mix(0.34, 0.5, line) * n.r * (1.0 - s.r) * cn.a * keep;
    }
    if (g.r > 0.004) {
      float gid = near >= 0.0 ? near : floor(g.b / g.r * 63.75);
      vec4 cg = etchLook(base, gid, 1.0);
      float line = etchState(base + gid, 0.75).b;
      // faded in smoothly from nothing (a threshold would follow the blurred layer's 8-bit steps as a jagged fringe)
      float sure = smoothstep(0.004, 0.07, g.r);
      // a neon crystal line lights the glass round it in its own colour: a tight glow and a wide soft one
      col += cg.rgb * min(1.0, g.r * 2.2) * 0.06 * (1.0 - s.r) * cg.a * line * keep * sure; // a faint breath of light only: a halo would blur the cut
    }
  }
  if (s.r < 0.02) return;
  float id = mid;
  vec4 c = etchLook(base, id, mt);
  float vis = c.a * smoothstep(0.02, 0.6, s.r) * keep;
  if (vis <= 0.0) return;
  float toL = clamp(s.r - a.r, 0.0, 1.0), awayL = clamp(s.r - b.r, 0.0, 1.0);
  vec3 mark;
  vec4 rs = etchState(base + id, 0.75);
  if (rs.b > 0.5) {
    // a mark (style 0.75: a hint's amber, a right answer's green) is cut in its own colour with only a thin white
    // ridge; where it is not drawn in yet, the part under it shows as its usual rod
    float mk = (rs.b < 0.9 && etchState(base + id, 0.25).a * step(mt, rs.r + 0.004) > 0.0) ? 1.0 : 0.0;
    // a cut crystal rod: a narrow white ridge down its middle and a bevelled facet either side, the one facing the
    // key light (upper left) pale and bright, the other deep and saturated. Which way is across the rod comes from
    // the layer itself, read either side of the pixel at about two thirds of the rod's half width
    float d = 3.5 * exp2(uEtchBoost), lo = 0.6 + uEtchBoost;
    float qR = textureLod(tex, uv + vec2(texel.x * d, 0.0), lo).r, qL = textureLod(tex, uv - vec2(texel.x * d, 0.0), lo).r;
    float qU = textureLod(tex, uv + vec2(0.0, texel.y * d), lo).r, qD = textureLod(tex, uv - vec2(0.0, texel.y * d), lo).r;
    vec2 gq = vec2(qR - qL, qU - qD);
    float gl = length(gq);
    float across = smoothstep(0.03, 0.22, gl);
    float lit = gl > 1e-3 ? dot(-gq / gl, normalize(vec2(-0.6, 0.8))) : 0.0;
    // the line's own hue, saturated (cubed), so a pale cyan side cuts as a clear blue crystal and an arc as violet
    vec3 hue = min(pow(c.rgb, vec3(mix(3.0, 2.0, mk))) * 1.15, vec3(1.0));
    vec3 facet = mix(hue * mix(0.62, 0.8, mk), mix(hue, vec3(1.0), mix(0.38, 0.12, mk)), 0.5 + 0.5 * lit);
    vec3 ridge = mix(hue, vec3(1.0), mix(0.86, 0.3, mk));
    mark = mix(ridge, facet, across);
  } else {
    mark = c.rgb * (1.0 - 0.5 * toL) + vec3(1.0) * awayL * 0.3;
  }
  col = mix(col, mix(mark, vec3(1.0), glow), vis);
}
// the drawing's areas: an inset crystal pane, clearer glass faintly in its colour with the crystal still showing
// through, and a fine lit bevel just inside its edge (an angle's wedge a soft fill in its colour, under its arc line)
void etchFrost(vec2 p, float keep, vec3 tint, inout vec3 col) {
  vec2 uv = etchUv(uEtchRect1, p);
  if (!etchIn(uv)) return;
  vec4 s = textureLod(uEtch2, uv, ETCH_LOD);
  if (s.r < 0.02) return;
  float id = floor(s.b / s.r * 63.75);
  vec4 c = etchLook(${ETCH_IDS.toFixed(1)}, id, 0.0);
  float thin = etchState(${ETCH_IDS.toFixed(1)} + id, 0.75).b;
  // an angle's wedge: a soft fill in its own colour under the arc line
  if (thin > 0.5) { col = mix(col, c.rgb * c.rgb * 0.95, 0.55 * c.a * smoothstep(0.35, 0.65, s.r) * keep); return; } // a crisp-edged wedge
  float rim = clamp((1.0 - textureLod(uEtch2, uv, 3.0 + uEtchBoost).r) * 2.4, 0.0, 1.0) * s.r;
  // a flat frosted crystal plate inside the drawing, a touch lighter than the wall (never a milky block), with a fine
  // lit bevel just inside its edge
  vec3 pane = col * 0.86 + mix(c.rgb, vec3(1.0), 0.5) * 0.07 + mix(c.rgb, vec3(1.0), 0.4) * rim * 0.2;
  col = mix(col, pane, c.a * s.r * keep);
}
// the proof drains out to the latches at both jambs: the engraving goes from the centre outward behind a bright front
float etchKeep(vec2 p, float halfW) {
  float front = uDrain * (halfW + 0.5);
  return uEtchOn * (uDrain <= 0.0 ? 1.0 : smoothstep(front - 0.02, front + 0.35, abs(p.x)));
}
float etchFront(vec2 p, float halfW) {
  return uDrain <= 0.0 || uDrain >= 1.0 ? 0.0 : exp(-pow((abs(p.x) - uDrain * (halfW + 0.5) - 0.12) / 0.14, 2.0)) * 0.85;
}
void etchAll(vec2 p, float halfW, vec3 tint, inout vec3 col) {
  if (uEtchOn <= 0.0) return;
  float keep = etchKeep(p, halfW), glow = etchFront(p, halfW);
  etchFrost(p, keep, tint, col);
  etchCut(uEtch1, uEtchIds1, uEtchRect1, uEtchTexel1, ${ETCH_IDS.toFixed(1)}, p, keep, glow, tint, col);
  etchCut(uEtch0, uEtchIds0, uEtchRect0, uEtchTexel0, 0.0, p, keep, glow, tint, col);
}
`
