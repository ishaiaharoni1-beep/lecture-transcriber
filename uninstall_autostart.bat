@echo off
chcp 65001 >nul

set "SHORTCUT=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\LectureTranscriber.lnk"

if exist "%SHORTCUT%" (
  del "%SHORTCUT%"
  echo Removed Startup shortcut: %SHORTCUT%
) else (
  echo Startup shortcut was not found.
)

echo Note: If a background node.exe process is currently running, you can stop it from Task Manager.
pause
