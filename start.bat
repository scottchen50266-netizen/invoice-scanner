@echo off
rem Start the local server. Then open the URL shown below on your phone.
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\serve.ps1" -Port 8000
pause
