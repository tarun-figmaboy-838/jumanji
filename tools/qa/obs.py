import asyncio
from playwright.async_api import async_playwright
import os
OUT = os.environ.get('PB_QA_OUT', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'shots'))
os.makedirs(OUT, exist_ok=True)
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'])
        pg = await b.new_page(viewport={'width': 960, 'height': 540})
        errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
        shots = []
        for area, s_view in [(1, 3), (3, 60), (4, 100), (5, 140), (6, 185)]:
            await pg.goto(f'http://127.0.0.1:8080/index.html?view={s_view}')
            await pg.wait_for_timeout(3500)
            ss = await pg.evaluate(f"(__pb.world.area({area}).obstacles.length ? __pb.world.area({area}).obstacles : [__pb.world.area({area}).practice]).map(o => o.s)")
            for i, s in enumerate(ss[:2]):
                await pg.goto(f'http://127.0.0.1:8080/index.html?view={s-4.2}')
                await pg.wait_for_timeout(2600)
                n = f'obs_{area}_{i}'; await pg.screenshot(path=os.path.join(OUT, n + '.png')); shots.append(n)
        print(shots, errs[:5])
        await b.close()
asyncio.run(main())
