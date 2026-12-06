import type { Pool, PoolClient } from 'pg'
import { SECTION_TABLE_NAMES } from '@/lib/migration/engine'

// Root Administrator: clear an organisation's business data (for example after a trial
// data migration), keeping the organisation, its logins, rights, settings and plan.
// Works only on that organisation's own database.

export const RESET_SCOPES = {
  master: {
    label: 'Companies & company data',
    description: 'Group companies, companies and every Organisation master tab (directors, addresses, registrations, banking, documents …), with the property, GST and other records linked to those companies, import history of these masters and data migration runs.',
  },
  employees: {
    label: 'Employees',
    description: 'Employees, their documents and history, departments and designations.',
  },
} as const
export type ResetScope = keyof typeof RESET_SCOPES

const EMPLOYEE_TABLES = ['hr_employee_documents', 'hr_employee_activity', 'hr_employees', 'hr_departments', 'hr_designations']
const MASTER_TABLES = [...SECTION_TABLE_NAMES, 'organization_master_records', 'organization_master_audit_logs', 'organization_master_import_batches',
  'company_bank_accounts', 'company_documents', 'company_gst_filings', 'company_gst_documents', 'company_income_tax_documents', 'company_email_settings', 'data_migration_runs']

async function existing(db: Pool | PoolClient, tables: string[]) {
  const { rows } = await db.query<{ name: string }>(`SELECT t AS name FROM unnest($1::text[]) t WHERE to_regclass(t) IS NOT NULL`, [tables])
  return rows.map((r) => r.name)
}
async function count(db: Pool | PoolClient, table: string) {
  const { rows: [r] } = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${table}`)
  return r?.n ?? 0
}

/** What a reset would remove (counts only). */
export async function resetPreview(pool: Pool) {
  const [hasCompanies, hasGroups] = await existing(pool, ['organization_master_companies', 'group_company_master']).then((t) => [t.includes('organization_master_companies'), t.includes('group_company_master')])
  const sectionTables = await existing(pool, SECTION_TABLE_NAMES)
  let records = 0
  for (const t of sectionTables) records += await count(pool, t)
  const employees = (await existing(pool, ['hr_employees'])).length ? await count(pool, 'hr_employees') : 0
  return {
    master: { companies: hasCompanies ? await count(pool, 'organization_master_companies') : 0, groups: hasGroups ? await count(pool, 'group_company_master') : 0, records },
    employees: { employees },
  }
}

export class ResetBlocked extends Error {}

/** Deletes the chosen data in one transaction; returns what was removed. */
export async function resetOrganizationData(pool: Pool, scopes: ResetScope[]) {
  const client = await pool.connect()
  const removed: Record<string, number> = {}
  try {
    await client.query('BEGIN')
    await client.query(`SET LOCAL lock_timeout = '10s'`)
    if (scopes.includes('employees')) {
      for (const table of await existing(client, EMPLOYEE_TABLES)) removed[table] = (await client.query(`DELETE FROM ${table}`)).rowCount ?? 0
    }
    if (scopes.includes('master')) {
      if (!scopes.includes('employees') && (await existing(client, ['hr_employees'])).length && await count(client, 'hr_employees') > 0) {
        throw new ResetBlocked('Employees are linked to the companies. Choose "Employees" as well, or move the employees first.')
      }
      // Links to companies that do not delete with them are cleared first (e.g. e-mail records keep the message, lose the company link).
      const { rows: links } = await client.query<{ tbl: string; col: string; nullable: boolean }>(`
        SELECT c.conrelid::regclass::text AS tbl, a.attname AS col, NOT a.attnotnull AS nullable
        FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)
        WHERE c.contype = 'f' AND c.confrelid = 'organization_master_companies'::regclass AND c.confdeltype IN ('a', 'r')
          AND c.conrelid::regclass::text NOT LIKE 'hr\\_%'`)
      for (const link of links) {
        const table = link.tbl.split('.').map((p) => `"${p.replace(/"/g, '')}"`).join('.')
        const column = `"${link.col.replace(/"/g, '')}"`
        if (link.nullable) await client.query(`UPDATE ${table} SET ${column} = NULL WHERE ${column} IS NOT NULL`)
        else if ((await client.query(`SELECT 1 FROM ${table} LIMIT 1`)).rowCount) throw new ResetBlocked(`Records in ${link.tbl} are linked to companies and cannot be cleared automatically.`)
      }
      for (const table of await existing(client, MASTER_TABLES)) removed[table] = (await client.query(`DELETE FROM ${table}`)).rowCount ?? 0
      if ((await existing(client, ['organization_master_companies'])).length) removed.organization_master_companies = (await client.query('DELETE FROM organization_master_companies')).rowCount ?? 0
      if ((await existing(client, ['group_company_master'])).length) removed.group_company_master = (await client.query('DELETE FROM group_company_master')).rowCount ?? 0
    }
    await client.query('COMMIT')
    return removed
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {})
    throw error
  } finally {
    client.release()
  }
}
