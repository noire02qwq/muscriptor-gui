"""muscriptor 推理微服务。

包装官方 `muscriptor` 包：启动时加载模型，暴露 HTTP API 供后端调用。
接口与官方 `muscriptor serve` 兼容（/transcribe SSE、/transcribe/midi、
/export、/sheets、/instruments），另外补充带模型信息的 /health。
"""

from __future__ import annotations

import os
import sys

from fastapi import FastAPI
from fastapi.responses import JSONResponse

# 让日志立刻可见（容器里 stdout 是唯一出口）
sys.stdout.reconfigure(line_buffering=True)

MODEL_SIZE = os.environ.get("MUSCRIPTOR_MODEL", "large")
DEVICE = os.environ.get("MUSCRIPTOR_DEVICE", "auto")
PORT = int(os.environ.get("INFERENCE_PORT", "8222"))


def _resolve_device(requested: str):
    """auto → cuda → mps → cpu；显式指定则原样使用。"""
    import torch

    if requested and requested != "auto":
        return requested
    if torch.cuda.is_available():
        return "cuda"
    if getattr(torch.backends, "mps", None) and torch.backends.mps.is_available():
        return "mps"
    return "cpu"


def _patch_beat_detection() -> None:
    """让节拍检测失败只降级、不中断转写流。

    beat-this 加载检查点失败（离线/被墙）时抛 ValueError，而 muscriptor 的
    best-effort 模式只兜 BeatDetectionError —— 这里把任意检测异常统一转换，
    转写照常完成，只是没有自动节拍网格（导出时可手动指定 BPM）。
    """
    import muscriptor.transcription_model as tm

    orig = tm.detect_grid

    def safe_detect(*args, **kwargs):
        try:
            return orig(*args, **kwargs)
        except Exception as e:  # noqa: BLE001 — 任意失败都降级
            raise tm.BeatDetectionError(f"beat detection unavailable: {e}") from e

    tm.detect_grid = safe_detect


def create_service() -> FastAPI:
    from muscriptor.server import create_app
    from muscriptor.transcription_model import TranscriptionModel

    _patch_beat_detection()

    device = _resolve_device(DEVICE)
    print(f"[inference] loading model '{MODEL_SIZE}' on device '{device}'", flush=True)
    model = TranscriptionModel.load_model(weights_path=MODEL_SIZE, device=device)
    print("[inference] model loaded", flush=True)

    app: FastAPI = create_app(model)

    # FastAPI 按注册顺序匹配路由，先移除官方 /health 再挂载带模型信息的版本
    app.router.routes = [
        r for r in app.router.routes if getattr(r, "path", None) != "/health"
    ]

    @app.get("/health")
    async def health():
        return JSONResponse(
            {
                "status": "ok",
                "model": MODEL_SIZE,
                "device": str(device),
                "ready": True,
            }
        )

    return app


app = create_service()


def main() -> None:
    import uvicorn

    uvicorn.run(app, host="0.0.0.0", port=PORT, log_level="info")


if __name__ == "__main__":
    main()
