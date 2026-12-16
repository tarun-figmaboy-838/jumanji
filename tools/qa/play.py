import sys, asyncio, json, time
from playwright.async_api import async_playwright
import os
OUT = os.environ.get('PB_QA_OUT', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'shots'))
os.makedirs(OUT, exist_ok=True)
KEY='AABBBAAC'
JS_TARGETS = """() => { const g = __pbGame, cam = __pb.w3d.camera, W = __pb.w3d.width, H = __pb.w3d.height, V = new __pb.THREE.Vector3();
 return g.targets().filter(p => p.userData.kind === 'glass').map(p => { p.getWorldPosition(V); const loc = cam.worldToLocal(V.clone()); V.project(cam);
 return { x: (V.x+1)/2*W, y: (1-V.y)/2*H, z: -loc.z, lx: loc.x }; }).filter(t => t.z > 1 && t.z < 16 && t.x > 0 && t.x < W && t.y > 0 && t.y < H).sort((a,b)=>a.z-b.z); }"""
JS_DISC = """(i) => { const g = __pbGame.curGate(), cam = __pb.w3d.camera, W = __pb.w3d.width, H = __pb.w3d.height; const V = g.discWorld(i); V.project(cam); return { x: (V.x+1)/2*W, y: (1-V.y)/2*H }; }"""
async def main():
    w = int(sys.argv[1]) if len(sys.argv) > 1 else 1280
    h = int(sys.argv[2]) if len(sys.argv) > 2 else 720
    tag = sys.argv[3] if len(sys.argv) > 3 else 'p'
    async with async_playwright() as p:
        b = await p.chromium.launch(args=['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'])
        pg = await b.new_page(viewport={'width': w, 'height': h})
        logs = []
        pg.on('console', lambda m: logs.append(f'[{m.type}] {m.text}') if m.type in ('error', 'warning') else None)
        pg.on('pageerror', lambda e: logs.append(f'[pageerror] {e}'))
        await pg.goto('http://127.0.0.1:8080/index.html')
        await pg.wait_for_timeout(4500)
        st = lambda: pg.evaluate("({state: __pbGame.state, s: +__pbGame.s.toFixed(2), fps: +__pb.w3d.fps.toFixed(1), gate: __pbGame.gateIdx, earned: __pbGame.earned, en: __pbGame.ui.enabled, busy: __pbGame.narr.busy, cap: document.getElementById('caption-text').textContent, streak: __pbGame.streak, calls: __pb.w3d.renderer.info.render.calls, geos: __pb.w3d.renderer.info.memory.geometries, tex: __pb.w3d.renderer.info.memory.textures})")
        await pg.click('#btn-play'); await pg.wait_for_timeout(1500)
        await pg.click('#btn-skip')
        t0 = time.time(); last = None; wrongs = {}; shots = set(); fps = []; collisions = 0; prevStreak = 0
        while time.time() - t0 < 420:
            s = await st()
            fps.append(s['fps'])
            key = (s['state'], s['gate'])
            if key != last: print(round(time.time()-t0,1), s); last = key
            if s['state'] == 'practice':
                if 'practice' not in shots: shots.add('practice'); await pg.screenshot(path=os.path.join(OUT, f'{tag}_practice.png'))
                ts = await pg.evaluate(JS_TARGETS)
                if ts: await pg.mouse.click(ts[0]['x'], ts[0]['y']); await pg.wait_for_timeout(900)
            elif s['state'] == 'demo':
                if 'demo' not in shots: shots.add('demo'); await pg.wait_for_timeout(1300); await pg.screenshot(path=os.path.join(OUT, f'{tag}_demo.png'))
            elif s['state'] == 'gate' and s['en']:
                k = s['gate']; ans = 'ABC'.index(KEY[k]); n = wrongs.get(k, 0)
                if f'q{k}' not in shots: shots.add(f'q{k}'); await pg.screenshot(path=os.path.join(OUT, f'{tag}_gate{k}_q.png'))
                if n < 2:
                    wrong = [i for i in range(3) if i != ans][n]
                    d = await pg.evaluate(JS_DISC, wrong); await pg.mouse.click(d['x'], d['y']); wrongs[k] = n + 1
                    await pg.wait_for_timeout(1400); await pg.screenshot(path=os.path.join(OUT, f'{tag}_gate{k}_hint{n+1}.png'))
                    await pg.wait_for_timeout(2500)
                else:
                    d = await pg.evaluate(JS_DISC, ans); await pg.mouse.click(d['x'], d['y']); await pg.wait_for_timeout(1500)
                    await pg.screenshot(path=os.path.join(OUT, f'{tag}_gate{k}_ok.png')); wrongs[k] = 99
            elif s['state'] == 'opening':
                if f'o{s["gate"]}' not in shots: shots.add(f'o{s["gate"]}'); await pg.wait_for_timeout(2600); await pg.screenshot(path=os.path.join(OUT, f'{tag}_gate{s["gate"]}_open.png'))
            elif s['state'] == 'run':
                ts = await pg.evaluate(JS_TARGETS)
                ts = [t for t in ts if t['z'] < 11]
                if ts:
                    await pg.mouse.click(ts[0]['x'], ts[0]['y'])
                    if f'r{s["gate"]}' not in shots: shots.add(f'r{s["gate"]}'); await pg.wait_for_timeout(220); await pg.screenshot(path=os.path.join(OUT, f'{tag}_run{s["gate"]}.png'))
                    await pg.wait_for_timeout(250)
            elif s['state'] == 'finale':
                await pg.wait_for_timeout(9000); await pg.screenshot(path=os.path.join(OUT, f'{tag}_finale.png')); print('finale', await st()); break
            if s['streak'] < prevStreak: collisions += 1
            prevStreak = s['streak']
            await pg.wait_for_timeout(100)
        print('fps min/avg', min(fps), sum(fps)/len(fps), 'collision-resets', collisions)
        for l in logs[:40]: print(l[:400])
        await b.close()
asyncio.run(main())
