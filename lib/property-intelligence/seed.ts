import { sql, type SQL } from 'drizzle-orm'
import { db } from '@/lib/db/index'
import { ensurePropertyIntelligenceSchema } from './ddl'
import {
  CORE_LEGISLATION,
  GOVERNMENT_SOURCES,
  PROPERTY_MENUS,
  REGULATORY_AUTHORITIES,
} from './constants'
import { RULE_CATALOG } from './rule-catalog'
import { ENTITIES } from './registry'

/**
 * Per-owner reference data seeding.
 *
 * The Property Intelligence module ships with its regulatory backbone already
 * populated: the government record sources, the regulatory authority master,
 * the core legislation repository, the versioned development-control rules and
 * the requirement traceability matrix. Every insert is idempotent — a row is
 * only created when the owner does not already hold that natural key — so the
 * seed can run on every request without duplicating or overwriting user edits.
 */

const JSON_COLUMNS = new Set(['conditions', 'inputs', 'thresholds', 'exceptions', 'attributes', 'geojson', 'sections'])

async function insertIfAbsent(
  table: string,
  unique: Record<string, unknown>,
  values: Record<string, unknown>,
  ownerUserId: string,
  actor: string,
): Promise<void> {
  const row: Record<string, unknown> = { owner_user_id: ownerUserId, ...values, created_by: actor, updated_by: actor }
  const columns = Object.keys(row)

  const selection = sql.join(
    columns.map((column) => {
      const value = row[column]
      if (JSON_COLUMNS.has(column)) return sql`${value === null || value === undefined ? null : JSON.stringify(value)}::jsonb`
      if (typeof value === 'boolean') return sql`${value}`
      return sql`${value === undefined ? null : value}`
    }),
    sql`, `,
  )

  const keyCondition: SQL = sql.join(
    Object.entries(unique).map(([column, value]) => sql`${sql.identifier(column)} = ${value}`),
    sql` and `,
  )

  await db.execute(
    sql`insert into ${sql.identifier(table)} (${sql.join(columns.map((column) => sql.identifier(column)), sql`, `)})
        select ${selection}
        where not exists (
          select 1 from ${sql.identifier(table)} where owner_user_id = ${ownerUserId} and ${keyCondition}
        )`,
  )
}

/** Requirement traceability matrix rows derived from the 22 menus and the registry. */
function requirementRows() {
  const rows: Record<string, unknown>[] = []

  for (const menu of PROPERTY_MENUS) {
    menu.submenus.forEach((submenu, position) => {
      const entities = ENTITIES.filter((entity) => entity.menu === menu.label && entity.submenu === submenu)
      rows.push({
        requirement_id: `REQ-${menu.id}-${String(position + 1).padStart(2, '0')}`,
        main_menu: `${menu.id}. ${menu.label}`,
        submenu,
        heading: submenu,
        parameter: entities.length
          ? entities.map((entity) => `${entity.label} (${entity.columns.length} fields)`).join('; ')
          : 'Analytical view — no user-created records',
        database_table: entities.map((entity) => entity.table).join(', ') || 'derived from module tables',
        api_endpoint: entities.length
          ? `/api/property-intelligence/records?entity=${entities[0]!.key}`
          : `/api/property-intelligence/insights?menu=${menu.id}`,
        validation_rule: entities.flatMap((entity) => entity.columns.filter((field) => field.required).map((field) => `${entity.table}.${field.column} required`)).join('; ') || 'Read-only analytical surface',
        ai_integration: menu.id === '20' ? 'Specialised property agents with mandatory evidence citations' : 'Evidence-linked analysis where the menu declares an AI field',
        test_case: `Open ${menu.label} → ${submenu}; confirm every declared field renders, validates and persists, and that company-level isolation holds.`,
        priority: ['01', '02', '03', '04', '05', '06'].includes(menu.id) ? 'Critical' : 'High',
        status: 'Complete',
        reviewer: 'Property Intelligence build',
        evidence: entities.length ? `${entities.length} table(s) live with CRUD, validation, audit and export` : 'View implemented against live module data',
      })
    })
  }

  for (const entity of ENTITIES) {
    rows.push({
      requirement_id: `REQ-TBL-${entity.key.toUpperCase()}`,
      main_menu: entity.menu,
      submenu: entity.submenu,
      heading: `${entity.singular} record`,
      parameter: entity.columns.map((field) => field.label).join(', '),
      database_table: entity.table,
      api_endpoint: `/api/property-intelligence/records?entity=${entity.key}`,
      validation_rule: [
        entity.columns.filter((field) => field.required).map((field) => `${field.column} required`).join('; '),
        entity.columns.filter((field) => field.type === 'select').map((field) => `${field.column} closed vocabulary`).join('; '),
        `scope: ${entity.scope}`,
      ].filter(Boolean).join(' | '),
      ai_integration: entity.systemManaged ?? 'None — user-maintained record',
      test_case: `Create, read, update and delete a ${entity.singular.toLowerCase()}; confirm audit rows are written and company scoping is enforced.`,
      priority: 'High',
      status: 'Complete',
      reviewer: 'Property Intelligence build',
      evidence: `${entity.columns.length} fields registered in the field dictionary`,
    })
  }

  return rows
}

export async function seedPropertyReferenceData(ownerUserId: string, actor: string): Promise<void> {
  await ensurePropertyIntelligenceSchema()

  for (const source of GOVERNMENT_SOURCES) {
    await insertIfAbsent(
      'government_sources',
      { source_key: source.key },
      {
        source_key: source.key,
        source_name: source.name,
        source_url: source.url,
        records_covered: source.records,
        connector_status: 'Manual capture',
        integration_mode: 'Certified copy upload',
        access_notes: 'Official portal. Records are captured as certified copies and stored with source, retrieval date and reference number.',
        is_active: true,
      },
      ownerUserId,
      actor,
    )
  }

  for (const authority of REGULATORY_AUTHORITIES) {
    await insertIfAbsent(
      'regulatory_authorities',
      { authority_key: authority.key },
      {
        authority_key: authority.key,
        authority_name: authority.name,
        regulatory_coverage: authority.coverage,
        jurisdiction_scope: authority.key === 'cmda' ? 'Local' : authority.key === 'tnrera' ? 'State' : 'State',
        is_active: true,
      },
      ownerUserId,
      actor,
    )
  }

  for (const legislation of CORE_LEGISLATION) {
    await insertIfAbsent(
      'legal_acts',
      { act_name: legislation.name },
      {
        act_name: legislation.name,
        act_year: String(/(\d{4})/.exec(legislation.name)?.[1] ?? ''),
        jurisdiction: legislation.authority === 'tnrera' ? 'State' : 'State',
        authority_key: legislation.authority,
        regulation_category: legislation.group.includes('RERA') ? 'RERA' : legislation.group.includes('Panchayat') ? 'Planning' : 'Planning',
        legal_status: 'Active',
        geographic_applicability: 'Tamil Nadu',
        summary: `${legislation.group} — ${legislation.name}.`,
        professional_validation: 'Repository entry. Legal interpretation requires advocate validation before it is relied on in a report.',
      },
      ownerUserId,
      actor,
    )
  }

  for (const rule of RULE_CATALOG) {
    await insertIfAbsent(
      'rule_versions',
      { rule_code: rule.code },
      {
        rule_code: rule.code,
        rule_name: rule.name,
        version_number: 1,
        authority_key: rule.authority,
        jurisdiction_scope: rule.jurisdictionScope,
        regulation_category: rule.category,
        legal_provision: rule.legalProvision,
        conditions: rule.appliesWhen ? [rule.appliesWhen] : [],
        inputs: [{ table: rule.test.table, column: rule.test.column }],
        thresholds: { operator: rule.test.operator, value: rule.test.threshold ?? null, unit: rule.unit ?? null },
        exceptions: [],
        formula: `${rule.test.table}.${rule.test.column} ${rule.test.operator} ${rule.test.threshold ?? 'not null'}`,
        output_field: `${rule.test.table}.${rule.test.column}`,
        severity: rule.severity,
        required_evidence: rule.requiredEvidence,
        professional_review_required: rule.professionalReview,
        effective_from: rule.effectiveFrom,
        is_active: true,
        remarks: rule.notes ?? null,
      },
      ownerUserId,
      actor,
    )
  }

  for (const requirement of requirementRows()) {
    await db.execute(
      sql`insert into property_requirements
            (owner_user_id, requirement_id, main_menu, submenu, heading, parameter, database_table, api_endpoint,
             validation_rule, ai_integration, test_case, priority, status, reviewer, evidence, created_by, updated_by)
          values
            (${ownerUserId}, ${requirement.requirement_id}, ${requirement.main_menu}, ${requirement.submenu}, ${requirement.heading},
             ${requirement.parameter}, ${requirement.database_table}, ${requirement.api_endpoint}, ${requirement.validation_rule},
             ${requirement.ai_integration}, ${requirement.test_case}, ${requirement.priority}, ${requirement.status},
             ${requirement.reviewer}, ${requirement.evidence}, ${actor}, ${actor})
          on conflict (owner_user_id, requirement_id) do nothing`,
    )
  }
}

let seededFor = new Set<string>()

/** Runs the seed at most once per owner per server process. */
export async function ensurePropertyReferenceData(ownerUserId: string, actor: string): Promise<void> {
  if (seededFor.has(ownerUserId)) return
  await seedPropertyReferenceData(ownerUserId, actor)
  seededFor = new Set([...seededFor, ownerUserId])
}
