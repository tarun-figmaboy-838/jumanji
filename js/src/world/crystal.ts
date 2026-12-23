// The crystal the gate walls and the tunnel's glazing are cut from, and the answer keys' cap: both generated with
// Figma AI and shipped in assets/images (loaded at boot with the models, packed into js/offline-files.js for file://).
import * as THREE from 'three'

/** the crystal every wall is cut from: a Figma AI generated slab (assets/images/wall-crystal.webp, greyscale), tinted
 *  in each wall's own colour by the face shader */
export const crystal = { tex: new THREE.Texture(), on: { value: 0 } }
/** the keys' cap: a Figma AI generated glossy game button (assets/images/key-cap.webp, greyscale with alpha), shaded
 *  in each state's colour: its light (0..1) and its alpha at 256 x 256 */
let cap: { l: Float32Array; a: Float32Array } | null = null
export const capArt = () => cap
async function loadCap(): Promise<void> {
  try {
    const r = await fetch('assets/images/key-cap.webp')
    if (!r.ok) return
    const bmp = await createImageBitmap(await r.blob(), { resizeWidth: 256, resizeHeight: 256, resizeQuality: 'high' })
    const c = document.createElement('canvas')
    c.width = c.height = 256
    const g = c.getContext('2d')!
    g.drawImage(bmp, 0, 0)
    const d = g.getImageData(0, 0, 256, 256).data, l = new Float32Array(256 * 256), a = new Float32Array(256 * 256)
    for (let i = 0; i < l.length; i++) { l[i] = d[i * 4] / 255; a[i] = d[i * 4 + 3] / 255 }
    cap = { l, a }
  } catch (e) { console.warn(e) }
}
/** load the crystal and the keys' cap (at boot, with the models); the walls fall back to plain looks if they fail */
export async function loadCrystal(): Promise<void> {
  await Promise.all([loadCap(), loadWall()])
}
async function loadWall(): Promise<void> {
  try {
    const r = await fetch('assets/images/wall-crystal.webp')
    if (!r.ok) return
    const bmp = await createImageBitmap(await r.blob(), { imageOrientation: 'flipY' })
    const t = crystal.tex
    t.image = bmp
    t.flipY = false
    t.colorSpace = THREE.NoColorSpace
    t.minFilter = THREE.LinearMipmapLinearFilter
    t.anisotropy = 4
    t.needsUpdate = true
    crystal.on.value = 1
  } catch (e) { console.warn(e) }
}

