<#
  NETFIX AI - publish on IIS with HTTPS (Windows Server)

  Run by double-clicking deploy-iis.bat in the project folder.

    0. Checks for an existing healthy deployment (service Running, build
       present, app answers 200). If found, the app, its build and the
       database are left untouched (steps 1 and 3 are skipped) unless
       -Rebuild is given.
    1. Runs setup-windows.ps1 (Node.js, pnpm, pgvector, database, tables,
       admin only if missing)
    2. Writes production settings into .env.local (https://<domain>)
    3. pnpm build (production build)
    4. Installs or updates the Windows service "VantaCoreAI" (WinSW) that runs
       the app on http://127.0.0.1:<AppPort>: an existing service is never
       uninstalled, its XML is updated and it is restarted; new installs fall
       back to a Task Scheduler startup task if a service is not possible.
       Verifies service state, Automatic start and app health.
    5. Detects IIS URL Rewrite and ARR 3.0 and installs them only when missing
       (MSI logs in C:\VantaCoreAI-Data\logs, exit codes and reboots handled)
    6. Creates/updates the IIS site "VantaCoreAI" (bindings: domain + www)
       as a reverse proxy to the service
    7. Requests a Let's Encrypt certificate with win-acme, adds the https
       bindings, and switches on http -> https redirect

  Safe to run again at any time. After a code update run:
    deploy-iis.bat -Rebuild
  A full log of every run is written to C:\VantaCoreAI-Data\logs\deploy-*.log

  Parameters (defaults are for this server):
    -Domain vantacoreai.in  -AppPort 3010  -PgPort 5432  -Rebuild
    -WacsPath "C:\Users\Administrator\Downloads\win-acme.v2.2.9.1701.x64.pluggable"
    -CertEmail <email for Let's Encrypt expiry notices>   -SkipSsl
#>
[CmdletBinding()]
param(
  [string]$Domain = 'vantacoreai.in',
  [string]$ExpectedIp = '103.14.120.208',
  [int]$AppPort = 3010,
  [int]$PgPort = 5432,
  [string]$PgPassword = 'root@123',
  [string]$SiteName = 'VantaCoreAI',
  [string]$SitePath = 'C:\Websites\vantacoreai',
  [string]$DataDir = 'C:\VantaCoreAI-Data',
  [string]$WacsPath = 'C:\Users\Administrator\Downloads\win-acme.v2.2.9.1701.x64.pluggable',
  [string]$CertEmail = 'ssharma7650@gmail.com',
  [switch]$SkipSsl,
  [switch]$Rebuild
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$ProjectRoot = Split-Path -Parent $PSScriptRoot
Set-Location $ProjectRoot
$ServiceId = 'VantaCoreAI'
$WwwDomain = "www.$Domain"

function Step($text) { Write-Host ''; Write-Host "==> $text" -ForegroundColor Cyan }
function Ok($text) { Write-Host "    OK  $text" -ForegroundColor Green }
function Warn($text) { Write-Host "    !!  $text" -ForegroundColor Yellow }
$script:transcriptOn = $false
function Stop-Log {
  if ($script:transcriptOn) {
    $script:transcriptOn = $false
    try { Stop-Transcript | Out-Null } catch { }
  }
}
function Fail($text) {
  Write-Host ''
  Write-Host "DEPLOY FAILED: $text" -ForegroundColor Red
  if ($script:deployLog) { Write-Host "Full log: $($script:deployLog)" -ForegroundColor Red }
  Write-Host ''
  Stop-Log
  Read-Host 'Press Enter to close'
  exit 1
}
trap { Fail $_.Exception.Message }

function Refresh-Path {
  $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
}
function Download($url, $target) {
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  Write-Host "    Downloading $url"
  Invoke-WebRequest -Uri $url -OutFile $target -UseBasicParsing
}
function Set-EnvValue([string]$file, [string]$key, [string]$value) {
  # Returns $true when the file was changed.
  $text = ''
  if (Test-Path $file) { $text = [IO.File]::ReadAllText($file) }
  $line = "$key=$value"
  $pattern = '(?m)^' + [Regex]::Escape($key) + '=(.*?)\r?$'
  $match = [Regex]::Match($text, $pattern)
  if ($match.Success) {
    if ($match.Groups[1].Value -eq $value) { return $false }
    $text = [Regex]::Replace($text, '(?m)^' + [Regex]::Escape($key) + '=.*?(?=\r?$)', $line.Replace('$', '$$'))
  } else {
    if ($text.Length -gt 0 -and -not $text.EndsWith("`n")) { $text += "`r`n" }
    $text += "$line`r`n"
  }
  [IO.File]::WriteAllText($file, $text, (New-Object Text.UTF8Encoding($false)))
  return $true
}
function Run-Native([string]$exe, [string[]]$arguments) {
  $ErrorActionPreference = 'Continue'
  & $exe @arguments
  return $LASTEXITCODE
}

# ---------------------------------------------------------------- admin rights
$identity = [Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
if (-not $identity.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  Write-Host 'Administrator rights are needed. Restarting as administrator...'
  $argList = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$PSCommandPath`"")
  foreach ($key in $PSBoundParameters.Keys) {
    $value = $PSBoundParameters[$key]
    if ($value -is [switch]) { if ($value.IsPresent) { $argList += "-$key" } }
    else { $argList += "-$key"; $argList += "`"$value`"" }
  }
  Start-Process powershell.exe -Verb RunAs -ArgumentList $argList
  exit 0
}

Write-Host '==================================================' -ForegroundColor Cyan
Write-Host "   NETFIX AI - IIS deployment for https://$Domain" -ForegroundColor Cyan
Write-Host '==================================================' -ForegroundColor Cyan
Write-Host "Project folder: $ProjectRoot"
Write-Host '(Keep the project in this folder - the Windows service runs from here.)'

$serviceDir = Join-Path $ProjectRoot 'deploy\service'
$serviceExe = Join-Path $serviceDir "$ServiceId.exe"
$serviceXml = Join-Path $serviceDir "$ServiceId.xml"
$nextBin = Join-Path $ProjectRoot 'node_modules\next\dist\bin\next'
$logDir = Join-Path $DataDir 'logs'
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$script:deployLog = Join-Path $logDir ("deploy-" + (Get-Date -Format 'yyyyMMdd-HHmmss') + ".log")
try { Start-Transcript -Path $script:deployLog -Force | Out-Null; $script:transcriptOn = $true } catch { Warn "Could not start the log file: $($_.Exception.Message)" }
Write-Host "Log file: $($script:deployLog)"

function Wait-ServiceStatus([string]$name, [string]$status, [int]$seconds) {
  for ($i = 0; $i -lt $seconds; $i++) {
    $svc = Get-Service -Name $name -ErrorAction SilentlyContinue
    if ($svc -and $svc.Status.ToString() -eq $status) { return $true }
    Start-Sleep -Seconds 1
  }
  return $false
}
function Stop-StrayAppProcesses {
  Get-CimInstance Win32_Process -Filter "Name='node.exe' OR Name='cmd.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -and ($_.CommandLine -like "*next*start -p $AppPort*" -or $_.CommandLine -like '*run-app.cmd*') } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
}
function Stop-App {
  # Stops the app whether it runs as the Windows service or as the fallback startup task.
  $svc = Get-Service -Name $ServiceId -ErrorAction SilentlyContinue
  if ($svc -and $svc.Status -ne 'Stopped') {
    Stop-Service -Name $ServiceId -Force -ErrorAction SilentlyContinue
    if (-not (Wait-ServiceStatus $ServiceId 'Stopped' 60)) { Fail "Service $ServiceId did not stop within 60 seconds." }
  }
  if (Get-ScheduledTask -TaskName $ServiceId -ErrorAction SilentlyContinue) {
    Stop-ScheduledTask -TaskName $ServiceId -ErrorAction SilentlyContinue
  }
  Stop-StrayAppProcesses
}
function Test-AppHealth([int]$attempts) {
  for ($i = 0; $i -lt $attempts; $i++) {
    try {
      $r = Invoke-WebRequest -Uri "http://127.0.0.1:$AppPort/sign-in" -UseBasicParsing -TimeoutSec 5
      if ($r.StatusCode -eq 200) { return $true }
    } catch { }
    Start-Sleep -Seconds 2
  }
  return $false
}

# ---------------------------------------------------------------- 0. existing deployment?
Step 'Checking for an existing deployment'
$svcNow = Get-Service -Name $ServiceId -ErrorAction SilentlyContinue
$buildPresent = Test-Path (Join-Path $ProjectRoot '.next\BUILD_ID')
$alreadyHealthy = $false
if ($svcNow -and $svcNow.Status -eq 'Running' -and $buildPresent) { $alreadyHealthy = Test-AppHealth 3 }
if ($svcNow) { Write-Host "    Service $ServiceId : $($svcNow.Status)" } else { Write-Host "    Service $ServiceId : not installed" }
Write-Host "    Production build  : $(if ($buildPresent) { 'present' } else { 'missing' })"
Write-Host "    App health (3010) : $(if ($alreadyHealthy) { 'HTTP 200' } else { 'not answering' })"
$fullDeploy = $Rebuild -or -not $alreadyHealthy
if ($fullDeploy) {
  if ($Rebuild) { Ok 'Full deploy requested (-Rebuild): setup, build and service restart' }
  else { Ok 'No healthy deployment found: running the full deploy' }
} else {
  Ok 'Healthy deployment found: the app, its build and the database are left unchanged'
  Write-Host '    (After code changes run: deploy-iis.bat -Rebuild)'
}

# ---------------------------------------------------------------- 1. base setup
if ($fullDeploy) {
  Step 'Base setup: Node.js, pnpm, pgvector, database, tables, admin (if missing)'
  & (Join-Path $PSScriptRoot 'setup-windows.ps1') -PgPort $PgPort -PgPassword $PgPassword -NoStart -Unattended
  if ($LASTEXITCODE -ne 0) { Fail 'Base setup failed (see messages above).' }
  Refresh-Path
  Ok 'Base setup complete'
} else {
  Step 'Base setup skipped (database and packages already working)'
}

# ---------------------------------------------------------------- 2. production env
Step 'Checking production settings in .env.local'
$envFile = Join-Path $ProjectRoot '.env.local'
if (-not (Test-Path $envFile)) { Fail ".env.local not found in $ProjectRoot. Run deploy-iis.bat -Rebuild (or setup-windows.bat) first." }
New-Item -ItemType Directory -Force -Path (Join-Path $DataDir 'storage') | Out-Null
$envChanged = $false
$envWanted = [ordered]@{
  'BETTER_AUTH_URL' = "https://$Domain"
  'TRUSTED_ORIGINS' = "https://$WwwDomain"
  'APP_ORIGIN'      = "https://$Domain,https://$WwwDomain"
  'STORAGE_DIR'     = (Join-Path $DataDir 'storage')
}
foreach ($k in $envWanted.Keys) {
  if (Set-EnvValue $envFile $k $envWanted[$k]) { $envChanged = $true; Write-Host "    updated $k" }
}
if ($envChanged) { Ok "Production settings updated (BETTER_AUTH_URL=https://$Domain); the service will be restarted" }
else { Ok 'Production settings already correct' }

# ---------------------------------------------------------------- 3. stop app + build
$buildLog = Join-Path $logDir 'build.log'
function Invoke-Build([string[]]$extra) {
  # cmd captures stdout+stderr into the log; the log is printed afterwards so
  # the real error is always visible (PowerShell 5.1 can hide native stderr).
  $argText = (@('exec', 'next', 'build') + $extra) -join ' '
  & cmd.exe /c "pnpm $argText > `"$buildLog`" 2>&1"
  $exitCode = $LASTEXITCODE
  Get-Content $buildLog | Select-Object -Last 60 | ForEach-Object { Write-Host "    $_" }
  return $exitCode
}
if ($fullDeploy) {
  Step 'Stopping the running app (if any) for rebuild'
  Stop-App
  Ok 'App stopped'

  Step 'Building the production app (pnpm build, 2-5 minutes)'
  $code = Invoke-Build @()
  if ($code -ne 0) {
    Warn "Turbopack build failed (exit code $code). Retrying with the webpack builder..."
    if (Test-Path (Join-Path $ProjectRoot '.next')) { Remove-Item (Join-Path $ProjectRoot '.next') -Recurse -Force }
    $code = Invoke-Build @('--webpack')
  }
  if ($code -ne 0) {
    # Bring the service back so the old state is not left stopped.
    if (Get-Service -Name $ServiceId -ErrorAction SilentlyContinue) { Start-Service -Name $ServiceId -ErrorAction SilentlyContinue }
    Fail "Build failed (exit code $code). Full log: $buildLog"
  }
  Ok 'Build complete'
} else {
  Step 'Build skipped (existing production build is serving the app)'
}

# ---------------------------------------------------------------- 4. Windows service
Step "Windows service $ServiceId (WinSW)"
New-Item -ItemType Directory -Force -Path $serviceDir | Out-Null
$nodeExe = (Get-Command node).Source
if (-not (Test-Path $nextBin)) { Fail "Next.js not found at $nextBin" }

function Invoke-WinSW([string]$command) {
  # Only commands every WinSW 2.x build supports are used: install, start, stop,
  # stopwait, restart, status, uninstall. Output goes to the console and a log.
  $out = Join-Path $logDir "winsw-$command.log"
  & cmd.exe /c "`"$serviceExe`" $command > `"$out`" 2>&1"
  $exitCode = $LASTEXITCODE
  if (Test-Path $out) { Get-Content $out | ForEach-Object { Write-Host "    winsw> $_" } }
  return $exitCode
}
function Invoke-Sc([string[]]$arguments) {
  $ErrorActionPreference = 'Continue'
  $output = & sc.exe @arguments 2>&1
  $exitCode = $LASTEXITCODE
  if ($exitCode -ne 0) { Write-Host "    sc.exe $($arguments -join ' ') -> exit $exitCode : $($output | Out-String)" }
  return $exitCode
}

# --- service definition (WinSW reads this XML every time the service starts,
#     so changes take effect on the next start without reinstalling)
$pgService = Get-Service -Name 'postgresql*' -ErrorAction SilentlyContinue | Select-Object -First 1
$esc = { param($v) [Security.SecurityElement]::Escape([string]$v) }
$xml = @"
<service>
  <id>$ServiceId</id>
  <name>VantaCoreAI (NETFIX AI web app)</name>
  <description>Next.js app for https://$Domain on http://127.0.0.1:$AppPort, published through IIS.</description>
  <executable>$(& $esc $nodeExe)</executable>
  <arguments>"$(& $esc $nextBin)" start -p $AppPort -H 127.0.0.1</arguments>
  <workingdirectory>$(& $esc $ProjectRoot)</workingdirectory>
  <env name="NODE_ENV" value="production" />
  <startmode>Automatic</startmode>
  <onfailure action="restart" delay="10 sec" />
  <onfailure action="restart" delay="30 sec" />
  <resetfailure>1 hour</resetfailure>
  <stoptimeout>30 sec</stoptimeout>
  <logpath>$(& $esc $logDir)</logpath>
  <log mode="roll-by-size">
    <sizeThreshold>10240</sizeThreshold>
    <keepFiles>8</keepFiles>
  </log>
</service>
"@
$xmlBackup = "$serviceXml.bak"
$xmlChanged = $true
if (Test-Path $serviceXml) {
  if (-not $fullDeploy) {
    # Working service: keep its XML exactly as it is.
    $xmlChanged = $false
  } else {
    $xmlChanged = ([IO.File]::ReadAllText($serviceXml).Trim() -ne $xml.Trim())
    if ($xmlChanged) { Copy-Item $serviceXml $xmlBackup -Force }
  }
}
if ($xmlChanged) {
  [IO.File]::WriteAllText($serviceXml, $xml, (New-Object Text.UTF8Encoding($false)))
  Ok "Service configuration written: $serviceXml"
} else {
  Ok 'Service configuration unchanged'
}

$existingService = Get-CimInstance Win32_Service -Filter "Name='$ServiceId'" -ErrorAction SilentlyContinue
$mode = 'service'

if ($existingService) {
  # ---- existing service: never uninstall; update in place and start
  Ok "Service exists (state: $($existingService.State), start mode: $($existingService.StartMode))"
  if ($existingService.PathName -notlike "*$serviceExe*") {
    Warn "Service binary is $($existingService.PathName) (expected $serviceExe). Leaving it as is."
  }
  if (-not (Test-Path $serviceExe)) { Fail "WinSW executable missing: $serviceExe. Restore it, then run again." }
} else {
  # ---- new service: install with WinSW, or fall back to a startup task
  if (-not (Test-Path $serviceExe)) {
    try {
      Download 'https://github.com/winsw/winsw/releases/download/v2.12.0/WinSW.NET461.exe' $serviceExe
    } catch {
      Warn "WinSW download failed: $($_.Exception.Message)"
    }
  }
  $installed = $false
  if (Test-Path $serviceExe) {
    $code = Invoke-WinSW 'install'
    $installed = ($code -eq 0) -and [bool](Get-Service -Name $ServiceId -ErrorAction SilentlyContinue)
    if (-not $installed) { Warn "WinSW install failed (exit code $code)." }
  }
  if (-not $installed) {
    Warn 'Using a Task Scheduler startup task instead (starts at boot, restarts the app if it stops).'
    $mode = 'task'
    $runner = Join-Path $serviceDir 'run-app.cmd'
    $runnerText = @"
@echo off
rem Keeps the VantaCoreAI app running; started at boot by Task Scheduler.
cd /d "$ProjectRoot"
set NODE_ENV=production
:loop
"$nodeExe" "$nextBin" start -p $AppPort -H 127.0.0.1 >> "$logDir\app.log" 2>&1
timeout /t 5 /nobreak >nul
goto loop
"@
    [IO.File]::WriteAllText($runner, ($runnerText -replace "`r?`n", "`r`n"), (New-Object Text.ASCIIEncoding))
    $action = New-ScheduledTaskAction -Execute 'cmd.exe' -Argument "/c `"$runner`"" -WorkingDirectory $ProjectRoot
    $trigger = New-ScheduledTaskTrigger -AtStartup
    $principal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
    $settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
    Register-ScheduledTask -TaskName $ServiceId -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
    Start-ScheduledTask -TaskName $ServiceId
  }
}

if ($mode -eq 'service') {
  # Automatic (delayed) start, start after PostgreSQL, restart on crash.
  if ((Invoke-Sc @('config', $ServiceId, 'start=', 'delayed-auto')) -ne 0) { Fail 'Could not set the service to start automatically.' }
  if ($pgService) {
    if ((Invoke-Sc @('config', $ServiceId, 'depend=', $pgService.Name)) -ne 0) { Warn "Could not add dependency on $($pgService.Name)." }
  }
  Invoke-Sc @('failure', $ServiceId, 'reset=', '3600', 'actions=', 'restart/10000/restart/30000/restart/60000') | Out-Null

  # A startup task from an earlier fallback is no longer needed once the service runs.
  if (Get-ScheduledTask -TaskName $ServiceId -ErrorAction SilentlyContinue) {
    Stop-ScheduledTask -TaskName $ServiceId -ErrorAction SilentlyContinue
    Unregister-ScheduledTask -TaskName $ServiceId -Confirm:$false
    Ok 'Removed the old Task Scheduler fallback task'
  }

  # WinSW has no "refresh": it re-reads its XML on every start, so a restart
  # applies a changed XML or .env.local. A running, unchanged service is left alone.
  $svcState = (Get-Service -Name $ServiceId).Status
  if ($svcState -eq 'Running') {
    if ($xmlChanged -or $envChanged) {
      Write-Host '    Restarting the service to apply the new configuration...'
      Restart-Service -Name $ServiceId -Force -ErrorAction SilentlyContinue
    } else {
      Ok 'Service already running - not restarted'
    }
  } else {
    # Only clear stray processes when the service is not running, otherwise
    # this would kill the service's own node.exe.
    Stop-StrayAppProcesses
    Write-Host "    Starting service (was $svcState)..."
    Start-Service -Name $ServiceId -ErrorAction SilentlyContinue
  }
  $running = Wait-ServiceStatus $ServiceId 'Running' 60
  $healthy = $running -and (Test-AppHealth 45)
  if (-not $healthy -and $xmlChanged -and (Test-Path $xmlBackup)) {
    Warn 'The app did not come up with the new configuration. Restoring the previous one...'
    Stop-Service -Name $ServiceId -Force -ErrorAction SilentlyContinue
    Wait-ServiceStatus $ServiceId 'Stopped' 60 | Out-Null
    Copy-Item $xmlBackup $serviceXml -Force
    Start-Service -Name $ServiceId -ErrorAction SilentlyContinue
    $running = Wait-ServiceStatus $ServiceId 'Running' 60
    $healthy = $running -and (Test-AppHealth 45)
    if ($healthy) { Fail "The new service configuration did not work; the previous one was restored and the app is running. Logs: $logDir" }
  }
  $svcInfo = Get-CimInstance Win32_Service -Filter "Name='$ServiceId'"
  Write-Host "    Service state: $($svcInfo.State), start mode: $($svcInfo.StartMode)"
  if ($svcInfo.State -ne 'Running') { Fail "Service $ServiceId is $($svcInfo.State), not Running. Logs: $logDir" }
  if ($svcInfo.StartMode -ne 'Auto') { Fail "Service $ServiceId start mode is $($svcInfo.StartMode), expected Auto." }
  if (-not $healthy) { Fail "Service is running but http://127.0.0.1:$AppPort/sign-in does not answer 200. Logs: $logDir" }
  Ok "Service $ServiceId Running, Automatic (delayed) start, app healthy on http://127.0.0.1:$AppPort"
} else {
  if (-not (Test-AppHealth 45)) { Fail "The app did not start on port $AppPort. Logs: $logDir\app.log" }
  Ok "App healthy on http://127.0.0.1:$AppPort (Task Scheduler task $ServiceId, starts at boot)"
}

# ---------------------------------------------------------------- 5. IIS modules
Step 'Checking IIS, URL Rewrite and Application Request Routing'
Import-Module WebAdministration
$inetsrv = Join-Path $env:windir 'System32\inetsrv'
$tmp = Join-Path $env:TEMP 'vantacoreai-iis'
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
$rebootNeeded = $false

function Test-GlobalModule([string]$name) {
  $mods = Get-WebConfiguration -PSPath 'MACHINE/WEBROOT/APPHOST' -Filter 'system.webServer/globalModules/add' -ErrorAction SilentlyContinue
  return [bool]($mods | Where-Object { $_.name -eq $name })
}
function Test-ConfigSection([string]$filter) {
  try { $null = Get-WebConfiguration -PSPath 'MACHINE/WEBROOT/APPHOST' -Filter $filter -ErrorAction Stop; return $true } catch { return $false }
}
function Get-InstalledProduct([string]$pattern) {
  $keys = @('HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*')
  return Get-ItemProperty $keys -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -like $pattern } | Select-Object -First 1
}
function Test-UrlRewrite {
  return (Test-Path (Join-Path $inetsrv 'rewrite.dll')) -and (Test-GlobalModule 'RewriteModule') -and (Test-ConfigSection 'system.webServer/rewrite/allowedServerVariables')
}
function Test-Arr {
  # ARR 3.0 lives in "%ProgramFiles%\IIS\Application Request Routing", not in inetsrv.
  $dll = Join-Path $env:ProgramFiles 'IIS\Application Request Routing\requestRouter.dll'
  return (Test-Path $dll) -and (Test-GlobalModule 'ApplicationRequestRouting') -and (Test-ConfigSection 'system.webServer/proxy')
}
function Wait-InstallerIdle {
  # Windows Installer allows one install at a time (e.g. an open "Repairing ..." window).
  for ($i = 0; $i -lt 180; $i++) {
    $busy = $false
    try { $m = [Threading.Mutex]::OpenExisting('Global\_MSIExecute'); $m.Dispose(); $busy = $true } catch { $busy = $false }
    if (-not $busy) { return }
    if ($i -eq 0) { Warn 'Another installation is running (Windows Installer is busy). Waiting for it to finish (max 15 minutes)...' }
    Start-Sleep -Seconds 5
  }
  Fail 'Windows Installer is still busy after 15 minutes. Close any open installer window and run again.'
}
function Install-Msi([string]$msiPath, [string]$label) {
  $msiLog = Join-Path $logDir ("msi-" + ($label -replace '[^A-Za-z0-9]', '') + ".log")
  for ($attempt = 1; $attempt -le 2; $attempt++) {
    Wait-InstallerIdle
    Write-Host "    Installing $label (log: $msiLog)..."
    $p = Start-Process msiexec.exe -ArgumentList "/i `"$msiPath`" /qn /norestart /l*v `"$msiLog`"" -Wait -PassThru
    $exitCode = $p.ExitCode
    Write-Host "    msiexec exit code: $exitCode"
    if ($exitCode -eq 0) { return }
    if ($exitCode -eq 3010 -or $exitCode -eq 1641) { $script:rebootNeeded = $true; return }
    if ($exitCode -eq 1638) { Warn "${label}: another version is already installed."; return }
    if ($exitCode -eq 1618 -and $attempt -eq 1) { Warn 'Windows Installer was busy; retrying...'; continue }
    Fail "$label installation failed (msiexec exit code $exitCode). Details: $msiLog"
  }
  Fail "$label installation failed: Windows Installer stayed busy. Details: $msiLog"
}
function Resolve-Msi([string[]]$localCandidates, [string]$url, [string]$fileName) {
  foreach ($candidate in $localCandidates) { if ($candidate -and (Test-Path $candidate)) { return $candidate } }
  $target = Join-Path $tmp $fileName
  Download $url $target
  return $target
}

# URL Rewrite: keep the existing installation; install only when missing.
if (Test-UrlRewrite) {
  $product = Get-InstalledProduct 'IIS URL Rewrite Module*'
  Ok "URL Rewrite already installed$(if ($product) { " ($($product.DisplayName) $($product.DisplayVersion))" })"
} else {
  $msi = Resolve-Msi @('C:\rewrite_amd64_en-US.msi', (Join-Path $env:USERPROFILE 'Downloads\rewrite_amd64_en-US.msi')) `
    'https://download.microsoft.com/download/1/2/8/128E2E22-C1B9-44A4-BE2A-5859ED1D4592/rewrite_amd64_en-US.msi' 'rewrite_amd64_en-US.msi'
  Install-Msi $msi 'IIS URL Rewrite'
  if (-not (Test-UrlRewrite)) {
    if ($rebootNeeded) { Fail 'URL Rewrite was installed but needs a Windows restart. Restart the server and run deploy-iis.bat again.' }
    Fail "URL Rewrite is still not active after installation. Details: $logDir"
  }
  Ok 'URL Rewrite installed'
}

# ARR 3.0: detect properly; install only when missing (no repair of a working install).
if (Test-Arr) {
  $product = Get-InstalledProduct 'Microsoft Application Request Routing*'
  Ok "Application Request Routing already installed$(if ($product) { " ($($product.DisplayName) $($product.DisplayVersion))" })"
} else {
  $product = Get-InstalledProduct 'Microsoft Application Request Routing*'
  if ($product) { Warn "$($product.DisplayName) is registered but its IIS module is not active; reinstalling it." }
  $msi = Resolve-Msi @('C:\requestRouter_amd64.msi', (Join-Path $env:USERPROFILE 'Downloads\requestRouter_amd64.msi')) `
    'https://download.microsoft.com/download/E/9/8/E9849D6A-020E-47E4-9FD0-A023E99B54EB/requestRouter_amd64.msi' 'requestRouter_amd64.msi'
  Install-Msi $msi 'Application Request Routing 3.0'
  if (-not (Test-Arr)) {
    if ($rebootNeeded) { Fail 'ARR was installed but needs a Windows restart. Restart the server and run deploy-iis.bat again.' }
    Fail "ARR is still not active after installation. Details: $logDir\msi-ApplicationRequestRouting30.log"
  }
  Ok 'Application Request Routing installed'
}
if ($rebootNeeded) { Warn 'An installer asked for a restart. Everything is active now; restart the server at a convenient time.' }

# Server-wide: allow proxying (only used by sites whose rules proxy), longer timeout for AI calls,
# and allow our rules to set the X-Forwarded-* headers.
Set-WebConfigurationProperty -PSPath 'MACHINE/WEBROOT/APPHOST' -Filter 'system.webServer/proxy' -Name 'enabled' -Value 'True'
Set-WebConfigurationProperty -PSPath 'MACHINE/WEBROOT/APPHOST' -Filter 'system.webServer/proxy' -Name 'timeout' -Value '00:05:00'
foreach ($var in @('HTTP_X_FORWARDED_PROTO', 'HTTP_X_FORWARDED_HOST')) {
  $present = Get-WebConfiguration -PSPath 'MACHINE/WEBROOT/APPHOST' -Filter "system.webServer/rewrite/allowedServerVariables/add[@name='$var']"
  if (-not $present) {
    Add-WebConfiguration -PSPath 'MACHINE/WEBROOT/APPHOST' -Filter 'system.webServer/rewrite/allowedServerVariables' -Value @{ name = $var }
  }
}
$proxyEnabled = (Get-WebConfigurationProperty -PSPath 'MACHINE/WEBROOT/APPHOST' -Filter 'system.webServer/proxy' -Name 'enabled').Value
if (-not $proxyEnabled) { Fail 'ARR proxy could not be enabled.' }
Ok 'ARR reverse proxy enabled (timeout 5 minutes, X-Forwarded headers allowed)'

# ---------------------------------------------------------------- 6. IIS site
Step "IIS site $SiteName"
New-Item -ItemType Directory -Force -Path $SitePath | Out-Null
$challengeDir = Join-Path $SitePath '.well-known\acme-challenge'
New-Item -ItemType Directory -Force -Path $challengeDir | Out-Null
# Let IIS serve the extension-less Let's Encrypt challenge files.
$challengeConfig = @'
<?xml version="1.0" encoding="UTF-8"?>
<configuration>
  <system.webServer>
    <staticContent>
      <remove fileExtension="." />
      <mimeMap fileExtension="." mimeType="text/plain" />
    </staticContent>
    <handlers>
      <clear />
      <add name="StaticFile" path="*" verb="*" modules="StaticFileModule" resourceType="Either" requireAccess="Read" />
    </handlers>
  </system.webServer>
</configuration>
'@
[IO.File]::WriteAllText((Join-Path $challengeDir 'web.config'), $challengeConfig, (New-Object Text.UTF8Encoding($false)))

function Write-SiteConfig([bool]$forceHttps) {
  $httpsRule = ''
  if ($forceHttps) {
    $httpsRule = @"
        <rule name="Redirect to HTTPS" stopProcessing="true">
          <match url="(.*)" />
          <conditions>
            <add input="{HTTPS}" pattern="off" ignoreCase="true" />
          </conditions>
          <action type="Redirect" url="https://$Domain/{R:1}" redirectType="Permanent" />
        </rule>
"@
  }
  $proto = 'http'
  if ($forceHttps) { $proto = 'https' }
  $config = @"
<?xml version="1.0" encoding="UTF-8"?>
<configuration>
  <system.webServer>
    <rewrite>
      <rules>
        <rule name="ACME challenge" stopProcessing="true">
          <match url="^\.well-known/acme-challenge/" />
          <action type="None" />
        </rule>
$httpsRule        <rule name="www to apex" stopProcessing="true">
          <match url="(.*)" />
          <conditions>
            <add input="{HTTP_HOST}" pattern="^www\.$([Regex]::Escape($Domain))$" />
          </conditions>
          <action type="Redirect" url="${proto}://$Domain/{R:1}" redirectType="Permanent" />
        </rule>
        <rule name="Proxy to Next.js" stopProcessing="true">
          <match url="(.*)" />
          <serverVariables>
            <set name="HTTP_X_FORWARDED_PROTO" value="$proto" />
            <set name="HTTP_X_FORWARDED_HOST" value="{HTTP_HOST}" />
          </serverVariables>
          <action type="Rewrite" url="http://127.0.0.1:$AppPort/{R:1}" />
        </rule>
      </rules>
    </rewrite>
    <security>
      <requestFiltering>
        <requestLimits maxAllowedContentLength="104857600" />
      </requestFiltering>
    </security>
    <httpErrors existingResponse="PassThrough" />
  </system.webServer>
</configuration>
"@
  [IO.File]::WriteAllText((Join-Path $SitePath 'web.config'), $config, (New-Object Text.UTF8Encoding($false)))
}
function Test-HttpsBinding {
  return [bool](Get-WebBinding -Name $SiteName -Protocol https -HostHeader $Domain -ErrorAction SilentlyContinue)
}
function Invoke-LocalRequest([string]$hostName, [string]$path) {
  # Sends a request to IIS on this machine with the given Host header (no redirects followed).
  $req = [Net.HttpWebRequest]::Create("http://127.0.0.1$path")
  $req.Host = $hostName
  $req.AllowAutoRedirect = $false
  $req.Timeout = 30000
  try { $resp = $req.GetResponse() } catch [Net.WebException] { $resp = $_.Exception.Response; if (-not $resp) { return @{ Status = 0; Location = $_.Exception.Message } } }
  $result = @{ Status = [int]$resp.StatusCode; Location = $resp.Headers['Location'] }
  $resp.Close()
  return $result
}

$hasCert = Test-HttpsBinding
Write-SiteConfig $hasCert

$poolName = $SiteName
if (-not (Test-Path "IIS:\AppPools\$poolName")) { New-WebAppPool -Name $poolName | Out-Null }
Set-ItemProperty "IIS:\AppPools\$poolName" -Name managedRuntimeVersion -Value ''
if (-not (Get-Website -Name $SiteName)) {
  New-Website -Name $SiteName -PhysicalPath $SitePath -ApplicationPool $poolName -Port 80 -HostHeader $Domain | Out-Null
} else {
  Set-ItemProperty "IIS:\Sites\$SiteName" -Name physicalPath -Value $SitePath
  Set-ItemProperty "IIS:\Sites\$SiteName" -Name applicationPool -Value $poolName
}
foreach ($hostName in @($Domain, $WwwDomain)) {
  if (-not (Get-WebBinding -Name $SiteName -Protocol http -HostHeader $hostName -Port 80)) {
    New-WebBinding -Name $SiteName -Protocol http -Port 80 -HostHeader $hostName
  }
}
Start-Website -Name $SiteName -ErrorAction SilentlyContinue
$site = Get-Website -Name $SiteName
$siteId = $site.id
if ($site.State -ne 'Started') { Fail "IIS site $SiteName is $($site.State). Check for a binding conflict on port 80 for $Domain." }
Ok "Site $SiteName (id $siteId) started -> http://127.0.0.1:$AppPort"

function Test-SiteProxy([bool]$httpsOn) {
  Start-Sleep -Seconds 2
  $r = Invoke-LocalRequest $Domain '/sign-in'
  if ($httpsOn) {
    if ($r.Status -eq 301 -and $r.Location -like "https://$Domain/*") { Ok "http://$Domain -> 301 $($r.Location)" }
    else { Fail "Expected http->https redirect for $Domain, got $($r.Status) $($r.Location)" }
  } else {
    if ($r.Status -eq 200) { Ok "http://$Domain/sign-in -> 200 through IIS reverse proxy" }
    else { Fail "IIS reverse proxy check failed for $Domain`: HTTP $($r.Status) $($r.Location). Check ARR/URL Rewrite and the app logs." }
  }
  $w = Invoke-LocalRequest $WwwDomain '/sign-in'
  if ($w.Status -eq 301 -and $w.Location -like "*://$Domain/*") { Ok "http://$WwwDomain -> 301 $($w.Location)" }
  else { Fail "Expected www redirect, got $($w.Status) $($w.Location)" }
}
Step 'Verifying the IIS reverse proxy'
Test-SiteProxy $hasCert

# ---------------------------------------------------------------- DNS check
Step "Checking DNS for $Domain"
$dnsOk = $true
foreach ($hostName in @($Domain, $WwwDomain)) {
  try {
    $ips = @(Resolve-DnsName -Name $hostName -Type A -DnsOnly -ErrorAction Stop | Where-Object { $_.Type -eq 'A' } | ForEach-Object { $_.IPAddress })
    if ($ips -contains $ExpectedIp) { Ok "$hostName -> $($ips -join ', ')" }
    else { Warn "$hostName -> $($ips -join ', ') (expected $ExpectedIp)"; $dnsOk = $false }
  } catch {
    Warn "$hostName does not resolve yet"
    $dnsOk = $false
  }
}

# ---------------------------------------------------------------- 7. SSL (win-acme)
if ($SkipSsl) {
  Warn 'SSL skipped (-SkipSsl).'
} elseif ($hasCert) {
  Ok 'HTTPS binding already present - win-acme renews it automatically (scheduled task).'
} else {
  Step "Requesting Let's Encrypt certificate with win-acme"
  if (-not $dnsOk) {
    Warn 'DNS does not point to this server yet. Let''s Encrypt will fail until it does.'
    Warn 'Wait for DNS to update, then run deploy-iis.bat again (the rest is already done).'
  } else {
    $wacs = Join-Path $WacsPath 'wacs.exe'
    if (-not (Test-Path $wacs) -and (Test-Path "$WacsPath.zip")) {
      Expand-Archive -Path "$WacsPath.zip" -DestinationPath $WacsPath -Force
    }
    if (-not (Test-Path $wacs)) {
      $found = Get-ChildItem -Path (Split-Path $WacsPath -Parent) -Filter 'wacs.exe' -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1
      if ($found) { $wacs = $found.FullName }
    }
    if (-not (Test-Path $wacs)) { Fail "wacs.exe not found in $WacsPath. Extract win-acme there or pass -WacsPath." }
    Ok "win-acme: $wacs"
    $wacsArgs = @(
      '--source', 'iis', '--siteid', "$siteId", '--host', "$Domain,$WwwDomain",
      '--validation', 'filesystem', '--webroot', $SitePath,
      '--installation', 'iis', '--installationsiteid', "$siteId",
      '--emailaddress', $CertEmail, '--accepttos'
    )
    Push-Location (Split-Path $wacs -Parent)
    $code = Run-Native $wacs $wacsArgs
    Pop-Location
    $hasCert = Test-HttpsBinding
    if ($code -ne 0 -or -not $hasCert) {
      Warn "Certificate was not installed (win-acme exit code $code). The site still works on http."
      Warn 'Fix the cause (usually DNS or port 80 blocked) and run deploy-iis.bat again.'
    } else {
      Write-SiteConfig $true
      Ok 'Certificate installed'
    }
  }
}

if ($hasCert) {
  Step 'Verifying HTTPS'
  Write-SiteConfig $true
  foreach ($b in @(Get-WebBinding -Name $SiteName -Protocol https)) {
    $hash = $b.certificateHash
    $store = $b.certificateStoreName
    if (-not $store) { $store = 'My' }
    $cert = $null
    if ($hash) { $cert = Get-ChildItem "Cert:\LocalMachine\$store\$hash" -ErrorAction SilentlyContinue }
    if (-not $cert) { Fail "HTTPS binding $($b.bindingInformation) has no certificate." }
    $days = [int]($cert.NotAfter - (Get-Date)).TotalDays
    if ($days -lt 0) { Fail "Certificate for $($b.bindingInformation) expired on $($cert.NotAfter)." }
    Ok "https $($b.bindingInformation) -> $($cert.Subject), valid until $($cert.NotAfter.ToString('yyyy-MM-dd')) ($days days)"
  }
  Test-SiteProxy $true
  try {
    $r = Invoke-WebRequest -Uri "https://$Domain/sign-in" -UseBasicParsing -TimeoutSec 20
    Ok "https://$Domain/sign-in -> $($r.StatusCode)"
  } catch {
    Warn "Could not reach https://$Domain from this server itself ($($_.Exception.Message)). This is normal when the router does not allow loopback; test it from your browser."
  }
}

# ---------------------------------------------------------------- done
Write-Host ''
Write-Host '==================================================' -ForegroundColor Green
Write-Host '   DEPLOYMENT COMPLETE' -ForegroundColor Green
Write-Host '==================================================' -ForegroundColor Green
if ($hasCert) { Write-Host "   URL      : https://$Domain" } else { Write-Host "   URL      : http://$Domain  (https pending)" }
$adminLogin = 'see ADMIN_EMAIL in .env.local'
$envText = [IO.File]::ReadAllText((Join-Path $ProjectRoot '.env.local'))
$m = [Regex]::Match($envText, '(?m)^ADMIN_EMAIL=(.*?)\r?$')
if ($m.Success) { $adminLogin = $m.Groups[1].Value.Trim() }
Write-Host "   Admin    : $adminLogin  (change with change-admin.bat)"
Write-Host "   App      : $ServiceId ($mode)  logs: $logDir"
Write-Host "   Files    : $DataDir\storage"
Write-Host "   Log      : $($script:deployLog)"
Write-Host '   After code changes: run deploy-iis.bat -Rebuild'
Write-Host ''
Stop-Log
Read-Host 'Press Enter to close'
