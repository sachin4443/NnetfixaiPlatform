import { NextResponse } from 'next/server'
import { and, eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '@/lib/db/index'
import { groupCompanyMaster, organizationMasterAuditLogs, organizationMasterCompanies, organizationMasterImportBatches, organizationMasterSectionTables } from '@/lib/db/schema'
import { ensureGroupCompanyLink } from '@/lib/db/organization-master-ddl'
import { sectionByKey } from '@/lib/organization-master-definitions'
import { companySchema, compactData, dedupKey, isOrganizationFilePath, makeRecordSchema, searchText, statusFor, titleFor } from '@/lib/organization-master-validation'
import { requireApiUser, apiAuthError } from '@/lib/require-api-user'
import { withTenant } from '@/lib/db/tenant-context'

const importRequestSchema = z.object({
  organizationId: z.string().uuid(),
  section: z.string().min(1),
  resource: z.enum(['records', 'companies']).default('records'),
  fileName: z.string().max(255).optional().default(''),
  rows: z.array(z.record(z.string(), z.unknown())).min(1).max(2000),
})

function jsonError(message: string, status: number, details?: unknown) {
  return NextResponse.json({ error: message, ...(details ? { details } : {}) }, { status })
}

function isUniqueViolation(error: unknown) {
  return (error as { code?: string })?.code === '23505'
}

function textCell(row: Record<string, unknown>, key: string) {
  return typeof row[key] === 'string' ? (row[key] as string).trim() : ''
}

async function ownsOrganization(userId: string, organizationId: string) {
  const [organization] = await db.select({ id: organizationMasterCompanies.id }).from(organizationMasterCompanies).where(and(eq(organizationMasterCompanies.id, organizationId), eq(organizationMasterCompanies.ownerUserId, userId))).limit(1)
  return organization ?? null
}

// The import-batch ledger is created idempotently so bulk imports are auditable
// without depending on a separate migration step. The DDL runs at most once per
// server instance; a failure resets the cache so the next request retries.
let importBatchTableReady: Promise<void> | null = null

function ensureImportBatchTable(): Promise<void> {
  if (!importBatchTableReady) {
    importBatchTableReady = (async () => {
      await db.execute(sql`CREATE TABLE IF NOT EXISTS organization_master_import_batches (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        owner_user_id text NOT NULL,
        organization_id uuid NOT NULL,
        section_key text NOT NULL,
        file_name text NOT NULL DEFAULT '',
        total_rows integer NOT NULL DEFAULT 0,
        inserted integer NOT NULL DEFAULT 0,
        updated integer NOT NULL DEFAULT 0,
        skipped integer NOT NULL DEFAULT 0,
        status text NOT NULL DEFAULT 'completed',
        actor_email text NOT NULL DEFAULT '',
        error_summary jsonb,
        created_at timestamptz NOT NULL DEFAULT now()
      )`)
      await db.execute(sql`CREATE INDEX IF NOT EXISTS organization_master_import_batches_lookup_idx ON organization_master_import_batches (owner_user_id, organization_id, created_at DESC)`)
    })().catch((error) => {
      importBatchTableReady = null
      throw error
    })
  }
  return importBatchTableReady
}

async function handlePOST(request: Request) {
  const user = await requireApiUser(request)
  if (!user) return apiAuthError(request)
  const body = await request.json().catch(() => null)
  const parsedRequest = importRequestSchema.safeParse(body)
  if (!parsedRequest.success) return jsonError('The import request is invalid.', 400, parsedRequest.error.flatten())
  const { organizationId, section, resource, fileName, rows } = parsedRequest.data
  if (!(await ownsOrganization(user.id, organizationId))) return jsonError('Organization not found.', 404)

  await ensureImportBatchTable()
  await ensureGroupCompanyLink()

  // Group → child company relationship lookups, scoped to this owner. Spreadsheet rows
  // carry "Group company code" / "Company code" / "Company name" columns; the codes are
  // resolved against the database so every imported record is stored under the right
  // child company and stamped with its linked parent group company.
  const [ownedCompanies, ownedGroups] = await Promise.all([
    db.select({ id: organizationMasterCompanies.id, companyCode: organizationMasterCompanies.companyCode, legalName: organizationMasterCompanies.legalName, groupCompanyId: organizationMasterCompanies.groupCompanyId }).from(organizationMasterCompanies).where(eq(organizationMasterCompanies.ownerUserId, user.id)),
    db.select({ id: groupCompanyMaster.id, companyId: groupCompanyMaster.companyId, groupCode: groupCompanyMaster.groupCode, companyName: groupCompanyMaster.companyName }).from(groupCompanyMaster).where(eq(groupCompanyMaster.ownerUserId, user.id)),
  ])
  const companyByCode = new Map(ownedCompanies.map((company) => [company.companyCode.trim().toLowerCase(), company]))
  const companyById = new Map(ownedCompanies.map((company) => [company.id, company]))
  const groupById = new Map(ownedGroups.map((group) => [group.id, group]))
  // A sheet may reference the group by its business group code (GRP000001) or its auto
  // company ID (GC-0001); both resolve to the same group master row.
  const groupByCode = new Map<string, (typeof ownedGroups)[number]>()
  for (const group of ownedGroups) {
    groupByCode.set(group.companyId.trim().toLowerCase(), group)
    if (group.groupCode) groupByCode.set(group.groupCode.trim().toLowerCase(), group)
  }

  if (resource === 'companies') {
    const rawCompanyCode = textCell(rows[0], 'companyCode')
    const rawGroupCode = textCell(rows[0], 'groupCompanyCode')
    const target = rawCompanyCode ? companyByCode.get(rawCompanyCode.toLowerCase()) : companyById.get(organizationId)
    if (!target) {
      return NextResponse.json({ summary: { total: rows.length, inserted: 0, updated: 0, skipped: rows.length, errors: [{ row: 1, fieldErrors: { companyCode: [`Company code "${rawCompanyCode}" is not registered in your organisation master.`] } }] } })
    }
    let groupCompanyId = target.groupCompanyId
    if (rawGroupCode) {
      const group = groupByCode.get(rawGroupCode.toLowerCase())
      if (!group) {
        return NextResponse.json({ summary: { total: rows.length, inserted: 0, updated: 0, skipped: rows.length, errors: [{ row: 1, fieldErrors: { groupCompanyCode: [`Group company code "${rawGroupCode}" is not in your group master.`] } }] } })
      }
      if (target.groupCompanyId && target.groupCompanyId !== group.id) {
        const linked = groupById.get(target.groupCompanyId)
        return NextResponse.json({ summary: { total: rows.length, inserted: 0, updated: 0, skipped: rows.length, errors: [{ row: 1, fieldErrors: { groupCompanyCode: [`${target.companyCode} belongs to group ${linked?.companyId ?? 'another group'}, not ${group.companyId}.`] } }] } })
      }
      groupCompanyId = group.id
    }
    const companyParsed = companySchema.safeParse(rows[0])
    if (!companyParsed.success) {
      return NextResponse.json({ summary: { total: rows.length, inserted: 0, updated: 0, skipped: rows.length, errors: [{ row: 1, fieldErrors: companyParsed.error.flatten().fieldErrors as Record<string, string[]> }] } })
    }
    const [before] = await db.select().from(organizationMasterCompanies).where(and(eq(organizationMasterCompanies.id, target.id), eq(organizationMasterCompanies.ownerUserId, user.id))).limit(1)
    if (!before) return jsonError('Organization not found.', 404)
    const linkedGroup = groupCompanyId ? groupById.get(groupCompanyId) ?? null : null
    try {
      await db.transaction(async (tx) => {
        const [company] = await tx.update(organizationMasterCompanies).set({ ...companyParsed.data, groupCompanyId, groupCode: linkedGroup ? (linkedGroup.groupCode ?? linkedGroup.companyId) : companyParsed.data.groupCode, updatedAt: new Date() }).where(and(eq(organizationMasterCompanies.id, target.id), eq(organizationMasterCompanies.ownerUserId, user.id))).returning()
        await tx.insert(organizationMasterAuditLogs).values({ ownerUserId: user.id, organizationId: target.id, sectionKey: 'profile', recordId: target.id, action: 'updated', summary: `Bulk import updated organisation ${company.legalName}.`, actorEmail: user.email, beforeData: before, afterData: company })
        await tx.insert(organizationMasterImportBatches).values({ ownerUserId: user.id, organizationId: target.id, sectionKey: 'profile', fileName, totalRows: rows.length, inserted: 0, updated: 1, skipped: 0, status: 'completed', actorEmail: user.email })
      })
      return NextResponse.json({ summary: { total: rows.length, inserted: 0, updated: 1, skipped: 0, errors: [] } })
    } catch (error) {
      if (isUniqueViolation(error)) return jsonError('Company code or PAN is already registered in your workspace.', 409)
      throw error
    }
  }

  const sectionDef = sectionByKey[section]
  const table = organizationMasterSectionTables[section as keyof typeof organizationMasterSectionTables]
  const recordSchema = makeRecordSchema(section)
  if (!sectionDef || !table || !recordSchema) return jsonError('Choose a valid organization master tab.', 400)

  const fallbackCompany = companyById.get(organizationId) ?? null
  const errors: { row: number; fieldErrors: Record<string, string[]> }[] = []
  const resolvedRows: { targetOrganizationId: string; data: Record<string, unknown>; key: string }[] = []
  // Companies whose group link is established from the sheet (company had no group yet).
  const groupLinksToApply = new Map<string, string>()

  let rowIndex = 0
  for (const row of rows) {
    rowIndex++
    const rawCompanyCode = textCell(row, 'companyCode')
    const rawGroupCode = textCell(row, 'groupCompanyCode')
    const target = rawCompanyCode ? companyByCode.get(rawCompanyCode.toLowerCase()) : fallbackCompany
    if (!target) {
      errors.push({ row: rowIndex, fieldErrors: rawCompanyCode ? { companyCode: [`Company code "${rawCompanyCode}" is not registered in your organisation master.`] } : { _row: ['No organisation is available for this row. Fill in the Company code column.'] } })
      continue
    }
    let group: { id: string; companyId: string; groupCode: string | null; companyName: string } | null = null
    if (rawGroupCode) {
      group = groupByCode.get(rawGroupCode.toLowerCase()) ?? null
      if (!group) {
        errors.push({ row: rowIndex, fieldErrors: { groupCompanyCode: [`Group company code "${rawGroupCode}" is not in your group master.`] } })
        continue
      }
      const linked = target.groupCompanyId ? groupById.get(target.groupCompanyId) ?? null : null
      if (linked && linked.id !== group.id) {
        errors.push({ row: rowIndex, fieldErrors: { groupCompanyCode: [`${target.companyCode} belongs to group ${linked.companyId}, not ${group.companyId}.`] } })
        continue
      }
      if (!target.groupCompanyId) {
        groupLinksToApply.set(target.id, group.id)
        target.groupCompanyId = group.id
      }
    } else if (target.groupCompanyId) {
      group = groupById.get(target.groupCompanyId) ?? null
    }

    // Authoritative relationship stamp: the database wins over whatever the sheet carried.
    const candidate: Record<string, unknown> = { ...row }
    delete candidate.groupCompanyId
    delete candidate.groupCompanyCode
    delete candidate.groupCompanyName
    delete candidate.companyCode
    delete candidate.companyName
    candidate.companyCode = target.companyCode
    candidate.companyName = target.legalName
    if (group) {
      candidate.groupCompanyId = group.id
      candidate.groupCompanyCode = group.groupCode ?? group.companyId
      candidate.groupCompanyName = group.companyName
    }

    const parsedRow = recordSchema.safeParse(candidate)
    if (!parsedRow.success) {
      errors.push({ row: rowIndex, fieldErrors: parsedRow.error.flatten().fieldErrors as Record<string, string[]> })
      continue
    }
    const data = compactData(parsedRow.data as Record<string, unknown>)
    if (section === 'registrations' && typeof data.registrationNumber === 'string') data.registrationNumber = data.registrationNumber.toUpperCase()
    if (section === 'compliance' && data.complianceCategory === 'GST') {
      if (typeof data.returnForm !== 'string' || typeof data.financialYear !== 'string' || !/^\d{4}-\d{2}$/.test(data.financialYear) || typeof data.period !== 'string' || !data.period.trim() || typeof data.gstin !== 'string' || !data.gstin.trim()) {
        errors.push({ row: rowIndex, fieldErrors: { _row: ['GST filings require a return form, financial year, tax period and GSTIN.'] } })
        continue
      }
    }
    // File references must point at this company's private upload folder; an
    // imported sheet cannot smuggle in paths to other organisations' files.
    if (data.filePath !== undefined && !isOrganizationFilePath(data.filePath, target.id)) {
      errors.push({ row: rowIndex, fieldErrors: { filePath: ['Upload documents through the secure attachment control.'] } })
      continue
    }
    if (Array.isArray(data.attachments) && data.attachments.some((attachment) => {
      const item = attachment as { filePath?: unknown; companyId?: unknown }
      return item.companyId !== target.id || !isOrganizationFilePath(item.filePath, target.id)
    })) {
      errors.push({ row: rowIndex, fieldErrors: { attachments: ['Every evidence document must be a valid private upload linked to this company.'] } })
      continue
    }
    const title = titleFor(section, data)
    if (!title) {
      const label = sectionDef.fields.find((field) => field.key === sectionDef.titleField)?.label ?? 'Record name'
      errors.push({ row: rowIndex, fieldErrors: { [sectionDef.titleField]: [`${label} is required.`] } })
      continue
    }
    resolvedRows.push({ targetOrganizationId: target.id, data, key: dedupKey(section, data) })
  }

  // Existing records are loaded per target company so dedup/update matching stays
  // correct even when one sheet spreads rows across several child companies.
  type SectionRecord = { id: string; data: Record<string, unknown> }
  // Sorted so concurrent imports always take the advisory locks in the same
  // order and cannot deadlock against each other.
  const targetOrganizationIds = [...new Set(resolvedRows.map((row) => row.targetOrganizationId))].sort()

  let inserted = 0
  let updated = 0

  await db.transaction(async (tx) => {
    // The dedup lookup has no unique constraint to fall back on, so overlapping
    // imports of the same organisation are serialized with a transaction-level
    // advisory lock; without it both could see "no record yet" and both insert.
    for (const targetOrganizationId of targetOrganizationIds) {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`org-master-import:${user.id}:${section}:${targetOrganizationId}`}))`)
    }

    const existingByOrg = new Map<string, Map<string, SectionRecord>>()
    for (const targetOrganizationId of targetOrganizationIds) {
      const existing = await tx.select({ id: table.id, data: table.data }).from(table).where(and(eq(table.ownerUserId, user.id), eq(table.organizationId, targetOrganizationId)))
      const byKey = new Map<string, SectionRecord>()
      for (const record of existing) {
        const key = dedupKey(section, record.data)
        if (!byKey.has(key)) byKey.set(key, record)
      }
      existingByOrg.set(targetOrganizationId, byKey)
    }

    for (const [companyId, groupId] of groupLinksToApply) {
      const linked = groupById.get(groupId)
      await tx.update(organizationMasterCompanies).set({ groupCompanyId: groupId, groupCode: linked ? (linked.groupCode ?? linked.companyId) : null, updatedAt: new Date() }).where(and(eq(organizationMasterCompanies.id, companyId), eq(organizationMasterCompanies.ownerUserId, user.id)))
      await tx.insert(organizationMasterAuditLogs).values({ ownerUserId: user.id, organizationId: companyId, sectionKey: 'profile', recordId: companyId, action: 'updated', summary: `Bulk import linked this organisation to group company ${groupById.get(groupId)?.companyId ?? groupId}.`, actorEmail: user.email })
    }

    const countsByOrg = new Map<string, { inserted: number; updated: number }>()
    for (const valid of resolvedRows) {
      const byKey = existingByOrg.get(valid.targetOrganizationId)!
      const counts = countsByOrg.get(valid.targetOrganizationId) ?? { inserted: 0, updated: 0 }
      const existingRecord = byKey.get(valid.key)
      if (existingRecord) {
        const merged: Record<string, unknown> = { ...existingRecord.data, ...valid.data }
        for (const preserveKey of ['filePath', 'fileName', 'attachments', 'documentApprovals']) {
          if (valid.data[preserveKey] === undefined && existingRecord.data[preserveKey] !== undefined) merged[preserveKey] = existingRecord.data[preserveKey]
        }
        const [updatedRecord] = await tx.update(table).set({ title: titleFor(section, merged), status: statusFor(merged), data: merged, searchText: searchText(merged), updatedAt: new Date() }).where(and(eq(table.id, existingRecord.id), eq(table.ownerUserId, user.id), eq(table.organizationId, valid.targetOrganizationId))).returning()
        await tx.insert(organizationMasterAuditLogs).values({ ownerUserId: user.id, organizationId: valid.targetOrganizationId, sectionKey: section, recordId: updatedRecord.id, action: 'updated', summary: `Bulk import updated ${sectionDef.label}: ${updatedRecord.title}.`, actorEmail: user.email, beforeData: existingRecord.data, afterData: merged })
        byKey.set(valid.key, { id: existingRecord.id, data: merged })
        updated++
        counts.updated++
      } else {
        const [created] = await tx.insert(table).values({ ownerUserId: user.id, organizationId: valid.targetOrganizationId, title: titleFor(section, valid.data), status: statusFor(valid.data), data: valid.data, searchText: searchText(valid.data) }).returning()
        await tx.insert(organizationMasterAuditLogs).values({ ownerUserId: user.id, organizationId: valid.targetOrganizationId, sectionKey: section, recordId: created.id, action: 'created', summary: `Bulk import added ${sectionDef.label}: ${created.title}.`, actorEmail: user.email, afterData: valid.data })
        byKey.set(valid.key, { id: created.id, data: valid.data })
        inserted++
        counts.inserted++
      }
      countsByOrg.set(valid.targetOrganizationId, counts)
    }

    // One ledger row per company the sheet touched; row-level errors are attributed to
    // the organisation the import was started from.
    for (const [targetOrganizationId, counts] of countsByOrg) {
      const isRequestOrg = targetOrganizationId === organizationId
      await tx.insert(organizationMasterImportBatches).values({
        ownerUserId: user.id,
        organizationId: targetOrganizationId,
        sectionKey: section,
        fileName,
        totalRows: rows.length,
        inserted: counts.inserted,
        updated: counts.updated,
        skipped: isRequestOrg ? errors.length : 0,
        status: errors.length && isRequestOrg ? (counts.inserted + counts.updated ? 'partial' : 'failed') : 'completed',
        actorEmail: user.email,
        errorSummary: isRequestOrg ? errors.slice(0, 50) : null,
      })
    }
    if (!countsByOrg.size) {
      await tx.insert(organizationMasterImportBatches).values({ ownerUserId: user.id, organizationId, sectionKey: section, fileName, totalRows: rows.length, inserted: 0, updated: 0, skipped: errors.length, status: 'failed', actorEmail: user.email, errorSummary: errors.slice(0, 50) })
    }
  })

  return NextResponse.json({ summary: { total: rows.length, inserted, updated, skipped: errors.length, errors: errors.slice(0, 100) } })
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const POST = withTenant(handlePOST)
