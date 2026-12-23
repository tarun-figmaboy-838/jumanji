// Shared materials. The kit's GLBs name their Blender materials (Cobalt, Pearl, Accent, Glacier, Breakable, Edge,
// Facet, Spark, Refill); each name maps to one cached Three.js material here, tuned to the brief's palette.
// Breakable glass uses a small custom shader: a thick translucent prism (uAlpha), optionally cut into tilted facets,
// in a deep shade of its tint; a low reflection of the tunnel's fixtures that grows at grazing angles, a precise bright
// keyline at the very edge, a lit rim and bevel just inside it, and an optional reflection sweep (the idle hint on the
// practice pane). uFocus < 1 hazes it into the air (every target but the nearest in Run 06).
import * as THREE from 'three'
import { BEND_GLSL, bendUniforms } from './bend.ts'
import { edgeVectors, shapePts } from './shapes.ts'

const GLASS_VERT = /* glsl */ `
varying vec3 vLocal;
varying vec3 vWorld;
varying vec3 vNormalW;
varying vec3 vTanW;
varying vec3 vBitW;
#include <fog_pars_vertex>
${BEND_GLSL}
void main() {
  vLocal = position;
  vTanW = mat3(modelMatrix) * vec3(1.0, 0.0, 0.0);
  vBitW = mat3(modelMatrix) * vec3(0.0, 1.0, 0.0);
  vec4 w = bendWorld(modelMatrix * vec4(position, 1.0));
  vWorld = w.xyz;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  vec4 mvPosition = viewMatrix * w;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`
const GLASS_FRAG = /* glsl */ `
uniform vec3 uTint;
uniform vec3 uRim;
uniform vec3 uKey;
uniform vec3 uSkyTop;
uniform vec3 uSkyHor;
uniform vec3 uSun;
uniform vec2 uHalf;
uniform vec3 uEdge[8];
uniform float uFocus;
uniform float uSweep;
uniform float uFade;
uniform float uGlow;
uniform float uPattern;
uniform float uCrack;
uniform float uAlpha;
uniform float uHex;
/** 1: a run's obstacle, a vivid jewel (its own colour in the body, edges and honeycomb; a tinted reflection) */
uniform float uVivid;
uniform float uTime;
varying vec3 vLocal;
varying vec3 vWorld;
varying vec3 vNormalW;
varying vec3 vTanW;
varying vec3 vBitW;
#include <fog_pars_fragment>
float hash21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
// the facet under q for cut s: three random numbers for that facet and the distance (m) to its nearest edge.
// cut = s mod 3: 0 triangle cut, 1 brilliant cut (sectors in two rings round a centre), 2 kite cut;
// the size, angle and centre also follow s, so no two obstacles are cut alike
vec4 facet(vec2 q, float s) {
  float cut = mod(s, 3.0);
  float m = min(uHalf.x, uHalf.y);
  vec2 k;
  float ed;
  if (cut < 0.5) {
    float cell = clamp(m * (0.8 + 0.14 * mod(s, 4.0)), 0.2, 1.25);
    float an = s * 0.61;
    vec2 p = mat2(cos(an), -sin(an), sin(an), cos(an)) * q / cell;
    vec2 sk = vec2(p.x - p.y * 0.5773503, p.y * 1.1547005);
    vec2 id = floor(sk); vec2 f = fract(sk);
    float up = step(1.0, f.x + f.y);
    ed = min(min(f.x, f.y), abs(1.0 - f.x - f.y)) * cell * 0.866;
    k = id * 2.0 + up;
  } else if (cut < 1.5) {
    vec2 c = vec2(uHalf.x * 0.3 * sin(s * 2.3), uHalf.y * 0.2 * cos(s * 1.7));
    vec2 d = q - c;
    float n = 6.0 + 2.0 * mod(s, 4.0);
    float a0 = atan(d.y, d.x) / 6.2831853 * n;
    // the table: a straight-sided polygon (not a circle), like the top of a cut gem
    float r = length(d / uHalf) * cos((fract(a0) - 0.5) * 6.2831853 / n);
    float ring = step(0.45, r);
    float a = a0 + ring * 0.5;
    ed = min((0.5 - abs(fract(a) - 0.5)) * 6.2831853 / n * length(d), abs(r - 0.45) * m);
    k = vec2(floor(a), ring);
  } else {
    float cell = clamp(m * (0.9 + 0.12 * mod(s, 5.0)), 0.22, 1.3);
    vec2 p = vec2(q.x + q.y, q.x - q.y) * 0.7071068 / cell;
    vec2 id = floor(p); vec2 f = fract(p);
    float hf = step(f.x, f.y);
    ed = min(min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y)), abs(f.x - f.y) * 0.7071068) * cell;
    k = id * 2.0 + vec2(hf, 0.0);
  }
  k += s * 7.13;
  return vec4(hash21(k), hash21(k + 3.1), hash21(k + 7.7), ed);
}
void main() {
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 N = normalize(vNormalW);
  if (dot(N, V) < 0.0) N = -N;
  // distance inside the prism's outline (its edges: outward normal and offset)
  float e = 1000.0;
  for (int i = 0; i < 8; i++) e = min(e, uEdge[i].z - dot(uEdge[i].xy, vLocal.xy));
  // the prism cut: tilt the face normal per facet (front and back faces only, away from the rim)
  float shade = 1.0;
  float edge = 0.0;
  if (uPattern > 0.5) {
    vec3 T = normalize(vTanW), B = normalize(vBitW);
    float front = step(0.5, abs(dot(N, normalize(cross(T, B))))) * step(0.06, e);
    vec4 fc = facet(vLocal.xy, uPattern);
    vec2 tilt = (fc.xy - 0.5) * 1.15 * front;
    N = normalize(N + T * tilt.x + B * tilt.y);
    shade = mix(1.0, 0.6 + 0.72 * fc.z, front);
    edge = (1.0 - smoothstep(0.005, 0.018, fc.w)) * front;
  }
  float ndv = max(dot(N, V), 0.0);
  float fres = pow(1.0 - ndv, 3.0);
  vec3 R = reflect(-V, N);
  vec3 sky = mix(uSkyHor, uSkyTop, smoothstep(-0.05, 0.6, R.y));
  float key = 1.0 - smoothstep(0.010, 0.028, e);
  // plain glass (no cut) shows its thickness: a wider lit rim and bevel round the outline
  float plain = 1.0 - step(0.5, uPattern);
  float rim = smoothstep(0.028, 0.04, e) * (1.0 - smoothstep(0.04 + 0.05 * plain, 0.10 + 0.06 * plain, e));
  float bevel = smoothstep(0.03, 0.09, e) * (1.0 - smoothstep(0.09 + 0.08 * plain, 0.2 + 0.14 * plain, e));
  float g = vLocal.x * 0.42 + vLocal.y;
  float band = abs(fract(g * 0.23 + 0.31) - 0.5);
  float glint = (1.0 - smoothstep(0.012, 0.05, band)) * 0.35 + (1.0 - smoothstep(0.004, 0.016, abs(band - 0.09))) * 0.25;
  float sweep = exp(-pow((g - uSweep) * 2.4, 2.0));
  vec3 deep = pow(uTint, vec3(1.8));
  // a vivid jewel: the body nearer its own colour, the sky's reflection taking on its tint (never a white wash)
  deep = mix(deep, uTint * 0.82, 0.5 * uVivid);
  sky = mix(sky, sky * uTint * 1.1, 0.6 * uVivid);
  vec3 col = deep * shade * (0.55 + 0.45 * ndv) + sky * (0.08 + 0.38 * fres) * (1.0 - 0.6 * uVivid);
  // plain glass: lighter towards the top like a lit slab, with the sky's reflection sliding across its face
  float up = clamp(vLocal.y / max(0.2, 2.0 * uHalf.y) + 0.5, 0.0, 1.0);
  col = mix(col, col * mix(0.86, 1.14, up) + sky * 0.16 * (1.0 - 0.7 * uVivid) * smoothstep(0.2, 0.9, up), plain);
  // a vivid jewel glows in its own colour toward its edges
  col += uTint * (1.0 - smoothstep(0.0, 0.42, e)) * 0.3 * uVivid;
  float a = uAlpha + fres * 0.25;
  col = mix(col, uRim, rim * 0.85);
  col += mix(vec3(0.16), uTint * 0.22, uVivid) * bevel;
  // facets that face the light flash; their edges catch it as thin bright lines
  col += uSun * pow(max(dot(R, normalize(vec3(-0.25, 0.55, 0.8))), 0.0), 14.0) * 0.32 * step(0.5, uPattern);
  col = mix(col, uRim, edge * 0.5);
  a = max(a, edge * 0.7);
  a = max(a, rim * 0.85);
  col += mix(vec3(1.0), uTint + 0.3, uVivid * 0.7) * glint * mix(0.32, 0.16, uVivid);
  a += glint * 0.12;
  col += vec3(1.0) * sweep * 0.75;
  a += sweep * 0.35;
  col += uSun * pow(max(dot(R, normalize(vec3(-0.25, 0.55, 0.8))), 0.0), 60.0) * 0.6;
  col += uRim * uGlow * 0.4;
  // a cracked gem (a tough lock after its first hit): white fissures from the centre, a little darker
  if (uCrack > 0.0) {
    vec2 q = vLocal.xy;
    float r = length(q);
    float l = abs(sin(atan(q.y, q.x) * 3.0 + 0.6 + r * 6.0)) * r;
    col *= 1.0 - 0.2 * uCrack;
    col = mix(col, vec3(1.0), (1.0 - smoothstep(0.004, 0.016, l)) * step(0.025, r) * uCrack * 0.95);
  }
  // the honeycomb hologram: fine lit hex lines through the jewel, a few cells breathing light on their own beat and a
  // slow scan band rising through it (inside the rim only, so the outline stays clean)
  if (uHex > 0.0) {
    const vec2 hs = vec2(1.0, 1.7320508);
    vec2 hp = vLocal.xy / 0.42;
    vec4 hc = floor(vec4(hp, hp - vec2(0.5, 1.0)) / hs.xyxy) + 0.5;
    vec4 hh = vec4(hp - hc.xy * hs, hp - (hc.zw + 0.5) * hs);
    bool first = dot(hh.xy, hh.xy) < dot(hh.zw, hh.zw);
    vec2 hq = first ? hh.xy : hh.zw;
    vec2 hid = first ? hc.xy : hc.zw + 0.5;
    vec2 ha = abs(hq);
    float hd = 0.5 - max(dot(ha, hs * 0.5), ha.x);
    float inside = smoothstep(0.05, 0.12, e) * uHex;
    float hline = (1.0 - smoothstep(0.012, 0.05, hd)) * inside;
    float hr = hash21(hid * 1.37 + 0.11);
    float hcell = step(0.72, hr) * (0.5 + 0.5 * sin(uTime * (1.4 + hr * 1.8) + hr * 40.0)) * smoothstep(0.05, 0.2, hd) * inside;
    float scan = exp(-pow((vLocal.y + uHalf.y - mod(uTime * 0.9, 2.0 * uHalf.y + 1.6) + 0.8) * 3.0, 2.0)) * inside;
    vec3 holo = mix(uTint, vec3(1.0), mix(0.55, 0.3, uVivid));
    col += holo * (hline * 0.55 + hcell * 0.16 + scan * 0.22);
    a = max(a, hline * 0.85);
  }
  col = mix(col, uKey, key * 0.92);
  col = mix(uSkyHor, col, uFocus);
  gl_FragColor = vec4(col, clamp(a, 0.0, 1.0) * uFade);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`

export class Materials {
  readonly shared: {
    uSkyTop: THREE.IUniform<THREE.Color>; uSkyHor: THREE.IUniform<THREE.Color>; uSun: THREE.IUniform<THREE.Color>
    /** seconds of game time, for the holograms' slow motion */
    uTime: THREE.IUniform<number>
  }
  private named = new Map<string, THREE.Material>()
  private glassCache = new Map<string, THREE.ShaderMaterial>()
  private inst = new Map<THREE.Material, THREE.Material>()
  /** materials made with std(): they take the environment map too */
  private extra: THREE.MeshStandardMaterial[] = []
  env: THREE.Texture | null = null
  readonly ball: THREE.MeshStandardMaterial
  readonly ballPulse: THREE.MeshStandardMaterial
  readonly shard: THREE.MeshStandardMaterial
  readonly disk: THREE.MeshStandardMaterial
  readonly diskRing: THREE.MeshStandardMaterial
  readonly metal: THREE.MeshStandardMaterial
  readonly rail: THREE.MeshStandardMaterial
  readonly shadow: THREE.MeshBasicMaterial

  constructor() {
    this.shared = {
      uSkyTop: { value: new THREE.Color('#8ACFF4') },
      uSkyHor: { value: new THREE.Color('#F1F7FF') },
      uSun: { value: new THREE.Color('#FFF4E0') },
      uTime: { value: 0 },
    }
    // the balls are polished steel (electricity crawls over them: js/src/world/balls.ts); the pulse ball a violet steel
    this.ball = new THREE.MeshStandardMaterial({ color: '#E6EDF4', metalness: 1, roughness: 0.1, emissive: new THREE.Color('#5A7CA4'), emissiveIntensity: 0.5, envMapIntensity: 2.1 })
    this.ballPulse = new THREE.MeshStandardMaterial({ color: '#D8D2FF', metalness: 0.9, roughness: 0.12, emissive: new THREE.Color('#8C7CFF'), emissiveIntensity: 0.6, envMapIntensity: 1.4 })
    this.shard = new THREE.MeshStandardMaterial({ color: '#B4F0F6', metalness: 0.28, roughness: 0.04, envMapIntensity: 1.5, transparent: true, opacity: 1, vertexColors: true, depthWrite: false, side: THREE.DoubleSide })
    this.disk = new THREE.MeshStandardMaterial({ color: '#0F2C52', metalness: 0.35, roughness: 0.32 })
    this.diskRing = new THREE.MeshStandardMaterial({ color: '#5FE3F0', metalness: 0.2, roughness: 0.25, emissive: new THREE.Color('#2FB8CC'), emissiveIntensity: 0.55 })
    this.metal = new THREE.MeshStandardMaterial({ color: '#C9D8E6', metalness: 0.85, roughness: 0.22 })
    this.rail = new THREE.MeshStandardMaterial({ color: '#16385F', metalness: 0.55, roughness: 0.3 })
    this.shadow = new THREE.MeshBasicMaterial({ map: contactShadowTexture(), transparent: true, depthWrite: false, opacity: 0.55, color: '#0B2240' })
  }

  setEnv(env: THREE.Texture | null): void {
    this.env = env
    const all: THREE.Material[] = [...this.named.values(), ...this.inst.values(), ...this.extra, this.ball, this.ballPulse, this.shard, this.disk, this.diskRing, this.metal, this.rail]
    for (const m of all) if ((m as THREE.MeshStandardMaterial).isMeshStandardMaterial) { (m as THREE.MeshStandardMaterial).envMap = env; m.needsUpdate = true }
  }

  /** m's twin for InstancedMesh use. A material drawn both instanced and plain is re-resolved by three
   *  (getParameters + program key) at every switch, 4-5 times a frame here. The twin shares m's colour objects,
   *  so per-frame recolours (Accent) still reach both. */
  forInstancing(m: THREE.Material): THREE.Material {
    let c = this.inst.get(m)
    if (!c) {
      c = m.clone()
      if (m instanceof THREE.MeshStandardMaterial && c instanceof THREE.MeshStandardMaterial) { c.color = m.color; c.emissive = m.emissive }
      this.inst.set(m, c)
    }
    return c
  }

  /** a standard material that follows the environment map */
  std(o: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial {
    const m = new THREE.MeshStandardMaterial({ envMap: this.env, ...o })
    this.extra.push(m)
    return m
  }

  /** the cached replacement for a Blender material name */
  byName(name: string): THREE.Material {
    let m = this.named.get(name)
    if (m) return m
    const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ envMap: this.env, ...o })
    switch (name) {
      case 'Cobalt': m = std({ color: '#142D47', metalness: 0.35, roughness: 0.45 }); break
      case 'Pearl': m = std({ color: '#E2F6FF', metalness: 0.45, roughness: 0.22, emissive: new THREE.Color('#9FE8FF'), emissiveIntensity: 0.18 }); break
      case 'Accent': m = std({ color: '#7FF3FF', metalness: 0.1, roughness: 0.3, emissive: new THREE.Color('#7FF3FF'), emissiveIntensity: 0.9 }); break
      case 'Glacier': m = std({ color: '#93A2B0', metalness: 0.45, roughness: 0.16 }); break
      case 'Edge': m = std({ color: '#7DF3FF', metalness: 0.25, roughness: 0.16, emissive: new THREE.Color('#38C6D6'), emissiveIntensity: 0.35 }); break
      case 'Facet': m = std({ color: '#1BB2DC', metalness: 0.5, roughness: 0.16, flatShading: true, emissive: new THREE.Color('#0E86B0'), emissiveIntensity: 0.45 }); break
      case 'Spark': m = std({ color: '#B9AEFF', metalness: 0.55, roughness: 0.2, flatShading: true, emissive: new THREE.Color('#7B6BFF'), emissiveIntensity: 0.5 }); break
      case 'Refill': m = std({ color: '#5FE6FF', metalness: 0.38, roughness: 0.16, flatShading: true, emissive: new THREE.Color('#1BA8D0'), emissiveIntensity: 0.5 }); break
      case 'Breakable': m = this.glass(2.11, 1.28); break
      default: m = std({ color: '#AFC6DA', metalness: 0.3, roughness: 0.4 })
    }
    this.named.set(name, m)
    return m
  }

  /** glass for a sheet with these half extents (x, y) in its local space; `own` gives a private copy */
  glass(hx: number, hy: number, own = false): THREE.ShaderMaterial {
    const key = hx.toFixed(3) + 'x' + hy.toFixed(3)
    if (!own) { const c = this.glassCache.get(key); if (c) return c }
    const m = new THREE.ShaderMaterial({
      vertexShader: GLASS_VERT,
      fragmentShader: GLASS_FRAG,
      uniforms: {
        ...THREE.UniformsLib.fog,
        ...bendUniforms(),
        uTint: { value: new THREE.Color('#A6ECF4') },
        uRim: { value: new THREE.Color('#E6FFFF') },
        uKey: { value: new THREE.Color('#F4FFFF') },
        uSkyTop: this.shared.uSkyTop, uSkyHor: this.shared.uSkyHor, uSun: this.shared.uSun,
        uHalf: { value: new THREE.Vector2(hx, hy) },
        uEdge: { value: edgeVectors(shapePts('rect', hx, hy)) },
        uFocus: { value: 1 },
        uSweep: { value: -99 },
        uFade: { value: 1 },
        uGlow: { value: 0 },
        uPattern: { value: 0 },
        uCrack: { value: 0 },
        uAlpha: { value: 0.7 },
        uHex: { value: 0 },
        uVivid: { value: 0 },
        uTime: this.shared.uTime,
      },
      fog: true,
      transparent: true,
    })
    if (!own) this.glassCache.set(key, m)
    return m
  }
}

/** a soft round contact shadow (drawn once on a small canvas) */
function contactShadowTexture(): THREE.Texture {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const g = c.getContext('2d')!
  const grd = g.createRadialGradient(64, 64, 4, 64, 64, 62)
  grd.addColorStop(0, 'rgba(255,255,255,1)')
  grd.addColorStop(0.5, 'rgba(255,255,255,0.45)')
  grd.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = grd
  g.fillRect(0, 0, 128, 128)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

/** apply the cached materials to every mesh of a cloned GLB subtree */
export function dress(root: THREE.Object3D, mats: Materials): void {
  root.traverse(o => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh) return
    const fix = (m: THREE.Material) => mats.byName(m.name.replace(/\.\d+$/, ''))
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(fix) : fix(mesh.material)
  })
}
