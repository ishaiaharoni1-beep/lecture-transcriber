@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo Starting Lecture Transcriber in console mode (press Ctrl+C to stop)...
node main.js
pause
