import sys, asyncio, json
from playwright.async_api import async_playwright
import os
OUT = os.environ.get('PB_QA_OUT', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'shots'))
os.makedirs(OUT, exist_ok=True)
async def main():
    w = int(sys.argv[1]) if len(sys.argv) > 1 else 1280
    h = int(sys.argv[2]) if len(sys.argv) > 2 else 720
    async with async_playwright() as p:
        b = await p.chromium.launch(args=['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'])
        pg = await b.new_page(viewport={'width': w, 'height': h})
        logs = []
        pg.on('console', lambda m: logs.append(f'[{m.type}] {m.text}') if m.type in ('error', 'warning') else None)
        pg.on('pageerror', lambda e: logs.append(f'[pageerror] {e}'))
        await pg.goto('http://127.0.0.1:8080/index.html')
        await pg.wait_for_timeout(5000)
        st = lambda: pg.evaluate("({state: __pbGame.state, s: __pbGame.s.toFixed(2), fps: __pb.w3d.fps.toFixed(1), gate: __pbGame.gateIdx, earned: __pbGame.earned})")
        await pg.click('#btn-play')
        for t in [2.5, 4.5, 7.5, 10.5]:
            await pg.wait_for_timeout(int((t - (0 if t == 2.5 else [2.5,4.5,7.5,10.5][[2.5,4.5,7.5,10.5].index(t)-1])) * 1000))
            await pg.screenshot(path=os.path.join(OUT, f'intro_{t}.png')); print(t, await st())
        await pg.wait_for_timeout(4000)
        print('after intro', await st())
        await pg.screenshot(path=os.path.join(OUT, 'practice.png'))
        for l in logs[:30]: print(l[:500])
        await b.close()
asyncio.run(main())
