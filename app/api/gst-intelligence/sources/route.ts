import { apiAuthError } from '@/lib/require-api-user'
import { NextResponse, type NextRequest } from 'next/server'
import { resolveGstActor } from '@/lib/gst-intelligence/api-context'
import { ensureGstSchema } from '@/lib/gst-intelligence/ddl'
import { withTenant } from '@/lib/db/tenant-context'
import { configureSource, monitorStatus, queueSourceItem, scanDueSources, scanSource } from '@/lib/gst-intelligence/source-monitor'
import { workflowError } from '@/lib/gst-intelligence/route-helpers'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 600

const UUID = /^[0-9a-f-]{36}$/i

/** Monitored official sources: health, schedule, scan runs and newly found documents. */
async function handleGET(request: NextRequest) {
  const actor = await resolveGstActor(request)
  if (!actor) return apiAuthError(request)
  await ensureGstSchema()
  try {
    return NextResponse.json(await monitorStatus(actor.userId))
  } catch (error) {
    return workflowError(error, 'source status')
  }
}

/** {action:'scan', sourceId?} · {action:'scan_all'} · {action:'configure', sourceId, …} · {action:'queue_item', itemId} */
async function handlePOST(request: NextRequest) {
  const actor = await resolveGstActor(request)
  if (!actor) return apiAuthError(request)
  await ensureGstSchema()
  const body = await request.json().catch(() => null) as Record<string, unknown> | null
  const action = String(body?.action ?? '')
  const id = (key: string) => (typeof body?.[key] === 'string' && UUID.test(body[key] as string) ? body[key] as string : null)
  try {
    if (action === 'scan_all') return NextResponse.json({ results: await scanDueSources(actor, { force: true, trigger: 'MANUAL' }) })
    if (action === 'scan' && id('sourceId')) return NextResponse.json(await scanSource(actor, id('sourceId')!, 'MANUAL'))
    if (action === 'queue_item' && id('itemId')) return NextResponse.json(await queueSourceItem(actor, id('itemId')!))
    if (action === 'configure' && id('sourceId')) {
      return NextResponse.json(await configureSource(actor, id('sourceId')!, {
        monitorEnabled: typeof body?.monitorEnabled === 'boolean' ? body.monitorEnabled : undefined,
        autoIngest: typeof body?.autoIngest === 'boolean' ? body.autoIngest : undefined,
        pollMinutes: typeof body?.pollMinutes === 'number' ? body.pollMinutes : undefined,
        listingUrl: typeof body?.listingUrl === 'string' && body.listingUrl ? body.listingUrl : undefined,
        linkPattern: typeof body?.linkPattern === 'string' ? body.linkPattern : undefined,
      }))
    }
    return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
  } catch (error) {
    return workflowError(error, 'source monitor')
  }
}

export const GET = withTenant(handleGET)
export const POST = withTenant(handlePOST)
