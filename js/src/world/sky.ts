// Tinted, foggy air around an open course. A world-space gradient dome with faint high streaks and a soft light
// source ahead, a procedural dark mist floor far below the course, fog that matches the horizon, a small baked environment map for reflections,
// and the amber glint (the final prize) above the horizon. Colours ease over 1.2 s after each gate (setScene).
import * as THREE from 'three'
import type { Materials } from './materials.ts'

export interface SkyPalette {
  top: string; horizon: string; below: string; sun: string; sunGlow: number
  cloudLit: string; cloudShade: string; fog: string; hemiSky: string; hemiGround: string; key: string; solid: string; glow: string
}
// colour script: one tinted, foggy mood per stretch (intro + R1 deep teal, R2 ocean, R3 violet, R4 jade, R5 plum,
// R6 amber dusk, R7 ember, finale gold). Horizon = fog, so distant blocks melt into the colour of the air.
export const PALETTES: SkyPalette[] = [
  { top: '#06161C', horizon: '#2B6C74', below: '#081A20', sun: '#B8F6FF', sunGlow: 0.55, cloudLit: '#2B6068', cloudShade: '#0A1D22', fog: '#2B6C74', hemiSky: '#C9F4FA', hemiGround: '#123038', key: '#E4FCFF', solid: '#4E98A2', glow: '#7FF3FF' },
  { top: '#060F22', horizon: '#26487A', below: '#08122A', sun: '#BCD8FF', sunGlow: 0.55, cloudLit: '#284A78', cloudShade: '#0A1630', fog: '#26487A', hemiSky: '#CFE0FF', hemiGround: '#122444', key: '#E6EEFF', solid: '#4F74AE', glow: '#8CC2FF' },
  { top: '#0E0820', horizon: '#4A3A80', below: '#120C2A', sun: '#E0CCFF', sunGlow: 0.6, cloudLit: '#463878', cloudShade: '#140E2C', fog: '#4A3A80', hemiSky: '#E2D8FF', hemiGround: '#221A44', key: '#F0E8FF', solid: '#7462B4', glow: '#C3A8FF' },
  { top: '#04170F', horizon: '#256A52', below: '#061C14', sun: '#C2FFE2', sunGlow: 0.55, cloudLit: '#266650', cloudShade: '#08201A', fog: '#256A52', hemiSky: '#D2FFEA', hemiGround: '#103828', key: '#E8FFF4', solid: '#4A9C7E', glow: '#7CFFC8' },
  { top: '#18061A', horizon: '#6C3070', below: '#1E0A22', sun: '#FFD0F6', sunGlow: 0.6, cloudLit: '#622C66', cloudShade: '#200C24', fog: '#6C3070', hemiSky: '#FFDDF8', hemiGround: '#3A163E', key: '#FFEFFC', solid: '#A0569E', glow: '#FF9CEB' },
  { top: '#1C0E04', horizon: '#86542A', below: '#221206', sun: '#FFDCA8', sunGlow: 0.75, cloudLit: '#7A4E28', cloudShade: '#26160A', fog: '#86542A', hemiSky: '#FFE6C8', hemiGround: '#46280E', key: '#FFF0DC', solid: '#B88452', glow: '#FFC27A' },
  { top: '#1C0508', horizon: '#7E2E36', below: '#22080C', sun: '#FFC0B0', sunGlow: 0.8, cloudLit: '#722A32', cloudShade: '#260A0E', fog: '#7E2E36', hemiSky: '#FFD8D2', hemiGround: '#441418', key: '#FFEAE4', solid: '#B45A60', glow: '#FF8F86' },
  { top: '#2A1A06', horizon: '#C08A40', below: '#3A2610', sun: '#FFE9B8', sunGlow: 1.0, cloudLit: '#B0803E', cloudShade: '#3E2A12', fog: '#B88540', hemiSky: '#FFF0D2', hemiGround: '#5A3C18', key: '#FFF4E0', solid: '#D8A866', glow: '#FFD68C' },
]

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vDir = normalize(w.xyz - cameraPosition);
  gl_Position = projectionMatrix * viewMatrix * w;
  gl_Position.z = gl_Position.w;
}`
const SKY_FRAG = /* glsl */ `
uniform vec3 uTop; uniform vec3 uHor; uniform vec3 uBelow; uniform vec3 uSun; uniform vec3 uSunDir;
uniform float uSunGlow; uniform float uTime;
varying vec3 vDir;
float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 col = mix(uHor, uTop, pow(smoothstep(0.0, 0.62, h), 0.8));
  col = mix(col, uBelow, smoothstep(0.01, -0.06, h));
  float sd = max(dot(d, normalize(uSunDir)), 0.0);
  col += uSun * (pow(sd, 900.0) * 1.4 + pow(sd, 40.0) * 0.22 * uSunGlow + pow(sd, 5.0) * 0.12 * uSunGlow);
  if (h > 0.015) {
    vec2 p = d.xz / (h + 0.08) * vec2(1.0, 2.6) + vec2(uTime * 0.004, 0.0);
    float n = vn(p * 1.4) * 0.6 + vn(p * 3.1 + 7.0) * 0.3 + vn(p * 7.3 + 3.0) * 0.1;
    float streak = smoothstep(0.55, 0.85, n) * smoothstep(0.015, 0.12, h) * (1.0 - smoothstep(0.35, 0.8, h));
    col = mix(col, uHor * 1.3, streak * 0.3);
  }
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`
const CLOUD_VERT = /* glsl */ `
varying vec3 vWorld;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`
const CLOUD_FRAG = /* glsl */ `
uniform vec3 uLit; uniform vec3 uShade; uniform vec3 uFar; uniform float uTime;
varying vec3 vWorld;
float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * vn(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; } return s; }
void main() {
  vec2 p = vWorld.xz * 0.018 + vec2(uTime * 0.006, uTime * 0.002);
  float n = fbm(p);
  float n2 = fbm(p + vec2(0.06, 0.04));
  float shade = clamp(0.5 + (n - n2) * 9.0, 0.0, 1.0);
  float dens = smoothstep(0.32, 0.72, n);
  vec3 col = mix(uShade, uLit, clamp(dens * 0.75 + shade * 0.45, 0.0, 1.0));
  float dist = length(vWorld.xz - cameraPosition.xz);
  float far = smoothstep(60.0, 520.0, dist);
  col = mix(col, uFar, far);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`

export class Sky {
  readonly dome: THREE.Mesh
  readonly clouds: THREE.Mesh
  readonly hemi: THREE.HemisphereLight
  readonly key: THREE.DirectionalLight
  readonly glint: THREE.Sprite
  private skyU: Record<string, THREE.IUniform>
  private cloudU: Record<string, THREE.IUniform>
  private from: SkyPalette = PALETTES[0]
  private to: SkyPalette = PALETTES[0]
  private blend = 1
  private envDirty = true
  private pmrem: THREE.PMREMGenerator
  private envScene = new THREE.Scene()
  private envRT: THREE.WebGLRenderTarget | null = null
  private cur: Record<string, THREE.Color> = {}
  private fog: THREE.Fog
  solidColor = new THREE.Color(PALETTES[0].solid)
  glowColor = new THREE.Color(PALETTES[0].glow)

  constructor(scene: THREE.Scene, private renderer: THREE.WebGLRenderer, private mats: Materials) {
    this.skyU = {
      uTop: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uBelow: { value: new THREE.Color() },
      uSun: { value: new THREE.Color() }, uSunDir: { value: new THREE.Vector3(0.0, 0.045, -1).normalize() },
      uSunGlow: { value: 0.6 }, uTime: { value: 0 },
    }
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1000, 32, 16), new THREE.ShaderMaterial({ vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, uniforms: this.skyU, side: THREE.BackSide, depthWrite: false, fog: false }))
    this.dome.renderOrder = -10
    this.dome.frustumCulled = false
    scene.add(this.dome)
    this.cloudU = { uLit: { value: new THREE.Color() }, uShade: { value: new THREE.Color() }, uFar: { value: new THREE.Color() }, uTime: { value: 0 } }
    const cg = new THREE.PlaneGeometry(2400, 2400, 1, 1)
    cg.rotateX(-Math.PI / 2)
    this.clouds = new THREE.Mesh(cg, new THREE.ShaderMaterial({ vertexShader: CLOUD_VERT, fragmentShader: CLOUD_FRAG, uniforms: this.cloudU, fog: false }))
    this.clouds.position.y = -16
    this.clouds.renderOrder = -9
    this.clouds.frustumCulled = false
    scene.add(this.clouds)
    this.hemi = new THREE.HemisphereLight('#DCEEFF', '#5C7EA6', 1.25)
    scene.add(this.hemi)
    this.key = new THREE.DirectionalLight('#FFF6EA', 1.9)
    this.key.position.set(-6, 14, 10)
    scene.add(this.key, this.key.target)
    this.fog = new THREE.Fog('#2B6C74', 9, 96)
    scene.fog = this.fog
    // the prize glint: a tiny amber star above the horizon, always far ahead
    this.glint = new THREE.Sprite(new THREE.SpriteMaterial({ map: glintTexture(), color: '#FFC46A', transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }))
    this.glint.scale.setScalar(16)
    this.glint.visible = false
    this.glint.renderOrder = -8
    scene.add(this.glint)
    this.pmrem = new THREE.PMREMGenerator(renderer)
    const envDome = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), new THREE.ShaderMaterial({ vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, uniforms: this.skyU, side: THREE.BackSide, depthWrite: false }))
    this.envScene.add(envDome)
    // the deck's own pale floor in the reflections, so metal reads as standing above cloud, not in a void
    const floor = new THREE.Mesh(new THREE.CircleGeometry(48, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#1A262E' }))
    floor.position.y = -6
    this.envScene.add(floor)
    this.apply(PALETTES[0])
  }

  /** ease to palette i over 1.2 s */
  setScene(i: number, instant = false): void {
    const p = PALETTES[Math.max(0, Math.min(PALETTES.length - 1, i))]
    if (p === this.to && !instant) return
    this.from = this.snapshot()
    this.to = p
    this.blend = instant ? 1 : 0
    if (instant) { this.apply(p); this.envDirty = true }
  }
  private snapshot(): SkyPalette {
    const hex = (k: string, fb: string) => (this.cur[k] ? '#' + this.cur[k].getHexString() : fb)
    const t = this.to
    return { top: hex('top', t.top), horizon: hex('horizon', t.horizon), below: hex('below', t.below), sun: hex('sun', t.sun), sunGlow: this.skyU.uSunGlow.value, cloudLit: hex('cloudLit', t.cloudLit), cloudShade: hex('cloudShade', t.cloudShade), fog: hex('fog', t.fog), hemiSky: hex('hemiSky', t.hemiSky), hemiGround: hex('hemiGround', t.hemiGround), key: hex('key', t.key), solid: hex('solid', t.solid), glow: hex('glow', t.glow) }
  }
  private apply(p: SkyPalette, q?: SkyPalette, k = 1): void {
    const mix = (name: keyof SkyPalette) => {
      const c = this.cur[name] || (this.cur[name] = new THREE.Color())
      c.set(p[name] as string)
      if (q) c.lerp(_c.set(q[name] as string), k)
      return c
    }
    this.skyU.uTop.value.copy(mix('top'))
    this.skyU.uHor.value.copy(mix('horizon'))
    this.skyU.uBelow.value.copy(mix('below'))
    this.skyU.uSun.value.copy(mix('sun'))
    this.skyU.uSunGlow.value = q ? p.sunGlow + (q.sunGlow - p.sunGlow) * k : p.sunGlow
    this.cloudU.uLit.value.copy(mix('cloudLit'))
    this.cloudU.uShade.value.copy(mix('cloudShade'))
    this.cloudU.uFar.value.copy(this.cur['below'])
    this.fog.color.copy(mix('fog'))
    this.hemi.color.copy(mix('hemiSky'))
    this.hemi.groundColor.copy(mix('hemiGround'))
    this.key.color.copy(mix('key'))
    this.solidColor.copy(mix('solid'))
    this.glowColor.copy(mix('glow'))
    this.mats.shared.uSkyTop.value.copy(this.cur['top'])
    this.mats.shared.uSkyHor.value.copy(this.cur['horizon'])
    this.mats.shared.uSun.value.copy(this.cur['sun'])
    this.renderer.setClearColor(this.cur['horizon'])
  }

  update(dt: number, time: number, cam: THREE.Camera): void {
    this.skyU.uTime.value = time
    this.cloudU.uTime.value = time
    this.dome.position.copy(cam.position)
    this.clouds.position.x = cam.position.x
    this.clouds.position.z = cam.position.z
    this.key.position.set(cam.position.x - 6, 14, cam.position.z + 10)
    this.key.target.position.set(cam.position.x, 0, cam.position.z - 8)
    if (this.blend < 1) {
      this.blend = Math.min(1, this.blend + dt / 1.2)
      const k = this.blend * this.blend * (3 - 2 * this.blend)
      this.apply(this.from, this.to, k)
      if (this.blend >= 1) this.envDirty = true
    }
    if (this.glint.visible) {
      // always "on the horizon": a fixed direction, about 4.5 degrees up, far ahead of the camera
      this.glint.position.set(cam.position.x + 0, cam.position.y + 31.5, cam.position.z - 400)
    }
  }

  /** bake the small reflection map (on load and after each colour change settles) */
  refreshEnv(force = false): void {
    if (!this.envDirty && !force) return
    this.envDirty = false
    const old = this.envRT
    this.envRT = this.pmrem.fromScene(this.envScene, 0, 0.1, 100, { size: 64 })
    this.mats.setEnv(this.envRT.texture)
    old?.dispose()
  }
}
const _c = new THREE.Color()

function glintTexture(): THREE.Texture {
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const g = c.getContext('2d')!
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32)
  grd.addColorStop(0, 'rgba(255,255,255,1)')
  grd.addColorStop(0.12, 'rgba(255,240,200,0.95)')
  grd.addColorStop(0.35, 'rgba(255,200,110,0.35)')
  grd.addColorStop(1, 'rgba(255,180,80,0)')
  g.fillStyle = grd
  g.fillRect(0, 0, 64, 64)
  g.globalCompositeOperation = 'lighter'
  g.fillStyle = 'rgba(255,235,190,0.8)'
  g.fillRect(31, 6, 2, 52)
  g.fillRect(6, 31, 52, 2)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}
