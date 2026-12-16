#!/usr/bin/env python3
"""Serve the game folder locally (no network needed):  python3 tools/serve.py [port]
Then open http://127.0.0.1:8080/ . Any static server works; this one only adds no-cache headers."""
import functools, http.server, pathlib, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8080

class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map,
                      '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json',
                      '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.svg': 'image/svg+xml', '.webm': 'audio/webm', '.m4a': 'audio/mp4'}
    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache')
        super().end_headers()
    def log_message(self, *a):
        pass

if __name__ == '__main__':
    h = functools.partial(Handler, directory=str(ROOT))
    with http.server.ThreadingHTTPServer(('127.0.0.1', PORT), h) as s:
        print('Prism Break: http://127.0.0.1:%d/' % PORT)
        s.serve_forever()
