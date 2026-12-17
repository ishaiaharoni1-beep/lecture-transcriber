@echo off
chcp 65001 >nul
cd /d "%~dp0"

powershell -NoProfile -Command "$envLines = Get-Content '.env' -ErrorAction SilentlyContinue; $watchLine = $envLines | Where-Object { $_ -match '^WATCH_DIR=' } | Select-Object -First 1; $watchDir = if ($watchLine) { $watchLine.Substring(10).Trim() } else { '.\inbox' }; $statusFile = Join-Path $watchDir '_transcription_status.txt'; while ($true) { Clear-Host; if (Test-Path $statusFile) { Get-Content -Encoding UTF8 $statusFile } else { Write-Host 'Waiting for transcription to start...' }; Write-Host ''; Write-Host '--- Last 8 log lines (Ctrl+C to close) ---'; if (Test-Path 'watcher.log') { Get-Content -Encoding UTF8 -Tail 8 'watcher.log' }; Start-Sleep -Seconds 2 }"
