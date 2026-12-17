"""Jump into runs through a saved checkpoint and capture the course mid-run (no shooting unless --shoot).
Usage: run_look.py W H runs(e.g. 0,3,6) [--shoot]"""
import sys, time, os, json
from playwright.sync_api import sync_playwright
W, H = int(sys.argv[1]), int(sys.argv[2])
RUNS = [int(x) for x in sys.argv[3].split(',')]
SHOOT = '--shoot' in sys.argv
OUT = os.path.join(os.path.dirname(__file__), 'shots'); os.makedirs(OUT, exist_ok=True)
SHOOTER = '''window.__shoot = setInterval(() => { const g = window.__prism.game; if (g.phase !== 'run') return;
  const cam = g.view.camera.position.z; let best = null;
  for (const u of g.sim.units) { if (!u.intact) continue; const d = cam - u.box.cz; if (d < 2 || d > 22) continue;
    if (!best || d < best.d) best = { d, u } }
  if (best) { const p = g.screenOf(best.u.box.cx, best.u.box.cy, best.u.box.cz); if (p.front) g.tap(p.x, p.y) } }, 260)'''
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    pg = b.new_page(viewport={'width': W, 'height': H})
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
    pg.goto('http://127.0.0.1:8080/')
    for k in RUNS:
        cp = {'prefs': {'sound': False, 'voice': False, 'reducedMotion': False}, 'best': 0,
              'checkpoint': {'v': 2, 'nextRun': k, 'solved': (1 << (k + 1)) - 1, 'reserve': {'balls': 40, 'streak': 0, 'bank': None, 'active': None, 'remaining': 0}}}
        pg.evaluate(f'localStorage.setItem("prismBreak.v1", {json.dumps(json.dumps(cp))})'); pg.reload()
        pg.wait_for_function('window.__prism && window.__prism.state().phase === "title"', timeout=30000)
        if k == RUNS[0]: time.sleep(0.8); pg.screenshot(path=f'{OUT}/new-title-{W}x{H}.png')
        pg.click('#btn-play')
        if SHOOT: pg.evaluate(SHOOTER)
        T = pg.evaluate(f'window.__prism.game.route.runs[{k}].T')
        for i, frac in enumerate([0.12, 0.4, 0.68]):
            pg.wait_for_function(f'window.__prism.state().runT >= {T * frac} || window.__prism.state().phase !== "run"', timeout=60000)
            pg.screenshot(path=f'{OUT}/new-r{k + 1}-{i}-{W}x{H}.png')
        st = pg.evaluate('window.__prism.state()')
        print(k + 1, {x: st[x] for x in ('phase', 'balls', 'fps', 'calls', 'tris')})
    print('errors:', errs[:8])
    b.close()
