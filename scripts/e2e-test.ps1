# 后端 API 端到端测试（配合 scripts/mock_inference.py）
param([string]$Base = "http://127.0.0.1:18000")
$ErrorActionPreference = "Stop"

function Ok($msg) { Write-Host "  PASS  $msg" -ForegroundColor Green }
function Fail($msg) { Write-Host "  FAIL  $msg" -ForegroundColor Red }

Write-Host "== 1. health / instruments =="
$h = Invoke-RestMethod "$Base/api/v1/health"
if ($h.status -eq "ok" -and $h.inference.status -eq "ok") { Ok "health: backend ok + inference $($h.inference.model)/$($h.inference.device)" } else { Fail "health: $($h | ConvertTo-Json -Compress)" }

$inst = Invoke-RestMethod "$Base/api/v1/instruments"
if ($inst.instruments.Count -gt 0) { Ok "instruments: $($inst.instruments.Count) 个" } else { Fail "instruments empty" }

Write-Host "== 2. 创建任务（上传音频） =="
$wav = "E:\muscriptor-gui\_test.wav"
if (-not (Test-Path $wav)) {
    # 生成 2 秒 440Hz 测试音频
    $py = if ($env:MIMO_PYTHON) { $env:MIMO_PYTHON } else { "python" }
    & $py -c @"
import struct, math
sr = 22050
samples = [int(12000 * math.sin(2 * math.pi * 440 * t / sr)) for t in range(sr * 2)]
data = b''.join(struct.pack('<h', s) for s in samples)
hdr = b'RIFF' + struct.pack('<I', 36 + len(data)) + b'WAVEfmt ' + struct.pack('<IHHIIHH', 16, 1, 1, sr, sr * 2, 2, 16) + b'data' + struct.pack('<I', len(data))
open(r'E:\muscriptor-gui\_test.wav', 'wb').write(hdr + data)
"@
}
Add-Type -AssemblyName System.Net.Http
$hc = New-Object System.Net.Http.HttpClient
$mp = New-Object System.Net.Http.MultipartFormDataContent
$fs = [System.IO.File]::OpenRead($wav)
$fileContent = New-Object System.Net.Http.StreamContent($fs)
$fileContent.Headers.ContentType = [System.Net.Http.Headers.MediaTypeHeaderValue]::Parse("audio/wav")
$mp.Add($fileContent, "file", "test.wav")
$mp.Add((New-Object System.Net.Http.StringContent("best-effort")), "detect_tempo")
$respTask = $hc.PostAsync("$Base/api/v1/jobs", $mp)
$respTask.Wait()
$jobJson = $respTask.Result.Content.ReadAsStringAsync().Result
$fs.Close()
$job = $jobJson | ConvertFrom-Json
if ($job.job_id) { Ok "job created: $($job.job_id) ($($job.status))" } else { Fail "no job_id: $jobJson" }
$jid = $job.job_id

Write-Host "== 3. SSE 事件流 =="
$events = @()
$req = [System.Net.HttpWebRequest]::Create("$Base/api/v1/jobs/$jid/events")
$req.Method = "GET"
$req.Timeout = 30000
$resp = $req.GetResponse()
$reader = New-Object System.IO.StreamReader($resp.GetResponseStream())
$deadline = (Get-Date).AddSeconds(25)
while ((Get-Date) -lt $deadline) {
    $line = $reader.ReadLine()
    if ($null -eq $line) { break }
    if ($line.StartsWith("data: ")) {
        $ev = ($line.Substring(6) | ConvertFrom-Json)
        $events += $ev
        if ($ev.type -eq "transcription_complete" -or $ev.type -eq "job_error") { break }
    }
}
$reader.Close(); $resp.Close()
$kinds = ($events | ForEach-Object { $_.type }) -join ","
if ($events.Count -ge 5 -and ($events | Where-Object { $_.type -eq "start" }) -and ($events | Where-Object { $_.type -eq "transcription_complete" })) {
    Ok "SSE: $($events.Count) 事件 [$kinds]"
} else { Fail "SSE: 只有 [$kinds]" }

Write-Host "== 4. 任务终态 =="
$done = Invoke-RestMethod "$Base/api/v1/jobs/$jid"
if ($done.status -eq "done" -and $done.notes.Count -eq 3) {
    Ok "job done: $($done.notes.Count) 音符, grid bpm=$($done.beat_grid.bpm)"
} else { Fail "job state: status=$($done.status) notes=$($done.notes.Count)" }

Write-Host "== 5. 下载 MIDI =="
$midi = Invoke-WebRequest "$Base/api/v1/jobs/$jid/midi" -UseBasicParsing
$bytes = $midi.Content
if ([System.Text.Encoding]::ASCII.GetString($bytes[0..3]) -eq "MThd") {
    Ok "MIDI: $($bytes.Length) 字节, header MThd"
} else { Fail "MIDI: 头部不是 MThd" }

Write-Host "== 6. 导出（量化选项） =="
$body = @{ options = @{ quantize = $true; strength = 1.0; beat_scale = 1; fill_gaps = 0; trim_leading_bars = $false } } | ConvertTo-Json -Depth 5
$exp = Invoke-WebRequest -Uri "$Base/api/v1/jobs/$jid/export" -Method Post -ContentType "application/json" -Body $body -UseBasicParsing
if ([System.Text.Encoding]::ASCII.GetString($exp.Content[0..3]) -eq "MThd") { Ok "export: $($exp.Content.Length) 字节 MIDI" } else { Fail "export: bad bytes" }

Write-Host "== 7. 乐谱 =="
try {
    $sheets = Invoke-WebRequest -Uri "$Base/api/v1/jobs/$jid/sheets?quantized=true" -Method Post -UseBasicParsing
    if ($sheets.Content.Length -gt 0) { Ok "sheets: $($sheets.Content.Length) 字节 zip" } else { Fail "sheets empty" }
} catch { Fail "sheets: $($_.Exception.Message)" }

Write-Host "== 8. 任务列表 =="
$jobs = Invoke-RestMethod "$Base/api/v1/jobs"
if ($jobs.jobs.Count -ge 1) { Ok "jobs list: $($jobs.jobs.Count) 条" } else { Fail "jobs list empty" }

Write-Host "完成。"
