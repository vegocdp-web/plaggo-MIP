@echo off
cd /d "%~dp0"
echo Iniciando Plaggo MIP en http://localhost:8080 ...
start "" "http://localhost:8080"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0iniciar-servidor.ps1" -Port 8080
pause
