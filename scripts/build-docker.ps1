# 构建三个 Docker 镜像
# 用法：powershell -File scripts/build-docker.ps1 [-CpuOnly]
param(
    [switch]$CpuOnly
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Push-Location $root

try {
    Write-Host "[1/3] 构建 frontend 镜像..." -ForegroundColor Cyan
    docker build -t muscriptor-gui-frontend ./web

    Write-Host "[2/3] 构建 backend 镜像..." -ForegroundColor Cyan
    docker build -t muscriptor-gui-backend ./backend

    Write-Host "[3/3] 构建 inference 镜像..." -ForegroundColor Cyan
    if ($CpuOnly) {
        docker build --build-arg TORCH_INDEX=https://download.pytorch.org/whl/cpu -t muscriptor-gui-inference ./inference
    } else {
        docker build -t muscriptor-gui-inference ./inference
    }

    Write-Host "全部构建完成。运行：docker compose up -d" -ForegroundColor Green
}
finally {
    Pop-Location
}
