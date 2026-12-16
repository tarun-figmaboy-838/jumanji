#!/usr/bin/env python3
"""Audio checks for Prism Break (dev tool, never shipped).

Serves the project folder on a free local port, opens tools/tests/audio_test.html in headless Chromium and:
  * renders every one-shot (all seal and opening indices), every music mode and every ambience place in an
    OfflineAudioContext and checks: no NaN, not silent, peak at or below -1 dBFS;
  * drives the live engine (init, every sfx overlapping, scene and music changes, duck, mute, suspend/resume,
    rapid scene changes) with requestAnimationFrame ticks and checks voices are reaped;
  * fails on any console error or page exception.

Run from anywhere:  python3 tools/tests/audio_test.py
"""
import asyncio
import functools
import http.server
import json
import pathlib
import socket
import sys
import threading

from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parents[2]


def serve():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *args):
            pass

    handler = functools.partial(Quiet, directory=str(ROOT))
    httpd = http.server.ThreadingHTTPServer(("127.0.0.1", port), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd, port


def fmt(r):
    return f"{r['name']:<22} peak {r['peakDb']:>6} dBFS  rms {r['rmsDb']:>6}  audible {r['audible']:>5}s" + ("  NaN!" if r["nan"] else "")


async def main():
    httpd, port = serve()
    errors, failures, warnings = [], [], []
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True, args=["--autoplay-policy=no-user-gesture-required"])
        page = await browser.new_page()
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("requestfailed", lambda r: errors.append("request failed: " + r.url))
        external = []
        page.on("request", lambda r: external.append(r.url) if not r.url.startswith(f"http://127.0.0.1:{port}") else None)
        await page.goto(f"http://127.0.0.1:{port}/tools/tests/audio_test.html")
        await page.wait_for_function("window.audioTestReady === true", timeout=15000)
        res = await page.evaluate("window.audioTest.runAll()")
        await browser.close()
    httpd.shutdown()

    print("== one-shots (offline render)")
    for r in res["sfx"]:
        print(fmt(r))
        if r["nan"]:
            failures.append(r["name"] + ": NaN")
        if r["peakDb"] > -1:
            failures.append(f"{r['name']}: clips ({r['peakDb']} dBFS)")
        if r["peakDb"] < -40:
            failures.append(f"{r['name']}: silent ({r['peakDb']} dBFS)")
        elif not (-20 <= r["peakDb"] <= -6):
            warnings.append(f"{r['name']}: peak {r['peakDb']} dBFS outside -20..-6")
    print("== music modes (offline, 8.5 s)")
    for r in res["music"]:
        print(fmt(r))
        if r["nan"] or r["peakDb"] > -1:
            failures.append(f"{r['name']}: NaN or clipping")
        if not r["name"].endswith("off") and r["peakDb"] < -45:
            failures.append(f"{r['name']}: silent")
    print("== ambience places (offline, 7 s)")
    for r in res["scenes"]:
        print(fmt(r))
        if r["nan"] or r["peakDb"] > -1:
            failures.append(f"{r['name']}: NaN or clipping")
        if r["peakDb"] < -60:
            failures.append(f"{r['name']}: silent")
    print("== live engine")
    for step in res["live"]:
        print(json.dumps(step))
    live = {k: v for s in res["live"] for k, v in s.items()}
    if live.get("preInitReady"):
        failures.append("ready before init")
    if live.get("afterInit", {}).get("state") != "running":
        failures.append("context not running after init: " + str(live.get("afterInit")))
    if live.get("suspended") != "suspended":
        failures.append("suspend did not suspend")
    if live.get("resumed") != "running":
        failures.append("resume did not resume")
    settled = live.get("settled", {})
    if settled.get("sfxVoices", 99) > 2:
        failures.append("sfx voices not reaped: " + str(settled))
    if settled.get("retiring", 99) > 1:
        failures.append("retired ambience layers not disconnected: " + str(settled))
    if settled.get("musicVoices", 999) > 40 or settled.get("ambVoices", 999) > 30:
        failures.append("music/ambience voices piling up: " + str(settled))
    if external:
        failures.append("external requests: " + ", ".join(external))
    for e in errors:
        failures.append("console: " + e)

    if warnings:
        print("== level warnings")
        for w in warnings:
            print("  " + w)
    if failures:
        print("== FAIL")
        for f in failures:
            print("  " + f)
        sys.exit(1)
    print(f"== PASS ({len(res['sfx'])} one-shots, {len(res['music'])} music modes, {len(res['scenes'])} places)")


if __name__ == "__main__":
    asyncio.run(main())
