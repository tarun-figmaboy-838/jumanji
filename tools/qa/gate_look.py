"""Skip to Gate 1 and capture the gate screen (and one wrong answer) at a viewport. Usage: gate_look.py W H"""
import sys, time, os
from playwright.sync_api import sync_playwright
W, H = int(sys.argv[1]), int(sys.argv[2])
OUT = os.path.join(os.path.dirname(__file__), 'shots'); os.makedirs(OUT, exist_ok=True)
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    pg = b.new_page(viewport={'width': W, 'height': H})
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(os.environ.get('PRISM_URL', 'http://127.0.0.1:8080/')); pg.evaluate('localStorage.clear()'); pg.reload()
    pg.wait_for_function('window.__prism && window.__prism.state().phase === "title"', timeout=30000)
    time.sleep(1); pg.screenshot(path=f'{OUT}/look-title-{W}x{H}.png')
    pg.click('#btn-play'); time.sleep(1.2); pg.click('#btn-skip')
    pg.wait_for_function('window.__prism.state().overlay === true', timeout=30000)
    time.sleep(0.4); pg.screenshot(path=f'{OUT}/look-g1-{W}x{H}.png')
    pg.locator('.gate-switches .switch').nth(1).click(force=True); time.sleep(0.9)
    pg.locator('.gate-switches .switch').nth(2).click(force=True); time.sleep(1.2)
    pg.screenshot(path=f'{OUT}/look-g1-hint-{W}x{H}.png')
    print('errors:', errs)
    b.close()
