@echo off
set "ST=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"
> "%ST%\MaryJaneAssistance.vbs" echo CreateObject("WScript.Shell").Run "wscript.exe ""%~dp0run-hidden.vbs""", 0, False
echo Done. The system will start by itself in the background whenever you turn on this computer and log in to Windows.
echo Do not move this folder afterwards. If you move it, run this file again.
echo To remove auto-start, double-click remove-auto-start.bat
pause
