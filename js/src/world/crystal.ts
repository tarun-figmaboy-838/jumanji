// The crystal the gate walls and the tunnel's glazing are cut from, the answer keys' cap and the studio light the
// crystal outside shines in and the title prism's crystal: all generated with Figma AI and shipped in assets/images (loaded at boot with the models, packed into js/offline-files.js for file://).
import * as THREE from 'three'

/** the crystal every wall is cut from: a Figma AI generated slab (assets/images/wall-crystal.webp, greyscale), tinted
 *  in each wall's own colour by the face shader */
export const crystal = { tex: new THREE.Texture(), on: { value: 0 } }
/** the keys' cap: a Figma AI generated glossy game button (assets/images/key-cap.webp, greyscale with alpha), shaded
 *  in each state's colour: its light (0..1) and its alpha at CAP_PX x CAP_PX (the art's own size, so the cap stays sharp
 *  on a high-density screen) */
export const CAP_PX = 512
let cap: { l: Float32Array; a: Float32Array } | null = null
export const capArt = () => cap
async function loadCap(): Promise<void> {
  try {
    const r = await fetch('assets/images/key-cap.webp')
    if (!r.ok) return
    const bmp = await createImageBitmap(await r.blob(), { resizeWidth: CAP_PX, resizeHeight: CAP_PX, resizeQuality: 'high' })
    const c = document.createElement('canvas')
    c.width = c.height = CAP_PX
    const g = c.getContext('2d')!
    g.drawImage(bmp, 0, 0)
    const d = g.getImageData(0, 0, CAP_PX, CAP_PX).data, l = new Float32Array(CAP_PX * CAP_PX), a = new Float32Array(CAP_PX * CAP_PX)
    for (let i = 0; i < l.length; i++) { l[i] = d[i * 4] / 255; a[i] = d[i * 4 + 3] / 255 }
    cap = { l, a }
  } catch (e) { console.warn(e) }
}
/** the light the crystal outside reflects and refracts: a Figma AI generated studio panorama (soft cyan and white
 *  light panels and a violet horizon on deep navy, assets/images/env-crystal.webp), an equirectangular map the
 *  renderer prefilters itself; `on` is false until it has loaded (the crystal then falls back to the baked room) */
export const studio = { tex: new THREE.Texture(), on: false }
async function loadStudio(): Promise<void> {
  try {
    const r = await fetch('assets/images/env-crystal.webp')
    if (!r.ok) return
    const bmp = await createImageBitmap(await r.blob(), { imageOrientation: 'flipY' })
    const t = studio.tex
    t.image = bmp
    t.flipY = false
    t.mapping = THREE.EquirectangularReflectionMapping
    t.colorSpace = THREE.SRGBColorSpace
    t.needsUpdate = true
    studio.on = true
  } catch (e) { console.warn(e) }
}
/** the title prism's crystal: a Figma AI generated material sphere (clear sapphire glass, a white key light, a cyan
 *  rim and dispersion fringes; assets/images/matcap-crystal.webp), read by facet normal so every face of the prism
 *  catches its own part of the light; `on` is false until it has loaded */
export const gem = { tex: new THREE.Texture(), on: false }
async function loadGem(): Promise<void> {
  try {
    const r = await fetch('assets/images/matcap-crystal.webp')
    if (!r.ok) return
    const bmp = await createImageBitmap(await r.blob(), { imageOrientation: 'flipY' })
    const t = gem.tex
    t.image = bmp
    t.flipY = false
    t.colorSpace = THREE.SRGBColorSpace
    t.needsUpdate = true
    gem.on = true
  } catch (e) { console.warn(e) }
}
/** load the crystal, the keys' cap, the studio light and the prism's crystal (at boot, with the models); each falls
 *  back to a plain look */
export async function loadCrystal(): Promise<void> {
  await Promise.all([loadCap(), loadWall(), loadStudio(), loadGem()])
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

/** solid crystal: opaque, cut in flat facets, each facet lit by its own part of the Figma AI crystal sphere (gem,
 *  above), so every face catches a different light and the edges shine. `tint` (0..1) moves it from
 *  the sphere's own sapphire toward its colour (and its vertex colours), keeping the sphere's light and highlights */
export function solidCrystal(color: string, tint = 0.75, vertexColors = false): THREE.MeshMatcapMaterial {
  const m = new THREE.MeshMatcapMaterial({ color, vertexColors, flatShading: true, fog: true })
  if (gem.on) m.matcap = gem.tex
  const t = tint.toFixed(2)
  m.onBeforeCompile = sh => {
    sh.fragmentShader = sh.fragmentShader.replace('vec3 outgoingLight = diffuseColor.rgb * matcapColor.rgb;', `
      float mcL = dot(matcapColor.rgb, vec3(0.299, 0.587, 0.114));
      vec3 outgoingLight = mix(diffuseColor.rgb * matcapColor.rgb, diffuseColor.rgb * (0.2 + 1.5 * mcL) + vec3(0.6 * pow(mcL, 2.5)), ${t});`)
  }
  m.customProgramCacheKey = () => `solidCrystal:${t}`
  return m
}

/** realistic solid crystal (never see-through): a polished gem surface, physically lit, cut in flat facets. Each facet
 *  mirrors its own part of the Figma AI studio light (studio, above) through a clear lacquer with a faint thin-film
 *  shimmer, over the stone's own colour (its vertex colours), which glows softly from within so it reads as crystal,
 *  not painted metal, in the blue light. Where the studio light has not loaded it falls back to the scene's lights */
export function realCrystal(color = '#8A9CC0', vertexColors = false, glow = 0.1): THREE.MeshPhysicalMaterial {
  const m = new THREE.MeshPhysicalMaterial({
    color, vertexColors, flatShading: true, fog: true,
    metalness: 0, roughness: 0.12, ior: 2.0, specularIntensity: 1,
    clearcoat: 1, clearcoatRoughness: 0.04, iridescence: 0.12, iridescenceIOR: 1.45, envMapIntensity: 1.6,
  })
  if (studio.on) m.envMap = studio.tex
  const g = glow.toFixed(2)
  m.onBeforeCompile = sh => {
    sh.fragmentShader = sh.fragmentShader.replace('vec3 totalEmissiveRadiance = emissive;', `vec3 totalEmissiveRadiance = emissive + diffuseColor.rgb * ${g};`)
  }
  m.customProgramCacheKey = () => `realCrystal:${g}`
  return m
}

/** the citadel's gold (the entrance gate's trims and the city's cornices, domes' lanterns and crowns): polished warm
 *  gold in the studio light, lit a little from within so it stays gold (never copper) in the blue light */
export function realGold(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: '#FFD27A', roughness: 0.28, metalness: 0.9, emissive: '#B07A1E', emissiveIntensity: 0.5, envMapIntensity: 1.2, fog: true })
  if (studio.on) m.envMap = studio.tex
  return m
}

/** the title prism: the same solid crystal (never see-through), in neon pink so the hero stands out from the
 *  blue world: deep magenta, hot neon pink and pink-white facets (each facet's tone set by its own cut and by how it
 *  turns to the lens, the brightest catching the Figma AI sphere's key light), with a soft light sweep across each
 *  facet (deeper at one corner, bright at the other): cut gem, not flat paint */
export function prismCrystal(): THREE.MeshMatcapMaterial {
  // no fog: the title's hero stands out crisp against the hazy city behind it, at any distance
  const m = new THREE.MeshMatcapMaterial({ color: '#FFFFFF', flatShading: true, fog: false })
  if (gem.on) m.matcap = gem.tex
  m.onBeforeCompile = sh => {
    sh.vertexShader = 'varying vec3 vObj;\nvarying vec3 vObjN;\n' + sh.vertexShader
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vObj = position;')
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n  vObjN = objectNormal;')
    sh.fragmentShader = 'varying vec3 vObj;\nvarying vec3 vObjN;\n' + sh.fragmentShader.replace('vec3 outgoingLight = diffuseColor.rgb * matcapColor.rgb;', `
      // the sphere's light, read once per facet (by its normal alone, from a soft mip) so a facet catches the key
      // light whole, like a cut gem, and never shows the sphere's fringes as blotches
      #ifdef USE_MATCAP
        float mcL = dot(texture2D(matcap, normal.xy * 0.495 + 0.5, 1.5).rgb, vec3(0.299, 0.587, 0.114));
      #else
        float mcL = dot(matcapColor.rgb, vec3(0.299, 0.587, 0.114));
      #endif
      // three tones (linear): deep magenta, hot neon pink, pink-white only where the sphere's key light catches a
      // facet. A facet's tone: its own cut (its normal against a light fixed in the stone, so neighbouring facets never
      // match) and how far it turns to the lens: strong contrast between the faces so the solid form reads at a
      // glance; pink toward magenta, never red
      float cut = 0.5 + 0.5 * dot(normalize(vObjN), vec3(-0.45, 0.8, 0.4));
      float face = clamp(dot(normal, viewDir), 0.0, 1.0);
      float tone = smoothstep(0.2, 0.85, 0.6 * cut + 0.6 * face - 0.2);
      vec3 deep = vec3(0.22, 0.008, 0.12), mid = vec3(1.0, 0.06, 0.45), ice = vec3(1.0, 0.8, 0.94);
      float sweep = smoothstep(-9.0, 9.0, vObj.x * 0.8 + vObj.y + vObj.z * 0.5);
      vec3 col = mix(deep, mid, tone) * (0.7 + 0.5 * sweep);
      col = mix(col, ice, max(smoothstep(0.55, 0.9, mcL) * smoothstep(0.15, 0.5, face), 0.5 * tone * smoothstep(0.88, 1.0, sweep)));
      vec3 outgoingLight = col + vec3(1.0, 0.82, 0.95) * (0.3 * pow(mcL, 4.0) + 0.16 * pow(sweep, 8.0));`)
  }
  m.customProgramCacheKey = () => 'prismCrystal:pink'
  return m
}
