@echo off
rem NETFIX AI - publish on IIS with HTTPS for vantacoreai.in. Double-click this file.
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\deploy-iis.ps1" %*
if errorlevel 1 pause
