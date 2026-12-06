import { NextResponse } from 'next/server'
import { activeGroupId } from '@/lib/groups/business-groups'
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '@/lib/db/index'
import { groupCompanyMaster, organizationMasterAuditLogs, organizationMasterCompanies } from '@/lib/db/schema'
import { ensureGroupCompanyLink } from '@/lib/db/organization-master-ddl'
import { companySchema } from '@/lib/organization-master-validation'
import { requireApiUser, apiAuthError } from '@/lib/require-api-user'
import { withTenant } from '@/lib/db/tenant-context'

// Bulk import for the group-first flow:
//  - resource=groups    → create group companies (Company ID + Group Code auto-generated)
//  - resource=companies → create associated companies linked to a group by its code
// Rows are parsed and previewed in the browser, then validated again here with the same
// schemas as manual entry, so a sheet can never bypass field rules or duplicate checks.

const importRequestSchema = z.object({
  resource: z.enum(['groups', 'companies']),
  fileName: z.string().max(255).optional().default(''),
  rows: z.array(z.record(z.string(), z.unknown())).min(1).max(2000),
})

const optionalText = (maximum: number) =>
  z.string().trim().max(maximum).optional().transform((value) => value || null)

const groupRowSchema = z.object({
  companyName: z.string().trim().min(1, 'Company name is required.').max(200),
  groupName: optionalText(160),
  parentCompanyName: optionalText(200),
  entityType: optionalText(60),
  pan: z.string().trim().toUpperCase().max(10)
    .refine((value) => !value || /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(value), 'Enter a valid PAN.')
    .optional().transform((value) => value || null),
  gstin: z.string().trim().toUpperCase().max(15)
    .refine((value) => !value || /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(value), 'Enter a valid GSTIN.')
    .optional().transform((value) => value || null),
  registeredAddress: optionalText(500),
  city: optionalText(100),
  state: optionalText(100),
  pinCode: optionalText(12),
  country: optionalText(100),
  contactPerson: optionalText(120),
  contactNumber: z.string().trim().max(30)
    .refine((value) => !value || /^[+()0-9\s.-]+$/.test(value), 'Enter a valid contact number.')
    .optional().transform((value) => value || null),
  email: z.string().trim().email('Enter a valid email address.').max(254).optional().transform((value) => value || null),
  website: z.string().trim().max(300)
    .refine((value) => !value || /^https?:\/\//i.test(value), 'Enter a valid http or https URL.')
    .optional().transform((value) => value || null),
  groupStructureType: optionalText(60),
  incorporationDetails: optionalText(2000),
  remarks: optionalText(2000),
  status: z.string().trim().max(30).optional().transform((value) => value || 'Active'),
})

type ImportUser = { id: string; email: string }
type RowError = { row: number; fieldErrors: Record<string, string[]> }
type Summary = { total: number; inserted: number; updated: number; skipped: number; errors: RowError[] }

function jsonError(message: string, status: number, details?: unknown) {
  return NextResponse.json({ error: message, ...(details ? { details } : {}) }, { status })
}

// Spreadsheet cells arrive as string | number; group rows are all text columns.
function textRow(row: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(row).map(([key, value]) => [
    key,
    value === null || value === undefined ? '' : typeof value === 'string' ? value.trim() : String(value),
  ]))
}

function isUniqueViolation(error: unknown) {
  return (error as { code?: string })?.code === '23505'
}

async function importGroups(user: ImportUser, rows: Record<string, unknown>[]): Promise<Summary> {
  const existing = await db
    .select({ companyId: groupCompanyMaster.companyId, groupCode: groupCompanyMaster.groupCode, companyName: groupCompanyMaster.companyName, pan: groupCompanyMaster.pan })
    .from(groupCompanyMaster)
    .where(eq(groupCompanyMaster.ownerUserId, user.id))
  const takenNames = new Set(existing.map((group) => group.companyName.trim().toLowerCase()))
  const takenPans = new Set(existing.map((group) => group.pan).filter((pan): pan is string => Boolean(pan)))
  let maxId = 0
  let maxCode = 0
  for (const group of existing) {
    const idMatch = /^GC-(\d+)$/.exec(group.companyId)
    if (idMatch) maxId = Math.max(maxId, Number.parseInt(idMatch[1], 10))
    const codeMatch = /^GRP(\d{6})$/.exec(group.groupCode ?? '')
    if (codeMatch) maxCode = Math.max(maxCode, Number.parseInt(codeMatch[1], 10))
  }

  const errors: RowError[] = []
  let inserted = 0
  let rowIndex = 0
  for (const row of rows) {
    rowIndex += 1
    const parsed = groupRowSchema.safeParse(textRow(row))
    if (!parsed.success) {
      errors.push({ row: rowIndex, fieldErrors: parsed.error.flatten().fieldErrors as Record<string, string[]> })
      continue
    }
    const data = parsed.data
    const nameKey = data.companyName.toLowerCase()
    if (takenNames.has(nameKey)) {
      errors.push({ row: rowIndex, fieldErrors: { companyName: [`"${data.companyName}" is already in the group master.`] } })
      continue
    }
    if (data.pan && takenPans.has(data.pan)) {
      errors.push({ row: rowIndex, fieldErrors: { pan: [`PAN ${data.pan} is already registered in the group master.`] } })
      continue
    }
    maxId += 1
    maxCode += 1
    try {
      await db.insert(groupCompanyMaster).values({
        ownerUserId: user.id,
        companyId: `GC-${String(maxId).padStart(4, '0')}`,
        groupCode: `GRP${String(maxCode).padStart(6, '0')}`,
        ...data,
      })
      takenNames.add(nameKey)
      if (data.pan) takenPans.add(data.pan)
      inserted += 1
    } catch (error) {
      if (isUniqueViolation(error)) {
        errors.push({ row: rowIndex, fieldErrors: { _row: ['A group company with this ID, group code or PAN already exists.'] } })
        continue
      }
      throw error
    }
  }
  return { total: rows.length, inserted, updated: 0, skipped: errors.length, errors: errors.slice(0, 100) }
}

async function importCompanies(user: ImportUser, rows: Record<string, unknown>[], businessGroupId: string | null): Promise<Summary> {
  await ensureGroupCompanyLink()
  const [groups, companies] = await Promise.all([
    db.select({ id: groupCompanyMaster.id, companyId: groupCompanyMaster.companyId, groupCode: groupCompanyMaster.groupCode, companyName: groupCompanyMaster.companyName }).from(groupCompanyMaster).where(eq(groupCompanyMaster.ownerUserId, user.id)),
    db.select({ companyCode: organizationMasterCompanies.companyCode, pan: organizationMasterCompanies.pan, cin: organizationMasterCompanies.cin, gstin: organizationMasterCompanies.gstin }).from(organizationMasterCompanies).where(eq(organizationMasterCompanies.ownerUserId, user.id)),
  ])
  // A sheet may reference the group by its business group code (GRP000001) or its
  // auto company ID (GC-0001); both resolve to the same group master row.
  const groupByCode = new Map<string, (typeof groups)[number]>()
  for (const group of groups) {
    groupByCode.set(group.companyId.trim().toLowerCase(), group)
    if (group.groupCode) groupByCode.set(group.groupCode.trim().toLowerCase(), group)
  }
  const takenCodes = new Set(companies.map((company) => company.companyCode.trim().toLowerCase()))
  const takenPans = new Set(companies.map((company) => company.pan).filter((value): value is string => Boolean(value)))
  const takenCins = new Set(companies.map((company) => company.cin).filter((value): value is string => Boolean(value)))
  const takenGstins = new Set(companies.map((company) => company.gstin).filter((value): value is string => Boolean(value)))

  const errors: RowError[] = []
  let inserted = 0
  let rowIndex = 0
  for (const row of rows) {
    rowIndex += 1
    const rawGroupCode = typeof row.groupCompanyCode === 'string' ? row.groupCompanyCode.trim() : ''
    if (!rawGroupCode) {
      errors.push({ row: rowIndex, fieldErrors: { groupCompanyCode: ['Group code is required — enter the GRP code or GC ID of the target group company.'] } })
      continue
    }
    const group = groupByCode.get(rawGroupCode.toLowerCase())
    if (!group) {
      errors.push({ row: rowIndex, fieldErrors: { groupCompanyCode: [`Group code "${rawGroupCode}" is not in your group master. Import or register the group company first.`] } })
      continue
    }
    const payload: Record<string, unknown> = { ...row, groupCompanyId: group.id }
    delete payload.groupCompanyCode
    delete payload.groupCompanyName
    const parsed = companySchema.safeParse(payload)
    if (!parsed.success) {
      errors.push({ row: rowIndex, fieldErrors: parsed.error.flatten().fieldErrors as Record<string, string[]> })
      continue
    }
    const data = parsed.data
    const duplicate =
      takenCodes.has(data.companyCode.trim().toLowerCase()) ? `Company code "${data.companyCode}" is already registered.`
      : data.pan && takenPans.has(data.pan) ? `PAN ${data.pan} is already registered.`
      : data.cin && takenCins.has(data.cin) ? `CIN ${data.cin} is already registered.`
      : data.gstin && takenGstins.has(data.gstin) ? `GSTIN ${data.gstin} is already registered.`
      : null
    if (duplicate) {
      errors.push({ row: rowIndex, fieldErrors: { _row: [duplicate] } })
      continue
    }
    try {
      const [created] = await db.insert(organizationMasterCompanies).values({
        ...data,
        groupCompanyId: group.id,
        groupCode: group.groupCode ?? group.companyId,
        businessGroupId,
        ownerUserId: user.id,
      }).returning()
      await db.insert(organizationMasterAuditLogs).values({
        ownerUserId: user.id,
        organizationId: created.id,
        sectionKey: 'profile',
        recordId: created.id,
        action: 'created',
        summary: `Bulk import created organisation ${created.legalName} under group company ${group.companyName} (${group.groupCode ?? group.companyId}).`,
        actorEmail: user.email,
        afterData: created,
      })
      takenCodes.add(data.companyCode.trim().toLowerCase())
      if (data.pan) takenPans.add(data.pan)
      if (data.cin) takenCins.add(data.cin)
      if (data.gstin) takenGstins.add(data.gstin)
      inserted += 1
    } catch (error) {
      if (isUniqueViolation(error)) {
        errors.push({ row: rowIndex, fieldErrors: { _row: ['Company code or PAN is already registered in your workspace.'] } })
        continue
      }
      throw error
    }
  }
  return { total: rows.length, inserted, updated: 0, skipped: errors.length, errors: errors.slice(0, 100) }
}

async function handlePOST(request: Request) {
  const user = await requireApiUser(request)
  if (!user) return apiAuthError(request)
  const body = await request.json().catch(() => null)
  const parsed = importRequestSchema.safeParse(body)
  if (!parsed.success) return jsonError('The import request is invalid.', 400, parsed.error.flatten())
  const summary = parsed.data.resource === 'groups'
    ? await importGroups({ id: user.id, email: user.email }, parsed.data.rows)
    : await importCompanies({ id: user.id, email: user.email }, parsed.data.rows, await activeGroupId(request, user.id))
  return NextResponse.json({ summary })
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const POST = withTenant(handlePOST)
