// What a gate wall has engraved in its crystal: the top line (the question, a hint or the working), the drawings'
// lines and labels, and the drawings' frosted areas. Each is a canvas laid over a rectangle of the wall in wall-local
// metres (x across from the centre, y up from the floor) and baked only when its content or the layout changes.
// A texel stores coverage in red, the element's id times coverage in blue (id = blue / red, in buckets of 4 so the
// soft edges still decode to the right element) and the progress along a stroke times coverage in green. A small
// state texture holds each element's colour, opacity and how far its stroke has drawn, refreshed every frame from
// the layout it mirrors (js/src/ui/etchPainter.ts), so colours, fades and drawn-in strokes animate without a bake.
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
  return { canvas, ctx, tex, rect: new THREE.Vector4(0, 0, 0, 0), texel: new THREE.Vector2(0.25, 0.25) }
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
      uEtchState: { value: this.state },
      uEtchOn: { value: 0 },
      uDrain: { value: 0 },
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
  end(i: number): void { this.layers[i].tex.needsUpdate = true }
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
  set drain(v: number) { this.uniforms.uDrain.value = v }

  dispose(): void { for (const L of this.layers) L.tex.dispose(); this.state.dispose() }
}

/** the shader side: uniforms and etchAll(p, col) for a wall-local point p */
export const ETCH_GLSL = /* glsl */ `
uniform sampler2D uEtch0; uniform vec4 uEtchRect0; uniform vec2 uEtchTexel0;
uniform sampler2D uEtch1; uniform vec4 uEtchRect1; uniform vec2 uEtchTexel1;
uniform sampler2D uEtch2;
uniform sampler2D uEtchState;
uniform float uEtchOn;
uniform float uDrain;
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
void etchCut(sampler2D tex, vec4 rect, vec2 texel, float base, vec2 p, float keep, float glow, vec3 tint, inout vec3 col) {
  vec2 uv = etchUv(rect, p);
  if (!etchIn(uv)) return;
  // explicit levels: inside these branches the screen derivatives that pick a mip level are not defined
  vec4 s = textureLod(tex, uv, 0.0);
  vec4 a = textureLod(tex, uv + texel * vec2(-1.6, 1.6), 0.0);
  vec4 b = textureLod(tex, uv + texel * vec2(1.6, -1.6), 0.0);
  vec4 g = textureLod(tex, uv, 2.6);
  // the bed: a wide, soft darkening of the crystal that follows every mark's shape (never a box), so pale marks keep
  // their contrast where the wall is bright; it comes and goes with its element
  vec4 bd = textureLod(tex, uv, 4.4);
  if (bd.r > 0.004 && keep > 0.0) {
    float bid = floor(bd.b / bd.r * 63.75);
    // faded out toward the layer's own edges (in texels), so it never shows a straight cut
    vec2 te = min(uv, 1.0 - uv) / texel;
    float edge = smoothstep(0.0, 14.0, min(te.x, te.y));
    col *= 1.0 - 0.36 * smoothstep(0.0, 0.32, bd.r) * etchLook(base, bid, 1.0).a * keep * edge;
  }
  if (max(max(s.r, g.r), max(a.r, b.r)) < 0.02 || keep <= 0.0) return;
  if (s.r < 0.6) {
    // round the mark, on the face: a fine shadow, and for a crystal line its light spreading into the glass
    vec4 n = a.r > b.r ? a : b;
    if (n.r > 0.02) {
      float nid = floor(n.b / n.r * 63.75);
      vec4 cn = etchLook(base, nid, n.g / n.r);
      float line = etchState(base + nid, 0.75).b;
      col *= 1.0 - mix(0.34, 0.42, line) * n.r * (1.0 - s.r) * cn.a * keep;
    }
    if (g.r > 0.01) {
      float gid = floor(g.b / g.r * 63.75);
      vec4 cg = etchLook(base, gid, 1.0);
      float line = etchState(base + gid, 0.75).b;
      col += mix(cg.rgb, tint, 0.45) * min(1.0, g.r * 1.6) * (1.0 - s.r) * 0.3 * cg.a * line * keep;
    }
  }
  if (s.r < 0.02) return;
  float id = floor(s.b / s.r * 63.75);
  vec4 c = etchLook(base, id, s.g / s.r);
  float vis = c.a * smoothstep(0.02, 0.6, s.r) * keep;
  if (vis <= 0.0) return;
  float toL = clamp(s.r - a.r, 0.0, 1.0), awayL = clamp(s.r - b.r, 0.0, 1.0);
  vec3 mark;
  if (etchState(base + id, 0.75).b > 0.5) {
    vec3 core = mix(c.rgb, vec3(1.0), 0.22);
    mark = mix(core, vec3(1.0), toL * 0.6);
    mark = mix(mark, c.rgb * 0.55 + tint * 0.2, awayL * 0.75);
  } else {
    mark = c.rgb * (1.0 - 0.5 * toL) + vec3(1.0) * awayL * 0.3;
  }
  col = mix(col, mix(mark, vec3(1.0), glow), vis);
}
// the drawing's areas: an inset crystal pane, clearer glass faintly in its colour with the crystal still showing
// through, and a fine lit bevel just inside its edge (an angle's wedge only tinted, under its arc line)
void etchFrost(vec2 p, float keep, vec3 tint, inout vec3 col) {
  vec2 uv = etchUv(uEtchRect1, p);
  if (!etchIn(uv)) return;
  vec4 s = textureLod(uEtch2, uv, 0.0);
  if (s.r < 0.02) return;
  float id = floor(s.b / s.r * 63.75);
  vec4 c = etchLook(${ETCH_IDS.toFixed(1)}, id, 0.0);
  float thin = etchState(${ETCH_IDS.toFixed(1)} + id, 0.75).b;
  float rim = clamp((1.0 - textureLod(uEtch2, uv, 3.0).r) * 2.4, 0.0, 1.0) * s.r * (1.0 - thin);
  vec3 pane = mix(col, c.rgb, 0.2) * 1.14 + tint * 0.035 + mix(c.rgb, vec3(1.0), 0.5) * rim * 0.26;
  col = mix(col, pane, c.a * s.r * keep * (thin > 0.5 ? 0.35 : 1.0));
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
  etchCut(uEtch1, uEtchRect1, uEtchTexel1, ${ETCH_IDS.toFixed(1)}, p, keep, glow, tint, col);
  etchCut(uEtch0, uEtchRect0, uEtchTexel0, 0.0, p, keep, glow, tint, col);
}
`
