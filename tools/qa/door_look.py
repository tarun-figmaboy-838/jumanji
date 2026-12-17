"""Solve each in-run door puzzle by shooting (keep tapping whichever gem can break right now: a riding gem, the lit
one, a cracked one again, an uncovered one, both of a pair), capturing it closed, after the first gem and coming apart.
Reports whether it was solved by shots before the player reached it. Usage: door_look.py W H"""
import sys, time, os, json
from playwright.sync_api import sync_playwright
W, H = int(sys.argv[1]), int(sys.argv[2])
OUT = os.path.join(os.path.dirname(__file__), 'shots'); os.makedirs(OUT, exist_ok=True)
DOORS = [(0, 4.7), (2, 1.5), (3, 2.0), (4, 1.7), (5, 4.2), (6, 7.0)]
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    pg = b.new_page(viewport={'width': W, 'height': H})
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
    pg.goto('http://127.0.0.1:8080/'); pg.evaluate('localStorage.clear()'); pg.reload()
    pg.wait_for_function('window.__prism && window.__prism.state().phase === "title"', timeout=30000)
    time.sleep(1.2); pg.screenshot(path=f'{OUT}/ui-title-{W}x{H}.png')
    for n, (k, tc) in enumerate(DOORS):
        cp = {'prefs': {'sound': False, 'voice': False, 'reducedMotion': False}, 'best': 0,
              'checkpoint': {'v': 2, 'nextRun': k, 'solved': (1 << (k + 1)) - 1, 'reserve': {'balls': 60, 'streak': 0, 'bank': None, 'active': None, 'remaining': 0}}}
        pg.evaluate(f'localStorage.setItem("prismBreak.v1", {json.dumps(json.dumps(cp))})'); pg.reload()
        pg.wait_for_function('window.__prism && window.__prism.state().phase === "title"', timeout=30000)
        pg.click('#btn-play')
        # clear everything before the door so it stays in view
        pg.evaluate(f'''window.__clr = setInterval(() => {{ const g = window.__prism.game; if (g.phase !== 'run') return;
          for (const o of g.runs[{k}].all) if (o.kind !== 'door' && o.s < g.runs[{k}].all.find(d => d.kind === 'door').s)
            for (const u of o.units) if (u.intact) {{ u.intact = false; u.visual.visible = false }} }}, 100)''')
        pg.wait_for_function(f'window.__prism.state().runT >= {tc - 3.2}', timeout=60000)
        time.sleep(max(0, 1.2 - (tc - 3.2 + 2)))  # let the title fade when the door comes early in its run
        pg.screenshot(path=f'{OUT}/door{n}-closed-{W}x{H}.png')
        nl = pg.evaluate(f'window.__prism.game.runs[{k}].all.find(o => o.kind === "door").units.length')
        one = False; res = {}; taps = 0
        t0 = time.time()
        while time.time() - t0 < 8:
            res = pg.evaluate(f'''(() => {{ const g = window.__prism.game; const d = g.runs[{k}].all.find(o => o.kind === 'door');
              const live = d.locks.map((L, i) => ({{ i, ok: L.unit.intact && (!L.cover || (d.rule === 'covers' ? L.coverK === 0 : L.coverK < 0.4)) }})).filter(x => x.ok);
              const left = d.units.filter(u => u.intact).length, s = g.state();
              let tapped = false
              if (live.length && s.phase === 'run' && left) {{ const b = d.locks[live[0].i].unit.box; const p = g.screenOf(b.cx, b.cy, b.cz); g.tap(p.x, p.y); tapped = true }}
              return {{ left, rule: d.rule, runT: s.runT, phase: s.phase, tapped }} }})()''')
            taps += 1 if res['tapped'] else 0
            if res['left'] == 0 or res['phase'] != 'run': break
            if res['left'] < nl and not one:
                pg.screenshot(path=f'{OUT}/door{n}-one-{W}x{H}.png'); one = True
            time.sleep(0.17)
        solvedAt = res.get('runT', 0)
        time.sleep(0.4); pg.screenshot(path=f'{OUT}/door{n}-opening-{W}x{H}.png')
        st = pg.evaluate('window.__prism.state()')
        print('door', n, 'run', k + 1, 'rule', res.get('rule'), 'gems', nl, 'whole', res.get('left'), 'taps', taps,
              'solved by shots' if res.get('left') == 0 and solvedAt < tc - 0.15 else 'NOT solved before reaching it', 'balls', st['balls'])
    print('errors:', errs[:6])
    b.close()
