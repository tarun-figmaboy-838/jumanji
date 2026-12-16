// =====================================================================
// MATERIALS - one shared set for the whole sanctuary (never per chamber, so nothing leaks on replay).
// Architecture uses object-space triplanar mapping (consistent texel scale, no stretched UVs) with moss
// creeping over upward faces; vegetation sways with a per-vertex aSway weight.
// =====================================================================
import * as THREE from '../vendor/three/three.module.min.js';
import * as TX from './textures.js';

export const uniforms = { uTime: { value: 0 }, uWind: { value: 1 } };

/**
 * Patch a MeshStandardMaterial to sample map / normalMap / roughnessMap triplanar in object space.
 * scale = texture repeats per metre.
 */
function triplanar(mat, { scale = 0.5, moss = 0, mossColor = 0x4f6b2c, mossBias = 0, contrast = 1 } = {}) {
  mat.defines = { ...(mat.defines || {}), TRIPLANAR: '' };
  if (moss > 0) mat.defines.TRI_MOSS = '';
  const noise = TX.noiseTex();
  const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey.bind(mat);
  mat.onBeforeCompile = (sh, r) => {
    prev.call(mat, sh, r);
    sh.uniforms.uTriScale = { value: scale };
    sh.uniforms.uMoss = { value: moss };
    sh.uniforms.uMossBias = { value: mossBias };
    sh.uniforms.uMossColor = { value: new THREE.Color(mossColor) };
    sh.uniforms.uNoise = { value: noise };
    sh.uniforms.uContrast = { value: contrast };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTP; varying vec3 vTN; varying vec3 vAX; varying vec3 vAY; varying vec3 vAZ;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 tp = position; vec3 tn = normal;
        #ifdef USE_INSTANCING
          tp = (instanceMatrix * vec4(position, 1.0)).xyz; tn = mat3(instanceMatrix) * normal;
        #endif
        vTP = tp; vTN = tn;
        vAX = normalize(normalMatrix * vec3(1.0, 0.0, 0.0));
        vAY = normalize(normalMatrix * vec3(0.0, 1.0, 0.0));
        vAZ = normalize(normalMatrix * vec3(0.0, 0.0, 1.0));`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vTP; varying vec3 vTN; varying vec3 vAX; varying vec3 vAY; varying vec3 vAZ;
        uniform float uTriScale; uniform float uMoss; uniform float uMossBias; uniform vec3 uMossColor; uniform sampler2D uNoise; uniform float uContrast;
        vec3 triW(vec3 n) { vec3 w = pow(abs(n), vec3(4.0)); return w / (w.x + w.y + w.z + 1e-5); }`)
      .replace('#include <map_fragment>', `
        vec3 tw = triW(normalize(vTN));
        vec2 uvX = vTP.zy * uTriScale, uvY = vTP.xz * uTriScale, uvZ = vTP.xy * uTriScale;
        float mossAmt = 0.0;
        #ifdef USE_MAP
          vec4 tcol = texture2D(map, uvX) * tw.x + texture2D(map, uvY) * tw.y + texture2D(map, uvZ) * tw.z;
          tcol = mix(texture2D(map, vec2(0.5), 16.0), tcol, uContrast); // < 1: calm, clean dressed stone (no mottling)
          diffuseColor *= tcol;
        #endif
        #ifdef TRI_MOSS
          float nz = texture2D(uNoise, vTP.xz * 0.045 + vTP.y * 0.02).r * 0.6 + texture2D(uNoise, vTP.xz * 0.19 + vTP.yy * 0.13).g * 0.4;
          float up = normalize(vTN).y;
          mossAmt = smoothstep(0.42, 0.78, up * 0.62 + nz * 0.72 - 0.28 + uMossBias) * uMoss;
          float side = (1.0 - abs(up)) * smoothstep(0.62, 0.8, nz + uMossBias * 0.5) * 0.55 * uMoss;
          mossAmt = max(mossAmt, side);
          diffuseColor.rgb = mix(diffuseColor.rgb, uMossColor * (0.62 + nz * 0.75), mossAmt);
        #endif`)
      .replace('#include <roughnessmap_fragment>', `
        float roughnessFactor = roughness;
        #ifdef USE_ROUGHNESSMAP
          vec4 texelRoughness = texture2D(roughnessMap, uvX) * tw.x + texture2D(roughnessMap, uvY) * tw.y + texture2D(roughnessMap, uvZ) * tw.z;
          roughnessFactor *= texelRoughness.g;
        #endif
        roughnessFactor = mix(roughnessFactor, 0.97, mossAmt);`)
      .replace('#include <metalnessmap_fragment>', `
        float metalnessFactor = metalness;
        #ifdef USE_METALNESSMAP
          vec4 texelMetalness = texture2D(metalnessMap, uvX) * tw.x + texture2D(metalnessMap, uvY) * tw.y + texture2D(metalnessMap, uvZ) * tw.z;
          metalnessFactor *= texelMetalness.b;
        #endif`)
      .replace('#include <normal_fragment_maps>', `
        #ifdef USE_NORMALMAP
          vec3 nX = texture2D(normalMap, uvX).xyz * 2.0 - 1.0;
          vec3 nY = texture2D(normalMap, uvY).xyz * 2.0 - 1.0;
          vec3 nZ = texture2D(normalMap, uvZ).xyz * 2.0 - 1.0;
          vec3 pert = tw.x * (nX.x * vAZ + nX.y * vAY) + tw.y * (nY.x * vAX + nY.y * vAZ) + tw.z * (nZ.x * vAX + nZ.y * vAY);
          normal = normalize(normal + pert * normalScale.x * mix(0.4, 1.0, uContrast) * (1.0 - mossAmt * 0.6));
        #endif`);
  };
  mat.customProgramCacheKey = () => prevKey() + `|tri-${scale}-${moss}-${mossBias}-${contrast}`;
  return mat;
}

/** wind sway for vegetation: geometry carries aSway (0 at the root .. 1 at the tips) */
function sway(mat, amount = 1, flutter = 0) {
  const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey.bind(mat);
  mat.onBeforeCompile = (sh, r) => {
    prev.call(mat, sh, r);
    sh.uniforms.uTime = uniforms.uTime;
    sh.uniforms.uWind = uniforms.uWind;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aSway; uniform float uTime; uniform float uWind;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 ip = vec3(0.0);
        #ifdef USE_INSTANCING
          ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
        #endif
        float ph = ip.x * 0.31 + ip.z * 0.27 + position.y * 0.15;
        float sw = sin(uTime * 1.05 + ph) * 0.65 + sin(uTime * 2.4 + ph * 1.7) * 0.25;
        float fl = sin(uTime * 7.0 + ph * 3.0 + position.x * 4.0) * ${flutter.toFixed(3)};
        transformed.x += (sw * ${amount.toFixed(3)} + fl) * aSway * uWind;
        transformed.z += (cos(uTime * 0.85 + ph) * 0.5 * ${amount.toFixed(3)}) * aSway * uWind;
        transformed.y += fl * 0.5 * aSway * uWind;`);
  };
  mat.customProgramCacheKey = () => prevKey() + `|sway-${amount}-${flutter}`;
  return mat;
}

let M = null;
/** build the shared materials once (textures generated on first use) */
/** a tiny equirect probe of a torchlit hall: warm paving below, warm walls at the horizon, a dim roof above */
function templeEnv() {
  const W = 128, H = 64, d = new Uint8Array(W * H * 4);
  const stops = [[0x7c, 0x6c, 0x5a], [0xae, 0x92, 0x70], [0x78, 0x6c, 0x60], [0x56, 0x58, 0x60]]; // down .. up
  for (let y = 0; y < H; y++) {
    const t = y / (H - 1) * 3, i = Math.min(2, Math.floor(t)), f = t - i;
    for (let x = 0; x < W; x++) {
      const o = (y * W + x) * 4;
      for (let c = 0; c < 3; c++) d[o + c] = Math.round(stops[i][c] * (1 - f) + stops[i + 1][c] * f);
      d[o + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(d, W, H);
  tex.mapping = THREE.EquirectangularReflectionMapping; tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = tex.minFilter = THREE.LinearFilter; tex.needsUpdate = true;
  return tex;
}

export function materials() {
  if (M) return M;
  const st = TX.stone(), br = TX.brick(), cv = TX.carve(), bz = TX.bronze(), iv = TX.ivory(), wd = TX.wood(), th = TX.thatch(), gr = TX.ground(), pv = TX.paving();
  const std = (o) => new THREE.MeshStandardMaterial(o);
  M = {
    stone: triplanar(std({ color: 0xe0d8c8, map: st.map, normalMap: st.normal, roughness: 0.93, metalness: 0, vertexColors: true, normalScale: new THREE.Vector2(0.9, 0.9) }), { scale: 0.42, contrast: 0.4 }),
    stoneDark: triplanar(std({ color: 0x8e8d86, map: st.map, normalMap: st.normal, roughness: 0.9, metalness: 0, vertexColors: true }), { scale: 0.5, contrast: 0.45 }),
    stoneClean: triplanar(std({ color: 0xe6dfcf, map: st.map, normalMap: st.normal, roughness: 0.9, metalness: 0, vertexColors: true, normalScale: new THREE.Vector2(0.7, 0.7) }), { scale: 0.42, contrast: 0.4 }),
    brick: triplanar(std({ color: 0xffffff, map: br.map, normalMap: br.normal, roughness: 0.9, vertexColors: true, normalScale: new THREE.Vector2(0.8, 0.8) }), { scale: 0.42 }),
    carve: triplanar(std({ color: 0xe2dac9, map: cv.map, normalMap: cv.normal, roughness: 0.92, vertexColors: true, normalScale: new THREE.Vector2(1.4, 1.4) }), { scale: 0.62, contrast: 0.65 }),
    paving: triplanar(std({ color: 0xd8d2c2, map: pv.map, normalMap: pv.normal, roughness: 0.92, vertexColors: true }), { scale: 0.3, contrast: 0.7 }),
    ground: triplanar(std({ color: 0xffffff, map: gr.map, normalMap: gr.normal, roughness: 1, vertexColors: true }), { scale: 0.16, moss: 0.35, mossColor: 0x56762e }),
    bronze: triplanar(std({ color: 0xffffff, map: bz.map, roughnessMap: bz.rm, metalnessMap: bz.rm, roughness: 0.9, metalness: 1, vertexColors: true }), { scale: 1.6 }),
    bronzeMove: triplanar(std({ color: 0xffffff, map: bz.map, roughnessMap: bz.rm, metalnessMap: bz.rm, roughness: 0.85, metalness: 1, vertexColors: true }), { scale: 1.9 }),
    ivory: std({ color: 0xfff7e1, map: iv.map, roughness: 0.62, metalness: 0, vertexColors: true }),
    wood: triplanar(std({ color: 0xc49a6c, map: wd.map, normalMap: wd.normal, roughness: 0.72, vertexColors: true }), { scale: 0.9 }),
    woodDark: triplanar(std({ color: 0x7a5236, map: wd.map, normalMap: wd.normal, roughness: 0.8, vertexColors: true }), { scale: 0.7 }),
    bark: triplanar(std({ color: 0x8a7a66, map: st.map, normalMap: wd.normal, roughness: 0.95, vertexColors: true, normalScale: new THREE.Vector2(1.5, 1.5) }), { scale: 0.8, contrast: 0.6 }),
    thatch: triplanar(std({ color: 0xffffff, map: th.map, normalMap: th.normal, roughness: 1, vertexColors: true }), { scale: 0.8 }),
    bamboo: std({ color: 0xc9b46a, roughness: 0.55, vertexColors: true }),
    poleng: std({ color: 0xffffff, map: TX.poleng().map, roughness: 0.85 }),
    clothGold: std({ color: 0xe2a63c, roughness: 0.6, metalness: 0.25, vertexColors: true, side: THREE.DoubleSide }),
    clothWhite: std({ color: 0xf3ead2, roughness: 0.85, vertexColors: true, side: THREE.DoubleSide }),
    clothRed: std({ color: 0xa8352a, roughness: 0.85, vertexColors: true, side: THREE.DoubleSide }),
    clothSaffron: std({ color: 0xd98d2a, roughness: 0.85, vertexColors: true, side: THREE.DoubleSide }),
    foliage: sway(std({ color: 0xffffff, roughness: 0.82, metalness: 0, vertexColors: true }), 0.22, 0.02),
    foliageStill: std({ color: 0xffffff, roughness: 0.85, metalness: 0, vertexColors: true }),
    leaf: sway(std({ color: 0xffffff, map: TX.leafAtlas(), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.7, vertexColors: true }), 0.35, 0.03),
    leafStill: std({ color: 0xffffff, map: TX.leafAtlas(), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.7, vertexColors: true }),
    trunk: sway(triplanar(std({ color: 0x8c7d68, map: st.map, normalMap: wd.normal, roughness: 0.95, vertexColors: true }), { scale: 0.7, moss: 0.5 }), 0.05),
    flower: std({ color: 0xffffff, map: TX.leafAtlas(), alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.6 }),
    skin: std({ color: 0xb98060, roughness: 0.55 }),
    linen: std({ color: 0xe8dcc0, roughness: 0.9 }),
    olive: std({ color: 0x55603f, roughness: 0.92 }),
    leather: std({ color: 0x5c3b22, roughness: 0.7 }),
    hair: std({ color: 0x2a1c14, roughness: 0.75 }),
    scarf: std({ color: 0xffffff, map: TX.ikat().map, roughness: 0.85, side: THREE.DoubleSide }),
    shadow: new THREE.MeshBasicMaterial({ color: 0x0b1a10, map: TX.blob(), transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    glow: new THREE.MeshBasicMaterial({ color: 0xffd28a, map: TX.blob(), transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending }),
    shaft: new THREE.MeshBasicMaterial({ color: 0xfff1cc, map: TX.shaft(), transparent: true, opacity: 0.16, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false }),
    dark: std({ color: 0x0c1412, roughness: 1 }),
    // temple interior (chambers 2..8): clean dressed tan stone, calm texture, no moss
    tStone: triplanar(std({ color: 0xeadfca, map: st.map, normalMap: st.normal, roughness: 0.9, metalness: 0, vertexColors: true, normalScale: new THREE.Vector2(0.9, 0.9) }), { scale: 0.45, contrast: 0.4 }),
    tClean: triplanar(std({ color: 0xf0e6d2, map: st.map, normalMap: st.normal, roughness: 0.88, metalness: 0, vertexColors: true, normalScale: new THREE.Vector2(0.7, 0.7) }), { scale: 0.42, contrast: 0.4 }),
    tCarve: triplanar(std({ color: 0xeadcc2, map: cv.map, normalMap: cv.normal, roughness: 0.9, metalness: 0, vertexColors: true, normalScale: new THREE.Vector2(1.3, 1.3) }), { scale: 0.85, contrast: 0.7 }),
    tDark: triplanar(std({ color: 0xb4a690, map: st.map, normalMap: st.normal, roughness: 0.93, metalness: 0, vertexColors: true }), { scale: 0.5, contrast: 0.45 }),
    tFloor: triplanar(std({ color: 0xe6dac4, map: pv.map, normalMap: pv.normal, roughness: 0.9, metalness: 0, vertexColors: true }), { scale: 0.3, contrast: 0.75 }),
  };
  // indoors the outdoor sky probe (green ground, blue zenith) would tint the stone (three uses the scene's
  // environmentIntensity for it, not the material's), so the temple stone carries its own warm interior probe
  const tEnv = templeEnv();
  for (const k of ['tStone', 'tClean', 'tCarve', 'tDark', 'tFloor']) { M[k].envMap = tEnv; M[k].envMapIntensity = 0.7; }
  M.ivory.map.repeat.set(1, 1);
  return M;
}

/** image-based light from a simple painted sky so metals and glass have something to reflect */
export function makeEnvironment(renderer, preset) {
  const pm = new THREE.PMREMGenerator(renderer);
  const scene = new THREE.Scene();
  const top = new THREE.Color(preset.top), hor = new THREE.Color(preset.hor), gnd = new THREE.Color(0x2d4a26);
  const sunDir = new THREE.Vector3(...preset.sun).normalize();
  const geo = new THREE.SphereGeometry(10, 48, 24);
  const col = [];
  const p = geo.attributes.position, v = new THREE.Vector3(), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    if (v.y >= 0) c.copy(hor).lerp(top, Math.pow(v.y, 0.6)); else c.copy(hor).lerp(gnd, Math.min(1, -v.y * 3));
    const s = Math.max(0, v.dot(sunDir));
    c.r += Math.pow(s, 48) * 6; c.g += Math.pow(s, 48) * 5.4; c.b += Math.pow(s, 48) * 4.2;
    col.push(c.r, c.g, c.b);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  scene.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const rt = pm.fromScene(scene, 0.02);
  geo.dispose(); pm.dispose();
  return rt;
}

/**
 * Swap in the image textures (assets/images/textures, made with Figma AI and processed by tools/process_textures.py):
 * weathered ruin stone, carved relief, mossy paving, laterite brick, and the explorer's fabrics.
 * Call before the first render (materials compile once).
 */
export function applyImageTextures(M, t) {
  const color = (tex, rx = 1, ry = 1) => { if (!tex) return null; tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.colorSpace = THREE.SRGBColorSpace; tex.repeat.set(rx, ry); tex.anisotropy = 8; return tex; };
  const data = (tex, rx = 1, ry = 1) => { if (!tex) return null; tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.colorSpace = THREE.NoColorSpace; tex.repeat.set(rx, ry); return tex; };
  const set = (m, map, nrm, col, ns, gain = 1) => { if (!map) return; m.map = map; if (nrm) m.normalMap = nrm; if (col != null) { m.color.set(col); m.color.multiplyScalar(gain); } if (ns) m.normalScale.set(ns, ns); m.needsUpdate = true; };
  const stone = color(t.stone), stoneN = data(t.stoneN);
  set(M.stone, stone, stoneN, 0xf2eee4, 1.0, 1.45);
  set(M.stoneDark, stone, stoneN, 0xa8a8a0, 1.0, 1.1);
  set(M.stoneClean, stone, stoneN, 0xe0dccf, 0.8, 1.45);
  set(M.carve, color(t.carve), data(t.carveN), 0xece6da, 1.3, 1.4);
  set(M.paving, color(t.paving), data(t.pavingN), 0xe4e0d4, 0.9, 1.35);
  // brick keeps its procedural clean ashlar (TX.brick): simple tan-grey blocks with dark mortar, not the laterite photo
  M.brick.color.set(0xeeebe4); M.brick.color.multiplyScalar(1.05); M.brick.needsUpdate = true;
  // aged, oxidised bronze (less gold)
  for (const k of ['bronze', 'bronzeMove']) { M[k].color.set(0xa89878); M[k].roughness = 0.75; M[k].metalness = 0.75; M[k].needsUpdate = true; }
  M.clothGold.color.set(0x9a7a46); M.clothGold.metalness = 0.05;
  // explorer fabrics (UV mapped)
  set(M.scarf, color(t.ikat, 2, 1), null, 0xffffff);
  set(M.linen, color(t.linen, 3, 3), null, 0xffffff);
  set(M.olive, color(t.canvas, 3, 3), null, 0xffffff);
  set(M.leather, color(t.leather, 2, 2), null, 0xffffff);
}
