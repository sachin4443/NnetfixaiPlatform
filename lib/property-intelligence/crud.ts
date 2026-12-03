import { sql, and, asc, desc, isNull, or, type SQL } from 'drizzle-orm'
import { db } from '@/lib/db/index'
import { getEntity, fieldsByColumn, type EntitySpec, type FieldSpec } from './registry'

/**
 * Generic record engine for the Property Intelligence module.
 *
 * Every entity in the registry is created, read, updated and deleted through
 * this one implementation, so scope enforcement, field validation, audit
 * logging and identifier generation behave identically across all 22 menus.
 */

export type CrudContext = {
  userId: string
  userName?: string | null
  companyId?: string | null
  propertyId?: string | null
}

export type RecordPayload = Record<string, unknown>

export class PropertyRecordError extends Error {
  status: number
  details?: unknown
  constructor(message: string, status = 400, details?: unknown) {
    super(message)
    this.name = 'PropertyRecordError'
    this.status = status
    this.details = details
  }
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function requireEntity(key: string): EntitySpec {
  const entity = getEntity(key)
  if (!entity) throw new PropertyRecordError(`Unknown entity "${key}"`, 404)
  return entity
}

function isBlank(value: unknown): boolean {
  return value === null || value === undefined || (typeof value === 'string' && value.trim() === '')
}

function toDateOnly(value: unknown): string | null {
  if (isBlank(value)) return null
  const text = String(value).trim()
  const parsed = new Date(text)
  if (Number.isNaN(parsed.getTime())) throw new PropertyRecordError(`Invalid date value "${text}"`)
  return parsed.toISOString().slice(0, 10)
}

function coerceField(field: FieldSpec, value: unknown): unknown {
  if (isBlank(value)) return null
  switch (field.type) {
    case 'number': {
      const numeric = Number(value)
      if (!Number.isFinite(numeric)) throw new PropertyRecordError(`"${field.label}" must be a number`)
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
          throw new PropertyRecordError(`"${field.label}" must contain valid JSON`)
        }
      }
      return value
    }
    case 'select': {
      const text = String(value).trim()
      const options = field.options ?? []
      const match = options.find((option) => option.toLowerCase() === text.toLowerCase())
      if (!match) {
        throw new PropertyRecordError(`"${field.label}" must be one of: ${options.join(', ')}`)
      }
      return match
    }
    case 'reference': {
      const text = String(value).trim()
      if (!UUID_PATTERN.test(text)) throw new PropertyRecordError(`"${field.label}" must reference an existing record`)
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
        throw new PropertyRecordError(`"${field.label}" is required`)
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

async function nextCode(entity: EntitySpec, companyId: string | null): Promise<string> {
  if (!entity.codeField || !entity.codePrefix) return ''
  const year = new Date().getFullYear()
  const prefix = `${entity.codePrefix}-${year}-`
  const table = sql.identifier(entity.table)
  const column = sql.identifier(entity.codeField)
  const result = await db.execute(
    sql`select count(*)::int as total from ${table} where ${column} like ${`${prefix}%`}${companyId ? sql` and company_id = ${companyId}` : sql``}`,
  )
  const total = Number((result.rows[0] as { total?: number })?.total ?? 0) + 1
  return `${prefix}${String(total).padStart(4, '0')}`
}

async function assertPropertyScope(entity: EntitySpec, values: Record<string, unknown>, ctx: CrudContext): Promise<void> {
  const companyId = (values.company_id as string | null) ?? ctx.companyId ?? null
  if (entity.scope === 'company' || entity.scope === 'property') {
    if (!companyId) throw new PropertyRecordError('Select a company before creating this record')
    values.company_id = companyId
  }
  if (entity.scope === 'property') {
    const propertyId = values.property_id as string | null
    if (!propertyId) throw new PropertyRecordError(`"${entity.singular}" must be linked to a property`)
    const result = await db.execute(
      sql`select company_id from property_master where id = ${propertyId} and owner_user_id = ${ctx.userId} limit 1`,
    )
    const property = result.rows[0] as { company_id?: string | null } | undefined
    if (!property) throw new PropertyRecordError('The selected property does not belong to your account', 403)
    if (property.company_id && property.company_id !== companyId) {
      throw new PropertyRecordError('The selected property belongs to a different company')
    }
    values.company_id = property.company_id ?? companyId
  }
}

function scopeFilters(entity: EntitySpec, ctx: CrudContext): SQL[] {
  const filters: SQL[] = []
  if (entity.scope === 'company' || entity.scope === 'property') {
    if (ctx.companyId) filters.push(sql`${sql.identifier('company_id')} = ${ctx.companyId}`)
  }
  return filters
}

async function writeAudit(
  entity: EntitySpec,
  action: 'create' | 'update' | 'delete',
  recordId: string,
  ctx: CrudContext,
  before: unknown,
  after: unknown,
): Promise<void> {
  const propertyId =
    ((after as Record<string, unknown> | null)?.propertyId as string | null) ??
    ((before as Record<string, unknown> | null)?.propertyId as string | null) ??
    null

  await db.execute(
    sql`insert into property_audit_logs
          (owner_user_id, company_id, property_id, action, entity_type, entity_id, actor_email, summary, before_value, after_value, created_by, updated_by)
        values
          (${ctx.userId}, ${ctx.companyId ?? null}, ${propertyId}, ${action}, ${entity.key}, ${recordId},
           ${ctx.userName ?? null}, ${`${action} ${entity.singular.toLowerCase()}`},
           ${before === null ? null : JSON.stringify(before)}::jsonb,
           ${after === null ? null : JSON.stringify(after)}::jsonb,
           ${ctx.userName ?? ctx.userId}, ${ctx.userName ?? ctx.userId})`,
  )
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
  const table = sql.identifier(entity.table)
  const conditions: SQL[] = [sql`${sql.identifier('owner_user_id')} = ${ctx.userId}`, ...scopeFilters(entity, ctx)]

  if (params.search && entity.searchFields.length > 0) {
    const term = `%${params.search.trim()}%`
    conditions.push(or(...entity.searchFields.map((column) => sql`${sql.identifier(column)}::text ilike ${term}`))!)
  }

  for (const [column, value] of Object.entries(params.filters ?? {})) {
    if (isBlank(value)) continue
    if (!entity.columns.some((field) => field.column === column || field.key === column)) continue
    const target = sql.identifier(entity.columns.find((field) => field.column === column || field.key === column)!.column)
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

  const result = await db.execute(sql`select * from ${table} where ${where} order by ${order} limit ${pageSize} offset ${(page - 1) * pageSize}`)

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
  if (!UUID_PATTERN.test(id)) throw new PropertyRecordError('Invalid record identifier', 404)
  const table = sql.identifier(entity.table)
  const conditions: SQL[] = [
    sql`${sql.identifier('id')} = ${id}`,
    sql`${sql.identifier('owner_user_id')} = ${ctx.userId}`,
    ...scopeFilters(entity, ctx),
  ]
  const result = await db.execute(sql`select * from ${table} where ${and(...conditions)!} limit 1`)
  const row = result.rows[0] as Record<string, unknown> | undefined
  if (!row) throw new PropertyRecordError(`${entity.singular} not found`, 404)
  return rowToRecord(entity, row)
}

export async function createRecord(entityKey: string, payload: RecordPayload, ctx: CrudContext) {
  const entity = requireEntity(entityKey)
  if (entity.readOnly) throw new PropertyRecordError(`${entity.label} are generated by the engine and cannot be created manually`, 403)

  const values = validatePayload(entity, payload)
  await assertPropertyScope(entity, values, ctx)

  if (entity.codeField && isBlank(values[entity.codeField])) {
    values[entity.codeField] = await nextCode(entity, (values.company_id as string | null) ?? ctx.companyId ?? null)
  }

  values.owner_user_id = ctx.userId
  values.created_by = ctx.userName ?? ctx.userId
  values.updated_by = ctx.userName ?? ctx.userId

  const columns = Object.keys(values)
  const table = sql.identifier(entity.table)
  const result = await db.execute(
    sql`insert into ${table} (${sql.join(columns.map((column) => sql.identifier(column)), sql`, `)})
        values (${sql.join(columns.map((column) => sql`${values[column]}`), sql`, `)})
        returning *`,
  )
  const row = result.rows[0] as Record<string, unknown>
  const record = rowToRecord(entity, row)
  await writeAudit(entity, 'create', String(record.id), ctx, null, record)
  return record
}

export async function updateRecord(entityKey: string, id: string, payload: RecordPayload, ctx: CrudContext) {
  const entity = requireEntity(entityKey)
  const before = await getRecord(entityKey, id, ctx)
  const values = validatePayload(entity, payload, { partial: true })

  delete values.owner_user_id
  delete values.company_id
  delete values.property_id
  if (Object.keys(values).length === 0) return before

  values.updated_by = ctx.userName ?? ctx.userId

  const assignments = sql.join(
    Object.keys(values).map((column) => sql`${sql.identifier(column)} = ${values[column]}`),
    sql`, `,
  )
  const table = sql.identifier(entity.table)
  const result = await db.execute(
    sql`update ${table} set ${assignments} where ${sql.identifier('id')} = ${id} and ${sql.identifier('owner_user_id')} = ${ctx.userId} returning *`,
  )
  const row = result.rows[0] as Record<string, unknown> | undefined
  if (!row) throw new PropertyRecordError(`${entity.singular} not found`, 404)
  const record = rowToRecord(entity, row)
  await writeAudit(entity, 'update', id, ctx, before, record)
  return record
}

export async function deleteRecord(entityKey: string, id: string, ctx: CrudContext) {
  const entity = requireEntity(entityKey)
  if (entity.readOnly) throw new PropertyRecordError(`${entity.label} cannot be deleted`, 403)
  const before = await getRecord(entityKey, id, ctx)
  const table = sql.identifier(entity.table)
  await db.execute(sql`delete from ${table} where ${sql.identifier('id')} = ${id} and ${sql.identifier('owner_user_id')} = ${ctx.userId}`)
  await writeAudit(entity, 'delete', id, ctx, before, null)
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
  /** Restrict to the selected company / property so cascading selects stay relevant. */
  companyScoped?: boolean
  propertyScoped?: boolean
  /** Whether the table carries these columns, so they can be returned for cascading. */
  hasCompany?: boolean
  hasProperty?: boolean
  limit?: number
}

const LOOKUP_SOURCES: LookupSource[] = [
  { key: 'company', table: 'organization_master_companies', label: `legal_name || ' (' || company_code || ')'`, orderBy: 'legal_name', limit: 300 },
  { key: 'property', table: 'property_master', label: `property_name || coalesce(' · ' || property_code, '') || coalesce(' · ' || revenue_village, '')`, orderBy: 'property_name', companyScoped: true, hasCompany: true, limit: 500 },
  { key: 'project', table: 'property_projects', label: `project_name || coalesce(' · ' || project_code, '')`, orderBy: 'project_name', companyScoped: true, hasCompany: true, limit: 300 },
  { key: 'parcel', table: 'land_parcels', label: `coalesce(parcel_code, 'Parcel') || coalesce(' · ' || parcel_name, '')`, orderBy: 'parcel_code', companyScoped: true, propertyScoped: true, hasCompany: true, hasProperty: true, limit: 500 },
  { key: 'survey', table: 'survey_numbers', label: `survey_number || coalesce('/' || subdivision_number, '')`, orderBy: 'survey_number', companyScoped: true, propertyScoped: true, hasCompany: true, hasProperty: true, limit: 500 },
  { key: 'document', table: 'property_documents', label: `coalesce(title, document_type) || coalesce(' · ' || document_number, '')`, orderBy: 'title', companyScoped: true, propertyScoped: true, hasCompany: true, hasProperty: true, limit: 500 },
  { key: 'owner', table: 'property_owners', label: `owner_name || coalesce(' · ' || owner_type, '')`, orderBy: 'owner_name', companyScoped: true, hasCompany: true, limit: 400 },
  { key: 'title_chain', table: 'title_chains', label: 'chain_name', orderBy: 'chain_name', companyScoped: true, propertyScoped: true, hasCompany: true, hasProperty: true, limit: 200 },
  { key: 'deed', table: 'title_chain_links', label: `coalesce(document_number, 'Deed') || coalesce(' · ' || document_type, '')`, orderBy: 'document_number', companyScoped: true, propertyScoped: true, hasCompany: true, hasProperty: true, limit: 500 },
  { key: 'knowledge_entity', table: 'knowledge_entities', label: `entity_name || coalesce(' · ' || entity_type, '')`, orderBy: 'entity_name', companyScoped: true, hasCompany: true, hasProperty: true, limit: 400 },
  { key: 'jurisdiction', table: 'jurisdictions', label: `name || coalesce(' · ' || level, '')`, orderBy: 'name', limit: 400 },
  { key: 'planning_approval', table: 'planning_approvals', label: `coalesce(approval_number, approval_type) || coalesce(' · ' || approval_type, '')`, orderBy: 'approval_date desc', companyScoped: true, propertyScoped: true, hasCompany: true, hasProperty: true, limit: 300 },
  { key: 'building_approval', table: 'building_approvals', label: `coalesce(permit_number, 'Building permit')`, orderBy: 'permit_date desc', companyScoped: true, propertyScoped: true, hasCompany: true, hasProperty: true, limit: 300 },
  { key: 'drawing', table: 'approved_drawings', label: `coalesce(drawing_title, drawing_type) || coalesce(' · ' || drawing_number, '')`, orderBy: 'drawing_title', companyScoped: true, propertyScoped: true, hasCompany: true, hasProperty: true, limit: 400 },
  { key: 'act', table: 'legal_acts', label: `act_name || coalesce(' (' || act_year || ')', '')`, orderBy: 'act_name', limit: 300 },
  { key: 'rule_version', table: 'rule_versions', label: `rule_name || coalesce(' · ' || rule_code, '')`, orderBy: 'rule_name', limit: 400 },
  { key: 'rera_project', table: 'rera_projects', label: `project_name || coalesce(' · ' || rera_registration_number, '')`, orderBy: 'project_name', companyScoped: true, propertyScoped: true, hasCompany: true, hasProperty: true, limit: 300 },
  { key: 'case', table: 'property_cases', label: `case_number || coalesce(' · ' || case_type, '')`, orderBy: 'case_number', companyScoped: true, propertyScoped: true, hasCompany: true, hasProperty: true, limit: 300 },
  { key: 'lease', table: 'lease_agreements', label: `coalesce(party_name, 'Agreement') || coalesce(' · ' || agreement_number, '')`, orderBy: 'party_name', companyScoped: true, propertyScoped: true, hasCompany: true, hasProperty: true, limit: 300 },
  { key: 'report', table: 'property_reports', label: `coalesce(title, report_type) || coalesce(' · ' || report_code, '')`, orderBy: 'report_date desc', companyScoped: true, propertyScoped: true, hasCompany: true, hasProperty: true, limit: 300 },
  { key: 'compliance_evaluation', table: 'compliance_evaluations', label: `coalesce(overall_result, 'Evaluation') || ' · ' || to_char(evaluation_date, 'DD Mon YYYY')`, orderBy: 'evaluation_date desc', companyScoped: true, propertyScoped: true, hasCompany: true, hasProperty: true, limit: 100 },
  { key: 'risk_assessment', table: 'risk_assessments', label: `coalesce(overall_risk_level, 'Assessment') || ' · ' || to_char(assessment_date, 'DD Mon YYYY')`, orderBy: 'assessment_date desc', companyScoped: true, propertyScoped: true, hasCompany: true, hasProperty: true, limit: 100 },
]

export type LookupOption = { id: string; label: string; propertyId: string | null; companyId: string | null }
export type Lookups = Record<string, LookupOption[]>

/** Lookup lists used to populate reference selects across every form. */
export async function getLookups(ctx: CrudContext): Promise<Lookups> {
  const results = await Promise.all(
    LOOKUP_SOURCES.map(async (source) => {
      const conditions: SQL[] = [sql`owner_user_id = ${ctx.userId}`]
      if (source.companyScoped && ctx.companyId) conditions.push(sql`company_id = ${ctx.companyId}`)
      if (source.propertyScoped && ctx.propertyId) conditions.push(sql`property_id = ${ctx.propertyId}`)

      const selection = sql.join(
        [
          sql`id`,
          sql`${sql.raw(source.label)} as label`,
          ...(source.hasProperty ? [sql`property_id`] : []),
          ...(source.hasCompany ? [sql`company_id`] : []),
        ],
        sql`, `,
      )

      const result = await db.execute(
        sql`select ${selection}
            from ${sql.identifier(source.table)}
            where ${and(...conditions)!}
            order by ${sql.raw(source.orderBy)}
            limit ${source.limit ?? 300}`,
      )
      return [
        source.key,
        (result.rows as Record<string, unknown>[]).map((row) => ({
          id: String(row.id),
          label: String(row.label ?? ''),
          propertyId: row.property_id ? String(row.property_id) : null,
          companyId: row.company_id ? String(row.company_id) : null,
        })),
      ] as const
    }),
  )

  return Object.fromEntries(results)
}
