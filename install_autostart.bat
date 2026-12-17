@echo off
chcp 65001 >nul
cd /d "%~dp0"

set "STARTUP_DIR=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"
set "SHORTCUT=%STARTUP_DIR%\LectureTranscriber.lnk"
set "TARGET=%~dp0start_tray.vbs"
set "APP_DIR=%~dp0"

powershell -NoProfile -Command "$ws = New-Object -ComObject WScript.Shell; $s = $ws.CreateShortcut($env:SHORTCUT); $s.TargetPath = 'wscript.exe'; $s.Arguments = '\"' + $env:TARGET + '\" --silent'; $s.WorkingDirectory = $env:APP_DIR; $s.Description = 'Automatic Lecture Transcriber (Silent Autostart)'; $s.Save()"

if errorlevel 1 (
  echo [ERROR] Failed to create Startup shortcut.
  pause
  exit /b 1
)

echo Autostart installed! (Silent mode - no CMD window, auto-sleeps after 60 min idle)
echo Shortcut created at: %SHORTCUT%
echo.
echo Starting the System Tray service now...
wscript.exe "%TARGET%"
echo Done!
pause
