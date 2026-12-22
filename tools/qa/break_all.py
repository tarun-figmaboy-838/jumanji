"""Every glass part can be broken: an auto-shooter fires at the nearest whole part through all seven runs and lists any
part that went past the camera unbroken (expected: none). Usage: python3 tools/qa/break_all.py [seed]   (server on :8080)"""
import sys
from playwright.sync_api import sync_playwright

SEED = sys.argv[1] if len(sys.argv) > 1 else '7'
SHOOTER = '''window.__shoot && clearInterval(window.__shoot); window.__shoot = setInterval(() => { const g = window.__prism.game; if (g.phase !== 'run') return;
  const cam = g.view.camera.position.z; let best = null;
  for (const u of g.sim.units) { if (!u.intact) continue; const d = cam - u.box.cz; if (d < 2.5 || d > 20) continue;
    if (!best || d < best.d) best = { d, u } }
  if (best) { const p = g.screenOf(best.u.box.cx, best.u.box.cy, best.u.box.cz); if (p.front) g.tap(p.x, p.y) } }, 150)'''
QUIET = '{"prefs":{"sound":false,"voice":false,"reducedMotion":false},"best":0}'

with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    pg = b.new_page(viewport={'width': 1280, 'height': 720})
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(f'http://127.0.0.1:8080/?seed={SEED}')
    pg.evaluate(f"localStorage.setItem('prismBreak.v1', '{QUIET}')"); pg.reload()
    pg.wait_for_function('window.__prism && __prism.state().phase === "title"', timeout=30000)
    ok = True
    for k in range(7):
        pg.evaluate(f'__prism.game.devJump({{kind: "run", k: {k}, balls: 500}})')
        pg.wait_for_function('__prism.state().phase === "run"', timeout=30000)
        pg.evaluate(SHOOTER)
        pg.wait_for_function('__prism.state().phase !== "run"', timeout=180000)
        res = pg.evaluate(f'''(() => {{ const R = __prism.game.runs[{k}]; const out = [];
          for (const o of R.all) for (const u of o.units) if (u.intact) out.push(o.kind + ':' + u.kind + ':' + u.id);
          return {{ left: out, total: R.all.reduce((n, o) => n + o.units.length, 0) }} }})()''')
        print('run', k + 1, 'parts', res['total'], 'unbroken', res['left'], flush=True)
        ok = ok and not res['left']
    print('errors', errs[:4])
    print('RESULT', 'PASS' if ok and not errs else 'FAIL')
    b.close()
