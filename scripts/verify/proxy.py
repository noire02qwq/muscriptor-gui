"""前端 shim：静态托管 web/dist 并把 /api 反代到 backend（等价于 nginx.conf）。

仅用于 compose 联调验证（生产前端镜像用 nginx）。
"""
import os
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.request import Request, urlopen
from urllib.error import HTTPError

ROOT = "/usr/share/nginx/html"
UPSTREAM = os.environ.get("UPSTREAM", "http://backend:8000")


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=ROOT, **kw)

    def _proxy(self, method: str) -> None:
        url = UPSTREAM + self.path
        n = int(self.headers.get("Content-Length", 0))
        body = self.rfile.read(n) if n else None
        req = Request(url, data=body, method=method)
        for h in ("Content-Type", "X-Client-Id"):
            if v := self.headers.get(h):
                req.add_header(h, v)
        try:
            resp = urlopen(req, timeout=3600)
        except HTTPError as e:
            resp = e
        self.send_response(resp.status)
        ctype = resp.headers.get("Content-Type", "application/octet-stream")
        self.send_header("Content-Type", ctype)
        if ctype.startswith("text/event-stream"):
            self.send_header("Cache-Control", "no-cache")
            self.end_headers()
            while True:
                chunk = resp.read(4096)
                if not chunk:
                    break
                self.wfile.write(chunk)
                self.wfile.flush()
            return
        data = resp.read()
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):  # noqa: N802
        if self.path.startswith("/api/"):
            self._proxy("GET")
        else:
            super().do_GET()

    def do_POST(self):  # noqa: N802
        if self.path.startswith("/api/"):
            self._proxy("POST")
        else:
            self.send_error(405)

    def log_message(self, fmt, *args):
        print(f"[frontend-shim] {fmt % args}", flush=True)


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "80"))
    print(f"[frontend-shim] :{port} → static {ROOT}, /api → {UPSTREAM}", flush=True)
    ThreadingHTTPServer(("0.0.0.0", port), Handler).serve_forever()
