"""Quick look: boots the game in Chromium, captures the title, plays into the practice, logs errors.
Usage: python3 tools/qa/smoke.py [width height]   (server: python3 tools/serve.py 8080)"""
import sys, time, json, os
from playwright.sync_api import sync_playwright
W, H = (int(sys.argv[1]), int(sys.argv[2])) if len(sys.argv) > 2 else (1280, 720)
OUT = os.path.join(os.path.dirname(__file__), 'shots'); os.makedirs(OUT, exist_ok=True)
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'])
    pg = b.new_page(viewport={'width': W, 'height': H})
    logs = []
    pg.on('console', lambda m: logs.append(f'{m.type}: {m.text}'))
    pg.on('pageerror', lambda e: logs.append(f'PAGEERROR: {e}'))
    pg.goto(os.environ.get('PRISM_URL', 'http://127.0.0.1:8080/'), wait_until='load')
    pg.wait_for_function('window.__prism && window.__prism.state().phase === "title"', timeout=30000)
    time.sleep(1.5)
    pg.screenshot(path=f'{OUT}/01-title-{W}x{H}.png')
    pg.click('#btn-play')
    time.sleep(2.2); pg.screenshot(path=f'{OUT}/02-mission-{W}x{H}.png')
    pg.wait_for_function('window.__prism.state().phase === "practice"', timeout=90000)
    time.sleep(3); pg.screenshot(path=f'{OUT}/03-practice-{W}x{H}.png')
    print(json.dumps(pg.evaluate('window.__prism.state()')))
    print('\n'.join(logs[-30:]))
    b.close()
