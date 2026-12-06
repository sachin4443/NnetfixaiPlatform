<#
  NETFIX AI - one-click setup for Windows + local PostgreSQL (14..18)

  Run by double-clicking setup-windows.bat in the project folder.
  It does everything below, skipping any step that is already done:

    1. Node.js 20+ (official MSI from nodejs.org) - if missing
    2. pnpm                                       - if missing
    3. pgvector extension for your PostgreSQL     - if missing
         (downloads the official pgvector source and compiles it with the
          Visual Studio C++ Build Tools, downloaded from Microsoft if needed;
          works on Windows Server 2016)
    4. Database "NetfixAiNewSoft" + CREATE EXTENSION vector
    5. .env.local (DATABASE_URL, random BETTER_AUTH_SECRET, admin email)
    6. pnpm install
    7. pnpm db:migrate + admin login from .env.local (default manjesh3@gmail.com /
       vohm@123), plus Administrator grk@marggroup.com, created only if missing
    8. optionally starts the app at http://localhost:3000

  Optional parameters (defaults match this project):
    -PgRoot "C:\Program Files\PostgreSQL\18"  -PgPort 5432  -PgUser postgres
    -PgPassword "root@123"  -DbName NetfixAiNewSoft  -NoStart
#>
[CmdletBinding()]
param(
  [string]$PgRoot = '',
  [int]$PgPort = 0,
  [string]$PgUser = 'postgres',
  [string]$PgPassword = 'root@123',
  [string]$DbName = 'NetfixAiNewSoft',
  [string]$PgVectorVersion = '0.8.7',
  [string]$AdminEmail = 'manjesh3@gmail.com',
  [string]$AdminPassword = 'vohm@123',
  [string]$Admin2Email = 'grk@marggroup.com',
  [string]$Admin2Password = 'Superadmin123',
  [switch]$NoStart,
  # Used by deploy-iis.ps1: no questions, return to the caller when done.
  [switch]$Unattended
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$ProjectRoot = Split-Path -Parent $PSScriptRoot
Set-Location $ProjectRoot

function Step($text) { Write-Host ''; Write-Host "==> $text" -ForegroundColor Cyan }
function Ok($text) { Write-Host "    OK  $text" -ForegroundColor Green }
function Warn($text) { Write-Host "    !!  $text" -ForegroundColor Yellow }
function Fail($text) {
  Write-Host ''
  Write-Host "SETUP FAILED: $text" -ForegroundColor Red
  Write-Host ''
  if (-not $Unattended) { Read-Host 'Press Enter to close' }
  exit 1
}
# Any unexpected error: show it and keep the window open instead of closing.
trap { Fail $_.Exception.Message }

function Refresh-Path {
  $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
}
function Has-Command($name) { return [bool](Get-Command $name -ErrorAction SilentlyContinue) }
function Download-File([string]$url, [string]$target) {
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  Write-Host "    Downloading $url"
  Invoke-WebRequest -Uri $url -OutFile $target -UseBasicParsing
}

# ---------------------------------------------------------------- admin rights
$identity = [Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
if (-not $identity.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  Write-Host 'Administrator rights are needed (to install pgvector into PostgreSQL). Restarting as administrator...'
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
Write-Host '   NETFIX AI - local setup (PostgreSQL + Node.js)' -ForegroundColor Cyan
Write-Host '==================================================' -ForegroundColor Cyan
Write-Host "Project folder: $ProjectRoot"

# ---------------------------------------------------------------- 1. Node.js
Step 'Checking Node.js (20 or newer)'
Refresh-Path
$nodeOk = $false
if (Has-Command 'node') {
  $nodeVersion = (& node -v).Trim().TrimStart('v')
  if ([int]($nodeVersion.Split('.')[0]) -ge 20) { $nodeOk = $true; Ok "Node.js $nodeVersion" }
  else { Warn "Node.js $nodeVersion is too old" }
}
if (-not $nodeOk) {
  # Latest Node.js 22 LTS x64 MSI from the official release index.
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  $release = (Invoke-RestMethod -Uri 'https://nodejs.org/dist/index.json' -UseBasicParsing) |
    Where-Object { $_.version -like 'v22.*' -and $_.files -contains 'win-x64-msi' } |
    Select-Object -First 1
  if (-not $release) { Fail 'Could not find a Node.js 22 installer. Install Node.js 22 LTS from https://nodejs.org and run setup again.' }
  $nodeMsi = Join-Path $env:TEMP "node-$($release.version)-x64.msi"
  Download-File "https://nodejs.org/dist/$($release.version)/node-$($release.version)-x64.msi" $nodeMsi
  Write-Host "    Installing Node.js $($release.version)..."
  Start-Process msiexec.exe -ArgumentList "/i `"$nodeMsi`" /qn /norestart" -Wait
  Refresh-Path
  if (-not (Has-Command 'node')) { Fail 'Node.js installation did not complete. Install Node.js 22 LTS from https://nodejs.org and run setup again.' }
  Ok ("Node.js " + (& node -v))
}

# ---------------------------------------------------------------- 2. pnpm
Step 'Checking pnpm'
if (-not (Has-Command 'pnpm')) {
  Write-Host '    Installing pnpm...'
  & npm install -g pnpm
  Refresh-Path
  if (-not (Has-Command 'pnpm')) { Fail 'pnpm installation failed. Run "npm install -g pnpm" manually and try again.' }
}
Ok ("pnpm " + (& pnpm -v))

# ---------------------------------------------------------------- 3. PostgreSQL
Step 'Finding PostgreSQL'
if (-not $PgRoot) {
  $base = Join-Path $env:ProgramFiles 'PostgreSQL'
  if (Test-Path $base) {
    $found = Get-ChildItem $base -Directory |
      Where-Object { $_.Name -match '^\d+(\.\d+)?$' -and (Test-Path (Join-Path $_.FullName 'bin\psql.exe')) } |
      Sort-Object { [double]$_.Name } -Descending |
      Select-Object -First 1
    if ($found) { $PgRoot = $found.FullName }
  }
}
if (-not $PgRoot -or -not (Test-Path (Join-Path $PgRoot 'bin\psql.exe'))) {
  Fail 'PostgreSQL was not found under C:\Program Files\PostgreSQL. Run again with -PgRoot "<your PostgreSQL folder>".'
}
$psql = Join-Path $PgRoot 'bin\psql.exe'
$pgConfig = Join-Path $PgRoot 'bin\pg_config.exe'
Ok "PostgreSQL folder: $PgRoot"

if ($PgPort -eq 0) {
  $PgPort = 5432
  $conf = Join-Path $PgRoot 'data\postgresql.conf'
  if (Test-Path $conf) {
    $line = Select-String -Path $conf -Pattern '^\s*port\s*=\s*(\d+)' | Select-Object -First 1
    if ($line) { $PgPort = [int]$line.Matches[0].Groups[1].Value }
  }
}
Ok "Port: $PgPort"

function Invoke-Psql([string]$database, [string]$sqlText) {
  $env:PGPASSWORD = $PgPassword
  # Windows PowerShell 5.1 turns redirected stderr of a native command into an
  # error record; keep going and judge success by the exit code instead.
  $ErrorActionPreference = 'Continue'
  $output = & $psql -h localhost -p $PgPort -U $PgUser -d $database -v ON_ERROR_STOP=1 -tA -c $sqlText 2>&1
  $code = $LASTEXITCODE
  return @{ Code = $code; Output = ($output | Out-String).Trim() }
}

$test = Invoke-Psql 'postgres' 'select 1'
while ($test.Code -ne 0) {
  Warn "Cannot connect as $PgUser on localhost:$PgPort -> $($test.Output)"
  $PgPassword = Read-Host "Enter the PostgreSQL password for user '$PgUser' (or Ctrl+C to stop)"
  $test = Invoke-Psql 'postgres' 'select 1'
}
Ok "Connected as $PgUser"

# ---------------------------------------------------------------- 4. pgvector
Step 'Checking pgvector extension'
$vectorControl = Join-Path $PgRoot 'share\extension\vector.control'
if (Test-Path $vectorControl) {
  Ok 'pgvector is already installed'
} else {
  Write-Host '    pgvector is not installed. It will be compiled from the official source.'

  # 4a. Visual Studio C++ build tools
  $vswhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
  function Find-VsPath {
    if (Test-Path $vswhere) {
      $path = & $vswhere -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
      if ($path) { return ($path | Select-Object -First 1).Trim() }
    }
    # Fallback: custom or standard install folders that contain vcvars64.bat.
    $candidates = @('C:\BuildTools')
    foreach ($root in @(${env:ProgramFiles(x86)}, $env:ProgramFiles)) {
      foreach ($year in @('2022', '18', '2019')) {
        foreach ($edition in @('BuildTools', 'Community', 'Professional', 'Enterprise')) {
          $candidates += (Join-Path $root "Microsoft Visual Studio\$year\$edition")
        }
      }
    }
    foreach ($candidate in $candidates) {
      if (Test-Path (Join-Path $candidate 'VC\Auxiliary\Build\vcvars64.bat')) { return $candidate }
    }
    return $null
  }
  $vsPath = Find-VsPath
  if (-not $vsPath) {
    # Official Microsoft bootstrapper (works on Windows Server 2016).
    $vsInstaller = Join-Path $env:TEMP 'vs_BuildTools.exe'
    Download-File 'https://aka.ms/vs/17/release/vs_BuildTools.exe' $vsInstaller
    Write-Host '    Installing Visual Studio 2022 C++ Build Tools (about 2-3 GB, 10-30 minutes, runs without a window)...'
    $vsProcess = Start-Process -FilePath $vsInstaller -Wait -PassThru -ArgumentList @(
      '--quiet', '--wait', '--norestart', '--nocache',
      '--add', 'Microsoft.VisualStudio.Workload.VCTools',
      '--includeRecommended'
    )
    Write-Host "    Build Tools installer finished with code $($vsProcess.ExitCode)"
    if ($vsProcess.ExitCode -eq 3010 -or $vsProcess.ExitCode -eq 1641) {
      Fail 'Build Tools were installed but Windows needs a RESTART (for example for .NET Framework 4.8). Restart the server, then run deploy-iis.bat again - it continues from here.'
    }
    $vsPath = Find-VsPath
    if (-not $vsPath) {
      Fail 'Visual Studio C++ Build Tools could not be installed automatically. Install "Desktop development with C++" from https://visualstudio.microsoft.com/visual-cpp-build-tools/ and run setup again.'
    }
  }
  $vcvars = Join-Path $vsPath 'VC\Auxiliary\Build\vcvars64.bat'
  if (-not (Test-Path $vcvars)) { Fail "vcvars64.bat not found in $vsPath" }
  Ok "C++ build tools: $vsPath"

  # 4b. Download official pgvector source
  $workDir = Join-Path $env:TEMP "pgvector-build-$PgVectorVersion"
  if (Test-Path $workDir) { Remove-Item $workDir -Recurse -Force }
  New-Item -ItemType Directory -Path $workDir | Out-Null
  $zip = Join-Path $workDir 'pgvector.zip'
  $url = "https://github.com/pgvector/pgvector/archive/refs/tags/v$PgVectorVersion.zip"
  Write-Host "    Downloading $url"
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  Invoke-WebRequest -Uri $url -OutFile $zip -UseBasicParsing
  Expand-Archive -Path $zip -DestinationPath $workDir -Force
  $src = Join-Path $workDir "pgvector-$PgVectorVersion"
  if (-not (Test-Path (Join-Path $src 'Makefile.win'))) { Fail "Downloaded source is incomplete: $src" }

  # 4c. Build + install (nmake inside the VS x64 environment)
  Write-Host '    Compiling pgvector (1-2 minutes)...'
  $buildCmd = "call `"$vcvars`" >nul && set `"PGROOT=$PgRoot`" && cd /d `"$src`" && nmake /nologo /F Makefile.win && nmake /nologo /F Makefile.win install"
  & cmd.exe /c $buildCmd
  if ($LASTEXITCODE -ne 0 -or -not (Test-Path $vectorControl)) {
    Fail 'pgvector build failed (see the messages above).'
  }
  Ok "pgvector $PgVectorVersion installed into $PgRoot"
}

# ---------------------------------------------------------------- 5. database
Step "Preparing database $DbName"
$exists = Invoke-Psql 'postgres' "select 1 from pg_database where datname = '$DbName'"
if ($exists.Output -ne '1') {
  $created = Invoke-Psql 'postgres' "CREATE DATABASE `"$DbName`""
  if ($created.Code -ne 0) { Fail "Could not create database: $($created.Output)" }
  Ok "Database $DbName created"
} else {
  Ok "Database $DbName already exists"
}
$ext = Invoke-Psql $DbName 'CREATE EXTENSION IF NOT EXISTS vector; CREATE EXTENSION IF NOT EXISTS pgcrypto;'
if ($ext.Code -ne 0) { Fail "Could not enable the vector extension: $($ext.Output)" }
Ok 'Extensions vector + pgcrypto enabled'

# ---------------------------------------------------------------- 6. .env.local
Step 'Writing .env.local'
$envFile = Join-Path $ProjectRoot '.env.local'
$encodedPassword = [Uri]::EscapeDataString($PgPassword)
$databaseUrl = "postgresql://$($PgUser):$encodedPassword@localhost:$PgPort/$DbName"
if (-not (Test-Path $envFile)) {
  $bytes = New-Object byte[] 32
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  $secret = [Convert]::ToBase64String($bytes)
  $template = Get-Content (Join-Path $ProjectRoot '.env.example') -Raw
  $template = $template -replace '(?m)^DATABASE_URL=.*$', "DATABASE_URL=$databaseUrl"
  $template = $template -replace '(?m)^BETTER_AUTH_SECRET=.*$', "BETTER_AUTH_SECRET=$secret"
  $template = $template -replace '(?m)^INITIAL_ADMIN_EMAIL=.*$', "INITIAL_ADMIN_EMAIL=$AdminEmail"
  $template = $template -replace '(?m)^ADMIN_EMAIL=.*$', "ADMIN_EMAIL=$AdminEmail"
  $template = $template -replace '(?m)^ADMIN_PASSWORD=.*$', "ADMIN_PASSWORD=$AdminPassword"
  [IO.File]::WriteAllText($envFile, $template, (New-Object Text.UTF8Encoding($false)))
  Ok '.env.local created'
} else {
  $current = Get-Content $envFile -Raw
  $current = $current -replace '(?m)^DATABASE_URL=.*$', "DATABASE_URL=$databaseUrl"
  [IO.File]::WriteAllText($envFile, $current, (New-Object Text.UTF8Encoding($false)))
  Ok '.env.local already exists - only DATABASE_URL was updated'
  # Keep the admin login that is already configured (e.g. after change-admin.bat)
  # unless -AdminEmail / -AdminPassword were given explicitly.
  if (-not $PSBoundParameters.ContainsKey('AdminEmail')) {
    $m = [Regex]::Match($current, '(?m)^ADMIN_EMAIL=(.*?)\r?$')
    if ($m.Success -and $m.Groups[1].Value.Trim()) { $AdminEmail = $m.Groups[1].Value.Trim() }
  }
  if (-not $PSBoundParameters.ContainsKey('AdminPassword')) {
    $m = [Regex]::Match($current, '(?m)^ADMIN_PASSWORD=(.*?)\r?$')
    if ($m.Success -and $m.Groups[1].Value) { $AdminPassword = $m.Groups[1].Value }
  }
}

# ---------------------------------------------------------------- 7. packages
Step 'Installing project packages (pnpm install)'
$env:CI = 'true'
& pnpm install
if ($LASTEXITCODE -ne 0) { Fail 'pnpm install failed.' }
Remove-Item Env:\CI
Ok 'Packages installed'

# ---------------------------------------------------------------- 8. tables + admin
Step 'Creating tables and admin login (pnpm db:setup)'
$env:ADMIN_EMAIL = $AdminEmail
$env:ADMIN_PASSWORD = $AdminPassword
& pnpm db:migrate
if ($LASTEXITCODE -ne 0) { Fail 'Database migration failed.' }
# Create the admin only if it does not exist yet; an existing password is never reset.
& node scripts/db-seed.mjs --if-missing
if ($LASTEXITCODE -ne 0) { Fail 'Admin seed failed.' }
# Multi-organisation layer: master database SaaS_MasterDB, this database registered
# as the first organisation (MARG), Root Administrator from ROOT_ADMIN_EMAIL /
# ROOT_ADMIN_INITIAL_PASSWORD in .env.local. Safe to run again.
& node scripts/saas-bootstrap.mjs
if ($LASTEXITCODE -ne 0) { Fail 'SaaS bootstrap (master database) failed.' }
# Administrator login (created only if missing).
& node scripts/set-user.mjs "--email=$Admin2Email" "--password=$Admin2Password" '--role=Administrator' '--name=Administrator' --if-missing
if ($LASTEXITCODE -ne 0) { Fail 'Administrator login setup failed.' }
Ok 'Database is ready'

# ---------------------------------------------------------------- done
Write-Host ''
Write-Host '==================================================' -ForegroundColor Green
Write-Host '   SETUP COMPLETE' -ForegroundColor Green
Write-Host '==================================================' -ForegroundColor Green
Write-Host "   URL      : http://localhost:3000"
Write-Host "   Email    : $AdminEmail"
Write-Host "   Password : $AdminPassword"
Write-Host "   Admin 2  : $Admin2Email / $Admin2Password"
Write-Host '   Root Admin: ROOT_ADMIN_EMAIL in .env.local (temporary password, change at first sign-in)'
Write-Host '   Next time just double-click start-windows.bat'
Write-Host ''

if ($Unattended) { exit 0 }
if (-not $NoStart) {
  $answer = Read-Host 'Start the app now? (Y/n)'
  if ($answer -eq '' -or $answer -match '^[Yy]') {
    # Open the browser once the dev server has had time to compile.
    Start-Process cmd.exe -ArgumentList '/c timeout /t 20 /nobreak >nul & start http://localhost:3000' -WindowStyle Hidden
    & pnpm dev
    exit 0
  }
}
Read-Host 'Press Enter to close'
