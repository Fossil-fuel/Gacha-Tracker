@echo off
setlocal
cd /d "%~dp0"
set "PORT=4000"
set "URL=http://127.0.0.1:%PORT%/"

for /f "tokens=5" %%P in ('netstat -ano ^| findstr /R /C:"127.0.0.1:%PORT% .*LISTENING"') do (
  echo Closing Gacha Tracker hub...
  taskkill /PID %%P /T /F >nul 2>&1
  echo Hub closed.
  timeout /t 2 >nul
  exit /b 0
)

echo Starting Gacha Tracker hub...
start "Gacha Tracker Hub" /min cmd /c "npm run dev"
timeout /t 2 >nul
start "" "%URL%"
echo Hub is open at %URL%
echo Run this file again to close it.
timeout /t 2 >nul
exit /b 0
