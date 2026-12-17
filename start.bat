@echo off
cd /d "%~dp0"
if not exist "node_modules" (
  call npm install
)
wscript.exe "%~dp0start_tray.vbs"
exit /b 0
