// Local geometry gives each world a silhouette as well as a colour. Only nearby realms are drawn.
import * as THREE from 'three'
import type { RouteLayout } from '../core/route.ts'
// One colour pair per run's realm: glowing rings and dark floating stone.
const GATE_THEMES = [
  { color: '#65E7EF', dark: '#082D36' },
  { color: '#91BFFF', dark: '#101E46' },
  { color: '#D2A0FF', dark: '#2A1546' },
  { color: '#7CF3B4', dark: '#09372B' },
  { color: '#FFA1DC', dark: '#411636' },
  { color: '#FFD08A', dark: '#3D2912' },
  { color: '#FF9D89', dark: '#411C24' },
  { color: '#FFE9AF', dark: '#33284A' },
] as const

export class Realms {
  private worlds: { group: THREE.Group; from: number; to: number; rings: THREE.Mesh[] }[] = []
  constructor(scene: THREE.Scene, route: RouteLayout) {
    route.runs.forEach((r, k) => {
      const group = new THREE.Group(), rings: THREE.Mesh[] = []
      const theme = GATE_THEMES[k]
      const material = new THREE.MeshStandardMaterial({ color: theme.color, emissive: theme.color, emissiveIntensity: .3, metalness: .65, roughness: .3 })
      const stone = new THREE.MeshStandardMaterial({ color: theme.dark, metalness: .35, roughness: .45 })
      const geometry = k % 3 === 0 ? new THREE.OctahedronGeometry(1) : k % 3 === 1 ? new THREE.TetrahedronGeometry(1) : new THREE.IcosahedronGeometry(1, 0)
      const count = 24, islands = new THREE.InstancedMesh(geometry, stone, count)
      const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), scale = new THREE.Vector3()
      for (let i = 0; i < count; i++) {
        const side = i % 2 ? 1 : -1, u = (i + .5) / count
        p.set(side * (6 + (i % 3) * 2), -1 + Math.sin(i * 2.3) * 3, -(r.gateS + u * (r.nextGateS - r.gateS)))
        q.setFromEuler(new THREE.Euler(i * .3, i, .2 * k))
        scale.set(1.2, 1 + (i % 4) * .7, 1.2)
        islands.setMatrixAt(i, m.compose(p, q, scale))
      }
      islands.frustumCulled = false; group.add(islands)
      for (let i = 0; i < 3; i++) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(2.2 + k * .12, .045, 5, [3,4,6,8,5,12,3][k]), material)
        ring.position.set((i % 2 ? -1 : 1) * (7 + k * .3), 3.5 + i, -(r.gateS + (i + 1) / 4 * (r.nextGateS - r.gateS)))
        ring.rotation.set(k * .22, .4, i * .5); rings.push(ring); group.add(ring)
      }
      scene.add(group); this.worlds.push({ group, rings, from: r.gateS, to: r.nextGateS })
    })
  }
  update(s: number, time: number, reduced: boolean): void {
    this.worlds.forEach((w, k) => {
      w.group.visible = w.to > s - 12 && w.from < s + 100
      if (!w.group.visible) return
      w.rings.forEach((ring, i) => { ring.rotation.z = i * .5 + (reduced ? 0 : time * .08 * (k % 2 ? -1 : 1)) })
    })
  }
}
