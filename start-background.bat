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
netstat -ano | findstr ":3000" | findstr "LISTENING" >nul
if errorlevel 1 (
  echo Starting the system in the background...
  wscript "%~dp0run-hidden.vbs"
  ping -n 4 127.0.0.1 >nul
) else (
  echo The system is already running.
)
start http://localhost:3000
start http://localhost:3000/admin
echo.
echo The system is now running in the background. YOU CAN CLOSE THIS WINDOW.
echo It will keep running even after you close this window.
echo To stop it, double-click stop.bat
pause
