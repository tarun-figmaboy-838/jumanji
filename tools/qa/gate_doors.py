"""Each question gate's crystal wall, answered right: shots at mid-release and fully open, with its move time, the
opening running one way (no rebound) and the clearance result. Usage: python3 tools/qa/gate_doors.py [W H]   (needs the local server on :8080)"""
import os, sys, time, json
from playwright.sync_api import sync_playwright
W, H = (int(sys.argv[1]), int(sys.argv[2])) if len(sys.argv) > 2 else (1280, 720)
OUT = os.path.join(os.path.dirname(__file__), 'shots'); os.makedirs(OUT, exist_ok=True)
URL = os.environ.get('PRISM_URL', 'http://127.0.0.1:8080/')
LEVELS = json.load(open(os.path.join(os.path.dirname(__file__), '../../js/src/content/levels.json')))
QUIET = '{"prefs":{"sound":false,"voice":false,"reducedMotion":false},"best":0}'
bad = []
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    ctx = b.new_context(viewport={'width': W, 'height': H}); ctx.add_init_script(f'localStorage.setItem("prismBreak.v1", {json.dumps(QUIET)})')
    pg = ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: errs.append(m.text) if m.type in ('error', 'warning') and 'GL Driver' not in m.text and 'GSAP' not in m.text else None)
    pg.goto(URL + '?dev=1')
    pg.wait_for_function('window.__prism && __prism.state().phase === "title"', timeout=30000)
    for k, gate in enumerate(LEVELS['gates']):
        pg.evaluate(f'__prism.game.devJump({{kind: "gate", k: {k}}})')
        pg.wait_for_function('__prism.state().overlay === true', timeout=30000)
        if k == 0: pg.screenshot(path=f'{OUT}/wall-closed-g1-{W}x{H}.png')
        pg.evaluate(f'document.querySelectorAll(".gate-switches .switch")[{gate["correctIndex"]}].click()')
        # the move's game time (the frame clock), mid-release and at rest
        pg.wait_for_function('__prism.state().gatePhase === "move"', timeout=20000, polling=16)
        pg.evaluate(f'''() => {{ const w = __prism.game.gates[{k}]; window.__mv = {{ t: 0, off: [] }}; let last = performance.now();
          const f = () => {{ window.__mv.off.push(w.openAmount()); if (w.phase === 'move') requestAnimationFrame(f) }}; requestAnimationFrame(f) }}''')
        pg.wait_for_function('__prism.state().gateOpen >= 0.45', timeout=20000, polling=16)
        pg.screenshot(path=f'{OUT}/wall-g{k+1}-mid-{W}x{H}.png')
        pg.wait_for_function(f'__prism.game.gates[{k}].phase === "open"', timeout=20000, polling=16)
        ok = pg.evaluate(f'__prism.game.gates[{k}].verifyClear()')
        off = pg.evaluate('window.__mv.off')
        mono = all(b2 >= a2 - 1e-9 for a2, b2 in zip(off, off[1:]))
        right_way = all(0 <= x <= 1 for x in off)
        pg.screenshot(path=f'{OUT}/wall-g{k+1}-open-{W}x{H}.png')
        print(f'gate {k+1} {gate["release"]["sec"]} s: clear={ok} one-way={mono} in-range={right_way}')
        if not (ok and mono and right_way): bad.append(k + 1)
    print('errors', errs[:6]); print('RESULT', 'PASS' if not bad and not errs else 'FAIL', bad); b.close()
