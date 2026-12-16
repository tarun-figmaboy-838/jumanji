import sys, asyncio, json
from playwright.async_api import async_playwright
# usage: shot.py name query [w h wait_ms] [js]
import os
OUT = os.environ.get('PB_QA_OUT', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'shots'))
os.makedirs(OUT, exist_ok=True)
async def main():
    name, q = sys.argv[1], sys.argv[2]
    w = int(sys.argv[3]) if len(sys.argv) > 3 else 1280
    h = int(sys.argv[4]) if len(sys.argv) > 4 else 720
    wait = int(sys.argv[5]) if len(sys.argv) > 5 else 4000
    js = sys.argv[6] if len(sys.argv) > 6 else None
    async with async_playwright() as p:
        b = await p.chromium.launch(args=['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'])
        pg = await b.new_page(viewport={'width': w, 'height': h})
        logs = []
        pg.on('console', lambda m: logs.append(f'[{m.type}] {m.text}') if m.type in ('error', 'warning') else None)
        pg.on('pageerror', lambda e: logs.append(f'[pageerror] {e}'))
        await pg.goto(f'http://127.0.0.1:8080/index.html?{q}')
        await pg.wait_for_timeout(wait)
        if js:
            r = await pg.evaluate(js); print('eval:', json.dumps(r)[:2000])
            await pg.wait_for_timeout(600)
        await pg.screenshot(path=os.path.join(OUT, f'{name}.png'))
        for l in logs[:30]: print(l[:600])
        await b.close()
asyncio.run(main())
