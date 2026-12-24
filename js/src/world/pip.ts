// Pip: the tiny surveillance drone of the opening story (js/src/game/intro.ts). A compact pearl body (about 0.45 m
// across), a graphite gimbal holding the lens forward, a cyan iris that narrows and opens, two small steering
// thrusters on swivels, a short antenna, a pink prism badge, a narrow scanning fan and (later) a small ball launcher
// under the lens. Every moving part has its own pivot. Forward is -z (like the camera), up is +y.
// The rig is a character, not a vehicle: the lens looks first, the head follows, then the body turns and banks
// (each a critically damped spring, the lens fastest); acceleration tips the body and swings the antenna; a nod, a
// corrective wobble and a proud lean are short authored curves on top. All motion is time-based (dt), so a pause
// freezes it and nothing jumps on resume.
import * as THREE from 'three'
import { studio, realGold } from './crystal.ts'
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

/** a small radial texture: cyan iris rings, blade lines, a dark rim */
function irisTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = 128
  const g = c.getContext('2d')!
  const grd = g.createRadialGradient(64, 64, 6, 64, 64, 62)
  grd.addColorStop(0, '#E9FFFF'); grd.addColorStop(0.22, '#7FF6FF'); grd.addColorStop(0.55, '#21C9F2'); grd.addColorStop(0.82, '#0E6FA8'); grd.addColorStop(1, '#06223F')
  g.fillStyle = grd; g.beginPath(); g.arc(64, 64, 62, 0, TAU); g.fill()
  g.strokeStyle = 'rgba(220,255,255,0.55)'; g.lineWidth = 1.5
  for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU; g.beginPath(); g.moveTo(64 + Math.cos(a) * 18, 64 + Math.sin(a) * 18); g.lineTo(64 + Math.cos(a + 0.5) * 50, 64 + Math.sin(a + 0.5) * 50); g.stroke() }
  g.strokeStyle = 'rgba(180,250,255,0.8)'; g.lineWidth = 2; g.beginPath(); g.arc(64, 64, 40, 0, TAU); g.stroke()
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace
  return t
}
/** the scanning fan: bright at the emitter and along its edges, a scan line running out along it */
const FAN_FRAG = `uniform float uOn, uTime; uniform vec3 uCol; varying vec2 vUv;
void main() {
  float along = vUv.y, across = abs(vUv.x - 0.5) * 2.0;
  float edge = smoothstep(0.82, 1.0, across);
  float line = exp(-pow((fract(along * 1.0 - uTime * 1.6) - 0.5) * 9.0, 2.0));
  float a = (0.10 + 0.55 * edge + 0.35 * line) * (1.0 - along * 0.75) * smoothstep(0.0, 0.04, along);
  gl_FragColor = vec4(uCol * a * uOn, 1.0);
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
  private exhaust: THREE.Mesh[] = []
  private fan: THREE.Mesh
  private fanMat: THREE.ShaderMaterial
  private exMat: THREE.MeshBasicMaterial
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
  /** the scanning fan: 0..1, its reach (m) and its sweep across (rad) */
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
    const pearl = new THREE.MeshPhysicalMaterial({ color: '#F6F2FF', vertexColors: true, roughness: 0.3, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.1, iridescence: 0.35, iridescenceIOR: 1.3, sheen: 0.5, sheenColor: new THREE.Color('#BFE6FF'), envMapIntensity: 1.15 })
    const graphite = new THREE.MeshStandardMaterial({ color: '#2C3140', roughness: 0.38, metalness: 0.65, envMapIntensity: 1.0 })
    const dark = new THREE.MeshStandardMaterial({ color: '#0C1020', roughness: 0.5, metalness: 0.3 })
    const glass = new THREE.MeshPhysicalMaterial({ color: '#0A1A2A', roughness: 0.04, metalness: 0, clearcoat: 1, transparent: true, opacity: 0.32, envMapIntensity: 2.2, depthWrite: false })
    const pink = new THREE.MeshStandardMaterial({ color: '#FF5BC4', emissive: '#FF2FA8', emissiveIntensity: 0.65, roughness: 0.2, metalness: 0.1, flatShading: true })
    const gold = realGold()
    // the pods and the lens bezel wear the same pearl without the shell's contact shading (no vertex colours there)
    const pearlPlain = pearl.clone(); pearlPlain.vertexColors = false
    if (studio.on) for (const m of [pearl, pearlPlain, graphite, glass, dark]) m.envMap = studio.tex
    const irisTex = irisTexture()
    const irisMat = new THREE.MeshBasicMaterial({ map: irisTex, toneMapped: false })
    const glowMat = new THREE.MeshBasicMaterial({ color: '#8FF4FF', transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false })
    const exMat = new THREE.MeshBasicMaterial({ color: '#9FF6FF', transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })
    this.exMat = exMat
    this.pearl = pearl
    this.irisMat = irisMat
    this.disposables.push(pearl, pearlPlain, graphite, dark, glass, pink, gold, irisTex, irisMat, glowMat, exMat)
    const geo = <T extends THREE.BufferGeometry>(g: T): T => { this.disposables.push(g); return g }

    // ---- the body: a pearl shell, a little flattened, darker toward its underside (contact shading), a graphite seam
    const shell = geo(new THREE.SphereGeometry(0.19, 40, 28))
    shell.scale(1, 0.84, 0.98)
    const cols = new Float32Array(shell.getAttribute('position').count * 3), pos = shell.getAttribute('position')
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i) / 0.16, k = 0.62 + 0.38 * THREE.MathUtils.smoothstep(y, -1, 0.6)
      cols[i * 3] = k * 0.96; cols[i * 3 + 1] = k * 0.95; cols[i * 3 + 2] = k
    }
    shell.setAttribute('color', new THREE.BufferAttribute(cols, 3))
    this.body.add(new THREE.Mesh(shell, pearl))
    // a fine graphite seam round the shell's waist (thin: the shell reads as one smooth pearl)
    const seam = new THREE.Mesh(geo(new THREE.TorusGeometry(0.19, 0.0045, 6, 48)), graphite)
    seam.rotation.x = Math.PI / 2; seam.scale.set(1, 0.98, 1)
    this.body.add(seam)
    const vent = new THREE.Mesh(geo(new THREE.CylinderGeometry(0.06, 0.07, 0.02, 24)), graphite)
    vent.position.set(0, 0.155, 0.03)
    this.body.add(vent)
    // the pink prism badge on the brow, over the gimbal
    const badge = new THREE.Mesh(geo(prismGeometry([0, 0.05, -0.045, -0.026, 0.045, -0.026], 0.022, 0.006)), pink)
    badge.position.set(0, 0.112, -0.142); badge.rotation.x = -0.55
    this.body.add(badge)

    // ---- the gimbal: two graphite arms holding the head forward; yaw, then pitch, then the iris inside the lens
    for (const sd of [-1, 1]) {
      const arm = new THREE.Mesh(geo(new THREE.BoxGeometry(0.022, 0.05, 0.1)), graphite)
      arm.position.set(sd * 0.112, 0.0, -0.17)
      this.body.add(arm)
    }
    // the head sits proud of the shell, so the lens and its iris read from the side as well as from the front
    this.gimbalYaw.position.set(0, -0.005, -0.215)
    this.body.add(this.gimbalYaw)
    this.gimbalYaw.add(this.gimbalPitch)
    const head = new THREE.Mesh(geo(new THREE.SphereGeometry(0.1, 32, 20)), graphite)
    this.gimbalPitch.add(head)
    for (const sd of [-1, 1]) {
      const hub = new THREE.Mesh(geo(new THREE.CylinderGeometry(0.03, 0.03, 0.03, 16)), dark)
      hub.rotation.z = Math.PI / 2; hub.position.x = sd * 0.1
      this.gimbalPitch.add(hub)
    }
    const bezel = new THREE.Mesh(geo(new THREE.TorusGeometry(0.075, 0.013, 10, 36)), pearlPlain)
    bezel.position.z = -0.078
    this.gimbalPitch.add(bezel)
    const socket = new THREE.Mesh(geo(new THREE.CircleGeometry(0.074, 32)), dark)
    socket.position.z = -0.082; socket.rotation.y = Math.PI
    this.gimbalPitch.add(socket)
    this.irisPivot.position.z = -0.03
    this.gimbalPitch.add(this.irisPivot)
    this.iris = new THREE.Mesh(geo(new THREE.CircleGeometry(0.06, 40)), irisMat)
    this.iris.position.z = -0.054; this.iris.rotation.y = Math.PI
    this.irisPivot.add(this.iris)
    const pupil = new THREE.Mesh(geo(new THREE.CircleGeometry(0.019, 24)), new THREE.MeshBasicMaterial({ color: '#020610' }))
    this.disposables.push(pupil.material as THREE.Material)
    pupil.position.z = -0.0005; this.iris.add(pupil)
    const lens = new THREE.Mesh(geo(new THREE.SphereGeometry(0.076, 28, 12, 0, TAU, 0, Math.PI / 2.4)), glass)
    lens.rotation.x = -Math.PI / 2; lens.position.z = -0.066
    lens.renderOrder = 2
    this.gimbalPitch.add(lens)

    // ---- the scanner under the lens: a small emitter and its narrow fan
    this.scanner.position.set(0, -0.06, -0.06)
    this.gimbalPitch.add(this.scanner)
    const emitter = new THREE.Mesh(geo(new THREE.CylinderGeometry(0.012, 0.016, 0.03, 12)), graphite)
    emitter.rotation.x = Math.PI / 2
    this.scanner.add(emitter)
    this.fanMat = new THREE.ShaderMaterial({ uniforms: { uOn: { value: 0 }, uTime: { value: 0 }, uCol: { value: new THREE.Color('#62F0FF') } }, vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: FAN_FRAG, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false })
    this.disposables.push(this.fanMat)
    // a flat triangle from the emitter out along -z, one metre long (scaled to the reach), 24 degrees tall: a
    // standing sheet of light that sweeps sideways over what it reads (seen from the side as well as from behind)
    const fanGeo = geo(new THREE.BufferGeometry())
    const hw = Math.tan((12 * Math.PI) / 180)
    fanGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, -hw, -1, 0, hw, -1], 3))
    fanGeo.setAttribute('uv', new THREE.Float32BufferAttribute([0.5, 0, 0, 1, 1, 1], 2))
    this.fan = new THREE.Mesh(fanGeo, this.fanMat)
    this.fan.renderOrder = 3
    this.fan.frustumCulled = false
    this.scanner.add(this.fan)

    // ---- the launcher: a short graphite barrel with a cyan ring, tucked away until it clicks in under the lens
    this.launcher.position.set(0, -0.115, -0.16)
    this.body.add(this.launcher)
    const barrel = new THREE.Mesh(geo(new THREE.CylinderGeometry(0.017, 0.02, 0.1, 14)), graphite)
    barrel.rotation.x = Math.PI / 2
    this.launcher.add(barrel)
    const ring = new THREE.Mesh(geo(new THREE.TorusGeometry(0.019, 0.004, 6, 16)), glowMat)
    ring.position.z = -0.05
    this.launcher.add(ring)

    // ---- the antenna: a slim mast with a small glowing tip, sprung from the top of the shell
    this.antenna.position.set(0.05, 0.14, 0.07)
    this.body.add(this.antenna)
    const mast = new THREE.Mesh(geo(new THREE.CylinderGeometry(0.004, 0.006, 0.13, 6)), graphite)
    mast.position.y = 0.065
    this.antenna.add(mast)
    const tip = new THREE.Mesh(geo(new THREE.SphereGeometry(0.012, 10, 8)), glowMat)
    tip.position.y = 0.135
    this.antenna.add(tip)

    // ---- the thrusters: a pod either side on a swivel, its nozzle at the back and a short exhaust glow
    const exGeo = geo(new THREE.ConeGeometry(0.028, 0.16, 14, 1, true))
    exGeo.rotateX(-Math.PI / 2).translate(0, 0, 0.08 + 0.06)
    for (const sd of [-1, 1]) {
      const piv = new THREE.Group()
      piv.position.set(sd * 0.215, -0.01, 0.02)
      const pod = new THREE.Mesh(geo(new THREE.CapsuleGeometry(0.04, 0.07, 6, 14)), pearlPlain)
      pod.rotation.x = Math.PI / 2
      piv.add(pod)
      const strut = new THREE.Mesh(geo(new THREE.BoxGeometry(0.05, 0.018, 0.03)), graphite)
      strut.position.x = -sd * 0.04
      piv.add(strut)
      const nozzle = new THREE.Mesh(geo(new THREE.CylinderGeometry(0.03, 0.036, 0.03, 16, 1, true)), graphite)
      nozzle.rotation.x = Math.PI / 2; nozzle.position.z = 0.065
      piv.add(nozzle)
      const ex = new THREE.Mesh(exGeo, exMat)
      ex.renderOrder = 3
      piv.add(ex)
      this.exhaust.push(ex)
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
    const relYaw = turn(this.yaw.x, gYawW), relPitch = gPitchW + this.pitch.x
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
    // thrusters: swivelled back to push against a pull, a short flickering exhaust with the thrust
    this.thrusters.forEach((p, i) => {
      spring(this.sw[i], this.swivel * Math.PI * 0.92 + (reduced ? 0 : Math.sin(this.time * 2 + i) * 0.04), 7, h)
      p.rotation.x = this.sw[i].x
      const fl = reduced ? 1 : 0.9 + 0.1 * Math.sin(this.time * 47 + i * 2)
      this.exhaust[i].scale.set(1, 1, 0.25 + this.thrust * 1.1 * fl)
    })
    this.exMat.opacity = 0.45 + 0.45 * this.thrust
    // the scanner's fan
    this.fanMat.uniforms.uOn.value = this.scan
    this.fanMat.uniforms.uTime.value = this.time
    this.fan.visible = this.scan > 0.01
    this.fan.scale.set(1, 1, Math.max(0.05, this.scanReach))
    this.scanner.rotation.y = this.scanSweep
    this.scanner.scale.setScalar(Math.max(0.001, 1 - this.launch.x * 0.999))
    // the launcher clicks in (slides down out of the shell)
    spring(this.launch, this.launcherOut, 16, h)
    this.launcher.scale.setScalar(Math.max(0.001, this.launch.x))
    this.launcher.position.y = -0.085 - 0.03 * this.launch.x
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
