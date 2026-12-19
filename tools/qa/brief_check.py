"""Before/after evidence for the fix brief: the entrance approach, the Gate 4 retry sequence (40, 80, then 70),
the open passage and an exhausted run. Usage: python3 tools/qa/brief_check.py TAG [W H]
Shots go to tools/qa/shots/brief-TAG-*.png (git-ignored). Needs the local server on :8080."""
import json, os, sys, time
from playwright.sync_api import sync_playwright

TAG = sys.argv[1] if len(sys.argv) > 1 else 'now'
W, H = (int(sys.argv[2]), int(sys.argv[3])) if len(sys.argv) > 3 else (1280, 720)
OUT = os.path.join(os.path.dirname(__file__), 'shots'); os.makedirs(OUT, exist_ok=True)
def shot(pg, name): pg.screenshot(path=f'{OUT}/brief-{TAG}-{name}.png')
def state(pg): return pg.evaluate('window.__prism.state()')
QUIET = '{"prefs":{"sound":false,"voice":false,"reducedMotion":false},"best":0}'

with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    pg = b.new_page(viewport={'width': W, 'height': H})
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
    pg.goto('http://127.0.0.1:8080/')
    pg.evaluate(f'localStorage.setItem("prismBreak.v1", {json.dumps(QUIET)})'); pg.reload()
    pg.wait_for_function('window.__prism && __prism.state().phase === "title"', timeout=30000)
    time.sleep(0.8)
    # 1. the opening approach after Play
    pg.click('#btn-play')
    for wait, name in ((0.5, 'entrance-a'), (0.6, 'entrance-b'), (1.1, 'entrance-c')):
        time.sleep(wait); shot(pg, name)
    print('entrance', {k: state(pg)[k] for k in ('phase', 'camS', 'balls')}, pg.evaluate('__prism.state().entrance ?? null'))
    # 2. Gate 4: 40 degrees, 80 degrees, then 70 degrees
    pg.evaluate('''() => { const g = __prism.game; g.cancelAll?.(); g.enterTitle(); g.screens.closeNow(g.screens.title);
      g.store.clearCheckpoint(); g.solved = 7; g.camS = g.route.gateS[3] - 4.85; g.sky.setScene(3, true); g.view.gateBlend = 1;
      g.placeCamera(); for (let i = 0; i < 3; i++) g.gates[i].setOpen(); g.hud.visible(true); void g.gateStage(3, g.gen) }''')
    pg.wait_for_function('__prism.state().overlay === true', timeout=30000)
    cam0 = pg.evaluate('(() => { const c = __prism.game.view.camera.position; return [c.x, c.y, c.z] })()')
    shot(pg, 'g4-0-question')
    seq = []
    for idx, name in ((0, 'g4-1-40deg'), (2, 'g4-2-80deg')):
        pg.locator('.gate-disks .switch').nth(idx).click()
        time.sleep(0.55); shot(pg, name + '-mark')
        pg.wait_for_function('__prism.state().overlay === true', timeout=10000)
        time.sleep(0.9); shot(pg, name + '-retry')
        cam = pg.evaluate('(() => { const c = __prism.game.view.camera.position; return [c.x, c.y, c.z] })()')
        msg = pg.evaluate('document.querySelector(".gate-msg__text")?.textContent ?? ""')
        seq.append({'pick': name, 'wrong': state(pg)['wrong'], 'phase': state(pg)['phase'], 'msg': msg,
                    'camMoved': max(abs(a - c) for a, c in zip(cam, cam0)) > 1e-3, 'solved': state(pg)['solved']})
    pg.locator('.gate-disks .switch').nth(1).click()
    time.sleep(0.45); shot(pg, 'g4-3-70deg-check')
    msg = pg.evaluate('document.querySelector(".gate-msg__text")?.textContent ?? ""')
    seq.append({'pick': '70', 'msg': msg, 'phase': state(pg)['phase']})
    # 3. the open passage
    time.sleep(1.2); shot(pg, 'passage-opening')
    time.sleep(1.6); shot(pg, 'passage-open')
    s = state(pg); seq.append({'after': s['phase'], 'solved': s['solved'], 'camS': s['camS']})
    for row in seq: print('gate4', row)
    # 4. an exhausted run: two balls and no shooting
    cp = {'prefs': {'sound': False, 'voice': False, 'reducedMotion': False}, 'best': 0,
          'checkpoint': {'v': 2, 'nextRun': 1, 'solved': 3, 'reserve': {'balls': 2, 'streak': 0, 'bank': None, 'active': None, 'remaining': 0}}}
    pg.evaluate(f'localStorage.setItem("prismBreak.v1", {json.dumps(json.dumps(cp))})'); pg.reload()
    pg.wait_for_function('window.__prism && __prism.state().phase === "title"', timeout=30000)
    pg.click('#btn-play')
    pg.wait_for_function('__prism.state().phase === "fail"', timeout=90000)
    time.sleep(1.0); shot(pg, 'exhausted')
    print('fail text', pg.evaluate('document.getElementById("fail-panel")?.innerText ?? document.querySelector(".panel--fail")?.innerText ?? ""').replace('\n', ' | '))
    print('errors', errs[:6])
    b.close()
