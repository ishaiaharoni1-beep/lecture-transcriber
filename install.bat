@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo ==========================================
echo   Lecture Transcriber - Windows Setup
echo ==========================================
echo.

where node >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Node.js is not installed or not in PATH.
  echo Please install Node.js LTS from https://nodejs.org/ and run this script again.
  pause
  exit /b 1
)

echo Installing npm dependencies...
call npm install
if errorlevel 1 (
  echo [ERROR] npm install failed.
  pause
  exit /b 1
)

if not exist ".env" (
  copy ".env.example" ".env" >nul
  echo.
  echo Created .env from .env.example.
  echo Opening .env in Notepad - please paste your GEMINI_API_KEY and set WATCH_DIR.
  start "" notepad.exe ".env"
) else (
  echo .env already exists. Skipping creation.
)

echo.
echo Setup complete!
echo - Double-click settings.vbs to configure your API key and watch folder.
echo - Double-click start_transcriber.vbs (or start.bat) to start silently in the System Tray.
echo - Run start_console.bat to test in a visible console window.
echo - Run install_autostart.bat to run silently on Windows startup.
pause
