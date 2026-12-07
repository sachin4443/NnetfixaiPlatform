import 'server-only'
import { masterPool } from '@/lib/db/master'
import { runWithTenant } from '@/lib/db/tenant-context'

/**
 * Runs the official-source monitor (and the embeddings backfill) for every active organisation on a timer
 * (started from instrumentation.ts). Each organisation is scanned inside its
 * own tenant context, so its database, sources and notifications stay its own.
 * Turn it off with GST_SOURCE_MONITOR=off (then use the cron endpoint or
 * "Scan now"); GST_MONITOR_TICK_MINUTES sets how often due sources are looked
 * at (default 15; each source still keeps its own poll interval).
 */

type State = { startedAt: string; lastTickAt: string | null; tickMinutes: number; running: boolean; timer?: NodeJS.Timeout }
const holder = globalThis as { __gstMonitor?: State }

export type OrganisationRun = { organization: string; scanned: number; failed: number; newItems: number; ingested: number; error?: string }

export async function runMonitorForAllOrganisations(trigger: 'SCHEDULE' | 'CRON' = 'SCHEDULE'): Promise<OrganisationRun[]> {
  const { rows } = await masterPool.query<{ id: string; name: string; databaseName: string; ownerUserId: string | null; ownerEmail: string | null }>(
    `SELECT o.id, o.name, o.database_name AS "databaseName", owner.user_id AS "ownerUserId", ou.email AS "ownerEmail"
     FROM organizations o
     LEFT JOIN organization_members owner ON owner.organization_id = o.id AND owner.is_owner
     LEFT JOIN "user" ou ON ou.id = owner.user_id
     WHERE o.status = 'Active' AND o.provisioning_status = 'Ready' AND o.database_name IS NOT NULL`)
  const out: OrganisationRun[] = []
  for (const organization of rows) {
    if (!organization.ownerUserId) continue
    try {
      const result = await runWithTenant({ organizationId: organization.id, organizationName: organization.name, databaseName: organization.databaseName, ownerUserId: organization.ownerUserId, ownerEmail: organization.ownerEmail }, async () => {
        const { ensureGstSchema } = await import('./ddl')
        const { ensureGstReferenceData } = await import('./seed')
        const { scanDueSources } = await import('./source-monitor')
        await ensureGstSchema()
        await ensureGstReferenceData(organization.ownerUserId!)
        // A new organisation gets the bundled official Acts (local copies, no network) once.
        const { loadAllBundled, officialTextStatus } = await import('./law-loader')
        const status = await officialTextStatus(organization.ownerUserId!)
        if (!status.texts.some((text) => text.loaded)) await loadAllBundled({ userId: organization.ownerUserId!, userName: 'Law library setup' }, 'bundled')
        const scans = await scanDueSources({ userId: organization.ownerUserId!, userName: 'Source monitor' }, { trigger })
        // Same tick: vectors for knowledge-base passages that have none yet (when an embedding model is configured).
        const { embeddingsAvailable } = await import('@/lib/ai/provider')
        if (embeddingsAvailable()) {
          const { backfillEmbeddings } = await import('@/lib/ai/embeddings-backfill')
          await backfillEmbeddings({ limit: 200 }).catch((error: Error) => console.error('[embeddings] backfill failed:', error.message.slice(0, 200)))
        }
        return scans
      })
      out.push({ organization: organization.name, scanned: result.length, failed: result.filter((item) => item.status !== 'OK').length, newItems: result.reduce((sum, item) => sum + item.newItems, 0), ingested: result.reduce((sum, item) => sum + item.ingested, 0) })
    } catch (error) {
      out.push({ organization: organization.name, scanned: 0, failed: 0, newItems: 0, ingested: 0, error: (error as Error).message.slice(0, 200) })
    }
  }
  return out
}

export function startMonitorScheduler() {
  if (holder.__gstMonitor || process.env.GST_SOURCE_MONITOR === 'off') return
  const tickMinutes = Math.max(5, Number(process.env.GST_MONITOR_TICK_MINUTES) || 15)
  const state: State = { startedAt: new Date().toISOString(), lastTickAt: null, tickMinutes, running: false }
  holder.__gstMonitor = state
  const tick = async () => {
    if (state.running) return
    state.running = true
    state.lastTickAt = new Date().toISOString()
    try {
      const result = await runMonitorForAllOrganisations('SCHEDULE')
      const scanned = result.reduce((sum, item) => sum + item.scanned, 0)
      if (scanned) console.log(`[source-monitor] ${scanned} source check(s) across ${result.length} organisation(s); ${result.reduce((sum, item) => sum + item.newItems, 0)} new item(s).`)
    } catch (error) {
      console.error('[source-monitor] run failed:', (error as Error).message.slice(0, 200))
    } finally {
      state.running = false
    }
  }
  // First run two minutes after start (the server is ready by then), then every tick.
  setTimeout(() => void tick(), 120_000).unref()
  state.timer = setInterval(() => void tick(), tickMinutes * 60_000)
  state.timer.unref()
}
