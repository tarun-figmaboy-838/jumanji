"""Full playthrough in Chromium: practice, demo, all 8 gates (wrong x3 then correct by clicking the real switch
buttons), all 7 runs with an auto-shooter, the S20 finale. Captures screenshots and logs state.
Usage: python3 tools/qa/play.py [width height] [wrongs]"""
import sys, time, json, os
from playwright.sync_api import sync_playwright
W, H = (int(sys.argv[1]), int(sys.argv[2])) if len(sys.argv) > 2 else (1280, 720)
WRONGS = min(2, int(sys.argv[3]) if len(sys.argv) > 3 else 2)  # a wrong answer is ruled out: at most 2
OUT = os.path.join(os.path.dirname(__file__), 'shots'); os.makedirs(OUT, exist_ok=True)
# the right answers, from the levels themselves (a hard-coded list went stale when the gates were reordered)
CORRECT = [g['correctIndex'] for g in json.load(open(os.path.join(os.path.dirname(__file__), '..', '..', 'js', 'src', 'content', 'levels.json')))['gates']]
AUTO = """
window.__auto && clearInterval(window.__auto);
window.__auto = setInterval(() => {
  const G = __prism.game, s = G.state();
  if (s.paused) return;
  if (s.phase === 'practice') { const p = G.screenOf(0, 1.4, -15); G.tap(p.x, p.y); return }
  if (s.phase !== 'run') return;
  const rw = G.runs[s.runIdx]; let best = null;
  for (const u of rw.units) if (u.intact) { const d = -u.box.cz - G.camS; if (d > 1.5 && d < 13) { best = [u.box.cx, u.box.cy, u.box.cz]; break } }
  if (!best) for (const c of rw.crystals) if (c.alive) { const d = c.s - G.camS; if (d > 3 && d < 14) { const p = c.group.position; best = [p.x, p.y, p.z]; break } }
  if (!best && rw.ring && rw.ring.alive && rw.ring.enabled) { const d = rw.ring.s - G.camS; if (d > 3 && d < 14) { const p = rw.ring.group.position; best = [p.x, p.y, p.z] } }
  if (best) { const p = G.screenOf(best[0], best[1], best[2]); if (p.front) { G.tap(p.x, p.y); G.release() } }
  if (s.bank && !s.active) G.useBoost();
}, 140);
"""
def st(pg): return pg.evaluate('window.__prism.state()')
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    pg = b.new_page(viewport={'width': W, 'height': H})
    logs = []
    pg.on('console', lambda m: logs.append(f'{m.type}: {m.text}') if m.type in ('error', 'warning') and 'GL Driver' not in m.text else None)
    pg.on('pageerror', lambda e: logs.append(f'PAGEERROR: {e}'))
    pg.goto(os.environ.get('PRISM_URL', 'http://127.0.0.1:8080/'), wait_until='load')
    pg.evaluate('localStorage.clear()')
    pg.reload(wait_until='load')
    pg.wait_for_function('window.__prism && window.__prism.state().phase === "title"', timeout=30000)
    pg.click('#btn-play')
    pg.evaluate(AUTO)
    t0 = time.time(); shots = set(); gate_seen = {}; events = []
    last_ph, still_s, still_t = None, None, time.time()
    while time.time() - t0 < 900:
        s = st(pg)
        ph = s['phase']
        if ph != last_ph: events.append(f'{time.time() - t0:6.1f}s phase {ph} camS={s["camS"]} fps={s["fps"]}'); last_ph = ph
        # a stall: the camera has not moved for 60 s in a phase that travels on its own (dump the state and stop)
        if s['camS'] != still_s: still_s, still_t = s['camS'], time.time()
        elif ph in ('demo', 'warmup', 'run', 'finale') and time.time() - still_t > 60:
            events.append(f'STALL in {ph} at camS={s["camS"]}: {json.dumps(s)}'); break
        if ph == 'demo' and 'demo' not in shots and s['camS'] > 23:
            time.sleep(0.6); pg.screenshot(path=f'{OUT}/04-demo-{W}x{H}.png'); shots.add('demo')
        if ph == 'gate' and s['overlay']:
            k = s['curGate']
            n = gate_seen.get(k, 0)
            if n == 0: pg.screenshot(path=f'{OUT}/g{k+1}-question-{W}x{H}.png')
            pick = CORRECT[k] if n >= WRONGS else (CORRECT[k] + 1 + n) % 3
            pg.locator('.gate-switches .switch').nth(pick).click(force=True)  # G01-G02: a tap through to the drawing
            gate_seen[k] = n + 1
            events.append(f'gate {k+1}: clicked {pick} ({"right" if pick == CORRECT[k] else "wrong"}) balls={s["balls"]}')
            time.sleep(0.7)
            if n == WRONGS - 1 and WRONGS >= 1: pg.screenshot(path=f'{OUT}/g{k+1}-hint2-{W}x{H}.png')
            if pick == CORRECT[k]:
                time.sleep(0.5); pg.screenshot(path=f'{OUT}/g{k+1}-success-{W}x{H}.png')
            continue
        if ph == 'run':
            k = s['runIdx']
            if f'run{k}' not in shots and s['runT'] > 2.2:
                pg.screenshot(path=f'{OUT}/r{k+1}-{W}x{H}.png'); shots.add(f'run{k}')
                events.append(f'run {k+1}: t={s["runT"]} balls={s["balls"]} streak={s["streak"]} fps={s["fps"]} calls={s["calls"]}')
            if f'open{k}' not in shots and s['runT'] < -0.6:
                pg.screenshot(path=f'{OUT}/open-g{k+1}-{W}x{H}.png'); shots.add(f'open{k}')
        if ph == 'fail':
            events.append(f'FAIL at run {s["runIdx"]+1}, balls={s["balls"]} farthest={s["farthest"]}')
            time.sleep(1); pg.screenshot(path=f'{OUT}/fail-{W}x{H}.png')
            pg.click('#btn-retry'); time.sleep(1); continue
        if ph == 'finale':
            ft = s['finaleT']
            for mark in (1.0, 2.2, 3.0):
                if ft > mark and f'fin{mark}' not in shots: pg.screenshot(path=f'{OUT}/finale-{mark}-{W}x{H}.png'); shots.add(f'fin{mark}')
            if ft > 5.0:
                pg.screenshot(path=f'{OUT}/finale-end-{W}x{H}.png'); events.append(f'FINALE reached in {time.time()-t0:.0f}s, state={json.dumps(s)}'); break
        time.sleep(0.1)
    print('\n'.join(events))
    print('final', json.dumps(st(pg)))
    print('LOGS:\n' + '\n'.join(logs[-40:]))
    b.close()
