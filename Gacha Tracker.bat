@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 (
  echo Node.js is required. Install Node.js 18 or newer, then run this file again.
  pause
  exit /b 1
)
if not exist "node_modules\electron\package.json" (
  echo Installing the desktop app. This can take a minute the first time...
  call npm install
  if errorlevel 1 (
    echo Install failed.
    pause
    exit /b 1
  )
)
echo Opening Gacha Tracker...
call npm run app
exit /b 0
