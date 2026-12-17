@echo off
chcp 65001 >nul
cd /d "%~dp0"

powershell -NoProfile -Command "$envLines = Get-Content '.env' -ErrorAction SilentlyContinue; $watchLine = $envLines | Where-Object { $_ -match '^WATCH_DIR=' } | Select-Object -First 1; $watchDir = if ($watchLine) { $watchLine.Substring(10).Trim() } else { '.\inbox' }; $statusFile = Join-Path $watchDir '_סטטוס_תמלול.txt'; while ($true) { Clear-Host; if (Test-Path $statusFile) { Get-Content -Encoding UTF8 $statusFile } else { Write-Host 'ממתין לתחילת תמלול... (קובץ הסטטוס ייווצר ברגע שיתחיל עיבוד)' }; Write-Host ''; Write-Host '--- 8 שורות אחרונות מהלוג (Ctrl+C לסגירה) ---'; if (Test-Path 'watcher.log') { Get-Content -Encoding UTF8 -Tail 8 'watcher.log' }; Start-Sleep -Seconds 2 }"
