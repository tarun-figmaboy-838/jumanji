"""Each question gate's puzzle door, answered right: shots at mid-unlock and fully open, with the clearance result.
Usage: python3 tools/qa/gate_doors.py [W H]   (needs the local server on :8080)"""
import os, sys, time
from playwright.sync_api import sync_playwright
W, H = (int(sys.argv[1]), int(sys.argv[2])) if len(sys.argv) > 2 else (1280, 720)
OUT = os.path.join(os.path.dirname(__file__), 'shots'); os.makedirs(OUT, exist_ok=True)
ANS = [0, 0, 1, 1, 1, 0, 0, 2]
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    pg = b.new_page(viewport={'width': W, 'height': H}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: errs.append(m.text) if m.type in ('error', 'warning') and 'GL Driver' not in m.text and 'GSAP' not in m.text else None)
    pg.goto('http://127.0.0.1:8080/')
    pg.evaluate('''localStorage.setItem("prismBreak.v1", '{"prefs":{"sound":false,"voice":false,"reducedMotion":false},"best":0}')'''); pg.reload()
    pg.wait_for_function('window.__prism && __prism.state().phase === "title"', timeout=30000)
    for k in range(8):
        pg.evaluate('''k => { const g = __prism.game; g.enterTitle(); g.screens.closeNow(g.screens.title); g.solved = (1 << k) - 1;
          g.camS = g.route.gateS[k] - 4.85; g.sky.setScene(Math.max(0, k - 1), true); g.view.gateBlend = 1; g.placeCamera(); g.entrance.setOpen();
          g.demoGate.setOpen(); for (let i = 0; i < k; i++) g.gates[i].setOpen(); g.hud.visible(true); void g.gateStage(k, g.gen) }''', k)
        pg.wait_for_function('__prism.state().overlay === true', timeout=30000)
        if k == 0: pg.screenshot(path=f'{OUT}/door-closed-g1-{W}x{H}.png')
        pg.locator('.gate-disks .switch').nth(ANS[k]).click()
        pg.wait_for_function('__prism.state().gateOpen >= 0.45', timeout=20000, polling=16)
        pg.screenshot(path=f'{OUT}/door-g{k+1}-mid-{W}x{H}.png')
        pg.wait_for_function(f'__prism.game.gates[{k}].state === "open"', timeout=20000, polling=16)
        ok = pg.evaluate(f'__prism.game.gates[{k}].verifyOpen()')
        pg.screenshot(path=f'{OUT}/door-g{k+1}-open-{W}x{H}.png')
        print(f'gate {k+1} {pg.evaluate(f"__prism.game.gates[{k}].style")}: clear={ok}')
    print('errors', errs[:6]); b.close()
