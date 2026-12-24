"""Robustness checks from the brief's launch list: WebGL unavailable, context loss, missing audio, slow loading,
keyboard-only answers, rapid repeated input (one judgement), pause mid-shot (the course clock freezes), reduced
motion, and resize / rotation with the answer buttons over their 3D keys (within 2 CSS px).
Usage: python3 tools/qa/robust.py   (server: python3 tools/serve.py 8080, or PRISM_URL=...)
Prints one line per check and RESULT PASS / FAIL."""
import os, time
from playwright.sync_api import sync_playwright

URL = os.environ.get('PRISM_URL', 'http://127.0.0.1:8080/')
GPU = ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required']
QUIET = '{"prefs":{"sound":false,"voice":false,"reducedMotion":false},"best":0}'
results = []


def check(name, ok, info=''):
    results.append(ok)
    print(('PASS' if ok else 'FAIL'), '•', name, info)


def page(b, w=1280, h=720, quiet=True, reduced=False, routes=None):
    ctx = b.new_context(viewport={'width': w, 'height': h}, reduced_motion='reduce' if reduced else 'no-preference')
    # (reduced: the saved preference left unset, so the system setting decides, as it does for a new player)
    prefs = QUIET.replace('"reducedMotion":false', '"reducedMotion":null') if reduced else QUIET
    if quiet: ctx.add_init_script(f"try {{ localStorage.setItem('prismBreak.v1', '{prefs}') }} catch (e) {{}}")
    for pat, fn in (routes or []): ctx.route(pat, fn)
    pg = ctx.new_page()
    pg.errors = []
    pg.on('pageerror', lambda e: pg.errors.append(str(e)))
    return pg


def title(pg, dev=True, timeout=60000):
    pg.goto(URL + ('?dev=1' if dev else ''), wait_until='load')
    pg.wait_for_function('window.__prism && window.__prism.state().phase === "title"', timeout=timeout)


# the buttons' centres against their keys' projected centres (CSS px)
ALIGN = '''k => { const G = __prism.game, w = G.gates[k], o = G.overlay; const out = [];
  for (let i = 0; i < 3; i++) { const p = { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; return this } };
    w.keyWorld(i, p); const s = G.view.project(p), b = o.switchPoint(i); if (!b) return null; out.push(Math.hypot(s.x - b.x, s.y - b.y)) }
  return out }'''


def to_gate(pg, k):
    pg.evaluate(f'__prism.game.devJump({{ kind: "gate", k: {k}, balls: 30 }})')
    pg.wait_for_function('__prism.game.overlay.isEnabled', timeout=30000)
    time.sleep(0.3)


with sync_playwright() as p:
    # ---- WebGL unavailable: a readable error with Retry
    b = p.chromium.launch(args=['--disable-3d-apis', '--disable-gpu', '--disable-software-rasterizer'])
    pg = page(b)
    pg.goto(URL, wait_until='load')
    try:
        pg.wait_for_selector('#btn-error-retry', state='visible', timeout=15000)
        txt = pg.evaluate('document.getElementById("error-panel").innerText')
        check('no WebGL: error screen with Retry', 'webgl' in txt.lower() or len(txt.strip()) > 20, repr(txt.strip()[:80]))
    except Exception as e:
        check('no WebGL: error screen with Retry', False, str(e)[:120])
    b.close()

    b = p.chromium.launch(args=GPU)
    # ---- context loss mid-game
    pg = page(b)
    title(pg)
    pg.evaluate('document.getElementById("view").getContext("webgl2").getExtension("WEBGL_lose_context").loseContext()')
    try:
        pg.wait_for_selector('#btn-error-retry', state='visible', timeout=5000)
        check('context loss: error screen with Retry', True)
    except Exception as e:
        check('context loss: error screen with Retry', False, str(e)[:120])
    pg.context.close()

    # ---- missing audio files: the game still plays (sound on, voice on)
    pg = page(b, quiet=False, routes=[('**/*.m4a', lambda r: r.abort())])
    title(pg)
    pg.click('#btn-play'); time.sleep(1.2)
    if pg.is_visible('#btn-skip'): pg.click('#btn-skip')
    # Skip intro lands at the warm-up (the lessons skipped, never the smashing); without Skip it is the practice
    pg.wait_for_function('["practice", "warmup"].includes(__prism.state().phase)', timeout=60000)
    check('missing audio: reaches the practice or warm-up', not pg.errors, str(pg.errors[:2]))
    pg.context.close()

    # ---- slow loading: models arrive late; the loading screen shows, then the title
    def slow(r):
        time.sleep(0.6); r.continue_()
    pg = page(b, routes=[('**/*.glb', slow)])
    pg.goto(URL, wait_until='commit')
    time.sleep(0.4)
    loading = pg.evaluate('!!document.querySelector(".loading") && getComputedStyle(document.querySelector(".loading")).display !== "none"')
    pg.wait_for_function('window.__prism && window.__prism.state().phase === "title"', timeout=60000)
    check('slow loading: loading screen, then the title', loading and not pg.errors, f'loading shown={loading}')
    pg.context.close()

    # ---- keyboard-only answers and rapid repeated input at a gate
    pg = page(b)
    title(pg)
    to_gate(pg, 5)  # G06, answer 30 deg = key 1
    w0 = pg.evaluate('__prism.state().wrong')
    for _ in range(4): pg.keyboard.press('2')
    pg.mouse.click(*[pg.evaluate('__prism.game.overlay.switchPoint(1)')[c] for c in ('x', 'y')])
    time.sleep(1.5)
    w1 = pg.evaluate('__prism.state().wrong')
    check('rapid input: one wrong judged for 5 presses', w1 - w0 == 1, f'wrong {w0} -> {w1}')
    pg.wait_for_function('__prism.game.overlay.isEnabled', timeout=20000)
    pg.keyboard.press('1')
    pg.wait_for_function('__prism.state().gatePhase === "move" || __prism.state().phase === "run"', timeout=30000)
    check('keyboard only: key 1 answers G06 and the gate opens', not pg.errors)

    # ---- pause mid-shot: the course clock and the shot freeze, then resume
    pg.evaluate('__prism.game.devJump({ kind: "run", k: 1, balls: 60 })')
    pg.wait_for_function('__prism.state().phase === "run" && __prism.state().runT > 1', timeout=30000)
    pg.evaluate('(() => { const G = __prism.game; G.tap(G.view.width / 2, G.view.height * 0.45); G.release() })()')
    pg.keyboard.press('p')
    time.sleep(0.2)
    a = pg.evaluate('__prism.state()')
    time.sleep(1.2)
    c = pg.evaluate('__prism.state()')
    frozen = a['paused'] and c['paused'] and abs(a['runT'] - c['runT']) < 1e-6 and a['inFlight'] == c['inFlight']
    check('pause mid-shot: course clock and shot frozen', frozen, f"runT {a['runT']} -> {c['runT']}, inFlight {a['inFlight']}")
    pg.keyboard.press('p')
    time.sleep(0.8)
    d = pg.evaluate('__prism.state()')
    check('resume: the course clock runs again', not d['paused'] and d['runT'] > c['runT'], f"runT {c['runT']} -> {d['runT']}")

    # ---- resize and rotation: the buttons stay over their keys
    for (w, h) in [(1280, 720), (390, 844), (844, 390), (1366, 768)]:
        pg.set_viewport_size({'width': w, 'height': h})
        to_gate(pg, 2)
        pg.mouse.move(1, 1)  # off the buttons: a hovered button lifts 2 px (feedback, not layout)
        time.sleep(0.6)
        off = pg.evaluate(ALIGN, 2)
        check(f'align {w}x{h}: buttons within 2 px of their keys', off is not None and max(off) <= 2, str([round(x, 2) for x in off or []]))
    check('no page errors in the keyboard / pause / resize session', not pg.errors, str(pg.errors[:2]))
    pg.context.close()

    # ---- reduced motion: the story's few still views (well under the 54 s of motion), then the practice
    pg = page(b, reduced=True)
    title(pg)
    t0 = time.time()
    pg.click('#btn-play')
    pg.wait_for_function('["practice", "warmup"].includes(__prism.state().phase)', timeout=60000)
    dt = time.time() - t0
    check('reduced motion: still views, then the practice', not pg.errors and dt < 30, f'{dt:.1f} s, {pg.evaluate("__prism.state().phase")}')
    pg.context.close()
    b.close()

print('RESULT', 'PASS' if all(results) else 'FAIL', f'{sum(results)}/{len(results)}')
