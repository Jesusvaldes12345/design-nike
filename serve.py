#!/usr/bin/env python3
"""Local server for the handheld demo.

    python3 serve.py            # http://localhost:5612
    python3 serve.py 8000       # another port

- Serves this folder (product.html, handheld.html, the .ply splats, images).
- No-cache headers, so edits show up on a normal reload (no hard refresh needed).
- CORS enabled, so the SuperSplat editor can open the splat directly:
  https://superspl.at/editor?load=http://localhost:5612/handheld.ply
- If the port is already taken (the server is already running), it says so instead of crashing.
"""
import functools
import http.server
import os
import socket
import sys

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 5612
ROOT = os.path.dirname(os.path.abspath(__file__))


class Handler(http.server.SimpleHTTPRequestHandler):
    # make sure modules and splats get the right types on every platform
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        '.js': 'text/javascript',
        '.mjs': 'text/javascript',
        '.ply': 'application/octet-stream',
        '.glb': 'model/gltf-binary',
        '.sog': 'application/octet-stream',
        '.svg': 'image/svg+xml',
    }

    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache')
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Private-Network', 'true')
        super().end_headers()

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', '*')
        self.end_headers()

    def log_message(self, fmt, *args):
        # quieter log: just method, path and status
        sys.stderr.write('%s\n' % (fmt % args))


def port_in_use(port):
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        return s.connect_ex(('127.0.0.1', port)) == 0


if __name__ == '__main__':
    if port_in_use(PORT):
        print(f'Port {PORT} is already in use, so the server is probably already running.')
        print(f'  Open http://localhost:{PORT}/product.html')
        print(f'  Or stop the other one first: lsof -ti tcp:{PORT} | xargs kill')
        sys.exit(1)

    server = http.server.ThreadingHTTPServer(('', PORT), functools.partial(Handler, directory=ROOT))
    print(f'Serving {ROOT}')
    print(f'  Product page: http://localhost:{PORT}/product.html')
    print(f'  Handheld:     http://localhost:{PORT}/handheld.html')
    print(f'  Splat editor: https://superspl.at/editor?load=http://localhost:{PORT}/handheld.ply')
    print('Ctrl-C to stop.')
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print('\nStopped.')
