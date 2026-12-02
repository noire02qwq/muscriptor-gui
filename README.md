# MuScriptor 扒谱台

把 [MuScriptor](https://huggingface.co/MuScriptor/muscriptor-large)（Kyutai × Mirelo 的多乐器扒谱模型，音频 → MIDI / 乐谱）包成可直接操作的图形界面：拖入音频 → 实时钢琴卷帘 → 下载 MIDI / PDF 乐谱。

## 架构

```
┌──────────────────┐      ┌──────────────────┐      ┌────────────────────────┐
│  frontend        │─/api─▶  backend         │──────▶  inference              │
│  Vite+React+     │      │  Go Kratos       │      │  Python muscriptor      │
│  Tamagui + nginx │      │  任务队列/SSE     │      │  muscriptor-large       │
└──────────────────┘      └──────────────────┘      └────────────────────────┘
```

| 组件 | 技术 | 端口 | 职责 |
|---|---|---|---|
| `web/` | Vite + React 18 + Tamagui | 8080 | 上传、钢琴卷帘、导出 |
| `backend/` | Go + Kratos v2 | 8000 | 任务队列、SSE 转发、MIDI/乐谱导出 |
| `inference/` | Python + muscriptor 0.4 | 8222 | 模型推理（CUDA 优先，退回 CPU） |
| `desktop/` | Wails v2 + NSIS | 17321 | 桌面版（内嵌前端+后端，安装器可选路径） |

## 快速开始（Docker 三容器）

### 1. 领取模型许可（必须，模型是 gated 的）

1. 打开 https://huggingface.co/MuScriptor/muscriptor-large 并接受 CC BY-NC 4.0 许可（自动放行）。
2. 在 https://huggingface.co/settings/tokens 创建 access token。
3. 复制 `.env.example` 为 `.env`，填入 `HF_TOKEN=hf_...`。

### 1b. （推荐，国内网络）预下载模型权重

huggingface.co 直连不稳时，从 ModelScope 镜像（国内 CDN）下载权重到本地，推理服务直接加载：

```powershell
powershell -File scripts\download-weights.ps1 large   # 下载到 ./data/models
# 然后在 .env 里设置：
# MUSCRIPTOR_MODEL=/data/models/model.safetensors
```

compose 已把 `./data/models` 挂载进推理容器。

### 2. 启动

```powershell
docker compose up -d --build
# 旧版 Docker：docker-compose up -d --build
```

有 NVIDIA GPU（已装 [NVIDIA Container Toolkit](https://docs.nvidia.com/datacenter/cloud-native/container-toolkit/latest/install-guide.html)）：

```powershell
docker compose -f docker-compose.yml -f docker-compose.gpu.yml up -d --build
```

打开 **http://localhost:8080** 即可使用。

### 3. 常用配置（.env）

| 变量 | 默认 | 说明 |
|---|---|---|
| `HF_TOKEN` | — | HuggingFace token（必填） |
| `MUSCRIPTOR_MODEL` | `large` | `small` / `medium` / `large`（1.4B，large 需 GPU） |
| `MUSCRIPTOR_DEVICE` | `auto` | `auto` / `cuda` / `mps` / `cpu` |
| `FRONTEND_PORT` | `8080` | Web 入口 |
| `BACKEND_PORT` | `8000` | 后端 API |
| `INFERENCE_PORT` | `8222` | 推理服务 |

无 GPU 时建议 `MUSCRIPTOR_MODEL=small`（CPU 可跑）。模型权重约 5.5GB，首次启动会下载并缓存到 `hf-cache` 卷。

> **许可提醒**：模型权重是 CC BY-NC 4.0（禁止商用），且要求你对输入音频拥有权利。详见模型页的 conditions of use。

## 桌面版（Wails，Windows）

桌面版把 **前端 + 后端** 打进一个 exe，NSIS 安装器**支持选择安装路径**。推理服务仍需单独运行（docker 推理容器或本地 Python）：

```powershell
# 1. 先起推理服务（任选其一）
docker compose up -d inference
#    或本地跑：pip install muscriptor → python -m muscriptor serve --model large

# 2. 构建桌面版（需要 Go 1.25+、NSIS、wails CLI）
go install github.com/wailsapp/wails/v2/cmd/wails@v2.16.0   # wails CLI
winget install NSIS.NSIS                                    # makensis
powershell -File scripts\build-desktop.ps1

# 产物：desktop/build/bin/MuScriptor-GUI.exe
#        desktop/build/bin/muscriptor-gui-amd64-installer.exe
```

安装器运行后可选择安装目录。桌面版默认连 `http://127.0.0.1:8222` 的推理服务；如推理服务在别处，设置环境变量 `MUSCRIPTOR_INFERENCE_URL` 后再启动 exe。

## 本地开发

```powershell
# 推理服务（Python 3.10-3.13）
cd inference
pip install -r requirements.txt
$env:HF_TOKEN="hf_..."
python app.py                       # http://127.0.0.1:8222

# 后端（Go 1.25+）
cd backend
go run ./cmd/server                 # http://127.0.0.1:8000

# 前端（Node 20+）
cd web
npm install
npm run dev                          # http://127.0.0.1:5173（自动反代 /api）
```

## API 摘要

后端（`/api/v1`）：

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/health` | 后端+推理服务健康 |
| GET | `/instruments` | 可约束的乐器列表 |
| POST | `/jobs` | 上传音频（multipart `file`）→ `{job_id}` |
| GET | `/jobs/{id}` | 任务状态 / 结果 |
| GET | `/jobs/{id}/events` | SSE 事件流（实时音符+进度） |
| GET | `/jobs/{id}/midi` | 下载 MIDI |
| POST | `/jobs/{id}/export` | 按选项（量化/BPM 等）重新导出 MIDI |
| POST | `/jobs/{id}/sheets` | 乐谱 zip（MusicXML + PDF，需推理容器内 MuseScore 4+） |

乐谱 PDF 需要 MuseScore 4+ 在**推理容器/进程**内可用，否则返回 503。容器内未预装 MuseScore；需要时在 `inference/Dockerfile` 加装 musescore 包，或本地跑官方 `muscriptor serve` 并安装 MuseScore。

**关于节拍检测**：自动 BPM/小节线依赖 beat-this 模型（首次使用时从 JKU 大学云下载检查点）。离线或被墙的网络下会自动降级——转写照常完成，只是没有自动节拍网格，可在「导出选项」里手动指定 BPM/拍号。

## 目录结构

```
muscriptor-gui/
├── docker-compose.yml          # 三容器编排
├── docker-compose.gpu.yml      # GPU 覆盖（可选）
├── .env.example                # 配置模板（复制为 .env 使用，.env 不入库）
├── web/                        # Vite + React + Tamagui
├── backend/                    # Go Kratos（pkg/ 可被桌面端复用）
│   └── pkg/{conf,job,inference,server,service}
├── inference/                  # Python muscriptor 微服务
├── desktop/                    # Wails 桌面 + NSIS
├── scripts/                    # build-docker / build-desktop / download-weights / e2e-test
├── data/models/                # 权重放置目录（gitignore，不入库）
└── _wheels/                    # 本地 pip 轮子缓存（gitignore，不入库）
```

## 联调自测

不依赖模型权重，验证「前端 → 后端 → 推理」全链路：

```powershell
# 终端 1：mock 推理服务（假音符数据）
python scripts\mock_inference.py 8222

# 终端 2：后端
$env:INFERENCE_URL = "http://127.0.0.1:8222"
cd backend; go run ./cmd/server

# 终端 3：跑测试
powershell -File scripts\e2e-test.ps1 -Base http://127.0.0.1:8000
```

覆盖：健康检查、乐器列表、multipart 上传、SSE 实时事件流、任务状态、MIDI 下载、量化导出、乐谱 zip。

## 许可

- 本仓库代码：MIT
- MuScriptor 模型权重：CC BY-NC 4.0（仅限非商用，需自担输入音频权利）
