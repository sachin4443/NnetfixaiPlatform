import { NextResponse } from 'next/server'
import { z } from 'zod'
import { pool } from '@/lib/db/index'
import { nameKey } from '@/lib/migration/clean'

/**
 * Business groups ("Group" in the portal): sets of companies of the
 * organisation, e.g. "MARG Group". A company belongs to at most one group.
 * The group chosen at the top of the portal is kept in the nf_group cookie;
 * company lists (finance, organisation master, GST, property, email,
 * employees …) then show only that group's companies.
 * All queries run in the organisation's own database (tenant context).
 */

export const ACTIVE_GROUP_COOKIE = 'nf_group'
const uuid = z.string().uuid()

export type BusinessGroup = { id: string; code: string; name: string; description: string | null; companies: number; updatedAt: string }

export class GroupError extends Error {
  status: number
  constructor(message: string, status = 400) {
    super(message)
    this.status = status
  }
}

/** Group id chosen at the top of the portal (cookie), or null for all groups. */
export function requestedGroupId(request: Request): string | null {
  const cookie = request.headers.get('cookie') ?? ''
  const match = cookie.match(new RegExp(`(?:^|;\\s*)${ACTIVE_GROUP_COOKIE}=([^;]+)`))
  const value = match ? decodeURIComponent(match[1]) : ''
  return uuid.safeParse(value).success ? value : null
}

/** The chosen group when it belongs to this workspace, else null (all companies). */
export async function activeGroupId(request: Request, owner: string): Promise<string | null> {
  const id = requestedGroupId(request)
  if (!id) return null
  const { rows } = await pool.query('SELECT 1 FROM business_groups WHERE id = $1 AND owner_user_id = $2', [id, owner])
  return rows.length ? id : null
}

async function nextCode(owner: string) {
  const { rows } = await pool.query<{ code: string }>(`SELECT code FROM business_groups WHERE owner_user_id = $1 AND code ~ '^GRP-[0-9]+$'`, [owner])
  const max = rows.reduce((m, r) => Math.max(m, Number(r.code.slice(4))), 0)
  return `GRP-${String(max + 1).padStart(3, '0')}`
}

/**
 * First use: an organisation that has companies but no group yet gets one
 * group (named after the organisation) holding all its companies.
 */
export async function ensureDefaultGroup(owner: string, organizationName: string, actor: string) {
  const { rows: [state] } = await pool.query<{ groups: number; loose: number }>(
    `SELECT (SELECT count(*)::int FROM business_groups WHERE owner_user_id = $1) AS groups,
            (SELECT count(*)::int FROM organization_master_companies WHERE owner_user_id = $1 AND business_group_id IS NULL) AS loose`, [owner])
  if (state.groups > 0 || state.loose === 0) return null
  const name = (organizationName || 'Main group').slice(0, 120)
  const { rows: [group] } = await pool.query<{ id: string }>(
    `INSERT INTO business_groups (owner_user_id, code, name, description, created_by) VALUES ($1, 'GRP-001', $2, $3, $4)
     ON CONFLICT DO NOTHING RETURNING id`, [owner, name, 'Created automatically with all existing companies.', actor])
  if (!group) return null
  await pool.query('UPDATE organization_master_companies SET business_group_id = $2 WHERE owner_user_id = $1 AND business_group_id IS NULL', [owner, group.id])
  return group.id
}

export async function listGroups(owner: string): Promise<{ groups: BusinessGroup[]; ungrouped: number; total: number }> {
  const { rows } = await pool.query<BusinessGroup>(
    `SELECT g.id, g.code, g.name, g.description, g.updated_at AS "updatedAt",
            (SELECT count(*)::int FROM organization_master_companies c WHERE c.owner_user_id = g.owner_user_id AND c.business_group_id = g.id) AS companies
     FROM business_groups g WHERE g.owner_user_id = $1 ORDER BY lower(g.name)`, [owner])
  const { rows: [counts] } = await pool.query<{ ungrouped: number; total: number }>(
    `SELECT count(*) FILTER (WHERE business_group_id IS NULL)::int AS ungrouped, count(*)::int AS total
     FROM organization_master_companies WHERE owner_user_id = $1`, [owner])
  return { groups: rows, ungrouped: counts.ungrouped, total: counts.total }
}

export const groupInputSchema = z.object({
  name: z.string().trim().min(2, 'Enter the group name.').max(120),
  code: z.string().trim().max(30).regex(/^[A-Za-z0-9_-]*$/, 'Code: letters, digits, - and _ only.').optional().default(''),
  description: z.string().trim().max(500).optional().default(''),
})

function unique(error: unknown): never {
  if ((error as { code?: string }).code === '23505') {
    const detail = String((error as { constraint?: string }).constraint ?? '')
    throw new GroupError(detail.includes('code') ? 'Another group already has this code.' : 'Another group already has this name.', 409)
  }
  throw error
}

export async function createGroup(owner: string, input: z.infer<typeof groupInputSchema>, actor: string) {
  const code = input.code ? input.code.toUpperCase() : await nextCode(owner)
  try {
    const { rows: [group] } = await pool.query<{ id: string }>(
      'INSERT INTO business_groups (owner_user_id, code, name, description, created_by) VALUES ($1, $2, $3, $4, $5) RETURNING id',
      [owner, code, input.name, input.description || null, actor])
    return group.id
  } catch (error) { unique(error) }
}

export async function updateGroup(owner: string, id: string, input: z.infer<typeof groupInputSchema>) {
  try {
    const { rowCount } = await pool.query(
      `UPDATE business_groups SET name = $3, code = COALESCE(NULLIF($4, ''), code), description = $5, updated_at = now()
       WHERE id = $1 AND owner_user_id = $2`, [id, owner, input.name, input.code.toUpperCase(), input.description || null])
    if (!rowCount) throw new GroupError('Group not found.', 404)
  } catch (error) { if (error instanceof GroupError) throw error; unique(error) }
}

/** Deletes a group; its companies stay and become "Not in a group". */
export async function deleteGroup(owner: string, id: string) {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const { rowCount: moved } = await client.query('UPDATE organization_master_companies SET business_group_id = NULL WHERE owner_user_id = $1 AND business_group_id = $2', [owner, id])
    const { rowCount } = await client.query('DELETE FROM business_groups WHERE id = $1 AND owner_user_id = $2', [id, owner])
    if (!rowCount) throw new GroupError('Group not found.', 404)
    await client.query('COMMIT')
    return moved ?? 0
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}

export type GroupCompany = { id: string; companyCode: string; legalName: string; pan: string | null; cin: string | null; status: string; businessGroupId: string | null }

/** Companies of one group; "ungrouped" lists those in no group, "all" every company. */
export async function groupCompanies(owner: string, group: string): Promise<GroupCompany[]> {
  const where = group === 'all' ? '' : group === 'ungrouped' ? 'AND business_group_id IS NULL' : 'AND business_group_id = $2'
  const { rows } = await pool.query<GroupCompany>(
    `SELECT id, company_code AS "companyCode", legal_name AS "legalName", pan, cin, status, business_group_id AS "businessGroupId"
     FROM organization_master_companies WHERE owner_user_id = $1 ${where} ORDER BY lower(legal_name) LIMIT 10000`,
    group === 'all' || group === 'ungrouped' ? [owner] : [owner, group])
  return rows
}

/** Moves companies to a group (null = no group). Returns how many moved. */
export async function moveCompanies(owner: string, companyIds: string[], groupId: string | null) {
  if (groupId) {
    const { rows } = await pool.query('SELECT 1 FROM business_groups WHERE id = $1 AND owner_user_id = $2', [groupId, owner])
    if (!rows.length) throw new GroupError('Group not found.', 404)
  }
  const { rowCount } = await pool.query(
    'UPDATE organization_master_companies SET business_group_id = $3, updated_at = now() WHERE owner_user_id = $1 AND id = ANY($2::uuid[])',
    [owner, companyIds, groupId])
  return rowCount ?? 0
}

// ---------------------------------------------------------------- Excel list of companies

const HEAD = {
  companyCode: ['company code', 'company id', 'code', 'company code / id'],
  groupCompanyCode: ['group company code', 'group company id', 'gc code', 'group company'],
  legalName: ['legal name', 'company name', 'name', 'company', 'name of the company', 'entity name', 'legal name of the company'],
  pan: ['pan', 'pan number', 'company pan'],
  cin: ['cin', 'cin / llpin / registration number', 'cin / llpin', 'llpin', 'registration number'],
} as const
type Field = keyof typeof HEAD
const norm = (v: unknown) => String(v ?? '').toLowerCase().replace(/[^a-z0-9/]+/g, ' ').trim()

export type GroupImportRow = { row: number; sheet: string; text: string; companyId: string | null; legalName: string | null; currentGroup: string | null; how: string | null }

/**
 * Reads a list of companies (any sheet with a column such as Company code,
 * Legal name / Company name, PAN, CIN or Group company code) and finds each
 * company of this organisation it names. Matching order: company code, group
 * company code, PAN, CIN, then legal name (spelling of "Pvt Ltd" and capitals
 * do not matter).
 */
export async function matchCompanyList(owner: string, sheets: Array<{ name: string; rows: unknown[][] }>) {
  const { rows: companies } = await pool.query<{ id: string; code: string; name: string; pan: string | null; cin: string | null; gc: string | null; group: string | null }>(
    `SELECT c.id, c.company_code AS code, c.legal_name AS name, c.pan, c.cin, g.company_id AS gc, c.business_group_id AS "group"
     FROM organization_master_companies c LEFT JOIN group_company_master g ON g.id = c.group_company_id AND g.owner_user_id = c.owner_user_id
     WHERE c.owner_user_id = $1`, [owner]).catch(async () => pool.query(
    `SELECT id, company_code AS code, legal_name AS name, pan, cin, NULL AS gc, business_group_id AS "group" FROM organization_master_companies WHERE owner_user_id = $1`, [owner]))
  const index: Record<Field, Map<string, typeof companies[number]>> = {
    companyCode: new Map(), groupCompanyCode: new Map(), legalName: new Map(), pan: new Map(), cin: new Map(),
  }
  for (const c of companies) {
    index.companyCode.set(c.code.toUpperCase(), c)
    if (c.gc) index.groupCompanyCode.set(c.gc.toUpperCase(), c)
    index.legalName.set(nameKey(c.name), c)
    if (c.pan) index.pan.set(c.pan.toUpperCase(), c)
    if (c.cin) index.cin.set(c.cin.toUpperCase(), c)
  }
  const out: GroupImportRow[] = []
  let readSheets = 0
  for (const sheet of sheets) {
    let headerAt = -1
    let columns: Partial<Record<Field, number>> = {}
    for (let i = 0; i < Math.min(sheet.rows.length, 15); i++) {
      const cells = (sheet.rows[i] ?? []).map(norm)
      const found: Partial<Record<Field, number>> = {}
      cells.forEach((cell, col) => {
        for (const field of Object.keys(HEAD) as Field[]) if (found[field] === undefined && (HEAD[field] as readonly string[]).includes(cell)) found[field] = col
      })
      if (Object.keys(found).length) { headerAt = i; columns = found; break }
    }
    if (headerAt < 0 || /guide|instruction/i.test(sheet.name)) continue
    readSheets += 1
    for (let r = headerAt + 1; r < sheet.rows.length; r++) {
      const row = sheet.rows[r] ?? []
      const value = (f: Field) => (columns[f] === undefined ? '' : String(row[columns[f]!] ?? '').trim())
      const values = (Object.keys(columns) as Field[]).map(value).filter(Boolean)
      if (!values.length) continue
      let hit: typeof companies[number] | undefined
      let how: string | null = null
      const tryField = (f: Field, key: string) => { if (!hit && key) { hit = index[f].get(key); if (hit) how = f } }
      tryField('companyCode', value('companyCode').toUpperCase())
      tryField('groupCompanyCode', value('groupCompanyCode').toUpperCase())
      tryField('pan', value('pan').toUpperCase().replace(/[^A-Z0-9]/g, ''))
      tryField('cin', value('cin').toUpperCase().replace(/[^A-Z0-9]/g, ''))
      tryField('legalName', value('legalName') ? nameKey(value('legalName')) : '')
      const found = hit as typeof companies[number] | undefined
      out.push({ row: r + 1, sheet: sheet.name, text: values.join(' · ').slice(0, 200), companyId: found?.id ?? null, legalName: found?.name ?? null, currentGroup: found?.group ?? null, how })
    }
  }
  return { rows: out, readSheets }
}

/** JSON error response for a failed group request (no internal details). */
export function groupFailed(error: unknown) {
  if (error instanceof GroupError) return NextResponse.json({ error: error.message }, { status: error.status })
  console.error('business groups failed', (error as Error).message)
  return NextResponse.json({ error: 'Could not complete the group request.' }, { status: 500 })
}


/** Ids of the companies in one group (for lists that are filtered in memory). */
export async function groupCompanyIds(owner: string, groupId: string): Promise<string[]> {
  const { rows } = await pool.query<{ id: string }>('SELECT id FROM organization_master_companies WHERE owner_user_id = $1 AND business_group_id = $2', [owner, groupId])
  return rows.map((r) => r.id)
}
