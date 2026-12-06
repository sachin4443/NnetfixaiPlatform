import 'server-only'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { aiStatus } from '@/lib/ai/provider'
import { connectionFor } from '@/lib/db/index'
import { masterPool } from '@/lib/db/master'
import { schedulerInfo } from '@/lib/gst-intelligence/source-monitor'

/**
 * Platform health for the Root Administrator (spec §20.4, §21): databases,
 * backups and restore drills, the official-source monitor, review ageing,
 * MCP tool failures, AI configuration and the server process. Figures only:
 * no connection strings, passwords, keys or document content.
 */

type Level = 'ok' | 'warning' | 'critical'
type Check = { key: string; label: string; level: Level; detail: string }

function readJson<T>(file: string, fallback: T): T {
  try { return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) as T : fallback } catch { return fallback }
}

async function orgFigures(databaseName: string) {
  const pool = connectionFor(databaseName).pool
  const one = async <T,>(text: string): Promise<T | null> => {
    try { return ((await pool.query(text)).rows[0] as T) ?? null } catch { return null }
  }
  const [size, sources, reviews, mcp, notifications, law, embeddings] = await Promise.all([
    one<{ bytes: string }>('SELECT pg_database_size(current_database())::text AS bytes'),
    one<{ monitored: number; failing: number; never: number; last_success: string | null }>(`SELECT count(*) FILTER (WHERE monitor_enabled)::int AS monitored,
        count(*) FILTER (WHERE monitor_enabled AND health IN ('FAILING','BLOCKED'))::int AS failing,
        count(*) FILTER (WHERE monitor_enabled AND last_checked_at IS NULL)::int AS never, max(last_success_at)::text AS last_success
      FROM gst.legal_sources WHERE source_code <> 'MANUAL_UPLOAD'`),
    one<{ open: number; overdue: number; oldest_days: number | null }>(`SELECT count(*)::int AS open,
        count(*) FILTER (WHERE (due_at IS NOT NULL AND due_at < now()) OR requested_at < now() - interval '7 days')::int AS overdue,
        floor(extract(epoch FROM now() - min(requested_at)) / 86400)::int AS oldest_days
      FROM gst.review_cases WHERE status IN ('PENDING','ASSIGNED','IN_REVIEW','RETURNED','ESCALATED')`),
    one<{ calls: number; failed: number; denied: number }>(`SELECT count(*)::int AS calls, count(*) FILTER (WHERE result_status NOT IN ('OK','SUCCESS','COMPLETED','DENIED','REFUSED'))::int AS failed,
        count(*) FILTER (WHERE result_status IN ('DENIED','REFUSED'))::int AS denied
      FROM gst.mcp_tool_invocations WHERE invoked_at > now() - interval '24 hours'`),
    one<{ critical: number }>(`SELECT count(*)::int AS critical FROM app_notifications WHERE severity IN ('CRITICAL','HIGH') AND created_at > now() - interval '7 days'`),
    one<{ sections: number }>(`SELECT count(*)::int AS sections FROM gst.legal_provisions WHERE source_text_status IN ('OFFICIAL_TEXT','LEGAL_REVIEWED','SOURCE_VERIFIED')`),
    one<{ total: number; embedded: number }>(`SELECT count(*)::int AS total, count(embedding)::int AS embedded FROM rag_document_chunks`),
  ])
  return {
    bytes: Number(size?.bytes ?? 0),
    sources: sources ?? { monitored: 0, failing: 0, never: 0, last_success: null },
    reviews: reviews ?? { open: 0, overdue: 0, oldest_days: null },
    mcp: mcp ?? { calls: 0, failed: 0, denied: 0 },
    alerts7d: notifications?.critical ?? 0,
    lawSections: law?.sections ?? 0,
    passages: embeddings ?? { total: 0, embedded: 0 },
  }
}

export async function systemHealth() {
  const checks: Check[] = []
  const started = Date.now()
  const { rows: [server] } = await masterPool.query<{ version: string; connections: number; max: string }>(
    "SELECT split_part(version(), ',', 1) AS version, (SELECT count(*)::int FROM pg_stat_activity) AS connections, current_setting('max_connections') AS max")
  const dbLatency = Date.now() - started
  checks.push({ key: 'database', label: 'Database server', level: dbLatency > 1000 ? 'warning' : 'ok', detail: `${server?.version} · ${server?.connections}/${server?.max} connections · ${dbLatency} ms` })
  const usage = (server?.connections ?? 0) / Number(server?.max ?? 100)
  if (usage > 0.8) checks.push({ key: 'connections', label: 'Database connections', level: 'warning', detail: `${Math.round(usage * 100)}% of max_connections in use.` })

  // Backups (written by scripts/ops/backup.mjs and restore.mjs --drill).
  const backupDir = path.resolve(process.env.BACKUP_DIR?.trim() || path.join(process.cwd(), 'backups'))
  const latest = readJson<{ folder: string; finishedAt: string; ok: boolean; databases: number; bytes: number; errors: string[] } | null>(path.join(backupDir, 'latest.json'), null)
  const history = readJson<{ finishedAt: string; ok: boolean; databases: number; bytes: number }[]>(path.join(backupDir, 'history.json'), [])
  const drills = readJson<{ at: string; set: string; ok: boolean; results: { database: string; ok: boolean; error?: string }[] }[]>(path.join(backupDir, 'drills.json'), [])
  const backupAgeHours = latest ? (Date.now() - new Date(latest.finishedAt).getTime()) / 3600_000 : null
  checks.push(!latest
    ? { key: 'backup', label: 'Backups', level: 'critical', detail: 'No backup has been recorded. Schedule scripts/ops/backup.mjs (see docs/operations/backup-restore.md).' }
    : { key: 'backup', label: 'Backups', level: !latest.ok ? 'critical' : backupAgeHours! > 26 ? 'warning' : 'ok', detail: `Last ${latest.ok ? 'successful' : 'FAILED'} backup ${Math.round(backupAgeHours!)} h ago (${latest.databases} databases, ${(latest.bytes / 1048576).toFixed(1)} MB)${latest.errors.length ? ` — ${latest.errors[0]}` : ''}` })
  const drillAgeDays = drills[0] ? (Date.now() - new Date(drills[0].at).getTime()) / 86400_000 : null
  checks.push(!drills[0]
    ? { key: 'drill', label: 'Restore drill', level: 'warning', detail: 'No restore drill yet. Run: node scripts/ops/restore.mjs --drill' }
    : { key: 'drill', label: 'Restore drill', level: !drills[0].ok ? 'critical' : drillAgeDays! > 35 ? 'warning' : 'ok', detail: `Last drill ${Math.round(drillAgeDays!)} day(s) ago on set ${drills[0].set}: ${drills[0].ok ? 'all databases restored and checked' : `FAILED (${drills[0].results.filter((r) => !r.ok).map((r) => r.database).join(', ')})`}` })

  // Organisations.
  const { rows: organisations } = await masterPool.query<{ id: string; name: string; status: string; database_name: string }>(
    "SELECT id, name, status, database_name FROM organizations WHERE provisioning_status = 'Ready' AND database_name IS NOT NULL ORDER BY org_number")
  type OrgRow = { id: string; name: string; status: string; error?: string } & Partial<Awaited<ReturnType<typeof orgFigures>>>
  const perOrg: OrgRow[] = []
  for (const organisation of organisations) {
    try {
      perOrg.push({ id: organisation.id, name: organisation.name, status: organisation.status, ...(await orgFigures(organisation.database_name)) })
    } catch (error) {
      perOrg.push({ id: organisation.id, name: organisation.name, status: organisation.status, error: (error as Error).message.slice(0, 160) })
    }
  }
  const sum = (pick: (row: Awaited<ReturnType<typeof orgFigures>>) => number) => perOrg.reduce((total, row) => total + ('bytes' in row ? pick(row as Awaited<ReturnType<typeof orgFigures>>) : 0), 0)
  const failingSources = sum((row) => row.sources.failing)
  const overdueReviews = sum((row) => row.reviews.overdue)
  const mcpFailed = sum((row) => row.mcp.failed)
  const unreachable = perOrg.filter((row) => 'error' in row).length
  checks.push({ key: 'orgdb', label: 'Organisation databases', level: unreachable ? 'critical' : 'ok', detail: `${perOrg.length - unreachable}/${perOrg.length} reachable · ${(sum((row) => row.bytes) / 1048576).toFixed(1)} MB in all` })
  const scheduler = schedulerInfo()
  checks.push({ key: 'monitor', label: 'Official-source monitor', level: !scheduler.running ? 'warning' : failingSources ? 'warning' : 'ok', detail: `${scheduler.running ? `Running every ${scheduler.tickMinutes} min` : `Not running — ${'reason' in scheduler ? scheduler.reason : ''}`} · ${failingSources} failing source(s) across organisations` })
  checks.push({ key: 'reviews', label: 'Expert review queue', level: overdueReviews ? 'warning' : 'ok', detail: `${sum((row) => row.reviews.open)} open review case(s), ${overdueReviews} overdue or older than 7 days` })
  checks.push({ key: 'mcp', label: 'MCP tools (24 h)', level: mcpFailed ? 'warning' : 'ok', detail: `${sum((row) => row.mcp.calls)} call(s), ${mcpFailed} failed, ${sum((row) => row.mcp.denied)} refused by guardrails (filing/payment tools)` })
  const ai = aiStatus()
  checks.push({ key: 'ai', label: 'AI', level: ai.mode === 'off' ? 'warning' : 'ok', detail: `${ai.mode === 'off' ? 'Off' : ai.mode === 'private' ? `Private model server ${ai.privateServer}` : 'AI Gateway'} · chat ${ai.chat.available ? ai.chat.model : 'not available'} · embeddings ${ai.embeddings.available ? ai.embeddings.model : 'not available (keyword search)'}` })
  const memory = process.memoryUsage()
  return {
    generatedAt: new Date().toISOString(),
    overall: (checks.some((check) => check.level === 'critical') ? 'critical' : checks.some((check) => check.level === 'warning') ? 'warning' : 'ok') as Level,
    checks,
    backups: { directory: path.basename(backupDir), latest, history: history.slice(0, 14), drills: drills.slice(0, 6) },
    organisations: perOrg,
    ai,
    scheduler,
    process: { uptimeHours: Math.round(process.uptime() / 360) / 10, rssMb: Math.round(memory.rss / 1048576), heapMb: Math.round(memory.heapUsed / 1048576), node: process.version },
  }
}
