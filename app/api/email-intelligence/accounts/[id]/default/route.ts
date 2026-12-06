import { and, eq, ne } from 'drizzle-orm'
import { db } from '@/lib/db/index'
import { emailAccounts } from '@/lib/db/schema'
import { canConfigure, forbidden, json, notFound, requireActor, serverError } from '@/lib/email-intelligence/api'
import { writeAudit } from '@/lib/email-intelligence/audit'
import { ensureEmailIntelligenceSchema } from '@/lib/email-intelligence/ddl'
import { withTenant } from '@/lib/db/tenant-context'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ id: string }> }

/** POST /api/email-intelligence/accounts/:id/default — the mailbox replies and n8n sends go out from. */
async function handlePOST(request: Request, { params }: Params) {
  const context = await requireActor(request)
  if (!context.ok) return context.response
  const { actor } = context
  if (!canConfigure(actor)) return forbidden()
  const { id } = await params
  try {
    await ensureEmailIntelligenceSchema()
    const [account] = await db.select({ id: emailAccounts.id, emailAddress: emailAccounts.emailAddress }).from(emailAccounts)
      .where(and(eq(emailAccounts.id, id), eq(emailAccounts.ownerUserId, actor.id))).limit(1)
    if (!account) return notFound('Mailbox account not found.')

    await db.update(emailAccounts).set({ isDefault: false, updatedAt: new Date() })
      .where(and(eq(emailAccounts.ownerUserId, actor.id), ne(emailAccounts.id, id), eq(emailAccounts.isDefault, true)))
    await db.update(emailAccounts).set({ isDefault: true, updatedAt: new Date() })
      .where(and(eq(emailAccounts.id, id), eq(emailAccounts.ownerUserId, actor.id)))

    await writeAudit({
      ownerUserId: actor.id, actor, action: 'account_default_set', entityType: 'account',
      entityId: id, accountId: id, summary: `Set ${account.emailAddress} as the default sending mailbox.`, request,
    })
    return json({ ok: true })
  } catch (error) {
    return serverError('Unable to set the default mailbox.', error)
  }
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const POST = withTenant(handlePOST)
