@echo off
title Virtual Government Assistant
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed on this computer yet.
  echo Please download and install it from https://nodejs.org  - choose the LTS version.
  echo Then double-click this file again.
  start https://nodejs.org
  pause
  exit /b
)
echo Starting the system... Do not close this window while you are using it.
echo.
start "" cmd /c "ping -n 4 127.0.0.1 >nul && start http://localhost:3000 && start http://localhost:3000/admin"
node server.js
echo.
echo The server has stopped. If you see an error above, take a screenshot of it.
pause
