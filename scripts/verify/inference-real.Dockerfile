# 真实推理服务（CPU 版 torch，国内镜像加速）
# 与 inference/Dockerfile 的差异：基础镜像用本地已有的 python:3.11-slim、
# torch/torchaudio 用 CPU 轮子（免拉巨型 CUDA 依赖）、pip 走阿里镜像。
FROM python:3.11-slim

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    HF_HOME=/data/hf \
    PIP_NO_CACHE_DIR=1 \
    PIP_INDEX_URL=https://mirrors.aliyun.com/pypi/simple/

WORKDIR /app

# 先装 CPU 版 torch/torchaudio（预下载轮子，避免大文件 pip 超时）
COPY _wheels/ /tmp/wheels/
RUN pip install /tmp/wheels/torch-2.6.0+cpu-cp311-cp311-linux_x86_64.whl \
                /tmp/wheels/torchaudio-2.6.0+cpu-cp311-cp311-linux_x86_64.whl \
    && rm -rf /tmp/wheels

# 其余依赖（torch 已满足，不会再拉 CUDA 版）
COPY inference/requirements.txt .
RUN pip install -r requirements.txt

COPY inference/app.py .

EXPOSE 8222

HEALTHCHECK --interval=30s --timeout=10s --start-period=600s --retries=5 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8222/health', timeout=5)"

CMD ["python", "app.py"]
