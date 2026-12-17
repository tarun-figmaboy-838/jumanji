"""Three finales back to back through PLAY AGAIN (memory must stay flat), with sound off, voice off and reduced motion
on (no camera bank). Usage: replay_check.py"""
import time, json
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
    pg.goto('http://127.0.0.1:8080/')
    pg.wait_for_function('window.__prism && window.__prism.state().phase === "title"', timeout=30000)
    cp = {'prefs': {'sound': False, 'voice': False, 'reducedMotion': True}, 'best': 0,
          'checkpoint': {'v': 2, 'nextRun': 6, 'solved': 127, 'reserve': {'balls': 60, 'streak': 0, 'bank': None, 'active': None, 'remaining': 0}}}
    pg.evaluate(f'localStorage.setItem("prismBreak.v1", {json.dumps(json.dumps(cp))})'); pg.reload()
    pg.wait_for_function('window.__prism && window.__prism.state().phase === "title"', timeout=30000)
    rolls = []
    for cycle in range(3):
        if cycle > 0:  # PLAY AGAIN returns to the title with the save cleared: restore it to replay the last run
            pg.evaluate(f'localStorage.setItem("prismBreak.v1", {json.dumps(json.dumps(cp))})')
            pg.evaluate('window.__prism.game.store.data = JSON.parse(localStorage.getItem("prismBreak.v1"))')
        pg.click('#btn-play'); pg.evaluate(SHOOTER)
        pg.wait_for_function('window.__prism.state().phase === "run" && window.__prism.state().runT > 2', timeout=60000)
        rolls.append(abs(pg.evaluate('window.__prism.game.bend.roll')))
        pg.wait_for_function('window.__prism.state().overlay === true', timeout=120000)
        pg.locator('.gate-disks .switch').nth(2).click()
        pg.wait_for_function('!document.getElementById("btn-again").hidden', timeout=120000)
        time.sleep(0.4); pg.click('#btn-again')
        pg.wait_for_function('window.__prism.state().phase === "title"', timeout=30000)
        time.sleep(1.0)
        st = pg.evaluate('window.__prism.state()')
        heap = pg.evaluate('performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : -1')
        print(f'cycle {cycle + 1}: geometries {st["geometries"]} textures {st["textures"]} heap {heap} MB shards {st["shards"]} voice {st["voice"]}')
    print('camera bank with reduced motion (max |roll|):', max(rolls))
    print('errors:', errs[:6])
    b.close()
