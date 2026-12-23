"""Three finales back to back through PLAY AGAIN (memory must stay flat), with sound off, voice off and reduced motion
on (no camera bank). Usage: replay_check.py"""
import time, os
from playwright.sync_api import sync_playwright
SHOOTER = '''window.__shoot = window.__shoot || setInterval(() => { const g = window.__prism.game; if (g.phase !== 'run') return;
  const cam = g.view.camera.position.z; let best = null;
  for (const u of g.sim.units) { if (!u.intact) continue; const d = cam - u.box.cz; if (d < 2 || d > 22) continue;
    if (!best || d < best.d) best = { d, u } }
  if (best) { const p = g.screenOf(best.u.box.cx, best.u.box.cy, best.u.box.cz); if (p.front) g.tap(p.x, p.y) } }, 200)'''
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--enable-precise-memory-info'])
    pg = b.new_page(viewport={'width': 1280, 'height': 720})
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
    pg.goto(os.environ.get('PRISM_URL', 'http://127.0.0.1:8080/'))
    pg.wait_for_function('window.__prism && window.__prism.state().phase === "title"', timeout=30000)
    pg.evaluate('localStorage.setItem("prismBreak.v1", JSON.stringify({prefs: {sound: false, voice: false, reducedMotion: true}, best: 0}))'); pg.reload()
    pg.wait_for_function('window.__prism && window.__prism.state().phase === "title"', timeout=30000)
    rolls, cycles = [], []
    for cycle in range(3):
        # the last run each time (PLAY AGAIN returns to the title; the dev jump starts run 7 from there)
        pg.evaluate('window.__prism.game.devJump({kind: "run", k: 6, balls: 60})'); pg.evaluate(SHOOTER)
        pg.wait_for_function('window.__prism.state().phase === "run" && window.__prism.state().runT > 2', timeout=60000)
        rolls.append(abs(pg.evaluate('window.__prism.game.bend.roll')))
        pg.wait_for_function('window.__prism.state().overlay === true', timeout=120000)
        pg.locator('.gate-switches .switch').nth(2).click()
        pg.wait_for_selector('#btn-again', state='visible', timeout=120000)
        time.sleep(0.4); pg.click('#btn-again')
        pg.wait_for_function('window.__prism.state().phase === "title"', timeout=30000)
        time.sleep(1.0)
        st = pg.evaluate('window.__prism.state()')
        heap = pg.evaluate('performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : -1')
        cycles.append((st['geometries'], st['textures'], heap))
        print(f'cycle {cycle + 1}: geometries {st["geometries"]} textures {st["textures"]} heap {heap} MB shards {st["shards"]} voice {st["voice"]}')
    print('camera bank with reduced motion (max |roll|):', max(rolls))
    print('errors:', errs[:6])
    # flat: the second and third replays hold the same GPU geometry and texture counts, and the heap does not climb
    flat = len(cycles) == 3 and cycles[1][:2] == cycles[2][:2] and cycles[2][2] - cycles[1][2] <= 8
    print('RESULT', 'PASS' if flat and not errs and max(rolls) < 1e-6 else 'FAIL')
    b.close()
