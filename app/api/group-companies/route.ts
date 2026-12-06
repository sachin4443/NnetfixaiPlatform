import { NextResponse } from 'next/server'
import { and, eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '@/lib/db/index'
import { groupCompanyMaster, organizationMasterCompanies } from '@/lib/db/schema'
import { ensureGroupCompanyLink } from '@/lib/db/organization-master-ddl'
import { requireApiUser, apiAuthError } from '@/lib/require-api-user'
import { withTenant } from '@/lib/db/tenant-context'

const optionalText = (maximum: number) =>
  z.string().trim().max(maximum).optional().transform((value) => value || null)

const groupCompanySchema = z.object({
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

const updateSchema = groupCompanySchema.extend({ id: z.string().uuid() })

function jsonError(message: string, status: number, details?: unknown) {
  return NextResponse.json({ error: message, ...(details ? { details } : {}) }, { status })
}

// Company IDs are auto-allocated per owner as GC-0001, GC-0002, ... and business-facing
// group codes as GRP000001, GRP000002, ... Neither is ever typed by hand.
async function nextCompanyId(ownerUserId: string) {
  const rows = await db
    .select({ companyId: groupCompanyMaster.companyId })
    .from(groupCompanyMaster)
    .where(eq(groupCompanyMaster.ownerUserId, ownerUserId))
  let max = 0
  for (const row of rows) {
    const match = /^GC-(\d+)$/.exec(row.companyId)
    if (match) max = Math.max(max, Number.parseInt(match[1], 10))
  }
  return `GC-${String(max + 1).padStart(4, '0')}`
}

async function nextGroupCode(ownerUserId: string) {
  const rows = await db
    .select({ groupCode: groupCompanyMaster.groupCode })
    .from(groupCompanyMaster)
    .where(and(eq(groupCompanyMaster.ownerUserId, ownerUserId), sql`${groupCompanyMaster.groupCode} ~ '^GRP[0-9]{6}$'`))
  let max = 0
  for (const row of rows) {
    const parsed = Number.parseInt((row.groupCode ?? '').slice(3), 10)
    if (Number.isFinite(parsed)) max = Math.max(max, parsed)
  }
  return `GRP${String(max + 1).padStart(6, '0')}`
}

async function handleGET(request: Request) {
  const user = await requireApiUser(request)
  if (!user) return apiAuthError(request)
  await ensureGroupCompanyLink()
  const [companies, links] = await Promise.all([
    db
      .select()
      .from(groupCompanyMaster)
      .where(eq(groupCompanyMaster.ownerUserId, user.id))
      .orderBy(groupCompanyMaster.companyId),
    // Child-organisation count per group company, so the UI can show the relationship.
    db
      .select({ groupCompanyId: organizationMasterCompanies.groupCompanyId, count: sql<number>`count(*)::int` })
      .from(organizationMasterCompanies)
      .where(and(eq(organizationMasterCompanies.ownerUserId, user.id), sql`${organizationMasterCompanies.groupCompanyId} IS NOT NULL`))
      .groupBy(organizationMasterCompanies.groupCompanyId),
  ])
  const countByGroup = new Map(links.map((link) => [link.groupCompanyId, link.count]))
  return NextResponse.json({ companies: companies.map((company) => ({ ...company, linkedOrganizations: countByGroup.get(company.id) ?? 0 })) })
}

async function handlePOST(request: Request) {
  const user = await requireApiUser(request)
  if (!user) return apiAuthError(request)
  await ensureGroupCompanyLink()
  const body = await request.json().catch(() => null)
  const parsed = groupCompanySchema.safeParse(body)
  if (!parsed.success) return jsonError('Enter a valid company name and details.', 400, parsed.error.flatten())
  const data = parsed.data

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const [companyId, groupCode] = await Promise.all([nextCompanyId(user.id), nextGroupCode(user.id)])
    try {
      const [created] = await db.insert(groupCompanyMaster).values({
        ownerUserId: user.id,
        companyId,
        groupCode,
        ...data,
      }).returning()
      return NextResponse.json({ company: created }, { status: 201 })
    } catch (error) {
      const violation = error as { code?: string; constraint?: string }
      // 23505 = unique_violation. A duplicate PAN is a data problem, not an ID race.
      if (violation.code === '23505' && /pan/i.test(violation.constraint ?? '')) {
        return jsonError('This PAN is already registered in your group master.', 409)
      }
      // Another request took the ID or group code first — allocate the next pair.
      if (violation.code === '23505') continue
      throw error
    }
  }
  return jsonError('Unable to allocate a company ID right now. Please retry.', 409)
}

async function handlePATCH(request: Request) {
  const user = await requireApiUser(request)
  if (!user) return apiAuthError(request)
  const body = await request.json().catch(() => null)
  const parsed = updateSchema.safeParse(body)
  if (!parsed.success) return jsonError('Enter valid group company details.', 400, parsed.error.flatten())
  const { id, ...data } = parsed.data
  const [updated] = await db
    .update(groupCompanyMaster)
    .set({ ...data, updatedAt: new Date() })
    .where(and(eq(groupCompanyMaster.id, id), eq(groupCompanyMaster.ownerUserId, user.id)))
    .returning()
  if (!updated) return jsonError('Group company not found.', 404)
  return NextResponse.json({ company: updated })
}

async function handleDELETE(request: Request) {
  const user = await requireApiUser(request)
  if (!user) return apiAuthError(request)
  const id = new URL(request.url).searchParams.get('id')
  if (!id || !z.string().uuid().safeParse(id).success) return jsonError('A valid id is required.', 400)
  await ensureGroupCompanyLink()
  const [deleted] = await db.transaction(async (tx) => {
    // Unlink child organisations first so no company keeps a dangling group reference.
    await tx
      .update(organizationMasterCompanies)
      .set({ groupCompanyId: null, updatedAt: new Date() })
      .where(and(eq(organizationMasterCompanies.ownerUserId, user.id), eq(organizationMasterCompanies.groupCompanyId, id)))
    return tx
      .delete(groupCompanyMaster)
      .where(and(eq(groupCompanyMaster.id, id), eq(groupCompanyMaster.ownerUserId, user.id)))
      .returning({ id: groupCompanyMaster.id })
  })
  if (!deleted) return jsonError('Group company not found.', 404)
  return NextResponse.json({ ok: true })
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const GET = withTenant(handleGET)
export const POST = withTenant(handlePOST)
export const PATCH = withTenant(handlePATCH)
export const DELETE = withTenant(handleDELETE)
