"""Every key gate (G01-G02 are shot at, no keys): both wrong answers, then the right one. Checks the brief's retry rules and the release.
- each miss: the choice locks in the same tick, the gate stays shut, the camera does not move, stock and progress do
  not change, the chosen key turns amber (its words still on it, no icon) and stays disabled, "Try again." + hint 1
  (first miss) or hint 2 (second) takes the top line in place of the question (never both), a geometric cue on the
  drawing, the other keys re-enable
- the right answer: the key turns mint, the praise takes the top line alone, one facet, the wall clear of the corridor
  before the camera moves on, one clean pass into its pocket
- input: rapid double taps, a held key (repeat), touch + key together, a background click, pause mid-shot
Usage: python3 tools/qa/gate_retry.py [W H] [touch]   (needs the local server on :8080; PRISM_URL overrides)"""
import json, os, sys, time
from playwright.sync_api import sync_playwright

W, H = (int(sys.argv[1]), int(sys.argv[2])) if len(sys.argv) > 2 else (1280, 720)
TOUCH = 'touch' in sys.argv
OUT = os.path.join(os.path.dirname(__file__), 'shots'); os.makedirs(OUT, exist_ok=True)
LOC = json.load(open(os.path.join(os.path.dirname(__file__), '../../locales/locales.json')))['en']
LEVELS = json.load(open(os.path.join(os.path.dirname(__file__), '../../js/src/content/levels.json')))
QUIET = '{"prefs":{"sound":false,"voice":false,"reducedMotion":false},"best":0}'
fails = []
def check(ok, what):
    if not ok: fails.append(what); print('  FAIL', what)

JUMP = 'k => __prism.game.devJump({ kind: "gate", k, balls: 30 })'
CAM = '(() => { const c = __prism.game.view.camera.position; return [c.x, c.y, c.z] })()'
SAMPLE = '''() => { window.__cam = []; const t0 = performance.now(); const f = () => { const c = __prism.game.view.camera.position;
  window.__cam.push([c.x, c.y, c.z]); if (performance.now() - t0 < 900) requestAnimationFrame(f) }; requestAnimationFrame(f) }'''
WATCH = '''k => { window.__open = []; const g = __prism.game, m = g.gates[k]; const f = () => {
  window.__open.push([g.camS, m.openAmount(), m.verifyClear(), g.state().phase]); if (window.__open.length < 4000 && g.camS < m.s + 2) requestAnimationFrame(f) };
  requestAnimationFrame(f) }'''
# states carry no icons: the option's words stay inside the button, and there is no svg anywhere in the gate panel
X_ON = '''() => Array.from(document.querySelectorAll('.gate-switches .switch')).map(b => b.classList.contains('is-wrong') && !!b.querySelector('.switch__text')?.textContent.trim() && !document.querySelector('.gate-panel svg'))'''
OK_ON = '''() => Array.from(document.querySelectorAll('.gate-switches .switch')).map(b => b.classList.contains('is-right') && !!b.querySelector('.switch__text')?.textContent.trim() && !document.querySelector('.gate-panel svg'))'''
PRAISE = {LOC[k] for k in ('fbWellDone', 'fbAmazing', 'fbGreatJob')}
# the top line's two layers, question then message: which of them can be seen
TOP = '''() => ['.gate-q', '.gate-msg'].map(q => { const c = getComputedStyle(document.querySelector(q)); return c.visibility === 'visible' && +c.opacity > 0.01 })'''

def press(pg, idx):
    sw = pg.locator('.gate-switches .switch').nth(idx)
    if TOUCH: sw.tap()
    else: sw.click()

with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    ctx = b.new_context(viewport={'width': W, 'height': H}, has_touch=TOUCH, is_mobile=TOUCH)
    pg = ctx.new_page()
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: errs.append(m.text) if m.type in ('error', 'warning') and 'GSAP' not in m.text and 'GL Driver Message' not in m.text else None)
    # quiet prefs before the first load (a reload mid-load would abort the model fetches)
    ctx.add_init_script(f'localStorage.setItem("prismBreak.v1", {json.dumps(QUIET)})')
    pg.goto(os.environ.get('PRISM_URL', 'http://127.0.0.1:8080/') + '?dev=1')
    pg.wait_for_function('window.__prism && __prism.state().phase === "title"', timeout=30000)
    for k, gate in enumerate(LEVELS['gates']):
        if gate.get('answer') == 'shoot': continue  # G01-G02 are shot, no keys
        c = gate['correctIndex']
        pg.evaluate(JUMP, k)
        pg.wait_for_function('__prism.state().overlay === true', timeout=30000)
        s0 = pg.evaluate('__prism.state()')
        for miss, idx in enumerate([(c + 1) % 3, (c + 2) % 3], 1):
            cam0 = pg.evaluate(CAM)
            pg.evaluate(SAMPLE)
            press(pg, idx)
            check(pg.evaluate('__prism.state().overlay') is False, f'g{k+1} miss {miss}: options lock at once')
            pg.wait_for_function('__prism.state().overlay === true', timeout=10000)
            time.sleep(0.5)
            cams = pg.evaluate('window.__cam')
            dev = max(max(abs(a - b0) for a, b0 in zip(cc, cam0)) for cc in cams)
            s = pg.evaluate('__prism.state()')
            hint = LOC[gate['hints'][0 if miss == 1 else 1]]
            msg = pg.evaluate('document.querySelector(".gate-msg__text").textContent')
            top = pg.evaluate(TOP)
            xs = pg.evaluate(X_ON)
            marks = pg.evaluate('document.querySelectorAll(".gate-fig .dgm__marks > *").length')
            check(s['wrong'] == miss, f'g{k+1} miss {miss}: wrong count {s["wrong"]}')
            check(s['phase'] == 'gate' and s['gateOpen'] == 0, f'g{k+1} miss {miss}: gate stays shut ({s["phase"]}, {s["gateOpen"]})')
            check(dev < 1e-4, f'g{k+1} miss {miss}: camera moved {dev:.4f}')
            check(s['balls'] == s0['balls'] and s['solved'] == s0['solved'], f'g{k+1} miss {miss}: stock/progress changed')
            check(msg == 'Try again. ' + hint, f'g{k+1} miss {miss}: top line "{msg}"')
            check(top == [False, True], f'g{k+1} miss {miss}: question and message shown together {top}')
            wrong_so_far = [(c + 1 + j) % 3 for j in range(miss)]
            check(xs == [i in wrong_so_far for i in range(3)], f'g{k+1} miss {miss}: amber crosses {xs}')
            check(marks > 0, f'g{k+1} miss {miss}: no geometric cue on the drawing')
            if k == 3 and miss <= 2: pg.screenshot(path=f'{OUT}/retry-g4-miss{miss}-{W}x{H}{"-touch" if TOUCH else ""}.png')
        # both wrong answers are ruled out: greyed and no longer pickable; only the right one is left
        dis = pg.evaluate("[...document.querySelectorAll('.gate-switches .switch')].map(b => b.disabled)")
        check(dis == [i != c for i in range(3)], f'g{k+1}: ruled-out answers still pickable {dis}')
        # the right answer
        pg.evaluate(WATCH, k)
        press(pg, c)
        # judged at the guided ball's impact (300 ms of game time; slower in real time on a loaded software GPU)
        pg.wait_for_function(f'__prism.state().solved === {(1 << (k + 1)) - 1}', timeout=5000, polling=16)
        time.sleep(0.25)
        xs = pg.evaluate(X_ON)
        msg = pg.evaluate('document.querySelector(".gate-msg__text").textContent')
        top = pg.evaluate(TOP)
        ok = pg.evaluate(OK_ON)
        check(ok == [i == c for i in range(3)], f'g{k+1} right: mint check {ok}')
        check(msg in PRAISE, f'g{k+1} right: top line "{msg}"')
        check(top == [False, True], f'g{k+1} right: question and praise shown together {top}')
        s = pg.evaluate('__prism.state()')
        check(s['solved'] == (1 << (k + 1)) - 1, f'g{k+1} right: solved {s["solved"]}')
        if k == 3: pg.screenshot(path=f'{OUT}/retry-g4-right-{W}x{H}{"-touch" if TOUCH else ""}.png')
        want = 'run' if k < 7 else 'finale'
        pg.wait_for_function(f'__prism.state().phase === "{want}" && __prism.game.camS > __prism.game.gates[{k}].s + 1', timeout=30000)
        if k == 3: pg.screenshot(path=f'{OUT}/retry-g4-passage-{W}x{H}.png')
        rows = pg.evaluate('window.__open')
        stop = rows[0][0]
        moving = [r for r in rows if r[0] > stop + 0.01]
        check(bool(moving) and all(r[2] for r in moving), f'g{k+1}: camera moved before the wall was clear of its corridor')
        opened = [r[1] for r in rows]
        check(max(opened) == 1 and all(b2 >= a2 - 1e-9 for a2, b2 in zip(opened, opened[1:])), f'g{k+1}: opening not one clean pass')
        s = pg.evaluate('__prism.state()')
        check(s['solved'] == (1 << (k + 1)) - 1, f'g{k+1}: facet awarded more than once')
        print(f'gate {k+1}: misses ok, solved, opened ({len(rows)} frames watched)', 'FAIL' if any(f.startswith(f'g{k+1}') for f in fails) else '')
    # ---- input abuse at the first key gate
    KA = next(i for i, g in enumerate(LEVELS['gates']) if g.get('answer') != 'shoot'); CA = LEVELS['gates'][KA]['correctIndex']
    W1, W2 = (CA + 1) % 3, (CA + 2) % 3
    pg.evaluate(JUMP, KA); pg.wait_for_function('__prism.state().overlay === true', timeout=30000)
    pg.evaluate(f"() => {{ const b = document.querySelectorAll('.gate-switches .switch')[{W1}]; b.click(); b.click(); b.click() }}")
    pg.wait_for_function('__prism.state().overlay === true', timeout=10000); time.sleep(0.2)
    check(pg.evaluate('__prism.state().wrong') == 1, 'triple click judged more than once')
    pg.evaluate(f"() => {{ for (let i = 0; i < 4; i++) window.dispatchEvent(new KeyboardEvent('keydown', {{ key: '{W1 + 1}', repeat: i > 0, bubbles: true }})); document.querySelectorAll('.gate-switches .switch')[{W1}].click() }}")
    time.sleep(0.6)
    check(pg.evaluate('__prism.state().wrong') == 1 and pg.evaluate('__prism.state().overlay') is True, 'a ruled-out answer was judged again')
    pg.evaluate(f"() => {{ document.querySelectorAll('.gate-switches .switch')[{W2}].click(); window.dispatchEvent(new KeyboardEvent('keydown', {{ key: '{W2 + 1}', bubbles: true }})) }}")
    pg.wait_for_function('__prism.state().overlay === true', timeout=10000); time.sleep(0.2)
    check(pg.evaluate('__prism.state().wrong') == 2, 'tap + key together judged twice')
    pg.mouse.click(W * 0.5, H * 0.12); time.sleep(0.5)
    s = pg.evaluate('__prism.state()')
    check(s['wrong'] == 2 and s['phase'] == 'gate' and s['inFlight'] == 0, 'a background click did something')
    s0 = pg.evaluate('__prism.state().solved')
    pg.evaluate(f"() => {{ document.querySelectorAll('.gate-switches .switch')[{CA}].click(); __prism.game.togglePause() }}")
    time.sleep(0.8)
    check(pg.evaluate('__prism.state().solved') == s0, 'judged while paused')
    pg.evaluate('__prism.game.togglePause()')
    pg.wait_for_function(f'__prism.state().solved === {(1 << (KA + 1)) - 1}', timeout=10000)
    check(pg.evaluate('__prism.state().wrong') == 2, 'not judged exactly once after resume')
    print('input abuse checked')
    print(W, H, 'touch' if TOUCH else 'mouse', 'errors:', errs[:6])
    print('RESULT', 'PASS' if not fails and not errs else 'FAIL', len(fails), 'failures')
    b.close()
