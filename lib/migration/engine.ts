import * as XLSX from 'xlsx'
import type { PoolClient } from 'pg'
import { groupCompanyImportFields, organizationCompanyFields, organizationSections, sectionByKey, type MasterField } from '@/lib/organization-master-definitions'
import { companySchema, compactData, dedupKey, makeRecordSchema, searchText, statusFor, titleFor } from '@/lib/organization-master-validation'
import { cleanCell, nameKey, normalizeHeader } from './clean'

/**
 * Bulk data migration: several workbooks at once (company profiles, directors,
 * addresses, any other Organisation master tab, group companies). Each sheet is
 * recognised from its column headings, cleaned, linked to its company (by company
 * code, group company code or company name, including companies created by the same
 * run) and checked with the same rules as manual entry. Nothing is written until
 * commit, and a committed run can be undone.
 */

export type Issue = { row: number; message: string }
/** The same fix on many rows is reported once, with the rows it applied to. */
export type Note = { message: string; rows: number[] }
export type SheetReport = {
  file: string; sheet: string; kind: string | null; label: string; headerRow: number
  rows: number; ready: number; skipped: number; created: number; updated: number
  matchedColumns: string[]; ignoredColumns: string[]; warnings: Note[]; errors: Issue[]
}
export type MigrationPlan = {
  sheets: SheetReport[]
  totals: { groupsNew: number; companiesNew: number; companiesUpdated: number; recordsNew: number; recordsUpdated: number; rowsSkipped: number; warnings: number }
  sections: Record<string, { label: string; created: number; updated: number }>
}
export type WorkbookInput = { name: string; data: Buffer }

const REL: MasterField[] = [
  { key: 'groupCompanyCode', label: 'Group company code', type: 'text', maxLength: 40 },
  { key: 'companyCode', label: 'Company code', type: 'text', maxLength: 40 },
  { key: 'companyName', label: 'Company name', type: 'text', maxLength: 200 },
]
const EXTRA_HEADERS: Record<string, string> = { companyname: 'companyName', name: 'companyName', legalname: 'legalName', groupcode: 'groupCompanyCode', groupcompanyid: 'groupCompanyCode' }

type Kind = { key: string; label: string; fields: MasterField[]; rel: MasterField[] }
const KINDS: Kind[] = [
  { key: 'companies', label: 'Company profile', fields: [...organizationCompanyFields], rel: [REL[0]] },
  { key: 'groups', label: 'Group companies', fields: [...groupCompanyImportFields], rel: [] },
  ...organizationSections.map((s) => ({ key: s.key, label: s.label, fields: [...s.fields], rel: REL })),
]

type Sheet = { file: string; sheet: string; kind: Kind; headerRow: number; columns: Array<MasterField | null>; headers: string[]; rows: Array<{ row: number; cells: unknown[] }> }

function mapHeader(kind: Kind, header: string): MasterField | null {
  const norm = normalizeHeader(header)
  if (!norm) return null
  const all = [...kind.rel, ...kind.fields]
  return all.find((f) => normalizeHeader(f.label) === norm) ?? all.find((f) => normalizeHeader(f.key) === norm)
    ?? (EXTRA_HEADERS[norm] ? all.find((f) => f.key === EXTRA_HEADERS[norm]) ?? null : null)
}

/** Best kind for a heading row: most matched data columns (relationship columns do not count). */
function detect(headers: string[]): { kind: Kind; score: number; columns: Array<MasterField | null> } | null {
  let best: { kind: Kind; score: number; columns: Array<MasterField | null> } | null = null
  for (const kind of KINDS) {
    const seen = new Set<string>()
    const columns = headers.map((h) => {
      const f = mapHeader(kind, h)
      if (!f || seen.has(f.key)) return null
      seen.add(f.key)
      return f
    })
    const score = columns.filter((f) => f && !kind.rel.includes(f)).length
    const required = kind.fields.filter((f) => f.required)
    const coverage = required.length ? required.filter((f) => seen.has(f.key)).length / required.length : 1
    const weighted = score + coverage
    if (score >= 2 && (!best || weighted > best.score)) best = { kind, score: weighted, columns }
  }
  return best
}

export function readSheets(files: WorkbookInput[]): { sheets: Sheet[]; unknown: SheetReport[] } {
  const sheets: Sheet[] = []
  const unknown: SheetReport[] = []
  for (const file of files) {
    let book: XLSX.WorkBook
    try { book = XLSX.read(file.data, { type: 'buffer', cellDates: false }) } catch {
      unknown.push(blankReport(file.name, '-', 'Could not read this file. Use .xlsx, .xls or .csv.'))
      continue
    }
    for (const sheetName of book.SheetNames) {
      const matrix = XLSX.utils.sheet_to_json<unknown[]>(book.Sheets[sheetName], { header: 1, raw: true, defval: '', blankrows: true })
      if (!matrix.length) continue
      const first = String(matrix[0]?.[0] ?? '').trim().toLowerCase()
      if (/guide|instruction|read ?me|help|lookup|list/i.test(sheetName) || first === 'column heading') continue
      let found: (ReturnType<typeof detect> & { headerRow: number }) | null = null
      for (let r = 0; r < Math.min(10, matrix.length); r++) {
        const hit = detect((matrix[r] ?? []).map((c) => String(c ?? '').trim()))
        if (hit && (!found || hit.score > found.score)) found = { ...hit, headerRow: r }
      }
      if (!found) { unknown.push(blankReport(file.name, sheetName, 'Could not tell what this sheet holds from its column headings. Use a portal template (Organisation master → Import → Template).')); continue }
      const headers = (matrix[found.headerRow] ?? []).map((c) => String(c ?? '').trim())
      const rows = matrix.slice(found.headerRow + 1).map((cells, i) => ({ row: found!.headerRow + i + 2, cells: cells ?? [] }))
        .filter(({ cells }) => found!.columns.some((f, i) => f && String(cells[i] ?? '').trim() !== ''))
      sheets.push({ file: file.name, sheet: sheetName, kind: found.kind, headerRow: found.headerRow + 1, columns: found.columns, headers, rows })
    }
  }
  return { sheets, unknown }
}

function blankReport(file: string, sheet: string, message: string): SheetReport {
  return { file, sheet, kind: null, label: 'Not recognised', headerRow: 0, rows: 0, ready: 0, skipped: 0, created: 0, updated: 0, matchedColumns: [], ignoredColumns: [], warnings: [], errors: [{ row: 0, message }] }
}

// ── Planning ────────────────────────────────────────────────────────────────

type ExistingCompany = { id: string; companyCode: string; legalName: string; pan: string | null; groupCompanyId: string | null }
type ExistingGroup = { id: string; companyId: string; groupCode: string | null; companyName: string }
type PlannedCompany = { ref: string; existingId: string | null; data: Record<string, unknown>; groupRef: string | null; sheet: SheetReport; row: number }
type PlannedGroup = { ref: string; existingId: string | null; companyId: string; data: Record<string, unknown> }
type PlannedRecord = { section: string; companyRef: string; data: Record<string, unknown>; key: string; existingId?: string; sheet: SheetReport }

export type Prepared = { plan: MigrationPlan; groups: PlannedGroup[]; companies: PlannedCompany[]; records: PlannedRecord[] }

const COMPANY_DEFAULTS: Record<string, string> = { accountingCurrency: 'INR', country: 'India', status: 'Active', recordStatus: 'Draft' }

function textOf(v: unknown) { return v === undefined || v === null ? '' : String(v).trim() }

export async function prepare(client: PoolClient, owner: string, files: WorkbookInput[]): Promise<Prepared> {
  const { sheets, unknown } = readSheets(files)
  const reports: SheetReport[] = [...unknown]

  const { rows: dbCompanies } = await client.query<ExistingCompany>(`SELECT id, company_code AS "companyCode", legal_name AS "legalName", pan, group_company_id AS "groupCompanyId" FROM organization_master_companies WHERE owner_user_id = $1`, [owner])
  const { rows: dbGroups } = await client.query<ExistingGroup>(`SELECT id, company_id AS "companyId", group_code AS "groupCode", company_name AS "companyName" FROM group_company_master WHERE owner_user_id = $1`, [owner])

  // Lookup of companies (existing and planned) by code, group code and name.
  const groups = new Map<string, PlannedGroup>() // key: lower group code
  const groupAlias = new Map<string, string>() // GRP code / GC id / name → ref
  for (const g of dbGroups) {
    const ref = `g:${g.id}`
    groups.set(ref, { ref, existingId: g.id, companyId: g.companyId, data: {} })
    groupAlias.set(g.companyId.toLowerCase(), ref)
    if (g.groupCode) groupAlias.set(g.groupCode.toLowerCase(), ref)
    groupAlias.set(`name:${nameKey(g.companyName)}`, ref)
  }
  const companies = new Map<string, PlannedCompany>()
  const byCode = new Map<string, string>(), byName = new Map<string, string>(), byGroup = new Map<string, string>(), byPan = new Map<string, string>()
  for (const c of dbCompanies) {
    const ref = `c:${c.id}`
    companies.set(ref, { ref, existingId: c.id, data: {}, groupRef: c.groupCompanyId ? `g:${c.groupCompanyId}` : null, sheet: null as unknown as SheetReport, row: 0 })
    byCode.set(c.companyCode.toLowerCase(), ref)
    byName.set(nameKey(c.legalName), ref)
    if (c.pan) byPan.set(c.pan, ref)
    if (c.groupCompanyId) byGroup.set(`g:${c.groupCompanyId}`, ref)
  }
  const plannedRecords: PlannedRecord[] = []
  const order = (k: string) => (k === 'groups' ? 0 : k === 'companies' ? 1 : 2)
  sheets.sort((a, b) => order(a.kind.key) - order(b.kind.key))

  for (const sheet of sheets) {
    const report: SheetReport = {
      file: sheet.file, sheet: sheet.sheet, kind: sheet.kind.key, label: sheet.kind.label, headerRow: sheet.headerRow, rows: sheet.rows.length,
      ready: 0, skipped: 0, created: 0, updated: 0,
      matchedColumns: sheet.columns.filter(Boolean).map((f) => f!.label),
      ignoredColumns: sheet.headers.filter((h, i) => h && !sheet.columns[i]),
      warnings: [], errors: [],
    }
    reports.push(report)
    for (const { row, cells } of sheet.rows) {
      const warn = (message: string) => {
        const note = report.warnings.find((w) => w.message === message)
        if (note) note.rows.push(row)
        else report.warnings.push({ message, rows: [row] })
      }
      const fail = (message: string) => { report.errors.push({ row, message }); report.skipped++ }
      const values: Record<string, string | number> = {}
      sheet.columns.forEach((field, i) => {
        if (!field) return
        const cleaned = cleanCell(field.key === 'dinDpin' ? { ...field, maxLength: 300 } : field, cells[i])
        if (cleaned.warning) warn(cleaned.warning)
        if (cleaned.value !== '' && values[field.key] === undefined) values[field.key] = cleaned.value
      })
      const kind = sheet.kind.key

      if (kind === 'groups') {
        const name = textOf(values.companyName)
        if (!name) { fail('Company name is empty.'); continue }
        const ref = groupAlias.get(`name:${nameKey(name)}`)
        if (ref && groups.get(ref)!.existingId) { warn(`"${name}" is already in the group master; left as it is.`); report.ready++; continue }
        const newRef = ref ?? `ng:${groups.size}`
        groups.set(newRef, { ref: newRef, existingId: null, companyId: '', data: values })
        groupAlias.set(`name:${nameKey(name)}`, newRef)
        report.ready++
        continue
      }

      if (kind === 'companies') {
        const groupCode = textOf(values.groupCompanyCode)
        const legalName = textOf(values.legalName)
        if (!legalName) { fail('Legal name is empty.'); continue }
        let code = textOf(values.companyCode)
        if (!code && groupCode) { code = groupCode; warn('Company code was empty; the group company code (GC-…) is used as the company code.') }
        const ref = (code && byCode.get(code.toLowerCase())) || byName.get(nameKey(legalName)) || (!code && values.pan ? byPan.get(String(values.pan)) : undefined)
        const existing = ref ? companies.get(ref)! : null
        if (existing && !existing.existingId) { fail(`"${legalName}" appears twice in the files; only the first row is used.`); continue }
        if (!code && !existing) { fail('Company code is empty (and there is no group company code to use instead).'); continue }
        if (code && !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(code)) { fail(`Company code "${code}" may only use letters, numbers, dots, underscores or hyphens.`); continue }
        for (const [key, value] of Object.entries(COMPANY_DEFAULTS)) if (values[key] === undefined && !existing) values[key] = value
        if (values.entityType === undefined && !existing) { values.entityType = 'Other'; warn('Entity type was empty; saved as "Other".') }
        if (values.pan) {
          const owner = byPan.get(String(values.pan))
          if (owner && owner !== ref) { warn(`PAN ${values.pan} is already used by another company (${companies.get(owner)?.data.legalName ?? 'existing'}); left empty here.`); delete values.pan }
        }
        const data: Record<string, unknown> = { ...values }
        delete data.groupCompanyCode
        if (code) data.companyCode = code
        // Full check only for new companies; an update merges into the stored row.
        if (!existing) {
          const parsed = companySchema.safeParse({ ...data, groupCompanyId: '' })
          if (!parsed.success) { fail(parsed.error.issues.map((i) => `${labelOf(String(i.path[0]))}: ${i.message}`).join(' · ')); continue }
        }
        // Group link: an existing group company, else one created from this row.
        let groupRef: string | null = existing?.groupRef ?? null
        if (groupCode) {
          groupRef = groupAlias.get(groupCode.toLowerCase()) ?? null
          if (!groupRef) {
            groupRef = `ng:${groups.size}`
            groups.set(groupRef, { ref: groupRef, existingId: null, companyId: groupCode, data: { companyName: legalName, groupName: values.tradeName, entityType: values.entityType, pan: values.pan, gstin: values.gstin, registeredAddress: [values.registeredAddressLine1, values.registeredAddressLine2].filter(Boolean).join(', '), city: values.city, state: values.state, pinCode: values.postalCode, country: values.country, email: values.email, contactNumber: values.phone, website: values.website, status: values.status === 'Inactive' || values.status === 'Dissolved' ? values.status : 'Active' } })
            groupAlias.set(groupCode.toLowerCase(), groupRef)
          }
        }
        const newRef = existing?.ref ?? `nc:${companies.size}`
        const planned: PlannedCompany = { ref: newRef, existingId: existing?.existingId ?? null, data, groupRef, sheet: report, row }
        companies.set(newRef, planned)
        if (code) byCode.set(code.toLowerCase(), newRef)
        byName.set(nameKey(legalName), newRef)
        if (data.pan) byPan.set(String(data.pan), newRef)
        if (groupRef) byGroup.set(groupRef, newRef)
        report.ready++
        continue
      }

      // A record of one Organisation master tab.
      const code = textOf(values.companyCode), groupCode = textOf(values.groupCompanyCode), companyName = textOf(values.companyName)
      const companyRef = (code && (byCode.get(code.toLowerCase()) ?? (groupAlias.get(code.toLowerCase()) ? byGroup.get(groupAlias.get(code.toLowerCase())!) : undefined)))
        || (groupCode && (groupAlias.get(groupCode.toLowerCase()) ? byGroup.get(groupAlias.get(groupCode.toLowerCase())!) : byCode.get(groupCode.toLowerCase())))
        || (companyName && byName.get(nameKey(companyName)))
      if (!companyRef) { fail(`Company not found (code "${code || groupCode || '-'}", name "${companyName || '-'}"). Add it in the company profile file or in Organisation master first.`); continue }
      const data: Record<string, unknown> = { ...values }
      delete data.groupCompanyCode; delete data.companyCode; delete data.companyName
      if (kind === 'people') {
        fixPerson(data, warn)
        if (!textOf(data.fullName)) { fail('Full legal name and DIN are both empty.'); continue }
        if (typeof data.dinDpin === 'string' && data.dinDpin.length > 20) { warn('DIN / DPIN was longer than 20 characters and was shortened.'); data.dinDpin = data.dinDpin.slice(0, 20) }
      }
      if (kind === 'addresses' && data.effectiveTo && data.effectiveTo === data.effectiveFrom) { warn('Effective to was the same as Effective from; left empty (address treated as current).'); delete data.effectiveTo }
      const section = sectionByKey[kind]
      for (const field of section.fields) {
        if (!field.required || data[field.key] !== undefined) continue
        if (field.key === 'status' && field.options?.includes('Active')) { data.status = 'Active'; continue }
      }
      const parsed = makeRecordSchema(kind)!.safeParse(data)
      if (!parsed.success) { fail(parsed.error.issues.map((i) => `${section.fields.find((f) => f.key === i.path[0])?.label ?? String(i.path[0])}: ${i.message}`).join(' · ')); continue }
      const clean = compactData(parsed.data as Record<string, unknown>)
      if (!titleFor(kind, clean)) { fail(`${section.fields.find((f) => f.key === section.titleField)?.label ?? 'Title'} is empty.`); continue }
      const key = dedupKey(kind, clean)
      const twin = plannedRecords.find((r) => r.section === kind && r.companyRef === companyRef && r.key === key)
      if (twin) { Object.assign(twin.data, clean); warn('Same record appears again for this company; the rows were merged.'); report.ready++; continue }
      plannedRecords.push({ section: kind, companyRef, data: clean, key, sheet: report })
      report.ready++
    }
  }

  // Existing records are updated instead of duplicated.
  const existingIds = [...companies.values()].filter((c) => c.existingId).map((c) => c.existingId!)
  const sectionsUsed = [...new Set(plannedRecords.map((r) => r.section))]
  for (const section of sectionsUsed) {
    if (!existingIds.length) break
    const { rows } = await client.query<{ id: string; organization_id: string; data: Record<string, unknown> }>(`SELECT id, organization_id, data FROM ${tableOf(section)} WHERE owner_user_id = $1 AND organization_id = ANY($2::uuid[])`, [owner, existingIds])
    const index = new Map(rows.map((r) => [`c:${r.organization_id}|${dedupKey(section, r.data)}`, r]))
    for (const record of plannedRecords.filter((r) => r.section === section)) {
      const hit = index.get(`${record.companyRef}|${record.key}`)
      if (hit) { record.existingId = hit.id; record.data = { ...hit.data, ...record.data } }
    }
  }

  const sectionsSummary: MigrationPlan['sections'] = {}
  for (const r of plannedRecords) {
    const s = (sectionsSummary[r.section] ??= { label: sectionByKey[r.section].label, created: 0, updated: 0 })
    if (r.existingId) { s.updated++; r.sheet.updated++ } else { s.created++; r.sheet.created++ }
  }
  const plannedCompanies = [...companies.values()].filter((c) => c.sheet)
  for (const c of plannedCompanies) c.existingId ? c.sheet.updated++ : c.sheet.created++
  const plannedGroups = [...groups.values()].filter((g) => !g.existingId)
  const plan: MigrationPlan = {
    sheets: reports,
    sections: sectionsSummary,
    totals: {
      groupsNew: plannedGroups.length,
      companiesNew: plannedCompanies.filter((c) => !c.existingId).length,
      companiesUpdated: plannedCompanies.filter((c) => c.existingId).length,
      recordsNew: plannedRecords.filter((r) => !r.existingId).length,
      recordsUpdated: plannedRecords.filter((r) => r.existingId).length,
      rowsSkipped: reports.reduce((n, r) => n + r.skipped, 0),
      warnings: reports.reduce((n, r) => n + r.warnings.reduce((m, w) => m + w.rows.length, 0), 0),
    },
  }
  return { plan, groups: plannedGroups, companies: plannedCompanies, records: plannedRecords }
}

/** Directors files often carry "DIN-NAME" in the DIN column and no name. */
function fixPerson(data: Record<string, unknown>, warn: (m: string) => void) {
  const din = textOf(data.dinDpin)
  const match = din.match(/^(\d{8})\s*[-–:]?\s*(.*)$/)
  if (match) {
    data.dinDpin = match[1]
    const rest = match[2].replace(/[.\s]+$/, '').trim()
    if (!textOf(data.fullName)) {
      const looksLikeRole = !rest || /^(additional |managing |nominee |whole[- ]time |independent )?director$/i.test(rest)
      data.fullName = looksLikeRole ? `DIN ${match[1]}` : rest
      warn(looksLikeRole ? 'No name in the DIN column; saved as "DIN <number>" — add the name later.' : 'Name taken from the DIN column ("DIN-NAME" split into DIN and name).')
    }
  } else if (din && !textOf(data.fullName)) {
    data.fullName = din
    warn(`DIN column "${din}" has no 8-digit DIN; used as the name.`)
    delete data.dinDpin
  }
}

const COMPANY_LABELS = Object.fromEntries(organizationCompanyFields.map((f) => [f.key, f.label]))
function labelOf(key: string) { return COMPANY_LABELS[key] ?? key }

const SECTION_TABLES: Record<string, string> = Object.fromEntries(organizationSections.map((s) => [s.key, `organization_master_${s.key.replace(/-/g, '_')}`]))
export function tableOf(section: string) {
  const table = SECTION_TABLES[section]
  if (!table) throw new Error('Unknown section')
  return table
}
export const SECTION_TABLE_NAMES = Object.values(SECTION_TABLES)

// ── Commit ──────────────────────────────────────────────────────────────────

const COMPANY_COLUMNS: Record<string, string> = {
  companyCode: 'company_code', legalName: 'legal_name', tradeName: 'trade_name', entityType: 'entity_type', previousNames: 'previous_names',
  incorporationDate: 'incorporation_date', commencementDate: 'commencement_date', cin: 'cin', pan: 'pan', tan: 'tan', gstin: 'gstin',
  pfNumber: 'pf_number', esiNumber: 'esi_number', website: 'website', email: 'email', phone: 'phone',
  registeredAddressLine1: 'registered_address_line1', registeredAddressLine2: 'registered_address_line2', city: 'city', state: 'state',
  postalCode: 'postal_code', country: 'country', industry: 'industry', mainBusinessActivity: 'main_business_activity', nicCodes: 'nic_codes',
  fiscalYear: 'fiscal_year', accountingCurrency: 'accounting_currency', groupRelationship: 'group_relationship', ownershipPercentage: 'ownership_percentage',
  relationshipManager: 'relationship_manager', status: 'status', recordStatus: 'record_status',
}
const GROUP_COLUMNS: Record<string, string> = {
  companyName: 'company_name', groupName: 'group_name', parentCompanyName: 'parent_company_name', entityType: 'entity_type', pan: 'pan', gstin: 'gstin',
  registeredAddress: 'registered_address', city: 'city', state: 'state', pinCode: 'pin_code', country: 'country', contactPerson: 'contact_person',
  contactNumber: 'contact_number', email: 'email', website: 'website', groupStructureType: 'group_structure_type', incorporationDetails: 'incorporation_details',
  remarks: 'remarks', status: 'status',
}

export type CreatedIds = { groups: string[]; companies: string[]; records: Record<string, string[]> }

export async function commit(client: PoolClient, owner: string, actor: string, prepared: Prepared, files: string[], businessGroupId: string | null = null) {
  const created: CreatedIds = { groups: [], companies: [], records: {} }
  const audit = (organizationId: string, section: string, recordId: string, action: string, summary: string) => client.query(
    `INSERT INTO organization_master_audit_logs (owner_user_id, organization_id, section_key, record_id, action, summary, actor_email) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [owner, organizationId, section, recordId, action, summary, actor])

  await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`data-migration:${owner}`])
  // Group companies: Company ID kept from the sheet when free, else the next GC-nnnn; group code GRPnnnnnn.
  const { rows: taken } = await client.query<{ company_id: string; group_code: string | null }>('SELECT company_id, group_code FROM group_company_master WHERE owner_user_id = $1', [owner])
  const takenIds = new Set(taken.map((t) => t.company_id.toLowerCase()))
  let maxId = Math.max(0, ...taken.map((t) => Number(/^GC-(\d+)$/i.exec(t.company_id)?.[1] ?? 0)), ...prepared.groups.map((g) => Number(/^GC-(\d+)$/i.exec(g.companyId)?.[1] ?? 0)))
  let maxCode = Math.max(0, ...taken.map((t) => Number(/^GRP(\d{6})$/.exec(t.group_code ?? '')?.[1] ?? 0)))
  const groupIds = new Map<string, { id: string; code: string }>()
  for (const g of prepared.groups) {
    let companyId = g.companyId
    if (!companyId || takenIds.has(companyId.toLowerCase())) companyId = `GC-${String(++maxId).padStart(4, '0')}`
    takenIds.add(companyId.toLowerCase())
    const groupCode = `GRP${String(++maxCode).padStart(6, '0')}`
    const entries = Object.entries(GROUP_COLUMNS).filter(([k]) => g.data[k] !== undefined && g.data[k] !== '' && g.data[k] !== null)
    const { rows: [row] } = await client.query<{ id: string }>(
      `INSERT INTO group_company_master (owner_user_id, company_id, group_code${entries.map(([, c]) => `, ${c}`).join('')}) VALUES ($1, $2, $3${entries.map((_, i) => `, $${i + 4}`).join('')}) RETURNING id`,
      [owner, companyId, groupCode, ...entries.map(([k]) => g.data[k])])
    groupIds.set(g.ref, { id: row.id, code: groupCode })
    created.groups.push(row.id)
  }
  const groupFor = async (ref: string | null) => {
    if (!ref) return null
    if (groupIds.has(ref)) return groupIds.get(ref)!
    const id = ref.slice(2)
    const { rows: [g] } = await client.query<{ group_code: string | null; company_id: string }>('SELECT group_code, company_id FROM group_company_master WHERE id = $1', [id])
    return g ? { id, code: g.group_code ?? g.company_id } : null
  }

  const companyIds = new Map<string, string>()
  for (const c of prepared.companies) {
    const group = await groupFor(c.groupRef)
    const entries = Object.entries(COMPANY_COLUMNS).filter(([k]) => c.data[k] !== undefined && c.data[k] !== '')
    if (c.existingId) {
      const sets = entries.map(([, col], i) => `${col} = $${i + 3}`)
      const params: unknown[] = [c.existingId, owner, ...entries.map(([k]) => c.data[k])]
      if (group) { params.push(group.id, group.code); sets.push(`group_company_id = $${params.length - 1}::uuid`, `group_code = $${params.length}`) }
      await client.query(`UPDATE organization_master_companies SET ${[...sets, 'updated_at = now()'].join(', ')} WHERE id = $1 AND owner_user_id = $2`, params)
      await audit(c.existingId, 'profile', c.existingId, 'updated', `Data migration updated organisation ${String(c.data.legalName ?? '')}.`.trim())
      companyIds.set(c.ref, c.existingId)
    } else {
      // New companies join the business group chosen for the import (existing ones keep theirs).
      const cols = [...entries.map(([, col]) => col), ...(group ? ['group_company_id', 'group_code'] : []), ...(businessGroupId ? ['business_group_id'] : [])]
      const vals = [...entries.map(([k]) => c.data[k]), ...(group ? [group.id, group.code] : []), ...(businessGroupId ? [businessGroupId] : [])]
      const { rows: [row] } = await client.query<{ id: string }>(
        `INSERT INTO organization_master_companies (owner_user_id, ${cols.join(', ')}) VALUES ($1, ${vals.map((_, i) => `$${i + 2}`).join(', ')}) RETURNING id`, [owner, ...vals])
      await audit(row.id, 'profile', row.id, 'created', `Data migration created organisation ${String(c.data.legalName)}.`)
      companyIds.set(c.ref, row.id)
      created.companies.push(row.id)
    }
  }

  for (const r of prepared.records) {
    const organizationId = companyIds.get(r.companyRef) ?? (r.companyRef.startsWith('c:') ? r.companyRef.slice(2) : null)
    if (!organizationId) continue
    const table = tableOf(r.section)
    const title = titleFor(r.section, r.data).slice(0, 300)
    const label = sectionByKey[r.section].label
    if (r.existingId) {
      await client.query(`UPDATE ${table} SET title = $3, status = $4, data = $5, search_text = $6, updated_at = now() WHERE id = $1 AND owner_user_id = $2`, [r.existingId, owner, title, statusFor(r.data), JSON.stringify(r.data), searchText(r.data)])
      await audit(organizationId, r.section, r.existingId, 'updated', `Data migration updated ${label}: ${title}.`)
    } else {
      const { rows: [row] } = await client.query<{ id: string }>(`INSERT INTO ${table} (owner_user_id, organization_id, title, status, data, search_text) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [owner, organizationId, title, statusFor(r.data), JSON.stringify(r.data), searchText(r.data)])
      await audit(organizationId, r.section, row.id, 'created', `Data migration added ${label}: ${title}.`)
      ;(created.records[r.section] ??= []).push(row.id)
    }
  }

  const summary = { totals: prepared.plan.totals, sections: prepared.plan.sections, sheets: prepared.plan.sheets.map(({ file, sheet, label, rows, created, updated, skipped, warnings, errors }) => ({ file, sheet, label, rows, created, updated, skipped, warnings: warnings.reduce((m, w) => m + w.rows.length, 0), errors: errors.length })) }
  const { rows: [run] } = await client.query<{ id: string }>(`INSERT INTO data_migration_runs (owner_user_id, created_by, files, summary, created_ids) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [owner, actor, JSON.stringify(files), JSON.stringify(summary), JSON.stringify(created)])
  return { runId: run.id, created }
}

/** Removes what a run created (records, then companies with their data, then group companies). Updated rows stay as they are. */
export async function undoRun(client: PoolClient, owner: string, created: CreatedIds) {
  const counts = { records: 0, companies: 0, groups: 0, blocked: [] as string[] }
  for (const [section, ids] of Object.entries(created.records ?? {})) {
    if (!ids.length) continue
    const { rowCount } = await client.query(`DELETE FROM ${tableOf(section)} WHERE owner_user_id = $1 AND id = ANY($2::uuid[])`, [owner, ids])
    counts.records += rowCount ?? 0
  }
  if (created.companies?.length) {
    const { rows: [hr] } = await client.query<{ ok: boolean }>(`SELECT to_regclass('hr_employees') IS NOT NULL AS ok`)
    const { rows: used } = hr?.ok
      ? await client.query<{ legal_name: string }>(`SELECT DISTINCT c.legal_name FROM organization_master_companies c JOIN hr_employees e ON e.company_id = c.id WHERE c.id = ANY($1::uuid[])`, [created.companies])
      : { rows: [] as Array<{ legal_name: string }> }
    if (used.length) { counts.blocked = used.map((u) => u.legal_name); throw new UndoBlocked(counts.blocked) }
    for (const table of SECTION_TABLE_NAMES) await client.query(`DELETE FROM ${table} WHERE owner_user_id = $1 AND organization_id = ANY($2::uuid[])`, [owner, created.companies])
    await client.query(`DELETE FROM organization_master_audit_logs WHERE owner_user_id = $1 AND organization_id = ANY($2::uuid[])`, [owner, created.companies])
    const { rowCount } = await client.query(`DELETE FROM organization_master_companies WHERE owner_user_id = $1 AND id = ANY($2::uuid[])`, [owner, created.companies])
    counts.companies = rowCount ?? 0
  }
  if (created.groups?.length) {
    await client.query(`UPDATE organization_master_companies SET group_company_id = NULL, group_code = NULL WHERE owner_user_id = $1 AND group_company_id = ANY($2::uuid[])`, [owner, created.groups])
    const { rowCount } = await client.query(`DELETE FROM group_company_master WHERE owner_user_id = $1 AND id = ANY($2::uuid[])`, [owner, created.groups])
    counts.groups = rowCount ?? 0
  }
  return counts
}

export class UndoBlocked extends Error {
  companies: string[]
  constructor(companies: string[]) {
    super(`Employees are linked to ${companies.slice(0, 3).join(', ')}${companies.length > 3 ? '…' : ''}. Remove or move those employees first.`)
    this.companies = companies
  }
}
