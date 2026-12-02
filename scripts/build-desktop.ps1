# 构建 Wails 桌面应用 + NSIS 安装器（支持选择安装路径）
# 用法：powershell -File scripts/build-desktop.ps1
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot

Write-Host "[1/3] 构建前端（desktop 模式，API 指向进程内后端）..." -ForegroundColor Cyan
Push-Location "$root\web"
npm run build:desktop
Pop-Location

Write-Host "[2/3] 同步前端产物到 desktop/frontend/dist..." -ForegroundColor Cyan
$dist = "$root\desktop\frontend\dist"
if (Test-Path $dist) { Remove-Item "$dist\*" -Recurse -Force }
Copy-Item "$root\web\dist\*" $dist -Recurse -Force

Write-Host "[3/3] wails build（生成 exe + NSIS 安装器）..." -ForegroundColor Cyan
Push-Location "$root\desktop"
$wails = "$env:USERPROFILE\go\bin\wails.exe"
& $wails build -s -skipbindings -nsis -clean
Pop-Location

Write-Host "完成。产物在 desktop/build/bin/：" -ForegroundColor Green
Get-ChildItem "$root\desktop\build\bin" | ForEach-Object { Write-Host "  $($_.Name)" }
