# 从 ModelScope（国内 CDN）预下载 muscriptor 权重到 ./data/models/<size>/
# 用法：powershell -File scripts/download-weights.ps1 [large|medium|small]
param([string]$Size = "large")

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$dir = Join-Path $root "data\models\$Size"
New-Item -ItemType Directory -Force -Path $dir | Out-Null

$repo = "MuScriptor/muscriptor-$Size"
$base = "https://modelscope.cn/models/$repo/resolve/master"

foreach ($f in @("model.safetensors", "config.json")) {
    $out = Join-Path $dir $f
    if ((Test-Path $out) -and ((Get-Item $out).Length -gt 1024)) {
        Write-Host "已存在: $f" -ForegroundColor Yellow
        continue
    }
    Write-Host "下载 $f -> $dir" -ForegroundColor Cyan
    curl.exe -L --retry 5 --retry-delay 3 -o $out "$base/$f"
    if ($LASTEXITCODE -ne 0) { throw "下载失败: $f" }
}

Write-Host "完成。权重目录: $dir" -ForegroundColor Green
Write-Host "在 .env 里设置 MUSCRIPTOR_MODEL=$dir\model.safetensors 即可离线加载" -ForegroundColor Green
