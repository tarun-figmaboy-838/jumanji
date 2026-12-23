// Opened straight from disk (file://), browsers block fetch(), so the models and sounds could not load. The page
// then loads js/offline-files.js (packed by tools/build_offline.py) and the game's own fetches are answered from it.
// Over http(s) none of this runs and the file is never requested.

declare global { interface Window { PRISM_FILES?: Record<string, string> } }

const TYPES: Record<string, string> = { glb: 'model/gltf-binary', m4a: 'audio/mp4', webp: 'image/webp' }

/** load the packed files; false if they are missing */
export function loadOfflineFiles(): Promise<boolean> {
  return new Promise(resolve => {
    const s = document.createElement('script')
    s.src = 'js/offline-files.js'
    s.onload = () => {
      const files = window.PRISM_FILES
      if (files) serveFrom(files)
      resolve(!!files)
    }
    s.onerror = () => resolve(false)
    document.head.appendChild(s)
  })
}

function serveFrom(files: Record<string, string>): void {
  const base = new URL('.', location.href).href // the game folder
  const real = window.fetch.bind(window)
  window.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? new URL(input, location.href).href : input instanceof URL ? input.href : input.url
    const rel = url.startsWith(base) ? decodeURIComponent(url.slice(base.length).split(/[?#]/)[0]) : ''
    const b64 = files[rel]
    if (b64 === undefined) return real(input, init)
    const bin = atob(b64), bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    const type = TYPES[rel.slice(rel.lastIndexOf('.') + 1)] || 'application/octet-stream'
    return Promise.resolve(new Response(bytes, { status: 200, headers: { 'Content-Type': type, 'Content-Length': String(bytes.length) } }))
  }
}
