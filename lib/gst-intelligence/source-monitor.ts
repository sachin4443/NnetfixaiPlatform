import 'server-only'
import { sql, type SQL } from 'drizzle-orm'
import { db } from '@/lib/db/index'
import { notify } from '@/lib/notifications'
import { GstRecordError } from './crud'
import { isOfficialHost } from './law-catalogue'
import { fetchOfficial } from './law-loader'
import { auditEvent, ingestLegalUpdate, sha256, type WorkflowActor } from './workflows'

/**
 * Automatic source monitoring (spec §10.2–10.3). Each monitored official
 * source has a listing page. A scan reads it (robots.txt respected, official
 * hosts only), records every document link once, and sends NEW documents
 * through the normal ingestion pipeline — quarantine, parse, classify, diff,
 * impact, expert review. Nothing is ever published automatically.
 *
 * The first scan of a source is a baseline: links already on the page are
 * recorded as BASELINE (they are the law as it stands, not news). Pages that
 * list no document links are watched for content changes instead.
 */

type Row = Record<string, unknown>
const rows = async (statement: SQL): Promise<Row[]> => (await db.execute(statement)).rows as Row[]
const str = (value: unknown, fallback = '') => (value === null || value === undefined ? fallback : String(value))
const num = (value: unknown) => (Number.isFinite(Number(value)) ? Number(value) : 0)

type Profile = { listingUrl: string; linkPattern: string | null; pollMinutes: number; autoIngest: boolean; owner: string }

/**
 * Where each registered source publishes, as checked against the live sites.
 * linkPattern null = watch the page for changes (pages built by script, or
 * portals that list no direct document links).
 */
export const MONITOR_PROFILES: Record<string, Profile> = {
  'CBIC-GST': { listingUrl: 'https://cbic-gst.gov.in/hindi/central-tax-notifications.html', linkPattern: '/pdf/central-tax/(?!.*hindi)[^"\\s]+\\.pdf$', pollMinutes: 60, autoIngest: true, owner: 'CBIC (Department of Revenue)' },
  'CBIC-TAXINFO': { listingUrl: 'https://taxinformation.cbic.gov.in/', linkPattern: null, pollMinutes: 60, autoIngest: false, owner: 'CBIC' },
  'GST-COUNCIL': { listingUrl: 'https://gstcouncil.gov.in/', linkPattern: '\\.pdf$', pollMinutes: 720, autoIngest: true, owner: 'GST Council Secretariat' },
  'GST-PORTAL': { listingUrl: 'https://www.gst.gov.in/newsandupdates', linkPattern: null, pollMinutes: 120, autoIngest: false, owner: 'GSTN' },
  'EGAZETTE-IN': { listingUrl: 'https://egazette.gov.in/', linkPattern: null, pollMinutes: 60, autoIngest: false, owner: 'Department of Publication' },
  'INDIACODE': { listingUrl: 'https://www.indiacode.nic.in/', linkPattern: null, pollMinutes: 10080, autoIngest: false, owner: 'Legislative Department' },
  'MOF-REVENUE': { listingUrl: 'https://dor.gov.in/', linkPattern: '\\.pdf$', pollMinutes: 1440, autoIngest: false, owner: 'Department of Revenue' },
  'SCI-JUDGMENTS': { listingUrl: 'https://www.sci.gov.in/', linkPattern: '\\.pdf$', pollMinutes: 1440, autoIngest: false, owner: 'Supreme Court Registry' },
  'HIGH-COURTS': { listingUrl: 'https://services.ecourts.gov.in/', linkPattern: null, pollMinutes: 1440, autoIngest: false, owner: 'e-Courts' },
  'GSTAT': { listingUrl: 'https://gstat.gov.in/', linkPattern: null, pollMinutes: 1440, autoIngest: false, owner: 'GST Appellate Tribunal' },
  'STATE-GAZETTES': { listingUrl: 'https://egazette.gov.in/', linkPattern: null, pollMinutes: 1440, autoIngest: false, owner: 'State Governments' },
  'STATE-TAX-DEPTS': { listingUrl: 'https://www.gst.gov.in/statewise', linkPattern: null, pollMinutes: 1440, autoIngest: false, owner: 'State Commercial Tax Departments' },
}

/** Extra listings of a source (CBIC publishes notifications and circulars on separate pages). */
const EXTRA_LISTINGS: Record<string, { url: string; pattern: string }[]> = {
  'CBIC-GST': [
    { url: 'https://cbic-gst.gov.in/hindi/circulars.html', pattern: '/pdf/[^"\\s]*circular[^"\\s/]*\\.pdf$' },
    { url: 'https://cbic-gst.gov.in/hindi/integrated-tax-notifications.html', pattern: '/pdf/integrated-tax/(?!.*hindi)[^"\\s]+\\.pdf$' },
  ],
}

const MAX_INGEST_PER_SCAN = 5
const FAILURE_ALERT_AFTER = 3

/** Fills the monitoring settings of sources that have none yet (never overwrites a user's change). */
export async function ensureMonitorConfig(ownerUserId: string) {
  for (const [code, profile] of Object.entries(MONITOR_PROFILES)) {
    await db.execute(sql`update gst.legal_sources set listing_url = ${profile.listingUrl}, link_pattern = ${profile.linkPattern}, poll_minutes = ${profile.pollMinutes},
                         auto_ingest = ${profile.autoIngest}, monitor_enabled = true, official_owner = coalesce(official_owner, ${profile.owner}), parser_version = coalesce(parser_version, 'listing-1')
                         where owner_user_id = ${ownerUserId} and source_code = ${code} and listing_url is null`)
  }
}

// ------------------------------------------------------------- robots.txt

const robotsCache = new Map<string, { at: number; disallow: string[]; allow: string[] }>()

/** Rules for "User-agent: *" (and our own agent) of a host; unreadable robots.txt = allowed. */
async function robotsAllows(url: string): Promise<boolean> {
  const parsed = new URL(url)
  let rules = robotsCache.get(parsed.host)
  if (!rules || Date.now() - rules.at > 6 * 3600_000) {
    rules = { at: Date.now(), disallow: [], allow: [] }
    try {
      const { bytes } = await fetchOfficial(`${parsed.protocol}//${parsed.host}/robots.txt`, { timeoutMs: 20_000, maxBytes: 512 * 1024 })
      let applies = false
      let lastWasAgent = false
      for (const raw of bytes.toString('utf8').split(/\r?\n/)) {
        const line = raw.replace(/#.*$/, '').trim()
        const match = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(line)
        if (!match) continue
        const field = match[1]!.toLowerCase()
        const value = match[2]!.trim()
        if (field === 'user-agent') {
          const ours = value === '*' || /netfix/i.test(value)
          applies = lastWasAgent ? applies || ours : ours
          lastWasAgent = true
          continue
        }
        lastWasAgent = false
        if (!applies || !value) continue
        if (field === 'disallow') rules.disallow.push(value)
        if (field === 'allow') rules.allow.push(value)
      }
    } catch {
      // No robots.txt (or the host is down): the listing fetch itself will report the problem.
    }
    robotsCache.set(parsed.host, rules)
  }
  const path = parsed.pathname + parsed.search
  const matches = (rule: string) => {
    const pattern = rule.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$')
    return new RegExp(`^${pattern}`).test(path)
  }
  const disallow = rules.disallow.filter(matches).sort((a, b) => b.length - a.length)[0]
  const allow = rules.allow.filter(matches).sort((a, b) => b.length - a.length)[0]
  if (!disallow) return true
  return Boolean(allow && allow.length >= disallow.length)
}

// --------------------------------------------------------- listing cache

/**
 * One request per listing page per 10 minutes, however many organisations
 * monitor it: the publisher is not asked again for each organisation. Failures
 * are cached too (for 10 minutes), so an unreachable site is not hammered.
 */
const listingCache = new Map<string, { at: number; page?: { bytes: Buffer; finalUrl: string }; error?: Error }>()
async function fetchListing(url: string, fresh = false) {
  const hit = listingCache.get(url)
  if (!fresh && hit && Date.now() - hit.at < 10 * 60_000) {
    if (hit.error) throw hit.error
    return hit.page!
  }
  try {
    const fetched = await fetchOfficial(url, { timeoutMs: 45_000, maxBytes: 8 * 1024 * 1024 })
    const page = { bytes: fetched.bytes, finalUrl: fetched.finalUrl }
    listingCache.set(url, { at: Date.now(), page })
    return page
  } catch (error) {
    listingCache.set(url, { at: Date.now(), error: error as Error })
    throw error
  } finally {
    if (listingCache.size > 200) for (const [key, value] of listingCache) if (Date.now() - value.at > 10 * 60_000) listingCache.delete(key)
  }
}

// ---------------------------------------------------------------- parsing

const decode = (value: string) => value.replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
const plain = (html: string) => decode(html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim()

/** Document links of a listing page with a readable title (the link text, else its table row). */
export function extractListingLinks(html: string, baseUrl: string, pattern: string): { url: string; title: string }[] {
  const test = new RegExp(pattern, 'i')
  const out = new Map<string, string>()
  const anchor = /<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi
  for (const match of html.matchAll(anchor)) {
    let url: string
    try { url = new URL(decode(match[1]!.trim()), baseUrl).toString() } catch { continue }
    if (!/^https:/i.test(url) || !test.test(new URL(url).pathname)) continue
    if (!isOfficialHost(new URL(url).hostname)) continue
    let title = plain(match[2]!)
    if (title.length < 6 || /^(view|download|click here|english|hindi|pdf)\b/i.test(title)) {
      // CBIC tables: the description sits in the same row as the "View" link.
      const before = html.lastIndexOf('<tr', match.index ?? 0)
      const after = html.indexOf('</tr>', match.index ?? 0)
      if (before >= 0 && after > before && after - before < 8000) title = plain(html.slice(before, after)).replace(/\b(View|Download)\b.*$/i, '').trim()
    }
    if (!out.has(url)) out.set(url, (title || decodeURIComponent(url.split('/').pop() ?? url)).slice(0, 400))
  }
  return [...out].map(([url, title]) => ({ url, title }))
}

// ------------------------------------------------------------------ scans

export type ScanResult = { sourceId: string; sourceCode: string; status: 'OK' | 'FAILED' | 'BLOCKED_BY_ROBOTS' | 'SKIPPED'; linksFound: number; newItems: number; ingested: number; message: string }

/** Scans one source now. */
export async function scanSource(actor: WorkflowActor, sourceId: string, trigger: 'SCHEDULE' | 'MANUAL' | 'CRON' = 'MANUAL'): Promise<ScanResult> {
  const [source] = await rows(sql`select * from gst.legal_sources where id = ${sourceId} and owner_user_id = ${actor.userId} limit 1`)
  if (!source) throw new GstRecordError('Source not found', 404)
  const code = str(source.source_code)
  const listingUrl = str(source.listing_url)
  if (!listingUrl || !/^https:/.test(listingUrl)) return { sourceId, sourceCode: code, status: 'SKIPPED', linksFound: 0, newItems: 0, ingested: 0, message: 'No listing page is configured for this source.' }

  const [run] = await rows(sql`insert into gst.source_scan_runs (owner_user_id, source_id, trigger, status) values (${actor.userId}, ${sourceId}, ${trigger}, 'RUNNING') returning id`)
  const runId = str(run!.id)
  const baseline = num((await rows(sql`select count(*)::int as n from gst.source_items where source_id = ${sourceId}`))[0]?.n) === 0
  const listings = [{ url: listingUrl, pattern: str(source.link_pattern) || null }, ...(EXTRA_LISTINGS[code] ?? []).map((item) => ({ url: item.url, pattern: item.pattern as string | null }))]

  let linksFound = 0
  let newItems = 0
  let ingested = 0
  const errors: string[] = []
  let blocked = 0
  for (const listing of listings) {
    try {
      if (!(await robotsAllows(listing.url))) { blocked += 1; errors.push(`${listing.url}: robots.txt does not allow automated reading`); continue }
      const page = await fetchListing(listing.url, trigger === 'MANUAL')
      const html = page.bytes.toString('utf8')
      if (listing.pattern) {
        const links = extractListingLinks(html, page.finalUrl, listing.pattern)
        linksFound += links.length
        for (const link of links) {
          const inserted = await rows(sql`insert into gst.source_items (owner_user_id, source_id, url, title, status)
                                          values (${actor.userId}, ${sourceId}, ${link.url}, ${link.title}, ${baseline ? 'BASELINE' : 'NEW'})
                                          on conflict (source_id, url) do update set last_seen_at = now()
                                          returning (xmax = 0) as created, id, status`)
          if (inserted[0]?.created && !baseline) newItems += 1
        }
      } else {
        // Watch the page itself: a changed text is an item to look at.
        const text = plain(html)
        const hash = sha256(text)
        const [last] = await rows(sql`select content_hash from gst.source_items where source_id = ${sourceId} and url like ${`${listing.url}#%`} order by first_seen_at desc limit 1`)
        linksFound += 1
        if (!last || str(last.content_hash) !== hash) {
          await db.execute(sql`insert into gst.source_items (owner_user_id, source_id, url, title, content_hash, status)
                               values (${actor.userId}, ${sourceId}, ${`${listing.url}#${new Date().toISOString()}`}, ${`${str(source.name)} — page ${last ? 'changed' : 'first read'}`}, ${hash}, ${last ? 'CHANGED' : 'BASELINE'})
                               on conflict (source_id, url) do nothing`)
          if (last) {
            newItems += 1
            await notify({ ownerUserId: actor.userId, surface: 'GST notices & filings', severity: 'MEDIUM', category: 'SOURCE_PAGE_CHANGED', title: `${str(source.name)}: page changed`,
              body: `The official page ${listing.url} changed since the last check (${new Date().toLocaleString('en-IN')}). Open it to see whether a new notification, circular or judgment was published, then ingest it in Automatic Legal Updates.`,
              link: 'Automatic Legal Updates|Monitored sources', sourceRef: `gst.source_items:${sourceId}:${hash}`, detail: { source: code, url: listing.url } })
          }
        }
      }
    } catch (error) {
      errors.push(`${new URL(listing.url).hostname}: ${(error as Error).message}`)
    }
  }

  // New documents go through the normal pipeline (bounded per scan; the rest wait for the next one).
  if (!baseline && source.auto_ingest) {
    const pending = await rows(sql`select id, url, title from gst.source_items where source_id = ${sourceId} and status = 'NEW' order by first_seen_at limit ${MAX_INGEST_PER_SCAN}`)
    for (const item of pending) {
      try {
        if (!(await robotsAllows(str(item.url)))) { await db.execute(sql`update gst.source_items set status = 'SKIPPED', error = 'robots.txt' where id = ${str(item.id)}`); continue }
        const file = await fetchOfficial(str(item.url), { timeoutMs: 60_000 })
        const name = decodeURIComponent(new URL(str(item.url)).pathname.split('/').pop() || 'document.pdf')
        const result = await ingestLegalUpdate({ ...actor, userName: `${actor.userName}` }, { fileName: name, buffer: file.bytes, jurisdictionCode: str(source.jurisdiction_code) || 'IN-CENTRAL', externalUrl: str(item.url), sourceCode: code })
        await db.execute(sql`update gst.source_items set status = ${result.state === 'DUPLICATE' ? 'DUPLICATE' : 'QUEUED'}, queue_id = ${'queueId' in result ? result.queueId : null}, content_hash = ${sha256(file.bytes)}, error = null where id = ${str(item.id)}`)
        // The publisher's listing title is clearer than a Gazette header line read from the PDF.
        if ('queueId' in result && result.queueId) {
          await db.execute(sql`update gst.update_queue set title = ${str(item.title)} where id = ${result.queueId} and (title is null or title ~* '^\\W*(to be published|government of india|\\[)' or title ~* '\\.pdf$')`)
        }
        ingested += 1
      } catch (error) {
        await db.execute(sql`update gst.source_items set status = 'FAILED', error = ${(error as Error).message.slice(0, 300)} where id = ${str(item.id)}`)
      }
    }
  } else if (!baseline && newItems) {
    const fresh = await rows(sql`select title, url from gst.source_items where source_id = ${sourceId} and status = 'NEW' order by first_seen_at desc limit 5`)
    await notify({ ownerUserId: actor.userId, surface: 'GST notices & filings', severity: 'MEDIUM', category: 'SOURCE_NEW_DOCUMENTS', title: `${str(source.name)}: ${newItems} new document(s)`,
      body: `New on the official source: ${fresh.map((item) => str(item.title)).join('; ')}. Automatic ingestion is off for this source — open Monitored sources to queue them.`,
      link: 'Automatic Legal Updates|Monitored sources', sourceRef: `gst.source_scan_runs:${runId}`, detail: { source: code } })
  }

  const allFailed = errors.length >= listings.length
  const status: ScanResult['status'] = allFailed ? (blocked === listings.length ? 'BLOCKED_BY_ROBOTS' : 'FAILED') : 'OK'
  const message = allFailed ? errors.join(' · ') : `${linksFound} link(s) on the page${baseline ? ' recorded as the baseline' : `, ${newItems} new`}${ingested ? `, ${ingested} sent for review` : ''}${errors.length ? `. Partly failed: ${errors.join(' · ')}` : ''}`
  await db.execute(sql`update gst.source_scan_runs set finished_at = now(), status = ${status}, links_found = ${linksFound}, new_items = ${newItems}, ingested = ${ingested}, error = ${errors.join(' · ').slice(0, 1000) || null} where id = ${runId}`)
  if (status === 'OK') {
    await db.execute(sql`update gst.legal_sources set last_checked_at = now(), last_success_at = now(), consecutive_failures = 0, failure_reason = ${errors.length ? errors.join(' · ').slice(0, 500) : null},
                         health = ${errors.length ? 'DEGRADED' : 'HEALTHY'}, robots_txt_permits = true, last_change_at = case when ${newItems} > 0 then now() else last_change_at end, updated_at = now() where id = ${sourceId}`)
  } else {
    const [updated] = await rows(sql`update gst.legal_sources set last_checked_at = now(), consecutive_failures = coalesce(consecutive_failures, 0) + 1, failure_reason = ${message.slice(0, 500)},
                                     health = ${status === 'BLOCKED_BY_ROBOTS' ? 'BLOCKED' : 'FAILING'}, robots_txt_permits = ${status !== 'BLOCKED_BY_ROBOTS'}, updated_at = now() where id = ${sourceId} returning consecutive_failures`)
    if (num(updated?.consecutive_failures) === FAILURE_ALERT_AFTER) {
      await notify({ ownerUserId: actor.userId, surface: 'GST notices & filings', severity: 'HIGH', category: 'SOURCE_FAILURE', title: `Source monitor failing: ${str(source.name)}`,
        body: `${FAILURE_ALERT_AFTER} checks in a row failed. Last error: ${message}. Updates from this publisher are not being detected — check the source or upload its documents by hand.`,
        link: 'National Engine|Source health', sourceRef: `gst.legal_sources:${sourceId}:${new Date().toISOString().slice(0, 10)}`, detail: { source: code } })
    }
  }
  await auditEvent(actor, 'source_scan', 'legal_source', sourceId, { trigger, status, linksFound, newItems, ingested }, null, str(source.jurisdiction_code) || null)
  return { sourceId, sourceCode: code, status, linksFound, newItems, ingested, message }
}

/** Scans every enabled source whose poll interval has passed (or all, when forced). */
export async function scanDueSources(actor: WorkflowActor, options: { force?: boolean; trigger?: 'SCHEDULE' | 'MANUAL' | 'CRON' } = {}) {
  await ensureMonitorConfig(actor.userId)
  const due = await rows(sql`select id from gst.legal_sources where owner_user_id = ${actor.userId} and monitor_enabled and listing_url like 'https:%'
                             and (${Boolean(options.force)} or last_checked_at is null or last_checked_at < now() - make_interval(mins => greatest(coalesce(poll_minutes, 60), 15)))
                             order by last_checked_at nulls first`)
  const results: ScanResult[] = []
  for (const source of due) {
    try { results.push(await scanSource(actor, str(source.id), options.trigger ?? 'SCHEDULE')) } catch (error) {
      results.push({ sourceId: str(source.id), sourceCode: '', status: 'FAILED', linksFound: 0, newItems: 0, ingested: 0, message: (error as Error).message })
    }
  }
  return results
}

/** Sources with health, schedule and their latest runs and items (Monitored sources / Source health). */
export async function monitorStatus(ownerUserId: string) {
  await ensureMonitorConfig(ownerUserId)
  const sources = await rows(sql`
    select s.id, s.source_code, s.name, s.jurisdiction_code, s.listing_url, s.link_pattern, s.monitor_enabled, s.poll_minutes, s.auto_ingest, s.health, s.last_checked_at, s.last_success_at,
           s.last_change_at, s.failure_reason, s.consecutive_failures, s.robots_txt_permits, s.official_owner,
           (select count(*)::int from gst.source_items i where i.source_id = s.id) as items,
           (select count(*)::int from gst.source_items i where i.source_id = s.id and i.status in ('NEW', 'CHANGED')) as pending,
           (select count(*)::int from gst.source_items i where i.source_id = s.id and i.status = 'QUEUED') as queued
    from gst.legal_sources s where s.owner_user_id = ${ownerUserId} and s.source_code <> 'MANUAL_UPLOAD' order by s.source_code`)
  const runs = await rows(sql`select r.id, r.source_id, s.source_code, r.trigger, r.started_at, r.finished_at, r.status, r.links_found, r.new_items, r.ingested, r.error
                              from gst.source_scan_runs r join gst.legal_sources s on s.id = r.source_id where r.owner_user_id = ${ownerUserId} order by r.started_at desc limit 40`)
  const items = await rows(sql`select i.id, s.source_code, i.url, i.title, i.status, i.first_seen_at, i.queue_id, i.error
                               from gst.source_items i join gst.legal_sources s on s.id = i.source_id
                               where i.owner_user_id = ${ownerUserId} and i.status <> 'BASELINE' order by i.first_seen_at desc limit 60`)
  return { sources, runs, items, scheduler: schedulerInfo() }
}

export function schedulerInfo() {
  const state = (globalThis as { __gstMonitor?: { startedAt: string; lastTickAt: string | null; tickMinutes: number } }).__gstMonitor
  return state
    ? { running: true, startedAt: state.startedAt, lastTickAt: state.lastTickAt, tickMinutes: state.tickMinutes }
    : { running: false, startedAt: null, lastTickAt: null, tickMinutes: 0, reason: process.env.GST_SOURCE_MONITOR === 'off' ? 'Turned off (GST_SOURCE_MONITOR=off).' : 'Starts with the server.' }
}

/** Changes one source's monitoring settings; the listing page must be an official https page. */
export async function configureSource(actor: WorkflowActor, sourceId: string, input: { monitorEnabled?: boolean; pollMinutes?: number; autoIngest?: boolean; listingUrl?: string; linkPattern?: string | null }) {
  if (input.listingUrl !== undefined) {
    let parsed: URL
    try { parsed = new URL(input.listingUrl) } catch { throw new GstRecordError('The listing page must be a full https:// address.') }
    if (parsed.protocol !== 'https:' || !isOfficialHost(parsed.hostname)) throw new GstRecordError('The listing page must be an official https://…gov.in or …nic.in page.')
  }
  if (input.linkPattern) { try { new RegExp(input.linkPattern) } catch { throw new GstRecordError('The link pattern is not a valid regular expression.') } }
  if (input.pollMinutes !== undefined && (!Number.isInteger(input.pollMinutes) || input.pollMinutes < 15 || input.pollMinutes > 43200)) throw new GstRecordError('Check every 15 minutes to 30 days.')
  const [updated] = await rows(sql`update gst.legal_sources set
      monitor_enabled = coalesce(${input.monitorEnabled ?? null}::boolean, monitor_enabled),
      poll_minutes = coalesce(${input.pollMinutes ?? null}::int, poll_minutes),
      auto_ingest = coalesce(${input.autoIngest ?? null}::boolean, auto_ingest),
      listing_url = coalesce(${input.listingUrl ?? null}, listing_url),
      link_pattern = case when ${input.linkPattern !== undefined} then ${input.linkPattern || null} else link_pattern end,
      updated_at = now()
    where id = ${sourceId} and owner_user_id = ${actor.userId} returning id`)
  if (!updated) throw new GstRecordError('Source not found', 404)
  await auditEvent(actor, 'configure_source', 'legal_source', sourceId, input, null, null)
  return { sourceId }
}

/** Sends a NEW item (found while automatic ingestion was off) through the pipeline. */
export async function queueSourceItem(actor: WorkflowActor, itemId: string) {
  const [item] = await rows(sql`select i.id, i.url, s.source_code, s.jurisdiction_code from gst.source_items i join gst.legal_sources s on s.id = i.source_id
                                where i.id = ${itemId} and i.owner_user_id = ${actor.userId} limit 1`)
  if (!item) throw new GstRecordError('Item not found', 404)
  const url = str(item.url).replace(/#.*$/, '')
  const file = await fetchOfficial(url, { timeoutMs: 60_000 })
  const name = decodeURIComponent(new URL(url).pathname.split('/').pop() || 'document.pdf')
  const result = await ingestLegalUpdate(actor, { fileName: /\.\w{2,5}$/.test(name) ? name : `${name || 'page'}.html`, buffer: file.bytes, jurisdictionCode: str(item.jurisdiction_code) || 'IN-CENTRAL', externalUrl: url, sourceCode: str(item.source_code) })
  await db.execute(sql`update gst.source_items set status = ${result.state === 'DUPLICATE' ? 'DUPLICATE' : 'QUEUED'}, queue_id = ${'queueId' in result ? result.queueId : null}, error = null where id = ${itemId}`)
  return result
}
