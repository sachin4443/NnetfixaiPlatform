@echo off
rem NETFIX AI - start the app (after setup-windows.bat has run once).
cd /d "%~dp0"
if not exist node_modules (
  echo Run setup-windows.bat first.
  pause
  exit /b 1
)
echo Starting NETFIX AI at http://localhost:3000 ...
start "" cmd /c "timeout /t 20 /nobreak >nul & start http://localhost:3000"
call pnpm db:migrate
call pnpm dev
pause
