import { sql, type SQL } from 'drizzle-orm'
import type { EntitySpec } from './registry'

/**
 * Child records that belong to a company through their parent row rather than
 * a company_id of their own (a reconciliation line through its run, an
 * allegation through its notice, a finding through its audit run).
 */
export const COMPANY_VIA_PARENT: Record<string, { column: string; parent: string }> = {
  reconciliation_item: { column: 'run_id', parent: 'gst.reconciliation_runs' },
  notice_allegation: { column: 'notice_id', parent: 'gst.notices' },
  audit_finding: { column: 'run_id', parent: 'gst.audit_runs' },
}

const tableRef = (qualified: string) => sql.join(qualified.split('.').map((part) => sql.identifier(part)), sql`.`)

/** The condition that keeps a company-scoped entity to one company, or null. */
export function companyCondition(entity: EntitySpec, companyId: string | null | undefined): SQL | null {
  if (entity.scope !== 'company' || !companyId) return null
  const via = COMPANY_VIA_PARENT[entity.key]
  if (via) return sql`${sql.identifier(via.column)} in (select id from ${tableRef(via.parent)} where company_id = ${companyId})`
  return sql`${sql.identifier('company_id')} = ${companyId}`
}
