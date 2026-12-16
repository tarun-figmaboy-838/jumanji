import sys, asyncio, json
from playwright.async_api import async_playwright
# usage: slide.py tag [w h]  -> jumps to gate 7's run (River Steps) and shoots the slide
import os
OUT = os.environ.get('PB_QA_OUT', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'shots'))
os.makedirs(OUT, exist_ok=True)
async def main():
    tag = sys.argv[1]; w = int(sys.argv[2]) if len(sys.argv) > 2 else 1280; h = int(sys.argv[3]) if len(sys.argv) > 3 else 720
    async with async_playwright() as p:
        b = await p.chromium.launch(args=['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'])
        pg = await b.new_page(viewport={'width': w, 'height': h})
        logs = []
        pg.on('console', lambda m: logs.append(f'[{m.type}] {m.text}') if m.type in ('error', 'warning') else None)
        pg.on('pageerror', lambda e: logs.append(f'[pageerror] {e}'))
        await pg.goto('http://127.0.0.1:8080/index.html')
        await pg.wait_for_function('window.__pbGame && window.__pbGame.state === "title"', timeout=30000)
        await pg.wait_for_timeout(800)
        await pg.evaluate('window.__pbGame.play()')
        await pg.wait_for_timeout(1200)
        await pg.evaluate('window.__pbGame.skipIntro && window.__pbGame.skipIntro()')
        await pg.wait_for_timeout(1500)
        await pg.evaluate('(() => { const g = window.__pbGame; g.narr.stop && g.narr.stop(false); g.beginGate(5, true); })()')
        await pg.wait_for_timeout(2500)
        await pg.evaluate('(() => { const g = window.__pbGame; g.ui.unmount(); g.beginRun(6, 4.4, () => { window.__arrived = true; }); })()')
        t0 = 0
        for at in [2.6, 3.6, 5.0, 6.6, 8.2, 9.8, 11.4, 12.8]:
            await pg.wait_for_timeout(int((at - t0) * 1000)); t0 = at
            info = await pg.evaluate('(() => { const g = window.__pbGame; return { s: +g.s.toFixed(2), st: g.state, slide: +g.route.slideAmt(g.s).toFixed(2), y: +g.camPos.y.toFixed(2), streak: g.streak, fps: window.__pbFps || null }; })()')
            print(at, json.dumps(info))
            await pg.screenshot(path=os.path.join(OUT, f'slide_{tag}_{at}.png'))
        await pg.wait_for_timeout(1500)
        print('arrived', await pg.evaluate('!!window.__arrived'))
        for l in logs[:30]: print(l[:600])
        await b.close()
asyncio.run(main())
