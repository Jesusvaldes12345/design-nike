# Static server for ~/handheld that allows cross-origin reads, so the SuperSplat editor
# (https://superspl.at/editor) can open the splat straight from this folder:
#   python3 cors_server.py            → http://localhost:5613
#   https://superspl.at/editor?load=http://localhost:5613/handheld.ply
# The editor runs in your browser; the file is read locally, not uploaded.
import functools, http.server, os, sys

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 5613
ROOT = os.path.dirname(os.path.abspath(__file__))

class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Private-Network', 'true')
        self.send_header('Cache-Control', 'no-cache')
        super().end_headers()

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', '*')
        self.end_headers()

http.server.ThreadingHTTPServer(('', PORT), functools.partial(Handler, directory=ROOT)).serve_forever()
