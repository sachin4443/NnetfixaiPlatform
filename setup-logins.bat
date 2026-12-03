@echo off
rem NETFIX AI - set the two logins:
rem   Super administrator : manjesh3@gmail.com / vohm@123
rem   Administrator       : grk@marggroup.com  / Superadmin123
rem Existing data is kept; old sessions are signed out. Run as administrator.
cd /d "%~dp0"

echo.
echo [1/2] Super administrator
node scripts\change-admin.mjs "--email=manjesh3@gmail.com" "--password=vohm@123" "--name=Super Administrator"
if errorlevel 1 goto failed

echo.
echo [2/2] Administrator
node scripts\set-user.mjs "--email=grk@marggroup.com" "--password=Superadmin123" "--role=Administrator" "--name=Administrator"
if errorlevel 1 goto failed

rem The app reads the super admin email at start: restart the service.
sc query VantaCoreAI >nul 2>&1
if errorlevel 1 goto done
net session >nul 2>&1
if errorlevel 1 (
  echo.
  echo Logins changed, but restarting the service needs administrator rights.
  echo Run as administrator:  powershell -Command "Restart-Service VantaCoreAI -Force"
  pause
  exit /b 0
)
echo.
echo Restarting the VantaCoreAI service...
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "Restart-Service VantaCoreAI -Force; for ($i=0; $i -lt 30; $i++) { try { if ((Invoke-WebRequest 'http://127.0.0.1:3010/sign-in' -UseBasicParsing -TimeoutSec 5).StatusCode -eq 200) { Write-Host 'App is back up on http://127.0.0.1:3010'; exit 0 } } catch {} ; Start-Sleep 2 }; Write-Host 'App did not answer after the restart. Check C:\VantaCoreAI-Data\logs'; exit 1"
if errorlevel 1 goto failed

:done
echo.
echo Done.
echo   Super administrator : manjesh3@gmail.com / vohm@123
echo   Administrator       : grk@marggroup.com  / Superadmin123
pause
exit /b 0

:failed
echo.
echo FAILED - see the message above.
pause
exit /b 1
