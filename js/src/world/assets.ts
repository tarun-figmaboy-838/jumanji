// Loads the kit's eight GLBs (metres, Y up, forward -Z) by relative URL. No network beyond the game folder.
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'

export const MODEL_NAMES = ['gate', 'track', 'pane', 'arm', 'kite', 'twin', 'star', 'reward'] as const
export type ModelName = (typeof MODEL_NAMES)[number]
export type Kit = Record<ModelName, GLTF>

export async function loadKit(onProgress: (k: number) => void): Promise<Kit> {
  const loader = new GLTFLoader()
  let done = 0
  const entries = await Promise.all(MODEL_NAMES.map(async name => {
    const g = await loader.loadAsync('assets/models/' + name + '.glb')
    done++
    onProgress(done / MODEL_NAMES.length)
    return [name, g] as const
  }))
  return Object.fromEntries(entries) as Kit
}
