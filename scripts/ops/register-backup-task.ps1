# Registers the nightly backup and the monthly restore drill in Windows Task Scheduler.
# Run once in an elevated PowerShell from the application folder:
#   powershell -ExecutionPolicy Bypass -File scripts\ops\register-backup-task.ps1 [-BackupDir D:\NetfixBackups] [-At 02:30]
# DATABASE_URL (and BACKUP_DIR, PG_BIN, BACKUP_KEEP_DAYS) are read from .env.local by the scripts.
param(
  [string]$BackupDir = "",
  [string]$At = "02:30",
  [string]$AppDir = (Resolve-Path "$PSScriptRoot\..\..").Path
)
$node = (Get-Command node -ErrorAction Stop).Source
$envPrefix = if ($BackupDir) { "set BACKUP_DIR=$BackupDir&& " } else { "" }
$backup = New-ScheduledTaskAction -Execute "cmd.exe" -Argument "/c cd /d `"$AppDir`" && $envPrefix`"$node`" scripts\ops\backup.mjs >> backups-task.log 2>&1" -WorkingDirectory $AppDir
$drill  = New-ScheduledTaskAction -Execute "cmd.exe" -Argument "/c cd /d `"$AppDir`" && $envPrefix`"$node`" scripts\ops\restore.mjs --drill >> backups-task.log 2>&1" -WorkingDirectory $AppDir
$principal = New-ScheduledTaskPrincipal -UserId "SYSTEM" -RunLevel Highest
Register-ScheduledTask -TaskName "NetfixAI nightly backup" -Action $backup -Trigger (New-ScheduledTaskTrigger -Daily -At $At) -Principal $principal -Force | Out-Null
Register-ScheduledTask -TaskName "NetfixAI monthly restore drill" -Action $drill -Trigger (New-ScheduledTaskTrigger -Weekly -WeeksInterval 4 -DaysOfWeek Sunday -At "04:00") -Principal $principal -Force | Out-Null
Write-Host "Registered: 'NetfixAI nightly backup' (daily $At) and 'NetfixAI monthly restore drill' (every 4 weeks, Sunday 04:00)."
Write-Host "Run now:  Start-ScheduledTask -TaskName 'NetfixAI nightly backup'"
