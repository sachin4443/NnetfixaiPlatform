import { timingSafeEqual } from 'node:crypto'
import { NextResponse, type NextRequest } from 'next/server'
import { runMonitorForAllOrganisations } from '@/lib/gst-intelligence/monitor-scheduler'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 900

/**
 * For an external scheduler (Windows Task Scheduler, cron): POST with
 * "Authorization: Bearer <CRON_SECRET>". Disabled until CRON_SECRET is set.
 */
export async function POST(request: NextRequest) {
  const secret = process.env.CRON_SECRET ?? ''
  if (secret.length < 16) return NextResponse.json({ error: 'Not configured' }, { status: 404 })
  const given = Buffer.from((request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, ''))
  const expected = Buffer.from(secret)
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const organisations = await runMonitorForAllOrganisations('CRON')
  return NextResponse.json({ organisations })
}
