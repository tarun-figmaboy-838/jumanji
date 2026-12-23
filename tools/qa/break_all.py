"""Every glass part can be broken by a ball: an auto-shooter fires at the nearest whole part through all seven runs and
lists any part that went past the camera unbroken, or that only broke because the drone flew into it (expected: none
of either; a crash is not a hit). Usage: python3 tools/qa/break_all.py [seed] [gpu]   (server on :8080; PRISM_URL
overrides). SwiftShader is slow once glass shatters (the game clock then runs under real time): allow it the time."""
import os, sys
from playwright.sync_api import sync_playwright

SEED = sys.argv[1] if len(sys.argv) > 1 and sys.argv[1] != 'gpu' else '7'
GPU = 'gpu' in sys.argv
SHOOTER = '''window.__shoot && clearInterval(window.__shoot); window.__shoot = setInterval(() => { const g = window.__prism.game; if (g.phase !== 'run') return;
  const cam = g.view.camera.position.z; let best = null;
  for (const u of g.sim.units) { if (!u.intact) continue; const d = cam - u.box.cz; if (d < 2.5 || d > 20) continue;
    if (!best || d < best.d) best = { d, u } }
  if (best) { const p = g.screenOf(best.u.box.cx, best.u.box.cy, best.u.box.cz); if (p.front) g.tap(p.x, p.y) } }, 150)'''
QUIET = '{"prefs":{"sound":false,"voice":false,"reducedMotion":false},"best":0}'

with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] if GPU else ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    pg = b.new_page(viewport={'width': 1280, 'height': 720})
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
    pg.goto(os.environ.get('PRISM_URL', 'http://127.0.0.1:8080/') + f'?seed={SEED}&dev=1')
    pg.evaluate(f"localStorage.setItem('prismBreak.v1', '{QUIET}')"); pg.reload()
    pg.wait_for_function('window.__prism && __prism.state().phase === "title"', timeout=30000)
    ok = True
    for k in range(7):
        pg.evaluate(f'__prism.game.devJump({{kind: "run", k: {k}, balls: 500}})')
        pg.wait_for_function('__prism.state().phase === "run"', timeout=30000)
        pg.evaluate(SHOOTER)
        pg.evaluate("""(() => { const G = __prism.game; window.__crashed = [];
          if (!G.__wrapped) { const orig = G.breakUnit.bind(G); G.breakUnit = (u, at, dir, crash) => { if (crash) window.__crashed.push(u.id); orig(u, at, dir, crash) }; G.__wrapped = true } })()""")
        pg.wait_for_function('__prism.state().phase !== "run"', timeout=600000)
        res = pg.evaluate(f'''(() => {{ const R = __prism.game.runs[{k}]; const out = [];
          for (const o of R.obstacles) for (const u of o.units) if (u.intact) out.push(o.kind + ':' + u.kind + ':' + u.id);
          return {{ left: out, total: R.obstacles.reduce((n, o) => n + o.units.length, 0) }} }})()''')
        crashed = pg.evaluate('window.__crashed')
        print('run', k + 1, 'parts', res['total'], 'unbroken', res['left'], 'broken only by a crash', crashed, flush=True)
        ok = ok and not res['left'] and not crashed
    print('errors', errs[:4])
    print('RESULT', 'PASS' if ok and not errs else 'FAIL')
    b.close()
