// Boot: words first (I18n), then WebGL, then the kit's models, then the title. One requestAnimationFrame loop.
import { View } from './world/view.ts'
import { loadKit, type Kit } from './world/assets.ts'
import { loadCrystal } from './world/crystal.ts'
import { Game } from './game/game.ts'
import { Screens } from './ui/screens.ts'
import { loadOfflineFiles } from './core/offline.ts'
import { mountDev } from './ui/dev.ts'

function fatal(titleKey: string, bodyKey: string): void {
  document.body.classList.remove('is-booting')
  new Screens().error(titleKey, bodyKey)
  document.getElementById('btn-error-retry')!.addEventListener('click', () => location.reload())
}

async function boot(): Promise<void> {
  I18n.applyStatic()
  // opened from disk: browsers block fetch there, so the models and sounds come from js/offline-files.js
  if (location.protocol === 'file:' && !(await loadOfflineFiles())) { fatal('loadTitle', 'fileProtocol'); return }
  let view: View
  try { view = new View(document.getElementById('view') as HTMLCanvasElement) } catch { fatal('webglTitle', 'webglBody'); return }
  const screens = new Screens()
  let kit: Kit
  // the faces load with the models: the gate's box measures its words in them (a fallback face measures narrower and
  // reserves too few lines). Never more than 2 s, and a face that fails to load only falls back.
  const faces = ['500', '700'].map(w => `${w} 1em 'Space Grotesk'`).concat(['400', '600', '700'].map(w => `${w} 1em Inter`))
  const fonts = Promise.race([Promise.all(faces.map(f => document.fonts?.load(f))).catch(() => null), new Promise(r => setTimeout(r, 2000))])
  try { [kit] = await Promise.all([loadKit(k => screens.loading(k)), fonts, loadCrystal()]) } catch (e) { console.error(e); fatal('loadTitle', 'loadFailed'); return }
  let game: Game
  try { game = new Game(view, kit) } catch (e) { console.error(e); fatal('webglTitle', 'loadFailed'); return }
  game.audio.prefetch()
  screens.booted()
  game.enterTitle()
  view.renderer.domElement.addEventListener('webglcontextlost', e => { e.preventDefault(); fatal('webglTitle', 'webglBody') })
  let last = performance.now()
  // the next frame is booked before this one runs, so one failing frame is logged and the game keeps going
  let errors = 0
  const loop = (now: number) => {
    requestAnimationFrame(loop)
    const dt = Math.max(0, Math.min(0.1, (now - last) / 1000))
    last = now
    try { game.frame(dt) } catch (e) { if (errors++ < 5) console.error(e) }
  }
  requestAnimationFrame(t => { last = t; loop(t) })
  // QA hooks: state plus the game object (used by tools/qa only)
  window.__prism = { game, state: () => game.state() }
  // every button answers a press with a soft tap (the answer switches have their own sounds)
  document.addEventListener('pointerdown', e => {
    const b = (e.target as Element | null)?.closest?.('button')
    if (b && !b.disabled && !b.classList.contains('switch')) game.audio.synth('tap')
  }, true)
  // ?dev=1: the jump menu (testing only)
  if (new URLSearchParams(location.search).get('dev') === '1') mountDev(game)
}

I18n.load(() => { void boot() })
