"""A photo of every obstacle kind, sweeper and pendulum variant and door style from about 7 m away (the run clock is
skipped ahead; everything else in the run is hidden). Usage: python3 tools/qa/obstacles_look.py [seed]
Shots go to tools/qa/shots/obstacle-*.png (not committed). Needs the local server on :8080."""
import os, sys, time
from playwright.sync_api import sync_playwright

OUT = os.path.join(os.path.dirname(__file__), 'shots'); os.makedirs(OUT, exist_ok=True)
SEED = sys.argv[1] if len(sys.argv) > 1 else '7'
QUIET = '{"prefs":{"sound":false,"voice":false,"reducedMotion":true},"best":0}'

with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    pg = b.new_page(viewport={'width': 960, 'height': 540})
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(f'http://127.0.0.1:8080/?seed={SEED}')
    pg.evaluate(f"localStorage.setItem('prismBreak.v1', '{QUIET}')"); pg.reload()
    pg.wait_for_function('window.__prism && __prism.state().phase === "title"', timeout=30000)
    seen = set()
    for k in range(7):
        pg.evaluate(f'__prism.game.devJump({{kind: "run", k: {k}, balls: 500}})')
        pg.wait_for_function('__prism.state().phase === "run" && __prism.state().runT > 0', timeout=30000)
        items = pg.evaluate(f'''__prism.game.runs[{k}].all.map((o, i) => ({{ i, kind: o.kind, style: o.data.style ?? null,
          variant: o.data.variant ?? null, t: o.data.crossingSec }}))''')
        for it in items:
            key = it['kind'] + (f"-s{it['style']}" if it['kind'] == 'door' else '') \
                + (f"-v{it['variant']}" if it['kind'] in ('sweeper', 'pendulum') and it['variant'] is not None else '')
            if key in seen:
                continue
            seen.add(key)
            # only this obstacle's glass shows; the clock jumps to 7 m before it
            pg.evaluate(f'''(() => {{ const g = __prism.game, R = g.runs[{k}], v = g.route.runs[{k}].v;
              R.all.forEach((o, j) => {{ for (const u of o.units) {{ const on = j === {it['i']}; u.intact = on; u.visual.visible = on }} }});
              g.runT = {it['t']} - 7 / v }})()''')
            time.sleep(0.25)
            pg.screenshot(path=f'{OUT}/obstacle-r{k + 1}-{key}.png')
            print(k + 1, key, flush=True)
    print('errors', errs[:4])
    b.close()
