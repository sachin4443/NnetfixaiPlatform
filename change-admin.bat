@echo off
rem NETFIX AI - change the admin login email and password.
rem   change-admin.bat new@email.com NewPassword
cd /d "%~dp0"
set "NEW_EMAIL=%~1"
set "NEW_PASSWORD=%~2"
if "%NEW_EMAIL%"=="" set /p "NEW_EMAIL=New admin email: "
if "%NEW_PASSWORD%"=="" set /p "NEW_PASSWORD=New admin password (min 8 characters): "

node scripts\change-admin.mjs "--email=%NEW_EMAIL%" "--password=%NEW_PASSWORD%"
if errorlevel 1 (
  echo.
  echo CHANGE FAILED - nothing was changed.
  pause
  exit /b 1
)

rem The app reads the admin email at start: restart the service.
sc query VantaCoreAI >nul 2>&1
if errorlevel 1 (
  echo.
  echo No VantaCoreAI service found. Restart the app yourself to apply the change.
  pause
  exit /b 0
)
net session >nul 2>&1
if errorlevel 1 (
  echo.
  echo Login changed, but restarting the service needs administrator rights.
  echo Run this as administrator:  powershell -Command "Restart-Service VantaCoreAI -Force"
  pause
  exit /b 0
)
echo.
echo Restarting the VantaCoreAI service...
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "Restart-Service VantaCoreAI -Force; for ($i=0; $i -lt 30; $i++) { try { if ((Invoke-WebRequest 'http://127.0.0.1:3010/sign-in' -UseBasicParsing -TimeoutSec 5).StatusCode -eq 200) { Write-Host 'App is back up on http://127.0.0.1:3010'; exit 0 } } catch {} ; Start-Sleep 2 }; Write-Host 'App did not answer after the restart. Check C:\VantaCoreAI-Data\logs'; exit 1"
if errorlevel 1 (
  pause
  exit /b 1
)
echo.
echo Done. Sign in with %NEW_EMAIL%
pause
