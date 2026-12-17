"""Capture title, pause panel, fail panel, gate 8 and the finale at one viewport. Usage: screens_look.py W H"""
import sys, time, os, json
from playwright.sync_api import sync_playwright
W, H = int(sys.argv[1]), int(sys.argv[2])
OUT = os.path.join(os.path.dirname(__file__), 'shots'); os.makedirs(OUT, exist_ok=True)
SHOOTER = '''window.__shoot = setInterval(() => { const g = window.__prism.game; if (g.phase !== 'run') return;
  const cam = g.view.camera.position.z; let best = null;
  for (const u of g.sim.units) { if (!u.intact) continue; const d = cam - u.box.cz; if (d < 2 || d > 22) continue;
    if (!best || d < best.d) best = { d, u } }
  if (best) { const p = g.screenOf(best.u.box.cx, best.u.box.cy, best.u.box.cz); if (p.front) g.tap(p.x, p.y) } }, 200)'''
def save(pg, k, balls):
    cp = {'prefs': {'sound': False, 'voice': False, 'reducedMotion': False}, 'best': 0,
          'checkpoint': {'v': 2, 'nextRun': k, 'solved': (1 << (k + 1)) - 1, 'reserve': {'balls': balls, 'streak': 0, 'bank': None, 'active': None, 'remaining': 0}}}
    pg.evaluate(f'localStorage.setItem("prismBreak.v1", {json.dumps(json.dumps(cp))})'); pg.reload()
    pg.wait_for_function('window.__prism && window.__prism.state().phase === "title"', timeout=30000)
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    pg = b.new_page(viewport={'width': W, 'height': H})
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
    pg.goto('http://127.0.0.1:8080/'); pg.evaluate('localStorage.clear()'); pg.reload()
    pg.wait_for_function('window.__prism && window.__prism.state().phase === "title"', timeout=30000)
    time.sleep(1.0); pg.screenshot(path=f'{OUT}/ui-title-{W}x{H}.png')
    # pause panel in a run
    save(pg, 0, 30); pg.click('#btn-play')
    pg.wait_for_function('window.__prism.state().runT >= 1', timeout=30000)
    pg.click('#btn-pause'); time.sleep(0.5); pg.screenshot(path=f'{OUT}/ui-pause-{W}x{H}.png')
    pg.click('#btn-resume'); time.sleep(0.3)
    # fail panel: two balls, no shooting
    save(pg, 1, 2); pg.click('#btn-play')
    pg.wait_for_function('window.__prism.state().phase === "fail"', timeout=60000)
    time.sleep(0.9); pg.screenshot(path=f'{OUT}/ui-fail-{W}x{H}.png')
    pg.click('#btn-retry'); pg.wait_for_function('window.__prism.state().phase === "run"', timeout=20000)
    print('retry balls', pg.evaluate('window.__prism.state().balls'))
    # last run to gate 8, answer it, then the finale
    save(pg, 6, 60); pg.click('#btn-play'); pg.evaluate(SHOOTER)
    pg.wait_for_function('window.__prism.state().overlay === true', timeout=90000)
    time.sleep(0.5); pg.screenshot(path=f'{OUT}/ui-g8-{W}x{H}.png')
    pg.locator('.gate-disks .switch').nth(2).click()
    pg.wait_for_function('window.__prism.state().phase === "finale" && window.__prism.state().finaleT >= 4.6', timeout=90000)
    time.sleep(0.4); pg.screenshot(path=f'{OUT}/ui-finale-{W}x{H}.png')
    print(W, H, 'errors:', errs[:6])
    b.close()
