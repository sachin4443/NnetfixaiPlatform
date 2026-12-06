import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import { db } from '@/lib/db/index'
import { emailContacts, emailMessages, organizationMasterCompanies } from '@/lib/db/schema'
import { badRequest, json, parseInteger, requireActor, serverError } from '@/lib/email-intelligence/api'
import { writeAudit } from '@/lib/email-intelligence/audit'
import { ensureEmailIntelligenceSchema } from '@/lib/email-intelligence/ddl'
import { CONTACT_TYPES } from '@/lib/email-intelligence/constants'
import { withTenant } from '@/lib/db/tenant-context'

export const dynamic = 'force-dynamic'

/**
 * GET /api/email-intelligence/contacts
 * Relationship map built from real message traffic. Contact records are derived
 * data, so they are always scoped to the owner and can be filtered by the
 * company they were matched to.
 */
async function handleGET(request: Request) {
  const context = await requireActor(request)
  if (!context.ok) return context.response
  const { actor } = context

  try {
    await ensureEmailIntelligenceSchema()
    const url = new URL(request.url)
    const limit = parseInteger(url.searchParams.get('limit'), 100, 500)
    const term = (url.searchParams.get('q') ?? '').trim().toLowerCase()
    const contactType = url.searchParams.get('contactType')
    const companyId = url.searchParams.get('companyId')
    const internalOnly = url.searchParams.get('internal') === 'true'

    const conditions = [eq(emailContacts.ownerUserId, actor.id)]
    if (contactType) {
      if (!CONTACT_TYPES.includes(contactType as never)) return badRequest(`Unknown contact type "${contactType}".`)
      conditions.push(eq(emailContacts.contactType, contactType))
    }
    if (companyId) conditions.push(eq(emailContacts.companyId, companyId))
    if (internalOnly) conditions.push(eq(emailContacts.isInternal, true))
    if (term) {
      const needle = `%${term}%`
      conditions.push(sql`(lower(${emailContacts.emailAddress}) like ${needle} or lower(${emailContacts.displayName}) like ${needle} or lower(${emailContacts.domain}) like ${needle})`)
    }

    const rows = await db.select().from(emailContacts)
      .where(and(...conditions))
      .orderBy(desc(emailContacts.messageCount), desc(emailContacts.lastContactAt))
      .limit(limit)

    const companyIds = [...new Set(rows.map((r) => r.companyId).filter((v): v is string => Boolean(v)))]
    const companies = companyIds.length
      ? await db.select({ id: organizationMasterCompanies.id, legalName: organizationMasterCompanies.legalName })
          .from(organizationMasterCompanies).where(inArray(organizationMasterCompanies.id, companyIds))
      : []
    const companyMap = new Map(companies.map((c) => [c.id, c.legalName]))

    const [stats] = await db.select({
      total: sql<number>`count(*)::int`,
      internal: sql<number>`count(*) filter (where is_internal)::int`,
      customers: sql<number>`count(*) filter (where contact_type = 'customer')::int`,
      vendors: sql<number>`count(*) filter (where contact_type = 'vendor')::int`,
      unknown: sql<number>`count(*) filter (where contact_type = 'unknown')::int`,
      risky: sql<number>`count(*) filter (where risk_flag <> 'none')::int`,
    }).from(emailContacts).where(eq(emailContacts.ownerUserId, actor.id))

    return json({
      contacts: rows.map((row) => ({ ...row, companyName: row.companyId ? companyMap.get(row.companyId) ?? null : null })),
      stats: stats ?? {},
      contactTypes: CONTACT_TYPES,
    })
  } catch (error) {
    return serverError('Unable to load contacts.', error)
  }
}

/** PATCH /api/email-intelligence/contacts — correct a contact type, link a company, or flag risk. */
async function handlePATCH(request: Request) {
  const context = await requireActor(request)
  if (!context.ok) return context.response
  const { actor } = context

  try {
    await ensureEmailIntelligenceSchema()
    const body = await request.json().catch(() => null)
    const contactId = String(body?.contactId ?? '').trim()
    if (!contactId) return badRequest('Provide the "contactId".')

    const [existing] = await db.select().from(emailContacts)
      .where(and(eq(emailContacts.id, contactId), eq(emailContacts.ownerUserId, actor.id))).limit(1)
    if (!existing) return json({ error: 'Contact not found.' }, { status: 404 })

    const patch: Record<string, unknown> = { updatedAt: new Date() }
    const before: Record<string, unknown> = { contactType: existing.contactType, companyId: existing.companyId, riskFlag: existing.riskFlag, notes: existing.notes }

    if (body?.contactType !== undefined) {
      const value = String(body.contactType)
      if (!CONTACT_TYPES.includes(value as never)) return badRequest(`Unknown contact type "${value}".`)
      patch.contactType = value
    }
    if (body?.companyId !== undefined) {
      const value = body.companyId === null ? null : String(body.companyId)
      if (value) {
        const [company] = await db.select({ id: organizationMasterCompanies.id }).from(organizationMasterCompanies)
          .where(and(eq(organizationMasterCompanies.id, value), eq(organizationMasterCompanies.ownerUserId, actor.id))).limit(1)
        if (!company) return badRequest('That company record does not belong to this workspace.')
      }
      patch.companyId = value
    }
    if (typeof body?.riskFlag === 'string') patch.riskFlag = body.riskFlag.trim().slice(0, 100) || 'none'
    if (typeof body?.notes === 'string') patch.notes = body.notes.slice(0, 1000)
    if (typeof body?.displayName === 'string') patch.displayName = body.displayName.slice(0, 200)

    if (Object.keys(patch).length === 1) return badRequest('No supported fields to update.')

    const [contact] = await db.update(emailContacts).set(patch)
      .where(and(eq(emailContacts.id, contactId), eq(emailContacts.ownerUserId, actor.id))).returning()

    await writeAudit({
      ownerUserId: actor.id, actor, action: 'contact_updated', entityType: 'contact', entityId: contactId,
      summary: `Updated contact ${existing.emailAddress} (${Object.keys(patch).filter((k) => k !== 'updatedAt').join(', ')}).`,
      before, after: patch, request,
    })
    return json({ contact })
  } catch (error) {
    return serverError('Unable to update the contact.', error)
  }
}

/** GET a single contact's full communication history. */
async function handlePOST(request: Request) {
  const context = await requireActor(request)
  if (!context.ok) return context.response
  const { actor } = context
  try {
    await ensureEmailIntelligenceSchema()
    const body = await request.json().catch(() => null)
    const address = String(body?.emailAddress ?? '').trim().toLowerCase()
    if (!address) return badRequest('Provide an "emailAddress".')

    const [contact] = await db.select().from(emailContacts)
      .where(and(eq(emailContacts.ownerUserId, actor.id), eq(emailContacts.emailAddress, address))).limit(1)

    const messages = await db.select({
      id: emailMessages.id, subject: emailMessages.subject, preview: emailMessages.preview,
      receivedAt: emailMessages.receivedAt, direction: emailMessages.direction,
      category: emailMessages.category, department: emailMessages.department,
      priority: emailMessages.priority, securityStatus: emailMessages.securityStatus,
      sender: emailMessages.sender, senderName: emailMessages.senderName,
    }).from(emailMessages)
      .where(and(
        eq(emailMessages.ownerUserId, actor.id),
        eq(emailMessages.isDeleted, false),
        sql`(${emailMessages.sender} = ${address} or ${emailMessages.recipients} @> ${JSON.stringify([{ address }])}::jsonb)`,
        ...(actor.allowedCategories === '*' ? [] : [inArray(emailMessages.category, actor.allowedCategories.length ? actor.allowedCategories : ['Uncategorized'])]),
      ))
      .orderBy(desc(emailMessages.receivedAt)).limit(100)

    return json({ contact: contact ?? null, messages, count: messages.length })
  } catch (error) {
    return serverError('Unable to load the contact history.', error)
  }
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const GET = withTenant(handleGET)
export const PATCH = withTenant(handlePATCH)
export const POST = withTenant(handlePOST)
