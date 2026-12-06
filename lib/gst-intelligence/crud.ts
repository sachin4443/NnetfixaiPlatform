import { sql, and, asc, desc, isNull, or, type SQL } from 'drizzle-orm'
import { db } from '@/lib/db/index'
import { getEntity, fieldsByColumn, type EntitySpec, type FieldSpec } from './registry'
import { companyCondition, COMPANY_VIA_PARENT } from './scope'

/**
 * Generic record engine for the GST Intelligence module.
 *
 * Every entity in the registry is created, read, updated and deleted through
 * this one implementation, so scope enforcement, field validation, audit
 * logging and identifier generation behave identically across all 15 menus.
 *
 * Tables live in the `gst` schema, so identifiers are built with `tableRef`
 * rather than a single `sql.identifier` call — that keeps the schema and table
 * separately quoted and prevents any chance of injection through a table name.
 */

export type CrudContext = {
  /** Active business group: company pick-lists show only its companies. */
  groupId?: string | null
  userId: string
  userName?: string | null
  companyId?: string | null
  jurisdictionCode?: string | null
}

export type RecordPayload = Record<string, unknown>

export class GstRecordError extends Error {
  status: number
  details?: unknown
  constructor(message: string, status = 400, details?: unknown) {
    super(message)
    this.name = 'GstRecordError'
    this.status = status
    this.details = details
  }
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** `"gst"."legal_documents"` — each part quoted independently. */
export function tableRef(qualified: string): SQL {
  return sql.join(qualified.split('.').map((part) => sql.identifier(part)), sql`.`)
}

function requireEntity(key: string): EntitySpec {
  const entity = getEntity(key)
  if (!entity) throw new GstRecordError(`Unknown entity "${key}"`, 404)
  return entity
}

function isBlank(value: unknown): boolean {
  return value === null || value === undefined || (typeof value === 'string' && value.trim() === '')
}

function toDateOnly(value: unknown): string | null {
  if (isBlank(value)) return null
  const text = String(value).trim()
  const parsed = new Date(text)
  if (Number.isNaN(parsed.getTime())) throw new GstRecordError(`Invalid date value "${text}"`)
  return parsed.toISOString().slice(0, 10)
}

function coerceField(field: FieldSpec, value: unknown): unknown {
  if (isBlank(value)) return null
  switch (field.type) {
    case 'number': {
      const numeric = Number(value)
      if (!Number.isFinite(numeric)) throw new GstRecordError(`"${field.label}" must be a number`)
      return numeric
    }
    case 'boolean':
      return value === true || value === 'true' || value === '1' || value === 1
    case 'date':
      return toDateOnly(value)
    case 'json': {
      if (typeof value === 'string') {
        try {
          return JSON.parse(value)
        } catch {
          throw new GstRecordError(`"${field.label}" must contain valid JSON`)
        }
      }
      return value
    }
    case 'select': {
      const text = String(value).trim()
      const options = field.options ?? []
      const match = options.find((option) => option.toLowerCase() === text.toLowerCase())
      if (!match) {
        throw new GstRecordError(`"${field.label}" must be one of: ${options.join(', ')}`)
      }
      return match
    }
    case 'reference': {
      const text = String(value).trim()
      if (!UUID_PATTERN.test(text)) throw new GstRecordError(`"${field.label}" must reference an existing record`)
      return text
    }
    default:
      return String(value).trim()
  }
}

/** Convert an incoming camelCase payload into validated snake_case column values. */
export function validatePayload(entity: EntitySpec, payload: RecordPayload, options: { partial?: boolean } = {}): Record<string, unknown> {
  const byKey = new Map(entity.columns.map((field) => [field.key, field]))
  const values: Record<string, unknown> = {}

  for (const [key, raw] of Object.entries(payload)) {
    const field = byKey.get(key)
    if (!field) continue
    values[field.column] = coerceField(field, raw)
  }

  if (!options.partial) {
    for (const field of entity.columns) {
      if (field.required && isBlank(values[field.column])) {
        throw new GstRecordError(`"${field.label}" is required`)
      }
    }
  }

  return values
}

function rowToRecord(entity: EntitySpec, row: Record<string, unknown>): Record<string, unknown> {
  const byColumn = fieldsByColumn(entity)
  const record: Record<string, unknown> = { id: row.id }
  for (const [column, value] of Object.entries(row)) {
    const field = byColumn[column]
    record[field ? field.key : column] = value instanceof Date ? value.toISOString() : value
  }
  return record
}

async function nextCode(entity: EntitySpec, ctx: CrudContext): Promise<string> {
  if (!entity.codeField || !entity.codePrefix) return ''
  const year = new Date().getFullYear()
  const prefix = `${entity.codePrefix}-${year}-`
  const table = tableRef(entity.table)
  const column = sql.identifier(entity.codeField)
  const companyScope = companyCondition(entity, ctx.companyId)
  const scoped = companyScope ? sql` and ${companyScope}` : sql``
  const result = await db.execute(
    sql`select count(*)::int as total from ${table}
        where ${column} like ${`${prefix}%`} and owner_user_id = ${ctx.userId}${scoped}`,
  )
  const total = Number((result.rows[0] as { total?: number })?.total ?? 0) + 1
  return `${prefix}${String(total).padStart(4, '0')}`
}

/**
 * Scope enforcement.
 *
 * `company`-scoped records must attach to an organisation-master company the
 * caller owns; `jurisdiction`-scoped records must name a jurisdiction that
 * exists in the caller's jurisdiction master. Neither is ever taken on trust
 * from the payload without checking ownership.
 */
async function assertScope(entity: EntitySpec, values: Record<string, unknown>, ctx: CrudContext): Promise<void> {
  // Child rows (a reconciliation line, an allegation, a finding) take their company from the parent.
  if (entity.scope === 'company' && !COMPANY_VIA_PARENT[entity.key]) {
    const companyId = (values.company_id as string | null) ?? ctx.companyId ?? null
    if (!companyId) throw new GstRecordError('Select a company before creating this record')
    const owned = await db.execute(
      sql`select id from organization_master_companies where id = ${companyId} and owner_user_id = ${ctx.userId} limit 1`,
    )
    if (!owned.rows[0]) throw new GstRecordError('The selected company does not belong to your account', 403)
    values.company_id = companyId
  }

  const jurisdictionColumn = entity.columns.find((field) => field.column === 'jurisdiction_code')
  if (jurisdictionColumn) {
    const code = (values.jurisdiction_code as string | null) ?? ctx.jurisdictionCode ?? 'IN-CENTRAL'
    const known = await db.execute(
      sql`select jurisdiction_code from gst.jurisdictions
          where jurisdiction_code = ${code} and owner_user_id = ${ctx.userId} limit 1`,
    )
    if (!known.rows[0]) throw new GstRecordError(`Unknown jurisdiction "${code}"`)
    values.jurisdiction_code = String((known.rows[0] as { jurisdiction_code: string }).jurisdiction_code)
  }
}

function scopeFilters(entity: EntitySpec, ctx: CrudContext): SQL[] {
  const filters: SQL[] = []
  const company = companyCondition(entity, ctx.companyId)
  if (company) filters.push(company)
  if (entity.scope === 'jurisdiction' && ctx.jurisdictionCode && entity.columns.some((field) => field.column === 'jurisdiction_code')) {
    filters.push(sql`${sql.identifier('jurisdiction_code')} = ${ctx.jurisdictionCode}`)
  }
  return filters
}

/**
 * Spec §11.1 — every invocation records actor, entity, company scope, result
 * status and a correlation ID. This is the append-only trail the audit menu
 * reads; it is never updated or deleted.
 */
async function writeAudit(
  entity: EntitySpec,
  action: 'create' | 'update' | 'delete',
  recordId: string,
  ctx: CrudContext,
  before: unknown,
  after: unknown,
  correlationId: string,
): Promise<void> {
  const companyId =
    ((after as Record<string, unknown> | null)?.companyId as string | null) ??
    ((before as Record<string, unknown> | null)?.companyId as string | null) ??
    ctx.companyId ??
    null
  const jurisdictionCode =
    ((after as Record<string, unknown> | null)?.jurisdictionCode as string | null) ??
    ((before as Record<string, unknown> | null)?.jurisdictionCode as string | null) ??
    null

  await db.execute(
    sql`insert into gst.audit_events
          (owner_user_id, actor, action, entity_type, entity_id, company_id, jurisdiction_code, correlation_id, arguments_hash, result_status, detail)
        values
          (${ctx.userId}, ${ctx.userName ?? ctx.userId}, ${action}, ${entity.key}, ${recordId},
           ${companyId}, ${jurisdictionCode}, ${correlationId},
           ${hashPayload(after ?? before)}, 'SUCCESS',
           ${JSON.stringify({ before, after, label: `${action} ${entity.singular.toLowerCase()}` })}::jsonb)`,
  )
}

/**
 * Edits made through the generic record screens must not skip the workflow:
 * publication and approvals only happen through the review and publish steps.
 */
export function guardRecordWrite(entityKey: string, values: Record<string, unknown>) {
  if (entityKey === 'update_queue' && (values.state === 'PUBLISHED' || values.state === 'APPROVED')) {
    throw new GstRecordError('An update is approved by a reviewer decision and published with the Publish action, not by editing the record.', 409)
  }
  if (entityKey === 'review_case' && ['APPROVED', 'REJECTED'].includes(String(values.status ?? ''))) {
    throw new GstRecordError('Record the reviewer\'s decision with "Decide" in Review cases; the status follows the decision.', 409)
  }
  if (entityKey === 'research_run' && /APPROVED/.test(String(values.review_status ?? ''))) {
    throw new GstRecordError('A research draft is approved through its review case.', 409)
  }
  if ((entityKey === 'legal_document' || entityKey === 'legal_document_version') && values.publication_status === 'PUBLISHED' && values.verification_status === 'UNVERIFIED') {
    throw new GstRecordError('An unverified document cannot be published. Verify its source first.', 409)
  }
}

/** A stable, non-reversible digest of the written values for the audit trail. */
export function hashPayload(value: unknown): string | null {
  if (value === null || value === undefined) return null
  const text = typeof value === 'string' ? value : JSON.stringify(value)
  let hash = 0x811c9dc5
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash.toString(16).padStart(8, '0')
}

export function newCorrelationId(prefix = 'gst'): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

export type ListParams = {
  search?: string
  filters?: Record<string, string | null>
  sort?: string
  direction?: 'asc' | 'desc'
  page?: number
  pageSize?: number
}

export async function listRecords(entityKey: string, ctx: CrudContext, params: ListParams = {}) {
  const entity = requireEntity(entityKey)
  const table = tableRef(entity.table)
  const conditions: SQL[] = [sql`${sql.identifier('owner_user_id')} = ${ctx.userId}`, ...scopeFilters(entity, ctx)]

  if (params.search && entity.searchFields.length > 0) {
    const term = `%${params.search.trim()}%`
    conditions.push(or(...entity.searchFields.map((column) => sql`${sql.identifier(column)}::text ilike ${term}`))!)
  }

  for (const [column, value] of Object.entries(params.filters ?? {})) {
    if (isBlank(value)) continue
    const field = entity.columns.find((candidate) => candidate.column === column || candidate.key === column)
    if (!field) continue
    const target = sql.identifier(field.column)
    if (value === '__null__') conditions.push(isNull(target))
    else conditions.push(sql`${target}::text = ${String(value)}`)
  }

  const where = and(...conditions)!
  const sortColumn = entity.columns.find((field) => field.column === params.sort || field.key === params.sort)?.column ?? entity.titleField
  const order = params.direction === 'asc' ? asc(sql.identifier(sortColumn)) : desc(sql.identifier(sortColumn))
  const page = Math.max(1, params.page ?? 1)
  const pageSize = Math.min(200, Math.max(1, params.pageSize ?? 25))

  const countResult = await db.execute(sql`select count(*)::int as total from ${table} where ${where}`)
  const total = Number((countResult.rows[0] as { total?: number })?.total ?? 0)

  const result = await db.execute(
    sql`select * from ${table} where ${where} order by ${order} limit ${pageSize} offset ${(page - 1) * pageSize}`,
  )

  return {
    entity: entity.key,
    label: entity.label,
    total,
    page,
    pageSize,
    rows: (result.rows as Record<string, unknown>[]).map((row) => rowToRecord(entity, row)),
  }
}

export async function getRecord(entityKey: string, id: string, ctx: CrudContext) {
  const entity = requireEntity(entityKey)
  if (!UUID_PATTERN.test(id)) throw new GstRecordError('Invalid record identifier', 404)
  const table = tableRef(entity.table)
  const conditions: SQL[] = [
    sql`${sql.identifier('id')} = ${id}`,
    sql`${sql.identifier('owner_user_id')} = ${ctx.userId}`,
    ...scopeFilters(entity, ctx),
  ]
  const result = await db.execute(sql`select * from ${table} where ${and(...conditions)!} limit 1`)
  const row = result.rows[0] as Record<string, unknown> | undefined
  if (!row) throw new GstRecordError(`${entity.singular} not found`, 404)
  return rowToRecord(entity, row)
}

export async function createRecord(entityKey: string, payload: RecordPayload, ctx: CrudContext) {
  const entity = requireEntity(entityKey)
  if (entity.readOnly) throw new GstRecordError(`${entity.label} are generated by the engine and cannot be created manually`, 403)

  const correlationId = newCorrelationId()
  const values = validatePayload(entity, payload)
  guardRecordWrite(entity.key, values)
  await assertScope(entity, values, ctx)

  if (entity.codeField && isBlank(values[entity.codeField])) {
    values[entity.codeField] = await nextCode(entity, ctx)
  }

  values.owner_user_id = ctx.userId

  const columns = Object.keys(values)
  const table = tableRef(entity.table)
  const result = await db.execute(
    sql`insert into ${table} (${sql.join(columns.map((column) => sql.identifier(column)), sql`, `)})
        values (${sql.join(columns.map((column) => sql`${values[column]}`), sql`, `)})
        returning *`,
  )
  const row = result.rows[0] as Record<string, unknown>
  const record = rowToRecord(entity, row)
  await writeAudit(entity, 'create', String(record.id), ctx, null, record, correlationId)
  return record
}

export async function updateRecord(entityKey: string, id: string, payload: RecordPayload, ctx: CrudContext) {
  const entity = requireEntity(entityKey)
  const correlationId = newCorrelationId()
  const before = await getRecord(entityKey, id, ctx)
  const values = validatePayload(entity, payload, { partial: true })
  guardRecordWrite(entity.key, { ...values, verification_status: values.verification_status ?? (before as Record<string, unknown>).verificationStatus })

  // Ownership and scope columns are fixed at creation; an update cannot move a
  // record to another tenant, company or jurisdiction.
  delete values.owner_user_id
  delete values.company_id
  delete values.jurisdiction_code
  if (Object.keys(values).length === 0) return before

  values.updated_at = new Date().toISOString()

  const assignments = sql.join(
    Object.keys(values).map((column) => sql`${sql.identifier(column)} = ${values[column]}`),
    sql`, `,
  )
  const table = tableRef(entity.table)
  const result = await db.execute(
    sql`update ${table} set ${assignments}
        where ${sql.identifier('id')} = ${id} and ${sql.identifier('owner_user_id')} = ${ctx.userId}
        returning *`,
  )
  const row = result.rows[0] as Record<string, unknown> | undefined
  if (!row) throw new GstRecordError(`${entity.singular} not found`, 404)
  const record = rowToRecord(entity, row)
  await writeAudit(entity, 'update', id, ctx, before, record, correlationId)
  return record
}

export async function deleteRecord(entityKey: string, id: string, ctx: CrudContext) {
  const entity = requireEntity(entityKey)
  if (entity.readOnly) throw new GstRecordError(`${entity.label} cannot be deleted`, 403)
  const correlationId = newCorrelationId()
  const before = await getRecord(entityKey, id, ctx)
  const table = tableRef(entity.table)
  await db.execute(
    sql`delete from ${table} where ${sql.identifier('id')} = ${id} and ${sql.identifier('owner_user_id')} = ${ctx.userId}`,
  )
  await writeAudit(entity, 'delete', id, ctx, before, null, correlationId)
  return { deleted: true, id }
}

/** Flat export rows for CSV / Excel download of any entity. */
export async function exportRecords(entityKey: string, ctx: CrudContext, params: ListParams = {}) {
  const listed = await listRecords(entityKey, ctx, { ...params, page: 1, pageSize: 200 })
  const columns = ['id', ...entityColumns(entityKey)]
  return {
    entity: entityKey,
    label: listed.label,
    columns,
    rows: listed.rows.map((row) => columns.map((column) => row[column] ?? '')),
    total: listed.total,
  }
}

function entityColumns(entityKey: string): string[] {
  const entity = requireEntity(entityKey)
  return entity.columns.map((field) => field.key)
}

/**
 * Reference option sources. One declarative row per lookup target used by the
 * registry's `reference` fields, so a new foreign key never needs new code.
 */
type LookupSource = {
  key: string
  table: string
  /** SQL expression producing the option label. */
  label: string
  orderBy: string
  companyScoped?: boolean
  jurisdictionScoped?: boolean
  hasCompany?: boolean
  hasJurisdiction?: boolean
  limit?: number
}

const LOOKUP_SOURCES: LookupSource[] = [
  { key: 'company', table: 'organization_master_companies', label: `legal_name || ' (' || company_code || ')'`, orderBy: 'legal_name', limit: 5000 },
  { key: 'jurisdiction', table: 'gst.jurisdictions', label: `name || coalesce(' · ' || gst_state_code, '')`, orderBy: 'name', limit: 100 },
  { key: 'legal_source', table: 'gst.legal_sources', label: `name || coalesce(' · ' || source_code, '')`, orderBy: 'name', limit: 200 },
  { key: 'source_document', table: 'gst.source_documents', label: `coalesce(external_url, 'Source document') || coalesce(' · ' || verification_status, '')`, orderBy: 'retrieved_at desc', jurisdictionScoped: true, hasJurisdiction: true, limit: 300 },
  { key: 'legal_document', table: 'gst.legal_documents', label: `title || coalesce(' · ' || reference_number, '')`, orderBy: 'title', jurisdictionScoped: true, hasJurisdiction: true, limit: 500 },
  { key: 'legal_document_version', table: 'gst.legal_document_versions', label: `coalesce(version_label, 'Version ' || version_number) || ' · ' || to_char(effective_from, 'DD Mon YYYY')`, orderBy: 'version_number desc', limit: 500 },
  { key: 'legal_provision', table: 'gst.legal_provisions', label: `provision_reference || coalesce(' · ' || left(heading, 60), '')`, orderBy: 'provision_reference', jurisdictionScoped: true, hasJurisdiction: true, limit: 800 },
  { key: 'legal_provision_version', table: 'gst.provision_versions', label: `'Version ' || version_number || ' · ' || to_char(effective_from, 'DD Mon YYYY')`, orderBy: 'version_number desc', limit: 500 },
  { key: 'case_law', table: 'gst.case_law', label: `case_name || coalesce(' · ' || citation, '')`, orderBy: 'judgment_date desc', limit: 500 },
  { key: 'classification', table: 'gst.hsn_sac_classifications', label: `code || ' · ' || left(description, 70)`, orderBy: 'code', jurisdictionScoped: true, hasJurisdiction: true, limit: 800 },
  { key: 'tax_rate', table: 'gst.tax_rates', label: `coalesce(source_reference, 'Rate') || ' · ' || igst_rate || '%'`, orderBy: 'effective_from desc', jurisdictionScoped: true, hasJurisdiction: true, limit: 500 },
  { key: 'registration', table: 'gst.gst_registrations', label: `gstin || coalesce(' · ' || trade_name, '')`, orderBy: 'gstin', companyScoped: true, hasCompany: true, limit: 300 },
  { key: 'reconciliation_run', table: 'gst.reconciliation_runs', label: `tax_period || ' · ' || primary_source || ' vs ' || comparison_source`, orderBy: 'run_at desc', companyScoped: true, jurisdictionScoped: true, hasCompany: true, hasJurisdiction: true, limit: 300 },
  { key: 'calculation_run', table: 'gst.calculation_runs', label: `coalesce(calculation_type, 'Calculation') || ' · ' || to_char(created_at, 'DD Mon YYYY HH24:MI')`, orderBy: 'created_at desc', companyScoped: true, hasCompany: true, limit: 200 },
  { key: 'notice', table: 'gst.notices', label: `notice_reference || ' · ' || notice_type`, orderBy: 'notice_date desc', companyScoped: true, jurisdictionScoped: true, hasCompany: true, hasJurisdiction: true, limit: 300 },
  { key: 'research_run', table: 'gst.research_runs', label: `left(question, 80) || ' · ' || status`, orderBy: 'started_at desc', jurisdictionScoped: true, hasJurisdiction: true, limit: 300 },
  { key: 'update_queue', table: 'gst.update_queue', label: `coalesce(title, external_url) || ' · ' || state`, orderBy: 'detected_at desc', jurisdictionScoped: true, hasJurisdiction: true, limit: 300 },
  { key: 'expert_profile', table: 'gst.expert_profiles', label: `display_name || ' · ' || category`, orderBy: 'display_name', limit: 200 },
  { key: 'review_case', table: 'gst.review_cases', label: `title || ' · ' || status`, orderBy: 'requested_at desc', companyScoped: true, hasCompany: true, limit: 300 },
  { key: 'audit_run', table: 'gst.audit_runs', label: `audit_profile || ' · ' || to_char(started_at, 'DD Mon YYYY')`, orderBy: 'started_at desc', companyScoped: true, hasCompany: true, limit: 200 },
  { key: 'knowledge_entity', table: 'gst.knowledge_entities', label: `label || ' · ' || entity_type`, orderBy: 'label', limit: 500 },
  { key: 'rag_document', table: 'gst.rag_documents', label: `title || coalesce(' · ' || document_class, '')`, orderBy: 'title', limit: 500 },
]

export type LookupOption = { id: string; label: string; companyId: string | null; jurisdictionCode: string | null }
export type Lookups = Record<string, LookupOption[]>

/** Lookup lists used to populate reference selects across every form. */
export async function getLookups(ctx: CrudContext): Promise<Lookups> {
  const results = await Promise.all(
    LOOKUP_SOURCES.map(async (source) => {
      const conditions: SQL[] = [sql`owner_user_id = ${ctx.userId}`]
      if (source.companyScoped && ctx.companyId) conditions.push(sql`company_id = ${ctx.companyId}`)
      // Company lists follow the business group chosen for the portal.
      if (source.key === 'company' && ctx.groupId) conditions.push(sql`business_group_id = ${ctx.groupId}`)
      if (source.jurisdictionScoped && ctx.jurisdictionCode) conditions.push(sql`jurisdiction_code = ${ctx.jurisdictionCode}`)

      const selection = sql.join(
        [
          sql`id`,
          sql`${sql.raw(source.label)} as label`,
          ...(source.hasCompany ? [sql`company_id`] : []),
          ...(source.hasJurisdiction ? [sql`jurisdiction_code`] : []),
        ],
        sql`, `,
      )

      const result = await db.execute(
        sql`select ${selection}
            from ${tableRef(source.table)}
            where ${and(...conditions)!}
            order by ${sql.raw(source.orderBy)}
            limit ${source.limit ?? 300}`,
      )
      return [
        source.key,
        (result.rows as Record<string, unknown>[]).map((row) => ({
          id: String(row.id),
          label: String(row.label ?? ''),
          companyId: row.company_id ? String(row.company_id) : null,
          jurisdictionCode: row.jurisdiction_code ? String(row.jurisdiction_code) : null,
        })),
      ] as const
    }),
  )

  return Object.fromEntries(results)
}
