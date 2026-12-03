<#
  NETFIX AI - publish on IIS with HTTPS (Windows Server)

  Run by double-clicking deploy-iis.bat in the project folder.

    1. Runs setup-windows.ps1 (Node.js, pnpm, pgvector, database, tables, admin)
    2. Writes production settings into .env.local (https://<domain>)
    3. pnpm build (production build)
    4. Installs/updates a Windows service "VantaCoreAI" that runs the app on
       http://127.0.0.1:<AppPort> and restarts it automatically (WinSW)
    5. Installs IIS URL Rewrite + Application Request Routing (if missing)
    6. Creates/updates the IIS site "VantaCoreAI" (bindings: domain + www)
       as a reverse proxy to the service
    7. Requests a Let's Encrypt certificate with win-acme, adds the https
       bindings, and switches on http -> https redirect

  Safe to run again after every code update: it rebuilds and restarts.

  Parameters (defaults are for this server):
    -Domain vantacoreai.in  -AppPort 3010  -PgPort 5432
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
  [switch]$SkipSsl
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
function Fail($text) {
  Write-Host ''
  Write-Host "DEPLOY FAILED: $text" -ForegroundColor Red
  Write-Host ''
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
  $text = ''
  if (Test-Path $file) { $text = [IO.File]::ReadAllText($file) }
  $line = "$key=$value"
  $pattern = '(?m)^' + [Regex]::Escape($key) + '=.*$'
  if ([Regex]::IsMatch($text, $pattern)) { $text = [Regex]::Replace($text, $pattern, $line) }
  else {
    if ($text.Length -gt 0 -and -not $text.EndsWith("`n")) { $text += "`r`n" }
    $text += "$line`r`n"
  }
  [IO.File]::WriteAllText($file, $text, (New-Object Text.UTF8Encoding($false)))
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

# ---------------------------------------------------------------- 1. base setup
Step 'Base setup: Node.js, pnpm, pgvector, database, tables, admin'
& (Join-Path $PSScriptRoot 'setup-windows.ps1') -PgPort $PgPort -PgPassword $PgPassword -NoStart -Unattended
if ($LASTEXITCODE -ne 0) { Fail 'Base setup failed (see messages above).' }
Refresh-Path
Ok 'Base setup complete'

# ---------------------------------------------------------------- 2. production env
Step 'Writing production settings to .env.local'
$envFile = Join-Path $ProjectRoot '.env.local'
New-Item -ItemType Directory -Force -Path (Join-Path $DataDir 'storage') | Out-Null
Set-EnvValue $envFile 'BETTER_AUTH_URL' "https://$Domain"
Set-EnvValue $envFile 'TRUSTED_ORIGINS' "https://$WwwDomain"
Set-EnvValue $envFile 'APP_ORIGIN' "https://$Domain,https://$WwwDomain"
Set-EnvValue $envFile 'STORAGE_DIR' (Join-Path $DataDir 'storage')
Ok "BETTER_AUTH_URL=https://$Domain, files stored in $DataDir\storage"

# ---------------------------------------------------------------- 3. stop service + build
$serviceDir = Join-Path $ProjectRoot 'deploy\service'
$serviceExe = Join-Path $serviceDir "$ServiceId.exe"
$serviceXml = Join-Path $serviceDir "$ServiceId.xml"
$existing = Get-Service -Name $ServiceId -ErrorAction SilentlyContinue
if ($existing -and $existing.Status -ne 'Stopped') {
  Step 'Stopping the running app service for rebuild'
  Stop-Service -Name $ServiceId -Force
  Ok 'Service stopped'
}

Step 'Building the production app (pnpm build, 2-5 minutes)'
$buildLog = Join-Path $DataDir 'logs\build.log'
New-Item -ItemType Directory -Force -Path (Join-Path $DataDir 'logs') | Out-Null
function Invoke-Build([string[]]$extra) {
  # cmd captures stdout+stderr into the log; the log is printed afterwards so
  # the real error is always visible (PowerShell 5.1 can hide native stderr).
  $argText = (@('exec', 'next', 'build') + $extra) -join ' '
  & cmd.exe /c "pnpm $argText > `"$buildLog`" 2>&1"
  $exitCode = $LASTEXITCODE
  Get-Content $buildLog | Select-Object -Last 60 | ForEach-Object { Write-Host "    $_" }
  return $exitCode
}
$code = Invoke-Build @()
if ($code -ne 0) {
  Warn "Turbopack build failed (exit code $code). Retrying with the webpack builder..."
  if (Test-Path (Join-Path $ProjectRoot '.next')) { Remove-Item (Join-Path $ProjectRoot '.next') -Recurse -Force }
  $code = Invoke-Build @('--webpack')
}
if ($code -ne 0) { Fail "Build failed (exit code $code). Full log: $buildLog" }
Ok 'Build complete'

# ---------------------------------------------------------------- 4. Windows service
Step "Installing Windows service $ServiceId (WinSW)"
New-Item -ItemType Directory -Force -Path $serviceDir | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $DataDir 'logs') | Out-Null
if (-not (Test-Path $serviceExe)) {
  Download 'https://github.com/winsw/winsw/releases/download/v2.12.0/WinSW-x64.exe' $serviceExe
}
$nodeExe = (Get-Command node).Source
$nextBin = Join-Path $ProjectRoot 'node_modules\next\dist\bin\next'
if (-not (Test-Path $nextBin)) { Fail "Next.js not found at $nextBin" }
$pgService = Get-Service -Name 'postgresql*' -ErrorAction SilentlyContinue | Select-Object -First 1
$depend = ''
if ($pgService) { $depend = "  <depend>$([Security.SecurityElement]::Escape($pgService.Name))</depend>`r`n" }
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
  <delayedAutoStart>true</delayedAutoStart>
$depend  <onfailure action="restart" delay="10 sec" />
  <onfailure action="restart" delay="30 sec" />
  <resetfailure>1 hour</resetfailure>
  <logpath>$(& $esc (Join-Path $DataDir 'logs'))</logpath>
  <log mode="roll-by-size">
    <sizeThreshold>10240</sizeThreshold>
    <keepFiles>8</keepFiles>
  </log>
</service>
"@
[IO.File]::WriteAllText($serviceXml, $xml, (New-Object Text.UTF8Encoding($false)))
if (-not (Get-Service -Name $ServiceId -ErrorAction SilentlyContinue)) {
  $code = Run-Native $serviceExe @('install')
  if ($code -ne 0) { Fail 'Could not install the Windows service.' }
} else {
  $code = Run-Native $serviceExe @('refresh')
}
Start-Service -Name $ServiceId
$up = $false
for ($i = 0; $i -lt 30; $i++) {
  Start-Sleep -Seconds 2
  try {
    $r = Invoke-WebRequest -Uri "http://127.0.0.1:$AppPort/sign-in" -UseBasicParsing -TimeoutSec 5
    if ($r.StatusCode -eq 200) { $up = $true; break }
  } catch { }
}
if (-not $up) { Fail "The app did not start on port $AppPort. Check logs in $DataDir\logs" }
Ok "App running on http://127.0.0.1:$AppPort (service $ServiceId, auto-start)"

# ---------------------------------------------------------------- 5. IIS modules
Step 'Checking IIS, URL Rewrite and Application Request Routing'
Import-Module WebAdministration
$inetsrv = Join-Path $env:windir 'System32\inetsrv'
$tmp = Join-Path $env:TEMP 'vantacoreai-iis'
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
if (-not (Test-Path (Join-Path $inetsrv 'rewrite.dll'))) {
  $msi = Join-Path $tmp 'rewrite_amd64_en-US.msi'
  Download 'https://download.microsoft.com/download/1/2/8/128E2E22-C1B9-44A4-BE2A-5859ED1D4592/rewrite_amd64_en-US.msi' $msi
  Start-Process msiexec.exe -ArgumentList "/i `"$msi`" /qn /norestart" -Wait
  if (-not (Test-Path (Join-Path $inetsrv 'rewrite.dll'))) { Fail 'URL Rewrite could not be installed. Install it from https://www.iis.net/downloads/microsoft/url-rewrite and run again.' }
}
Ok 'URL Rewrite installed'
if (-not (Test-Path (Join-Path $inetsrv 'requestRouter.dll'))) {
  $msi = Join-Path $tmp 'requestRouter_amd64.msi'
  Download 'https://download.microsoft.com/download/E/9/8/E9849D6A-020E-47E4-9FD0-A023E99B54EB/requestRouter_amd64.msi' $msi
  Start-Process msiexec.exe -ArgumentList "/i `"$msi`" /qn /norestart" -Wait
  if (-not (Test-Path (Join-Path $inetsrv 'requestRouter.dll'))) { Fail 'Application Request Routing could not be installed. Install ARR 3.0 from https://www.iis.net/downloads/microsoft/application-request-routing and run again.' }
}
Ok 'Application Request Routing installed'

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
Ok 'Reverse proxy enabled'

# ---------------------------------------------------------------- 6. IIS site
Step "Creating IIS site $SiteName"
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

$hasCert = [bool](Get-WebBinding -Name $SiteName -Protocol https -ErrorAction SilentlyContinue)
Write-SiteConfig $hasCert

$poolName = $SiteName
if (-not (Test-Path "IIS:\AppPools\$poolName")) {
  New-WebAppPool -Name $poolName | Out-Null
}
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
$siteId = (Get-Website -Name $SiteName).id
Ok "Site $SiteName (id $siteId) -> http://127.0.0.1:$AppPort"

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
    $hasCert = [bool](Get-WebBinding -Name $SiteName -Protocol https -ErrorAction SilentlyContinue)
    if ($code -ne 0 -or -not $hasCert) {
      Warn 'Certificate was not installed (see win-acme output above). The site still works on http.'
      Warn 'Fix the cause (usually DNS or port 80 blocked) and run deploy-iis.bat again.'
    } else {
      Write-SiteConfig $true
      Ok "HTTPS active. Renewal runs automatically (Task Scheduler -> win-acme)."
    }
  }
}

# ---------------------------------------------------------------- done
Write-Host ''
Write-Host '==================================================' -ForegroundColor Green
Write-Host '   DEPLOYMENT COMPLETE' -ForegroundColor Green
Write-Host '==================================================' -ForegroundColor Green
if ($hasCert) { Write-Host "   URL      : https://$Domain" } else { Write-Host "   URL      : http://$Domain  (https pending)" }
Write-Host '   Email    : ssharma7650@gmail.com'
Write-Host '   Password : Admin@123'
Write-Host "   Service  : $ServiceId (services.msc)  logs: $DataDir\logs"
Write-Host "   Files    : $DataDir\storage"
Write-Host '   After code changes: run deploy-iis.bat again.'
Write-Host ''
Read-Host 'Press Enter to close'
