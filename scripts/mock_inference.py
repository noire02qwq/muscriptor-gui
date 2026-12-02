"""Mock 推理服务 —— 仅用于本地联调验证。

模拟 muscriptor serve 的 API 契约（/health /instruments /transcribe
/transcribe/midi /export），返回假音符数据，不需要模型与 GPU。
用法：python scripts/mock_inference.py [port]
"""

import base64
import json
import struct
import sys
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8222

INSTRUMENTS = ["piano", "electric guitar", "electric bass", "drum kit", "vocal"]

FAKE_EVENTS = [
    {"type": "progress", "completed": 1, "total": 3},
    {"type": "start", "pitch": 60, "start_time": 0.5, "index": 0, "instrument": "piano"},
    {"type": "start", "pitch": 64, "start_time": 0.5, "index": 1, "instrument": "piano"},
    {"type": "end", "end_time": 1.2, "start_event_index": 0},
    {"type": "end", "end_time": 1.0, "start_event_index": 1},
    {"type": "progress", "completed": 2, "total": 3},
    {"type": "start", "pitch": 67, "start_time": 1.5, "index": 2, "instrument": "electric guitar"},
    {"type": "end", "end_time": 2.4, "start_event_index": 2},
    {"type": "progress", "completed": 3, "total": 3},
]

FAKE_NOTES = [
    {"instrument": "piano", "pitch": 60, "start": 0.5, "end": 1.2},
    {"instrument": "piano", "pitch": 64, "start": 0.5, "end": 1.0},
    {"instrument": "electric guitar", "pitch": 67, "start": 1.5, "end": 2.4},
]

FAKE_GRID = {
    "bpm": 120.0,
    "beats_per_bar": 4,
    "first_downbeat": 0.0,
    "onset_delay": 0.0,
    "beat_subdivision": 4,
    "steady": True,
    "beats": [0.0, 0.5, 1.0, 1.5, 2.0, 2.5],
}


def tiny_midi() -> bytes:
    """手工拼一个最小合法 MIDI（1 轨、3 个音符），验证二进制回传链路。"""
    def varlen(n: int) -> bytes:
        out = bytearray([n & 0x7F])
        n >>= 7
        while n:
            out.insert(0, (n & 0x7F) | 0x80)
            n >>= 7
        return bytes(out)

    events = bytearray()
    events += varlen(0) + bytes([0x90, 60, 80])   # note on
    events += varlen(96) + bytes([0x80, 60, 0])   # note off
    events += varlen(0) + bytes([0x90, 64, 80])
    events += varlen(96) + bytes([0x80, 64, 0])
    events += varlen(0) + bytes([0x90, 67, 80])
    events += varlen(96) + bytes([0x80, 67, 0])
    events += varlen(0) + bytes([0x2F, 0x00])     # end of track

    track = b"MTrk" + struct.pack(">I", len(events)) + bytes(events)
    header = b"MThd" + struct.pack(">IHHH", 6, 0, 1, 480)
    return header + track


class Handler(BaseHTTPRequestHandler):
    def _json(self, code: int, obj) -> None:
        body = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _bytes(self, code: int, data: bytes, ctype: str, disposition: str | None = None) -> None:
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        if disposition:
            self.send_header("Content-Disposition", disposition)
        self.end_headers()
        self.wfile.write(data)

    def _read_body(self) -> bytes:
        n = int(self.headers.get("Content-Length", 0))
        return self.rfile.read(n) if n else b""

    def do_GET(self):  # noqa: N802
        if self.path == "/health":
            self._json(200, {"status": "ok", "model": "mock", "device": "cpu", "ready": True})
        elif self.path == "/instruments":
            self._json(200, {"instruments": INSTRUMENTS})
        else:
            self._json(404, {"error": "not found"})

    def do_POST(self):  # noqa: N802
        body = self._read_body()
        if self.path == "/transcribe":
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.send_header("Cache-Control", "no-cache")
            self.end_headers()
            for ev in FAKE_EVENTS:
                time.sleep(0.4)  # 模拟真实推理的分块延迟，让 SSE 订阅方来得及跟上
                self.wfile.write(f"data: {json.dumps(ev)}\n\n".encode())
                self.wfile.flush()
            complete = {
                "type": "transcription_complete",
                "data": base64.b64encode(tiny_midi()).decode(),
                "beat_grid": FAKE_GRID,
            }
            self.wfile.write(f"data: {json.dumps(complete)}\n\n".encode())
            self.wfile.flush()
        elif self.path == "/transcribe/midi":
            self._bytes(200, tiny_midi(), "audio/midi", 'attachment; filename="result.mid"')
        elif self.path == "/export":
            # 校验 JSON 可解析即可
            try:
                req = json.loads(body or b"{}")
                assert isinstance(req.get("notes"), list)
            except Exception:
                self._json(400, {"error": "bad export request"})
                return
            self._bytes(200, tiny_midi(), "audio/midi")
        elif self.path == "/sheets":
            self._bytes(200, b"PK\x05\x06" + b"\x00" * 18, "application/zip",
                        'attachment; filename="sheets.zip"')
        else:
            self._json(404, {"error": "not found"})

    def log_message(self, fmt, *args):  # 安静一点
        sys.stderr.write(f"[mock-inference] {fmt % args}\n")


if __name__ == "__main__":
    srv = ThreadingHTTPServer(("0.0.0.0", PORT), Handler)
    print(f"[mock-inference] listening on 0.0.0.0:{PORT}", flush=True)
    srv.serve_forever()
