@echo off
rem Same as Start-Lyrics-Overlay.vbs but keeps a console open so you can see errors.
powershell.exe -NoProfile -ExecutionPolicy Bypass -STA -File "%~dp0Lyrics-Overlay.ps1"
pause
