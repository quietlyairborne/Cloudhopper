"""Tiny local web server for Cloudhopper.

It tells the browser never to cache files, so a normal refresh always shows your latest code.
Run it from anywhere with:  python serve.py   (optionally add a port: python serve.py 8080)
"""
import functools
import http.server
import os
import sys

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
ROOT = os.path.dirname(os.path.abspath(__file__))


class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript"}

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


if __name__ == "__main__":
    handler = functools.partial(NoCacheHandler, directory=ROOT)
    with http.server.ThreadingHTTPServer(("", PORT), handler) as server:
        print(f"Cloudhopper is running at http://localhost:{PORT}  (press Ctrl+C to stop)")
        server.serve_forever()
