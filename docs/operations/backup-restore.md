# Backup, restore and restore drills

Spec §20.4 (backup and disaster recovery). Scripts are in `scripts/ops/` and work on Windows (IIS server) and Linux.
They read `DATABASE_URL` from `.env.local`; the password is passed to the PostgreSQL tools via `PGPASSWORD` and is never printed.

## What is backed up

| Item | How |
|---|---|
| Master database (`SaaS_MasterDB`) — organisations, logins, plans, billing, audit | `pg_dump -Fc` |
| Default database (`DATABASE_URL`) | `pg_dump -Fc` |
| Every organisation database (`saas_org_NNNN`) listed in the master database | `pg_dump -Fc` |
| Uploaded files (`STORAGE_DIR`, default `./storage`) | file copy |

Each run creates `BACKUP_DIR/<YYYYMMDD-HHMMSS>/` with one `.dump` per database, `storage/`, and `manifest.json`
(SHA-256 and size of every dump). `BACKUP_DIR/latest.json` and `history.json` feed **Root → System health**.
Sets older than `BACKUP_KEEP_DAYS` (default 14) are deleted; the newest three are always kept.
Copy `BACKUP_DIR` to another disk or machine (robocopy / rsync / cloud storage) — a backup on the same disk is not disaster recovery.

## Commands

```bash
node scripts/ops/backup.mjs                 # full backup
node scripts/ops/backup.mjs --no-files      # databases only
node scripts/ops/restore.mjs --list         # backup sets
node scripts/ops/restore.mjs --drill        # restore drill of the newest set (temporary databases, dropped afterwards)
node scripts/ops/restore.mjs --from 20261206-194310 --db saas_org_1011                 # into a NEW database
node scripts/ops/restore.mjs --from 20261206-194310 --db saas_org_1011 --replace --yes # overwrite (stop the app first)
```

Every dump is checked against its SHA-256 before it is restored.

## Schedule on Windows

Elevated PowerShell in the application folder:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\ops\register-backup-task.ps1 -BackupDir D:\NetfixBackups -At 02:30
```

This registers *NetfixAI nightly backup* (daily) and *NetfixAI monthly restore drill* (every 4 weeks). Set `PG_BIN`
if `pg_dump` is not on the PATH (e.g. `C:\Program Files\PostgreSQL\16\bin`).

On Linux use cron: `30 2 * * * cd /srv/netfix && node scripts/ops/backup.mjs >> backups.log 2>&1`.

## Point-in-time recovery (optional, recommended for production)

Nightly dumps lose at most one day. For minutes, enable WAL archiving in `postgresql.conf`:

```
wal_level = replica
archive_mode = on
archive_command = 'copy "%p" "D:\\pg_wal_archive\\%f"'     # Linux: 'test ! -f /wal/%f && cp %p /wal/%f'
```

and take a weekly base backup with `pg_basebackup -D D:\pg_base\<date> -Ft -z -P`. To recover to a time, restore the
base backup, set `restore_command` and `recovery_target_time`, create `recovery.signal` and start PostgreSQL.

## Targets

| | Target |
|---|---|
| RPO (data loss) | 24 h with nightly dumps; minutes with WAL archiving |
| RTO (time to restore one organisation) | under 15 minutes for databases of this size (drill: 12 databases in ~1 minute) |
| Drill | at least monthly; result shown in Root → System health |

## Monitoring

**Root → System health** shows: database server and connections, last backup (warning after 26 h, critical when it failed
or never ran), last restore drill (warning after 35 days), organisation databases, official-source monitor, expert review
backlog, MCP tool failures (24 h), AI configuration and server memory.
