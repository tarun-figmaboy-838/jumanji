"""Repeatable before/after measurement: first-load network transfer, cold start, frame times in a run (Run 06 via the
?dev=1 jump), and screenshots, with a fixed seed and viewport. Works on any build that exposes window.__prism.
Usage: python3 tools/qa/perf.py BASE_URL OUT_DIR [W H] [gpu] [cpu4]
  BASE_URL e.g. http://127.0.0.1:8080/   OUT_DIR where the JSON and PNGs go
  gpu: use the machine's GPU through ANGLE/Metal instead of SwiftShader (software). Numbers are labelled either way.
  cpu4: slow the page's CPU 4x (Chrome DevTools throttling): the brief's stand-in for a mid-range HP laptop.
Emulated or headless numbers are not a physical-device result (label them "Physical HP test pending")."""
import json, os, sys, time
from playwright.sync_api import sync_playwright

BASE, OUT = sys.argv[1], sys.argv[2]
W, H = (int(sys.argv[3]), int(sys.argv[4])) if len(sys.argv) > 4 else (1280, 720)
GPU = 'gpu' in sys.argv
CPU4 = 'cpu4' in sys.argv
SEED = 42
os.makedirs(OUT, exist_ok=True)
ARGS = ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] if GPU else ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
QUIET = '{"prefs":{"sound":false,"voice":false,"reducedMotion":false},"best":0}'
SAMPLE = '''sec => new Promise(res => { const d = []; let last = performance.now(); const t0 = last;
  const f = now => { d.push(now - last); last = now; if (now - t0 < sec * 1000) requestAnimationFrame(f); else res(d) };
  requestAnimationFrame(f) })'''

def stats(d):
    d = sorted(d[2:]) or [0]
    n = len(d)
    pct = lambda p: d[min(n - 1, int(p * n))]
    return {'frames': n, 'mean_ms': round(sum(d) / n, 2), 'p50_ms': round(pct(0.5), 2), 'p95_ms': round(pct(0.95), 2),
            'p99_ms': round(pct(0.99), 2), 'max_ms': round(d[-1], 2), 'over100': sum(1 for x in d if x > 100)}

res = {'base': BASE, 'viewport': [W, H], 'seed': SEED, 'renderer': 'GPU (ANGLE Metal, headless Chromium)' if GPU else 'SwiftShader software GL (headless Chromium)',
       'cpu': '4x throttled (emulated laptop; Physical HP test pending)' if CPU4 else 'unthrottled'}
with sync_playwright() as p:
    b = p.chromium.launch(args=ARGS)
    ctx = b.new_context(viewport={'width': W, 'height': H})
    pg = ctx.new_page()
    if CPU4: ctx.new_cdp_session(pg).send('Emulation.setCPUThrottlingRate', {'rate': 4})
    sizes = {}
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.on('console', lambda m: errors.append(m.text) if m.type == 'error' and 'GL Driver' not in m.text else None)
    def on_resp(r):
        try:
            body = r.body()
            enc = (r.headers.get('content-encoding') or '')
            sizes[r.url] = len(body)
        except Exception:
            pass
    pg.on('response', on_resp)
    ctx.add_init_script(f"try {{ localStorage.setItem('prismBreak.v1', '{QUIET}') }} catch (e) {{}}")
    t0 = time.time()
    pg.goto(BASE + f'?seed={SEED}&dev=1', wait_until='load')
    pg.wait_for_function('window.__prism && window.__prism.state().phase === "title"', timeout=90000)
    res['cold_start_to_title_s'] = round(time.time() - t0, 2)
    time.sleep(1.5)
    ents = pg.evaluate("""() => [performance.getEntriesByType('navigation')[0], ...performance.getEntriesByType('resource')]
      .map(e => [e.name, e.decodedBodySize || 0])""")
    res['first_load_bytes'] = sum(n for _, n in ents)
    res['first_load_files'] = len(ents)
    res['first_load_by_type'] = {}
    for u, n in ents:
        ext = u.split('?')[0].rsplit('/', 1)[-1].rsplit('.', 1)[-1] or 'html'
        res['first_load_by_type'][ext] = res['first_load_by_type'].get(ext, 0) + n
    res['first_load_list'] = sorted([[u.split('?')[0].replace(BASE, ''), n] for u, n in ents], key=lambda x: -x[1])
    res['offline_pack_requested'] = any('offline-files' in u for u, _ in ents)
    pg.screenshot(path=f'{OUT}/title-{W}x{H}.png')
    res['title_frames'] = stats(pg.evaluate(SAMPLE, 4))
    # Gate 1 question
    pg.evaluate("__prism.game.devJump({kind: 'gate', k: 0})")
    time.sleep(3.5)
    pg.screenshot(path=f'{OUT}/gate1-{W}x{H}.png')
    pg.evaluate("__prism.game.devJump({kind: 'gate', k: 5})")
    time.sleep(3.5)
    pg.screenshot(path=f'{OUT}/gate6-{W}x{H}.png')
    # Run 06 for 30 s (auto-shooter on the nearest glass)
    pg.evaluate("__prism.game.devJump({kind: 'run', k: 5, balls: 200})")
    pg.evaluate('''window.__auto && clearInterval(window.__auto); window.__auto = setInterval(() => { const G = __prism.game, s = G.state();
      if (s.phase !== 'run') return; const rw = G.runs[s.runIdx]; for (const u of rw.units) if (u.intact) { const d = -u.box.cz - G.camS;
      if (d > 2 && d < 12) { const q = G.screenOf(u.box.cx, u.box.cy, u.box.cz); if (q.front) { G.tap(q.x, q.y); G.release() } break } } }, 200)''')
    time.sleep(2.5)
    pg.screenshot(path=f'{OUT}/run6-a-{W}x{H}.png')
    run = pg.evaluate(SAMPLE, 30)
    res['run6_30s'] = stats(run)
    pg.screenshot(path=f'{OUT}/run6-b-{W}x{H}.png')
    st = pg.evaluate('__prism.state()')
    res['run6_state'] = {k: st.get(k) for k in ('phase', 'runT', 'calls', 'tris', 'geometries', 'textures', 'dpr', 'fps', 'balls')}
    res['errors'] = errors[-20:]
    b.close()
json.dump(res, open(f'{OUT}/perf-{W}x{H}{"-gpu" if GPU else ""}{"-cpu4" if CPU4 else ""}.json', 'w'), indent=1)
print(json.dumps(res, indent=1))
