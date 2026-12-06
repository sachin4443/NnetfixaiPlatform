import { and, asc, desc, eq } from 'drizzle-orm'
import { db } from '@/lib/db/index'
import { emailRules } from '@/lib/db/schema'
import {
  badRequest, canConfigure, forbidden, json, requireActor, serverError,
} from '@/lib/email-intelligence/api'
import { writeAudit } from '@/lib/email-intelligence/audit'
import { ensureEmailIntelligenceSchema } from '@/lib/email-intelligence/ddl'
import { seedDefaultRules } from '@/lib/email-intelligence/rules-engine'
import { DEPARTMENTS, EMAIL_CATEGORIES, PRIORITY_LEVELS, RULE_TYPES } from '@/lib/email-intelligence/constants'
import { withTenant } from '@/lib/db/tenant-context'

export const dynamic = 'force-dynamic'

const MATCH_FIELDS = ['sender', 'sender_domain', 'recipient', 'subject', 'body', 'category', 'department', 'security', 'attachment']
const MATCH_OPERATORS = ['contains_any', 'contains_all', 'not_contains', 'equals', 'starts_with', 'regex']
const ACTION_TOKENS = [
  'set_department', 'set_category', 'set_priority', 'tag:<label>', 'notify:<Role>', 'folder:<name>',
  'archive', 'quarantine', 'hold', 'block', 'allow', 'create_task',
]

/** GET /api/email-intelligence/rules — automation rules plus the vocabularies the editor needs. */
async function handleGET() {
  const context = await requireActor()
  if (!context.ok) return context.response
  try {
    await ensureEmailIntelligenceSchema()
    const rows = await db.select().from(emailRules)
      .where(eq(emailRules.ownerUserId, context.actor.id))
      .orderBy(asc(emailRules.priorityOrder), desc(emailRules.createdAt))
      .limit(300)
    return json({
      rules: rows,
      canConfigure: canConfigure(context.actor),
      vocabulary: {
        ruleTypes: RULE_TYPES, matchFields: MATCH_FIELDS, matchOperators: MATCH_OPERATORS,
        departments: DEPARTMENTS, categories: EMAIL_CATEGORIES, priorities: PRIORITY_LEVELS,
        actionTokens: ACTION_TOKENS,
      },
    })
  } catch (error) {
    return serverError('Unable to load automation rules.', error)
  }
}

function validateRule(body: Record<string, unknown>, partial: boolean, existingOperator?: string) {
  const errors: string[] = []
  const patch: Record<string, unknown> = {}

  if (!partial || body.name !== undefined) {
    const name = String(body.name ?? '').trim()
    if (!name || name.length > 160) errors.push('Provide a rule name of 1-160 characters.')
    else patch.name = name
  }
  if (body.description !== undefined) patch.description = String(body.description ?? '').slice(0, 600)
  if (!partial || body.ruleType !== undefined) {
    const ruleType = String(body.ruleType ?? '')
    if (!RULE_TYPES.includes(ruleType as never)) errors.push(`Unknown rule type "${ruleType}".`)
    else patch.ruleType = ruleType
  }
  if (!partial || body.matchField !== undefined) {
    const matchField = String(body.matchField ?? '')
    if (!MATCH_FIELDS.includes(matchField)) errors.push(`Unknown match field "${matchField}".`)
    else patch.matchField = matchField
  }
  if (!partial || body.matchOperator !== undefined) {
    const matchOperator = String(body.matchOperator ?? 'contains_any')
    if (!MATCH_OPERATORS.includes(matchOperator)) errors.push(`Unknown match operator "${matchOperator}".`)
    else patch.matchOperator = matchOperator
  }
  if (!partial || body.matchValues !== undefined) {
    if (!Array.isArray(body.matchValues) || !body.matchValues.length) errors.push('Provide at least one match value.')
    else {
      const values = body.matchValues.map((v) => String(v).trim().slice(0, 500)).filter(Boolean).slice(0, 60)
      const operator = String(patch.matchOperator ?? body.matchOperator ?? existingOperator ?? 'contains_any')
      if (operator === 'regex') {
        // User patterns run against every ingested message, so reject invalid
        // syntax and the catastrophic-backtracking shapes at save time.
        for (const pattern of values) {
          if (pattern.length > 200) {
            errors.push('Regex patterns must be at most 200 characters.')
            break
          }
          if (/\([^)]*[+*][^)]*\)\s*[+*{]/.test(pattern)) {
            errors.push(`Regex pattern "${pattern.slice(0, 40)}" uses nested quantifiers, which can hang the matcher.`)
            break
          }
          try {
            new RegExp(pattern)
          } catch {
            errors.push(`Regex pattern "${pattern.slice(0, 40)}" is not valid.`)
            break
          }
        }
      }
      if (!errors.length) patch.matchValues = values
    }
  }
  if (body.actions !== undefined) {
    if (!Array.isArray(body.actions)) errors.push('"actions" must be an array.')
    else patch.actions = body.actions.map((a) => String(a).trim()).filter(Boolean).slice(0, 20)
  }
  if (body.targetDepartment !== undefined) {
    const value = String(body.targetDepartment ?? '')
    if (value && !DEPARTMENTS.includes(value as never)) errors.push(`Unknown department "${value}".`)
    else patch.targetDepartment = value
  }
  if (body.targetCategory !== undefined) {
    const value = String(body.targetCategory ?? '')
    if (value && !EMAIL_CATEGORIES.includes(value as never)) errors.push(`Unknown category "${value}".`)
    else patch.targetCategory = value
  }
  if (body.targetPriority !== undefined) {
    const value = String(body.targetPriority ?? '')
    if (value && !PRIORITY_LEVELS.includes(value as never)) errors.push(`Unknown priority "${value}".`)
    else patch.targetPriority = value
  }
  if (body.enabled !== undefined) patch.enabled = body.enabled !== false
  if (body.priorityOrder !== undefined) {
    const value = Number(body.priorityOrder)
    patch.priorityOrder = Number.isFinite(value) ? Math.min(Math.max(Math.trunc(value), 1), 999) : 50
  }
  if (body.scope !== undefined) {
    const value = String(body.scope ?? 'organization')
    patch.scope = ['organization', 'company', 'department', 'user'].includes(value) ? value : 'organization'
  }
  if (body.conditions !== undefined && typeof body.conditions === 'object') patch.conditions = body.conditions

  return { errors, patch }
}

/** POST /api/email-intelligence/rules — create a rule, or seed the defaults on demand. */
async function handlePOST(request: Request) {
  const context = await requireActor(request)
  if (!context.ok) return context.response
  const { actor } = context
  if (!canConfigure(actor)) return forbidden('Only Super Admin, Admin, CEO or IT Administrator may manage automation rules.')

  try {
    await ensureEmailIntelligenceSchema()
    const body = await request.json().catch(() => null)
    if (!body) return badRequest('Provide a JSON body.')

    if (body.seed === true) {
      const created = await seedDefaultRules(actor.id, actor.email)
      await writeAudit({
        ownerUserId: actor.id, actor, action: 'rule_created', entityType: 'rule',
        summary: created ? `Seeded ${created} default routing rules.` : 'Default rules already present; nothing seeded.',
        request,
      })
      const rows = await db.select().from(emailRules).where(eq(emailRules.ownerUserId, actor.id))
        .orderBy(asc(emailRules.priorityOrder)).limit(300)
      return json({ seeded: created, rules: rows })
    }

    const { errors, patch } = validateRule(body, false)
    if (errors.length) return badRequest(errors.join(' '))

    const [rule] = await db.insert(emailRules).values({
      ownerUserId: actor.id,
      name: patch.name as string,
      description: (patch.description as string) ?? '',
      ruleType: patch.ruleType as string,
      scope: (patch.scope as string) ?? 'organization',
      enabled: patch.enabled !== false,
      priorityOrder: (patch.priorityOrder as number) ?? 50,
      matchField: patch.matchField as string,
      matchOperator: (patch.matchOperator as string) ?? 'contains_any',
      matchValues: patch.matchValues as string[],
      conditions: (patch.conditions as Record<string, unknown>) ?? {},
      actions: (patch.actions as string[]) ?? [],
      targetDepartment: (patch.targetDepartment as string) ?? '',
      targetCategory: (patch.targetCategory as string) ?? '',
      targetPriority: (patch.targetPriority as string) ?? '',
      createdBy: actor.email,
    }).returning()

    await writeAudit({
      ownerUserId: actor.id, actor, action: 'rule_created', entityType: 'rule', entityId: rule!.id,
      summary: `Created automation rule "${rule!.name}" (${rule!.ruleType}, ${rule!.matchField} ${rule!.matchOperator}).`,
      after: patch, request,
    })
    return json({ rule }, { status: 201 })
  } catch (error) {
    return serverError('Unable to create the automation rule.', error)
  }
}

/** PATCH /api/email-intelligence/rules — update or delete a rule. */
async function handlePATCH(request: Request) {
  const context = await requireActor(request)
  if (!context.ok) return context.response
  const { actor } = context
  if (!canConfigure(actor)) return forbidden('Only Super Admin, Admin, CEO or IT Administrator may manage automation rules.')

  try {
    await ensureEmailIntelligenceSchema()
    const body = await request.json().catch(() => null)
    const ruleId = String(body?.ruleId ?? '').trim()
    if (!ruleId) return badRequest('Provide the "ruleId".')

    const [existing] = await db.select().from(emailRules)
      .where(and(eq(emailRules.id, ruleId), eq(emailRules.ownerUserId, actor.id))).limit(1)
    if (!existing) return json({ error: 'Rule not found.' }, { status: 404 })

    if (body?.delete === true) {
      await db.delete(emailRules).where(and(eq(emailRules.id, ruleId), eq(emailRules.ownerUserId, actor.id)))
      await writeAudit({
        ownerUserId: actor.id, actor, action: 'rule_deleted', entityType: 'rule', entityId: ruleId,
        summary: `Deleted automation rule "${existing.name}".`, before: { name: existing.name, ruleType: existing.ruleType }, request,
      })
      return json({ deleted: true })
    }

    const { errors, patch } = validateRule(body, true, existing.matchOperator)
    if (errors.length) return badRequest(errors.join(' '))
    if (!Object.keys(patch).length) return badRequest('No supported fields to update.')
    patch.updatedAt = new Date()

    const [rule] = await db.update(emailRules).set(patch)
      .where(and(eq(emailRules.id, ruleId), eq(emailRules.ownerUserId, actor.id))).returning()

    await writeAudit({
      ownerUserId: actor.id, actor, action: 'rule_updated', entityType: 'rule', entityId: ruleId,
      summary: `Updated automation rule "${rule!.name}" (${Object.keys(patch).filter((k) => k !== 'updatedAt').join(', ')}).`,
      before: Object.fromEntries(Object.keys(patch).map((k) => [k, (existing as unknown as Record<string, unknown>)[k]])),
      after: patch, request,
    })
    return json({ rule })
  } catch (error) {
    return serverError('Unable to update the automation rule.', error)
  }
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const GET = withTenant(handleGET)
export const POST = withTenant(handlePOST)
export const PATCH = withTenant(handlePATCH)
