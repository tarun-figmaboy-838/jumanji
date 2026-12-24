// Pip: the tiny surveillance drone of the opening story (js/src/game/intro.ts), about 0.75 m across its rotors. A low
// pearl-white composite hull with panel seams and vent grilles over a graphite chassis, a machined bumper with a cyan
// light strip across the nose, a dorsal sensor puck with a strobe, a whip antenna, a pink prism badge on the brow; a
// gimballed camera ball under the nose in a graphite yoke (a white hood over it, a steel bezel, a cyan iris that
// narrows and opens, a rangefinder beside it) between two landing skids; carbon arms out to two flat ducted rotors on
// tilting mounts (a twin tilt-rotor: the blades spin with the thrust, the downwash glows under them); a scan beam out of
// the lens itself and (later) a small ball launcher under the chassis. Every
// moving part has its own pivot. Forward is -z (like the camera), up is +y.
// The rig is a character, not a vehicle: the lens looks first, the head follows, then the body turns and banks
// (each a critically damped spring, the lens fastest); acceleration tips the body and swings the antenna; a nod, a
// corrective wobble and a proud lean are short authored curves on top. All motion is time-based (dt), so a pause
// freezes it and nothing jumps on resume.
import * as THREE from 'three'
import { studio } from './crystal.ts'
import { prismGeometry } from './shapes.ts'

const TAU = Math.PI * 2
/** the shortest signed angle from a to b */
const turn = (a: number, b: number): number => { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d }
/** a critically damped spring on a value (x, v) toward target over dt with natural frequency w */
function spring(s: { x: number; v: number }, target: number, w: number, dt: number): void {
  const k = w * w, c = 2 * w
  // two half steps keep it stable at low frame rates
  for (let i = 0; i < 2; i++) { const h = dt / 2; s.v += (k * (target - s.x) - c * s.v) * h; s.x += s.v * h }
}
const S = () => ({ x: 0, v: 0 })

/** the camera's iris: cyan rings round a dark pupil, eight aperture blades, a fine dark rim */
function irisTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = 128
  const g = c.getContext('2d')!
  const grd = g.createRadialGradient(64, 64, 4, 64, 64, 62)
  grd.addColorStop(0, '#E9FFFF'); grd.addColorStop(0.2, '#8CF7FF'); grd.addColorStop(0.5, '#22C8F2'); grd.addColorStop(0.8, '#0C5E98'); grd.addColorStop(1, '#041A33')
  g.fillStyle = grd; g.beginPath(); g.arc(64, 64, 62, 0, TAU); g.fill()
  g.strokeStyle = 'rgba(4,30,60,0.55)'; g.lineWidth = 2.2
  for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU; g.beginPath(); g.moveTo(64 + Math.cos(a) * 20, 64 + Math.sin(a) * 20); g.lineTo(64 + Math.cos(a + 0.62) * 54, 64 + Math.sin(a + 0.62) * 54); g.stroke() }
  g.strokeStyle = 'rgba(200,252,255,0.85)'; g.lineWidth = 2; g.beginPath(); g.arc(64, 64, 38, 0, TAU); g.stroke()
  g.strokeStyle = 'rgba(200,252,255,0.35)'; g.lineWidth = 1; g.beginPath(); g.arc(64, 64, 50, 0, TAU); g.stroke()
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace
  return t
}
/** the hull's paint: white with fine panel seams, a hatch round the dorsal puck and two vent grilles at the back
 *  (the sphere's own uv: u from the left round the back, the right and the nose; v up). Used as colour and bump */
function panelTexture(): THREE.CanvasTexture {
  const W = 1024, H = 512
  const c = document.createElement('canvas'); c.width = W; c.height = H
  const g = c.getContext('2d')!
  g.fillStyle = '#FFFFFF'; g.fillRect(0, 0, W, H)
  g.strokeStyle = 'rgba(36,40,58,0.7)'; g.lineWidth = 2.5
  const line = (x0: number, y0: number, x1: number, y1: number) => { g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke() }
  // the hatch round the top and four seams down to the waist (the nose stays clean for the badge)
  line(0, 46, W, 46)
  for (const u of [0.1, 0.4, 0.6, 0.9]) line(u * W, 46, u * W, H / 2 - 6)
  // a seam across the back panel and the nose's hood line
  line(0.15 * W, 150, 0.35 * W, 150)
  line(0.64 * W, 118, 0.86 * W, 118)
  // vent grilles on the back quarters: dark slots
  g.fillStyle = 'rgba(20,24,40,0.85)'
  for (const u of [0.19, 0.31]) for (let k = 0; k < 5; k++) g.fillRect(u * W - 22, 170 + k * 14, 44, 6)
  // a fine line just above the waist
  g.strokeStyle = 'rgba(36,40,58,0.45)'; g.lineWidth = 2
  line(0, H / 2 - 14, W, H / 2 - 14)
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4
  return t
}
/** a small soft flare: a white core, a cyan falloff and four faint rays */
function flareTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = 64
  const g = c.getContext('2d')!
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32)
  grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.15, 'rgba(200,250,255,0.8)'); grd.addColorStop(0.45, 'rgba(90,220,255,0.18)'); grd.addColorStop(1, 'rgba(0,0,0,0)')
  g.fillStyle = grd; g.fillRect(0, 0, 64, 64)
  g.globalCompositeOperation = 'lighter'
  for (const [w, hh] of [[64, 2], [2, 64]]) { const l = g.createLinearGradient(0, 0, w === 64 ? 64 : 0, w === 64 ? 0 : 64); l.addColorStop(0, 'rgba(160,240,255,0)'); l.addColorStop(0.5, 'rgba(200,250,255,0.5)'); l.addColorStop(1, 'rgba(160,240,255,0)'); g.fillStyle = l; g.fillRect(32 - w / 2, 32 - hh / 2, w, hh) }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace
  return t
}
/** a rotor's blur: a faint disc, denser toward the tips, with three soft blade streaks */
function blurTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = 128
  const g = c.getContext('2d')!
  const grd = g.createRadialGradient(64, 64, 10, 64, 64, 63)
  grd.addColorStop(0, 'rgba(255,255,255,0)'); grd.addColorStop(0.5, 'rgba(255,255,255,0.18)'); grd.addColorStop(0.92, 'rgba(255,255,255,0.32)'); grd.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = grd; g.fillRect(0, 0, 128, 128)
  g.globalCompositeOperation = 'lighter'
  for (let i = 0; i < 3; i++) {
    const a0 = (i / 3) * TAU
    g.fillStyle = 'rgba(255,255,255,0.22)'
    g.beginPath(); g.moveTo(64, 64); g.arc(64, 64, 62, a0, a0 + 0.55); g.closePath(); g.fill()
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace
  return t
}
const VOL_VERT = `varying vec3 vN, vV; varying vec3 vP;
void main() { vP = position; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = -mv.xyz; gl_Position = projectionMatrix * mv; }`
/** the scan beam: a soft wedge of light out of the lens (bright where it is thick, fading to nothing at its silhouette
 *  and along its length), pulses running out along it and one scan line sweeping up and down across it */
const BEAM_FRAG = `uniform float uOn, uTime, uR0, uR1; uniform vec3 uCol; varying vec3 vN, vV; varying vec3 vP;
void main() {
  float along = clamp(-vP.z, 0.0, 1.0);
  float body = pow(abs(dot(normalize(vN), normalize(vV))), 1.6);
  float h = vP.y / (uR0 + (uR1 - uR0) * along);
  float sweep = sin(uTime * 3.1) * 0.82;
  float line = exp(-pow((h - sweep) * 9.0, 2.0)) * smoothstep(0.02, 0.2, along);
  float pulse = exp(-pow((fract(along * 3.0 - uTime * 1.5) - 0.5) * 7.0, 2.0));
  float a = (body * (0.26 + 0.2 * pulse + 0.9 * line) * (1.0 - 0.5 * along) + (1.0 - smoothstep(0.0, 0.08, along)) * 0.5) * (1.0 - smoothstep(0.6, 1.0, along));
  gl_FragColor = vec4(mix(uCol, vec3(1.0), line * 0.45 + (1.0 - smoothstep(0.0, 0.1, along)) * 0.5) * a * uOn, 1.0);
}`
/** a thruster's plume: a hot core at the nozzle cooling to cyan, soft at its silhouette, a fast flicker */
const PLUME_FRAG = `uniform float uOn, uTime, uSeed; varying vec3 vN, vV; varying vec3 vP;
void main() {
  float along = clamp(vP.z, 0.0, 1.0);
  float body = pow(abs(dot(normalize(vN), normalize(vV))), 2.2);
  float fl = 0.88 + 0.12 * sin(uTime * 53.0 + uSeed * 9.0 + along * 18.0);
  float a = body * pow(1.0 - along, 1.7) * fl;
  vec3 c = mix(vec3(1.0, 1.0, 1.0), vec3(0.35, 0.9, 1.0), smoothstep(0.0, 0.45, along));
  gl_FragColor = vec4(c * a * uOn * 1.3, 1.0);
}`

export interface PipCue { kind: 'nod' | 'wobble' | 'focus' | 'brake'; t: number }

export class Pip {
  readonly group = new THREE.Group()
  /** pivots (exposed for QA and for the story) */
  readonly body = new THREE.Group()
  readonly gimbalYaw = new THREE.Group()
  readonly gimbalPitch = new THREE.Group()
  readonly irisPivot = new THREE.Group()
  readonly scanner = new THREE.Group()
  readonly antenna = new THREE.Group()
  readonly thrusters: THREE.Group[] = []
  readonly launcher = new THREE.Group()
  private iris: THREE.Mesh
  private plumes: THREE.Mesh[] = []
  private plumeMats: THREE.ShaderMaterial[] = []
  private fans: THREE.Group[] = []
  private beam: THREE.Mesh
  private beamMat: THREE.ShaderMaterial
  private beamGlow: THREE.Sprite
  private engineMat: THREE.MeshBasicMaterial
  private strobe: THREE.MeshBasicMaterial
  private navs: THREE.Mesh[] = []
  private ledMat: THREE.MeshBasicMaterial
  private pearl: THREE.MeshPhysicalMaterial
  private irisMat: THREE.MeshBasicMaterial
  private disposables: { dispose(): void }[] = []

  // ---- what the story asks for (set every frame)
  readonly pos = new THREE.Vector3()
  /** where the lens looks (world), and how much the body turns to face it (0: the body follows its travel) */
  readonly gaze = new THREE.Vector3(0, 0, -10)
  face = 0
  /** 0.62 narrow (focus) .. 0.9 normal .. 1.25 wide (surprise) */
  irisOpen = 0.9
  /** the scan beam: 0..1, its reach (m) and its sweep across (rad) */
  scan = 0
  scanReach = 4
  scanSweep = 0
  /** thrust 0..1, and the swivel: 0 pushing forward, 1 turned to push back against a pull */
  thrust = 0.35
  swivel = 0
  /** 0..1: the launcher clicked in under the lens */
  launcherOut = 0
  /** a proud lean forward (rad) */
  lean = 0
  /** 0..1: the bob of a hover (fades with speed) */
  hover = 1

  // ---- the rig's own state
  private yaw = S(); private bank = S(); private pitch = S()
  private gYaw = S(); private gPitch = S(); private iYaw = S(); private iPitch = S()
  private iScale = S(); private sw = [S(), S()]; private ant = S(); private antZ = S(); private launch = S()
  private vel = new THREE.Vector3(); private acc = new THREE.Vector3(); private last = new THREE.Vector3()
  private started = false
  private time = 0
  private nodT = -9; private wobT = -9; private focusT = -9
  private q = new THREE.Quaternion()

  constructor() {
    const panels = panelTexture()
    // the hull: white composite under a clear coat with a faint pearl sheen; the chassis, yoke and ducts' insides
    // graphite metal; machined lens rings a satin steel
    const pearl = new THREE.MeshPhysicalMaterial({ color: '#F3F1FA', map: panels, bumpMap: panels, bumpScale: 0.6, vertexColors: true, roughness: 0.34, metalness: 0.08, clearcoat: 1, clearcoatRoughness: 0.12, iridescence: 0.22, iridescenceIOR: 1.3, sheen: 0.35, sheenColor: new THREE.Color('#BFE6FF'), envMapIntensity: 1.1 })
    const pearlPlain = new THREE.MeshPhysicalMaterial({ color: '#EEF0F8', roughness: 0.3, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.14, envMapIntensity: 1.1 })
    const graphite = new THREE.MeshStandardMaterial({ color: '#2A2F3D', roughness: 0.34, metalness: 0.78, envMapIntensity: 1.2 })
    const chassis = new THREE.MeshStandardMaterial({ color: '#3A4052', roughness: 0.42, metalness: 0.6, envMapIntensity: 1.0 })
    const steel = new THREE.MeshStandardMaterial({ color: '#B9C2D3', roughness: 0.22, metalness: 0.92, envMapIntensity: 1.5 })
    const dark = new THREE.MeshStandardMaterial({ color: '#070A14', roughness: 0.55, metalness: 0.2 })
    const glass = new THREE.MeshPhysicalMaterial({ color: '#0A1A2A', roughness: 0.03, metalness: 0, clearcoat: 1, transparent: true, opacity: 0.3, envMapIntensity: 2.4, depthWrite: false })
    const pink = new THREE.MeshStandardMaterial({ color: '#FF5BC4', emissive: '#FF2FA8', emissiveIntensity: 0.65, roughness: 0.2, metalness: 0.1, flatShading: true })
    if (studio.on) for (const m of [pearl, pearlPlain, graphite, chassis, steel, glass, dark]) m.envMap = studio.tex
    const irisTex = irisTexture()
    const irisMat = new THREE.MeshBasicMaterial({ map: irisTex, toneMapped: false })
    const glowMat = new THREE.MeshBasicMaterial({ color: '#8FF4FF', transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })
    this.engineMat = new THREE.MeshBasicMaterial({ color: '#9FF6FF', transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })
    this.strobe = new THREE.MeshBasicMaterial({ color: '#FFFFFF', toneMapped: false })
    this.ledMat = new THREE.MeshBasicMaterial({ color: '#7FF6FF', toneMapped: false })
    const navW = new THREE.MeshBasicMaterial({ color: '#E8FBFF', toneMapped: false })
    this.pearl = pearl
    this.irisMat = irisMat
    this.disposables.push(panels, pearl, pearlPlain, graphite, chassis, steel, dark, glass, pink, irisTex, irisMat, glowMat, this.engineMat, this.strobe, this.ledMat, navW)
    const geo = <T extends THREE.BufferGeometry>(g: T): T => { this.disposables.push(g); return g }
    const add = (parent: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh => {
      const o = new THREE.Mesh(geo(g), m); o.position.set(x, y, z); parent.add(o); return o
    }

    // ---- the hull: a low, long shell (white composite with panel seams), its underside a graphite chassis, a
    // machined bumper round the waist with a cyan light strip across the nose
    const RX = 0.135, RY = 0.09, RZ = 0.2
    const shell = geo(new THREE.SphereGeometry(1, 48, 24, 0, TAU, 0, Math.PI / 2))
    shell.scale(RX, RY, RZ)
    const pos = shell.getAttribute('position'), cols = new Float32Array(pos.count * 3)
    for (let i = 0; i < pos.count; i++) {
      const k = 0.78 + 0.22 * THREE.MathUtils.smoothstep(pos.getY(i) / RY, 0, 0.7)
      cols[i * 3] = k * 0.97; cols[i * 3 + 1] = k * 0.97; cols[i * 3 + 2] = k
    }
    shell.setAttribute('color', new THREE.BufferAttribute(cols, 3))
    this.body.add(new THREE.Mesh(shell, pearl))
    const belly = geo(new THREE.SphereGeometry(1, 40, 14, 0, TAU, Math.PI / 2, Math.PI / 2))
    belly.scale(RX * 0.97, RY * 0.62, RZ * 0.97)
    this.body.add(new THREE.Mesh(belly, chassis))
    const bumper = geo(new THREE.TorusGeometry(1, 0.045, 8, 72))
    bumper.rotateX(Math.PI / 2).scale(RX + 0.004, 0.18, RZ + 0.004)
    this.body.add(new THREE.Mesh(bumper, graphite))
    const strip = geo(new THREE.TorusGeometry(1, 0.018, 6, 40, 1.5))
    strip.rotateZ(-Math.PI / 2 - 0.75).rotateX(Math.PI / 2).scale(RX + 0.011, 0.2, RZ + 0.011)
    this.body.add(new THREE.Mesh(strip, this.ledMat))
    // the dorsal sensor puck (satellite fix) with its strobe
    add(this.body, new THREE.CylinderGeometry(0.036, 0.04, 0.014, 28), pearlPlain, 0, RY - 0.004, 0.04)
    add(this.body, new THREE.CylinderGeometry(0.03, 0.03, 0.004, 28), graphite, 0, RY + 0.005, 0.04)
    add(this.body, new THREE.SphereGeometry(0.008, 10, 8), this.strobe, 0, RY + 0.01, 0.04)
    // the pink prism badge on the brow
    const badge = add(this.body, prismGeometry([0, 0.036, -0.032, -0.019, 0.032, -0.019], 0.008, 0.003), pink, 0, 0.066, -0.148)
    badge.rotation.x = -1.12
    // navigation lights at the bumper's widest points, steady white with a cyan wash (no red)
    for (const sd of [-1, 1]) this.navs.push(add(this.body, new THREE.SphereGeometry(0.007, 8, 6), sd < 0 ? this.ledMat : navW, sd * (RX + 0.012), 0, 0.01))

    // ---- the camera: a gimballed ball under the nose in a graphite yoke; yaw, then pitch, then the iris in the lens
    for (const sd of [-1, 1]) {
      const arm = add(this.body, new THREE.BoxGeometry(0.014, 0.07, 0.04), graphite, sd * 0.084, -0.05, -0.15)
      arm.rotation.x = 0.18
      add(this.body, new THREE.CylinderGeometry(0.02, 0.02, 0.012, 16).rotateZ(Math.PI / 2), steel, sd * 0.078, -0.072, -0.165)
    }
    add(this.body, new THREE.BoxGeometry(0.18, 0.012, 0.04), graphite, 0, -0.022, -0.148)
    this.gimbalYaw.position.set(0, -0.072, -0.165)
    this.body.add(this.gimbalYaw)
    this.gimbalYaw.add(this.gimbalPitch)
    add(this.gimbalPitch, new THREE.SphereGeometry(0.068, 32, 22), chassis)
    // a white hood over the ball's top (the lid that gives the eye its look)
    const hood = add(this.gimbalPitch, new THREE.SphereGeometry(0.072, 32, 12, 0, TAU, 0, Math.PI * 0.42), pearlPlain)
    hood.rotation.x = -0.5
    // the lens: a steel bezel, a dark barrel, the glowing iris and a pupil ring behind a glass dome
    add(this.gimbalPitch, new THREE.CylinderGeometry(0.047, 0.05, 0.03, 36, 1, true).rotateX(Math.PI / 2), dark, 0, 0, -0.07)
    add(this.gimbalPitch, new THREE.TorusGeometry(0.048, 0.008, 10, 40), steel, 0, 0, -0.085)
    add(this.gimbalPitch, new THREE.TorusGeometry(0.039, 0.0035, 8, 36), graphite, 0, 0, -0.082)
    add(this.gimbalPitch, new THREE.CircleGeometry(0.046, 36).rotateY(Math.PI), dark, 0, 0, -0.06)
    this.irisPivot.position.z = -0.045
    this.gimbalPitch.add(this.irisPivot)
    this.iris = new THREE.Mesh(geo(new THREE.CircleGeometry(0.035, 40)), irisMat)
    this.iris.position.z = -0.032; this.iris.rotation.y = Math.PI
    this.irisPivot.add(this.iris)
    const pupil = new THREE.Mesh(geo(new THREE.RingGeometry(0.009, 0.0125, 28)), dark)
    pupil.position.z = 0.0006; this.iris.add(pupil)
    const core = new THREE.Mesh(geo(new THREE.CircleGeometry(0.009, 20)), new THREE.MeshBasicMaterial({ color: '#03060E' }))
    this.disposables.push(core.material as THREE.Material)
    core.position.z = 0.0004; this.iris.add(core)
    const lens = add(this.gimbalPitch, new THREE.SphereGeometry(0.046, 28, 10, 0, TAU, 0, Math.PI / 3.2), glass, 0, 0, -0.07)
    lens.rotation.x = -Math.PI / 2
    lens.renderOrder = 2
    // a small rangefinder beside the lens and its status light
    add(this.gimbalPitch, new THREE.CylinderGeometry(0.011, 0.012, 0.016, 16).rotateX(Math.PI / 2), graphite, 0.042, 0.04, -0.056)
    add(this.gimbalPitch, new THREE.CircleGeometry(0.006, 14).rotateY(Math.PI), this.ledMat, 0.042, 0.04, -0.0645)
    add(this.gimbalPitch, new THREE.SphereGeometry(0.004, 8, 6), this.ledMat, -0.046, 0.036, -0.054)

    // ---- the scanner: the beam leaves the lens itself (its root is the lens's own face), a soft flare on the glass
    this.scanner.position.set(0, 0, -0.088)
    this.gimbalPitch.add(this.scanner)
    const R0 = 0.03, R1 = 0.2
    this.beamMat = new THREE.ShaderMaterial({ uniforms: { uOn: { value: 0 }, uTime: { value: 0 }, uR0: { value: R0 }, uR1: { value: R1 }, uCol: { value: new THREE.Color('#5CEBFF') } }, vertexShader: VOL_VERT, fragmentShader: BEAM_FRAG, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false })
    this.disposables.push(this.beamMat)
    // a cone one metre long (scaled to the reach), narrow across and tall: a standing wedge that sweeps sideways
    const beamGeo = geo(new THREE.CylinderGeometry(R0, R1, 1, 40, 12, true))
    beamGeo.translate(0, -0.5, 0).rotateX(Math.PI / 2).scale(0.42, 1, 1)
    this.beam = new THREE.Mesh(beamGeo, this.beamMat)
    this.beam.renderOrder = 3
    this.beam.frustumCulled = false
    this.scanner.add(this.beam)
    const flareTex = flareTexture()
    this.beamGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: flareTex, color: '#9FF6FF', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false }))
    this.disposables.push(flareTex, this.beamGlow.material)
    this.beamGlow.scale.setScalar(0.12)
    this.beamGlow.renderOrder = 4
    this.scanner.add(this.beamGlow)

    // ---- the launcher: a short graphite barrel with a cyan ring, tucked into the chassis until it clicks in
    this.launcher.position.set(0, -0.075, -0.03)
    this.body.add(this.launcher)
    add(this.launcher, new THREE.CylinderGeometry(0.016, 0.019, 0.1, 14).rotateX(Math.PI / 2), graphite)
    add(this.launcher, new THREE.TorusGeometry(0.018, 0.004, 6, 16), glowMat, 0, 0, -0.05)

    // ---- the antenna: a whip on a steel mount behind the puck, its tip a small blinking light; a short stub beside it
    this.antenna.position.set(0.045, RY - 0.012, 0.1)
    this.body.add(this.antenna)
    add(this.antenna, new THREE.CylinderGeometry(0.009, 0.011, 0.012, 12), steel, 0, 0.004, 0)
    add(this.antenna, new THREE.CylinderGeometry(0.0025, 0.004, 0.15, 6), graphite, 0, 0.08, 0)
    add(this.antenna, new THREE.SphereGeometry(0.007, 10, 8), glowMat, 0, 0.157, 0)
    add(this.body, new THREE.CylinderGeometry(0.003, 0.005, 0.045, 6), graphite, -0.05, RY + 0.006, 0.1)

    // ---- the landing skids: two legs a side down to a skid, the camera ball protected between them
    const rod = (a: THREE.Vector3, b: THREE.Vector3, r: number, m: THREE.Material) => {
      const d = b.clone().sub(a), len = d.length()
      const g = new THREE.CylinderGeometry(r, r, len, 8).translate(0, len / 2, 0)
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())).translate(a.x, a.y, a.z)
      return add(this.body, g, m)
    }
    const V3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
    for (const sd of [-1, 1]) {
      for (const z of [-0.07, 0.08]) rod(V3(sd * 0.07, -0.035, z), V3(sd * 0.105, -0.138, z * 1.1), 0.0055, graphite)
      rod(V3(sd * 0.105, -0.138, -0.12), V3(sd * 0.105, -0.138, 0.14), 0.0065, chassis)
      add(this.body, new THREE.SphereGeometry(0.0065, 8, 6), chassis, sd * 0.105, -0.138, -0.12)
    }

    // ---- the rotors: a carbon arm either side out to a flat ducted rotor on a tilting mount (a twin tilt-rotor). Each
    // duct: a white ring with steel and graphite lips and a cyan light round it, a motor hub on a cross brace, three
    // blades and their blur turning with the thrust, the downwash glowing under it
    const plumeGeo = geo(new THREE.CylinderGeometry(0.03, 0.072, 1, 32, 6, true))
    plumeGeo.translate(0, -0.5, 0).rotateX(-Math.PI / 2)
    const blurTex = blurTexture()
    const blurMat = new THREE.MeshBasicMaterial({ map: blurTex, color: '#DDEBFF', transparent: true, opacity: 0.4, depthWrite: false, side: THREE.DoubleSide })
    this.disposables.push(blurTex, blurMat)
    for (const sd of [-1, 1]) {
      rod(V3(sd * 0.1, 0.012, 0.01), V3(sd * 0.2, 0.03, 0.02), 0.012, graphite)
      add(this.body, new THREE.BoxGeometry(0.03, 0.02, 0.05), chassis, sd * 0.118, 0.012, 0.01)
      const piv = new THREE.Group()
      piv.position.set(sd * 0.29, 0.034, 0.02)
      // the tilt hinge at the arm's end
      add(piv, new THREE.CylinderGeometry(0.014, 0.014, 0.03, 12).rotateZ(Math.PI / 2), steel, -sd * 0.09, 0, 0)
      add(piv, new THREE.BoxGeometry(0.03, 0.012, 0.02), graphite, -sd * 0.076, 0, 0)
      add(piv, new THREE.CylinderGeometry(0.086, 0.086, 0.034, 56, 1, true), pearlPlain)
      const inner = add(piv, new THREE.CylinderGeometry(0.079, 0.079, 0.034, 56, 1, true), graphite.clone())
      ;(inner.material as THREE.Material).side = THREE.BackSide
      this.disposables.push(inner.material as THREE.Material)
      add(piv, new THREE.TorusGeometry(0.0825, 0.0055, 8, 56).rotateX(Math.PI / 2), steel, 0, 0.017, 0)
      add(piv, new THREE.TorusGeometry(0.0825, 0.0055, 8, 56).rotateX(Math.PI / 2), graphite, 0, -0.017, 0)
      add(piv, new THREE.TorusGeometry(0.0868, 0.0026, 6, 56).rotateX(Math.PI / 2), this.ledMat, 0, 0.002, 0)
      add(piv, new THREE.BoxGeometry(0.16, 0.006, 0.012), graphite, 0, -0.008, 0)
      add(piv, new THREE.BoxGeometry(0.012, 0.006, 0.16), graphite, 0, -0.008, 0)
      add(piv, new THREE.CylinderGeometry(0.017, 0.019, 0.026, 18), steel, 0, 0.0, 0)
      const fan = new THREE.Group()
      fan.position.y = 0.012
      add(fan, new THREE.SphereGeometry(0.01, 12, 8, 0, TAU, 0, Math.PI / 2), steel)
      for (let i = 0; i < 3; i++) {
        const bl = new THREE.Mesh(geo(new THREE.BoxGeometry(0.064, 0.0025, 0.016).translate(0.04, 0, 0)), graphite)
        bl.rotation.y = (i / 3) * TAU
        bl.rotateX(0.32)
        fan.add(bl)
      }
      const blur = new THREE.Mesh(geo(new THREE.CircleGeometry(0.075, 40).rotateX(-Math.PI / 2)), blurMat)
      blur.position.y = 0.001
      blur.renderOrder = 2
      fan.add(blur)
      piv.add(fan)
      this.fans.push(fan)
      const glow = add(piv, new THREE.CircleGeometry(0.074, 36).rotateX(Math.PI / 2), this.engineMat, 0, -0.018, 0)
      glow.renderOrder = 3
      const pm = new THREE.ShaderMaterial({ uniforms: { uOn: { value: 0.5 }, uTime: { value: 0 }, uSeed: { value: sd } }, vertexShader: VOL_VERT, fragmentShader: PLUME_FRAG, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false })
      this.disposables.push(pm)
      const plume = new THREE.Mesh(plumeGeo, pm)
      plume.position.y = -0.018
      plume.rotation.x = Math.PI / 2
      plume.renderOrder = 3
      plume.frustumCulled = false
      piv.add(plume)
      this.plumes.push(plume)
      this.plumeMats.push(pm)
      this.body.add(piv)
      this.thrusters.push(piv)
    }
    this.group.add(this.body)
    this.group.visible = false
  }

  /** one-shot acts: a nod, one corrective wobble, a focus click (the iris blades turn) */
  cue(kind: PipCue['kind']): void {
    if (kind === 'nod') this.nodT = 0
    else if (kind === 'wobble') this.wobT = 0
    else if (kind === 'focus') this.focusT = 0
  }

  /** place and animate for this frame (dt real seconds of unpaused time; reduced: no bob, no wobble, no sway) */
  update(dt: number, reduced: boolean): void {
    const h = Math.max(1e-4, Math.min(dt, 0.05))
    this.time += h
    if (!this.started) { this.last.copy(this.pos); this.vel.set(0, 0, 0); this.acc.set(0, 0, 0); this.started = true }
    // velocity and a smoothed acceleration from the authored path
    const v = this.pos.clone().sub(this.last).divideScalar(h)
    this.last.copy(this.pos)
    if (v.length() < 60) { this.acc.lerp(v.clone().sub(this.vel).divideScalar(h), Math.min(1, h * 6)); this.vel.lerp(v, Math.min(1, h * 12)) }
    const speed = Math.hypot(this.vel.x, this.vel.z)
    // ---- the gaze: lens, then head, then body
    const toG = this.gaze.clone().sub(this.pos)
    const gYawW = Math.atan2(-toG.x, -toG.z), gPitchW = Math.atan2(toG.y, Math.hypot(toG.x, toG.z))
    const travelYaw = speed > 0.25 ? Math.atan2(-this.vel.x, -this.vel.z) : this.yaw.x
    const want = travelYaw + turn(travelYaw, gYawW) * this.face
    spring(this.yaw, this.yaw.x + turn(this.yaw.x, want), 2.6, h)
    // the body banks with its sideways acceleration and tips with its forward one (and a proud lean)
    const fwd = new THREE.Vector3(-Math.sin(this.yaw.x), 0, -Math.cos(this.yaw.x)), right = new THREE.Vector3(-fwd.z, 0, fwd.x)
    const aSide = this.acc.dot(right), aFwd = this.acc.dot(fwd)
    spring(this.bank, THREE.MathUtils.clamp(-aSide * 0.09, -0.5, 0.5), 5, h)
    spring(this.pitch, THREE.MathUtils.clamp(-aFwd * 0.06, -0.35, 0.35) - this.lean, 5, h)
    // the head: what the body has not turned yet (clamped to the gimbal's reach), then the iris takes the rest
    const relYaw = turn(this.yaw.x, gYawW), relPitch = gPitchW - this.pitch.x
    spring(this.gYaw, THREE.MathUtils.clamp(relYaw, -1.25, 1.25), 8, h)
    spring(this.gPitch, THREE.MathUtils.clamp(relPitch, -0.75, 0.75), 8, h)
    spring(this.iYaw, THREE.MathUtils.clamp(relYaw - this.gYaw.x, -0.32, 0.32), 22, h)
    spring(this.iPitch, THREE.MathUtils.clamp(relPitch - this.gPitch.x, -0.28, 0.28), 22, h)
    // ---- authored acts on top
    let nod = 0, wobR = 0, wobP = 0
    if (this.nodT >= 0 && this.nodT < 0.6) { this.nodT += h; const u = this.nodT / 0.6; nod = Math.sin(Math.min(1, u) * Math.PI) * 0.42 * (u < 0.35 ? 1 : 1 - (u - 0.35) * 0.4) } else this.nodT = -9
    if (!reduced && this.wobT >= 0 && this.wobT < 1.1) { this.wobT += h; const u = this.wobT; const e = Math.exp(-u * 3.6); wobR = Math.sin(u * 11) * 0.32 * e; wobP = Math.sin(u * 9 + 1) * 0.12 * e } else this.wobT = -9
    let focusSpin = 0
    if (this.focusT >= 0 && this.focusT < 0.25) { this.focusT += h; focusSpin = Math.sin((this.focusT / 0.25) * Math.PI) * 0.6 } else this.focusT = -9
    // ---- place
    const bob = reduced ? 0 : this.hover * Math.max(0, 1 - speed / 2.5)
    this.group.position.copy(this.pos)
    this.group.position.y += Math.sin(this.time * 2.1) * 0.012 * bob
    const sway = reduced ? 0 : Math.sin(this.time * 1.3 + 0.7) * 0.025 * bob
    this.body.rotation.set(this.pitch.x + wobP + nod * 0.12, this.yaw.x, this.bank.x + wobR + sway, 'YXZ')
    this.gimbalYaw.rotation.y = this.gYaw.x
    this.gimbalPitch.rotation.x = this.gPitch.x - nod
    this.irisPivot.rotation.set(this.iPitch.x, this.iYaw.x, 0, 'YXZ')
    spring(this.iScale, this.irisOpen, 14, h)
    this.iris.scale.setScalar(Math.max(0.3, this.iScale.x))
    this.iris.rotation.z = focusSpin + this.time * 0.15
    // the antenna lags behind the body's acceleration and settles
    spring(this.ant, THREE.MathUtils.clamp(aFwd * 0.05, -0.5, 0.5), 9, h)
    spring(this.antZ, THREE.MathUtils.clamp(aSide * 0.05, -0.5, 0.5), 9, h)
    this.antenna.rotation.set(this.ant.x - 0.25, 0, -this.antZ.x)
    // rotors: tilted forward in flight, back to push against a pull; the blades spin with the thrust, the downwash glows
    this.thrusters.forEach((p, i) => {
      spring(this.sw[i], -0.22 + this.swivel * 1.15 + (reduced ? 0 : Math.sin(this.time * 2 + i) * 0.03), 7, h)
      p.rotation.x = this.sw[i].x
      this.fans[i].rotation.y += h * (reduced ? 6 : 30 + 80 * this.thrust) * (i ? 1 : -1)
      this.plumes[i].scale.set(1, 1, 0.05 + this.thrust * 0.22)
      this.plumeMats[i].uniforms.uOn.value = 0.35 + 0.65 * this.thrust
      this.plumeMats[i].uniforms.uTime.value = reduced ? 0 : this.time
    })
    this.engineMat.opacity = 0.45 + 0.5 * this.thrust
    // lights: the dorsal strobe flashes twice a second and a half, the lens's status light breathes
    const ph = (this.time % 1.6) / 1.6
    this.strobe.color.setScalar(reduced ? 0.8 : ph < 0.05 || (ph > 0.12 && ph < 0.17) ? 1.6 : 0.18)
    this.ledMat.color.setRGB(0.5, 0.96, 1).multiplyScalar(0.75 + 0.25 * Math.sin(this.time * 2.4))
    // the scan beam out of the lens, and its flare on the glass
    this.beamMat.uniforms.uOn.value = this.scan
    this.beamMat.uniforms.uTime.value = this.time
    this.beam.visible = this.scan > 0.01
    this.beam.scale.set(1, 1, Math.max(0.05, this.scanReach))
    this.beamGlow.visible = this.scan > 0.01
    ;(this.beamGlow.material as THREE.SpriteMaterial).opacity = Math.min(1, this.scan * 1.2)
    this.beamGlow.scale.setScalar(0.1 + 0.03 * Math.sin(this.time * 6.2))
    this.scanner.rotation.y = this.scanSweep
    this.scanner.scale.setScalar(Math.max(0.001, 1 - this.launch.x * 0.999))
    // the launcher clicks in (slides down out of the shell)
    spring(this.launch, this.launcherOut, 16, h)
    this.launcher.scale.setScalar(Math.max(0.001, this.launch.x))
    this.launcher.position.y = -0.075 - 0.03 * this.launch.x
  }
  /** coloured light from somewhere near (the portal) over the shell and the iris: colour, strength 0..1 */
  tint(c: THREE.Color, k: number): void {
    this.pearl.emissive.copy(c).multiplyScalar(0.5 * k)
    this.irisMat.color.setRGB(1, 1, 1).lerp(c, 0.5 * k)
  }
  /** the lens's world position (the camera takes its place at the end) */
  lensWorld(out: THREE.Vector3): THREE.Vector3 { this.group.updateMatrixWorld(); return this.gimbalPitch.getWorldPosition(out) }
  /** start again from rest at the current position (a cut), facing `yaw` (rad, 0 = -z) */
  snap(yaw?: number): void {
    this.started = false
    if (yaw !== undefined) { this.yaw.x = yaw; this.yaw.v = 0 }
    this.bank.x = this.bank.v = this.pitch.v = 0
  }
  get quaternion(): THREE.Quaternion { return this.body.getWorldQuaternion(this.q) }
  dispose(): void { for (const d of this.disposables) d.dispose() }
}
