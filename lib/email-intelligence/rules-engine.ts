import { and, asc, eq, sql } from 'drizzle-orm'
import { db } from '@/lib/db/index'
import { emailRules } from '@/lib/db/schema'
import { CATEGORY_KEYWORDS, DEPARTMENTS, type Department, type PriorityLevel, type RuleType } from './constants'
import { domainOf } from './text'

export type RuleRow = typeof emailRules.$inferSelect

export type RuleEffect = {
  ruleId: string
  ruleName: string
  ruleType: RuleType
  department?: Department
  category?: string
  priority?: PriorityLevel
  labels?: string[]
  folder?: string
  archive?: boolean
  notifyRoles?: string[]
  block?: boolean
  allow?: boolean
  createTask?: boolean
}

export type RuleSubject = {
  sender: string
  senderName: string
  senderDomain: string
  recipients: string[]
  subject: string
  bodyText: string
  category: string
  department: string
  priority: string
  securityClassification: string
  riskScore: number
  hasAttachments: boolean
  attachmentNames: string[]
  companyId: string | null
  actionRequired: boolean
}

/**
 * Ships the specification's Finance / Legal / HR / CEO routing rules the first
 * time an owner uses the module, so automation is meaningful out of the box
 * instead of an empty screen. Runs once; user edits are never overwritten.
 */
export async function seedDefaultRules(ownerUserId: string, actorEmail: string): Promise<number> {
  const [existing] = await db.select({ count: sql<number>`count(*)::int` }).from(emailRules)
    .where(eq(emailRules.ownerUserId, ownerUserId))
  if ((existing?.count ?? 0) > 0) return 0

  const defaults: {
    name: string; description: string; ruleType: RuleType; priorityOrder: number
    matchField: string; matchValues: string[]; targetDepartment: Department
    targetCategory: string; targetPriority: string; actions: string[]
  }[] = [
    {
      name: 'Route finance mail to Finance', description: 'Invoices, payments, banking, GST and tax correspondence is routed to the Finance department and tagged for the CFO notification rule.',
      ruleType: 'routing', priorityOrder: 20, matchField: 'body',
      matchValues: ['invoice', 'payment', 'bank', 'gst', 'tax', 'refund', 'credit', 'debit', 'audit'],
      targetDepartment: 'Finance', targetCategory: '', targetPriority: '', actions: ['set_department', 'tag:finance'],
    },
    {
      name: 'Route legal mail to Legal', description: 'Notices, court, litigation, agreement and compliance correspondence is routed to Legal and marked confidential.',
      ruleType: 'routing', priorityOrder: 20, matchField: 'body',
      matchValues: ['notice', 'court', 'litigation', 'agreement', 'contract', 'legal', 'advocate', 'compliance'],
      targetDepartment: 'Legal', targetCategory: '', targetPriority: '', actions: ['set_department', 'tag:legal'],
    },
    {
      name: 'Route HR mail to HR', description: 'Resumes, candidates, recruitment, employee, salary, leave and interview correspondence is routed to HR.',
      ruleType: 'routing', priorityOrder: 20, matchField: 'body',
      matchValues: ['resume', 'candidate', 'recruitment', 'employee', 'salary', 'leave', 'interview'],
      targetDepartment: 'HR', targetCategory: '', targetPriority: '', actions: ['set_department', 'tag:hr'],
    },
    {
      name: 'Escalate strategic mail to CEO', description: 'Major investment, board, critical customer, major dispute, government notice and strategic partnership mail raises a P1 notification for the CEO role.',
      ruleType: 'notification', priorityOrder: 10, matchField: 'body',
      matchValues: ['major investment', 'board', 'critical customer', 'major dispute', 'government notice', 'strategic partnership', 'urgent business decision'],
      targetDepartment: 'CEO Office', targetCategory: 'CEO', targetPriority: 'P1', actions: ['notify:CEO', 'set_priority', 'tag:ceo-escalation'],
    },
    {
      name: 'Quarantine critical security threats', description: 'Any message the static scanner rates critical is moved to quarantine and raises a P0 notification for Super Admin.',
      ruleType: 'routing', priorityOrder: 5, matchField: 'security', matchValues: ['critical'],
      targetDepartment: 'Technology', targetCategory: 'Suspicious', targetPriority: 'P0', actions: ['quarantine', 'notify:Super Admin', 'set_priority'],
    },
    {
      name: 'Auto-archive newsletters', description: 'Bulk marketing and newsletter mail is classified P3 and archived so it never occupies the priority inbox.',
      ruleType: 'auto_archive', priorityOrder: 90, matchField: 'body',
      matchValues: ['unsubscribe', 'newsletter', 'view in browser', 'manage preferences', 'promotional offer'],
      targetDepartment: 'Marketing', targetCategory: 'Marketing', targetPriority: 'P3', actions: ['archive', 'set_priority'],
    },
    {
      name: 'Flag payment-diversion attempts', description: 'Messages that combine a bank-detail change with payment urgency are flagged for Finance and Super Admin review before anyone acts.',
      ruleType: 'notification', priorityOrder: 8, matchField: 'body',
      matchValues: ['change of bank account', 'update the beneficiary', 'new bank details', 'kindly update account number'],
      targetDepartment: 'Finance', targetCategory: 'Suspicious', targetPriority: 'P0', actions: ['notify:CFO', 'notify:Super Admin', 'tag:bec-risk', 'hold'],
    },
  ]

  let created = 0
  for (const rule of defaults) {
    try {
      await db.insert(emailRules).values({
        ownerUserId, name: rule.name, description: rule.description, ruleType: rule.ruleType,
        scope: 'organization', enabled: true, priorityOrder: rule.priorityOrder,
        matchField: rule.matchField, matchOperator: 'contains_any', matchValues: rule.matchValues,
        conditions: {}, actions: rule.actions, targetDepartment: rule.targetDepartment,
        targetCategory: rule.targetCategory, targetPriority: rule.targetPriority, createdBy: actorEmail,
      }).onConflictDoNothing()
      created++
    } catch (error) {
      console.error('[v0] Default email rule seed failed:', error instanceof Error ? error.message : error)
    }
  }
  return created
}

export async function loadEnabledRules(ownerUserId: string): Promise<RuleRow[]> {
  return db.select().from(emailRules)
    .where(and(eq(emailRules.ownerUserId, ownerUserId), eq(emailRules.enabled, true)))
    .orderBy(asc(emailRules.priorityOrder), asc(emailRules.createdAt))
    .limit(200)
}

function fieldValue(subject: RuleSubject, field: string): string {
  switch (field) {
    case 'sender': return `${subject.sender} ${subject.senderName}`.toLowerCase()
    case 'sender_domain': return subject.senderDomain.toLowerCase()
    case 'recipient': return subject.recipients.join(' ').toLowerCase()
    case 'subject': return subject.subject.toLowerCase()
    case 'body': return `${subject.subject}\n${subject.bodyText}`.toLowerCase()
    case 'category': return subject.category.toLowerCase()
    case 'department': return subject.department.toLowerCase()
    case 'security': return subject.securityClassification.toLowerCase()
    case 'attachment': return subject.attachmentNames.join(' ').toLowerCase()
    default: return `${subject.subject}\n${subject.bodyText}`.toLowerCase()
  }
}

function matches(rule: RuleRow, subject: RuleSubject): boolean {
  const values = (rule.matchValues ?? []).map((v) => String(v).toLowerCase()).filter(Boolean)
  if (!values.length) return false
  const haystack = fieldValue(subject, rule.matchField)
  switch (rule.matchOperator) {
    case 'contains_all': return values.every((v) => haystack.includes(v))
    case 'not_contains': return !values.some((v) => haystack.includes(v))
    case 'equals': return values.some((v) => haystack.trim() === v)
    case 'starts_with': return values.some((v) => haystack.trim().startsWith(v))
    case 'regex': return values.some((v) => { try { return new RegExp(v, 'i').test(haystack) } catch { return false } })
    case 'contains_any':
    default: return values.some((v) => haystack.includes(v))
  }
}

/**
 * Evaluates every enabled rule against one message in priority order and merges
 * the effects. Earlier (lower priority_order) rules win on conflicting fields.
 */
export function evaluateRules(rules: RuleRow[], subject: RuleSubject): RuleEffect[] {
  const effects: RuleEffect[] = []
  for (const rule of rules) {
    if (!matches(rule, subject)) continue
    const effect: RuleEffect = {
      ruleId: rule.id, ruleName: rule.name, ruleType: rule.ruleType as RuleType,
      department: (rule.targetDepartment || undefined) as Department | undefined,
      category: rule.targetCategory || undefined,
      priority: (rule.targetPriority || undefined) as PriorityLevel | undefined,
      labels: [], folder: undefined, archive: false, notifyRoles: [], block: false,
      allow: false, createTask: false,
    }
    for (const action of rule.actions ?? []) {
      const value = String(action)
      if (value.startsWith('tag:')) effect.labels!.push(value.slice(4))
      else if (value.startsWith('notify:')) effect.notifyRoles!.push(value.slice(7))
      else if (value.startsWith('folder:')) effect.folder = value.slice(7)
      else if (value === 'archive') effect.archive = true
      else if (value === 'quarantine') { effect.folder = 'quarantine'; effect.labels!.push('quarantined') }
      else if (value === 'block') effect.block = true
      else if (value === 'allow') effect.allow = true
      else if (value === 'create_task') effect.createTask = true
      else if (value === 'set_department' && rule.targetDepartment) effect.department = rule.targetDepartment as Department
      else if (value === 'set_priority' && rule.targetPriority) effect.priority = rule.targetPriority as PriorityLevel
      else if (value === 'set_category' && rule.targetCategory) effect.category = rule.targetCategory
      else if (value === 'hold') { effect.folder = 'quarantine'; effect.labels!.push('held-for-review') }
    }
    effects.push(effect)
  }
  return effects
}

export async function recordRuleHits(ruleIds: string[]): Promise<void> {
  if (!ruleIds.length) return
  try {
    await db.update(emailRules)
      .set({ hits: sql`${emailRules.hits} + 1`, lastTriggeredAt: new Date(), updatedAt: new Date() })
      .where(inArraySafe(ruleIds))
  } catch (error) {
    console.error('[v0] Rule hit counter update failed:', error instanceof Error ? error.message : error)
  }
}

function inArraySafe(ruleIds: string[]) {
  return sql`${emailRules.id} IN (${sql.join(ruleIds.map((id) => sql`${id}`), sql`, `)})`
}

/** Allowlist / blocklist lookups used by the security scanner. */
export async function loadSenderLists(ownerUserId: string): Promise<{ blocked: string[]; allowed: string[] }> {
  const rows = await db.select({
    ruleType: emailRules.ruleType, matchField: emailRules.matchField, matchValues: emailRules.matchValues,
  }).from(emailRules).where(and(
    eq(emailRules.ownerUserId, ownerUserId), eq(emailRules.enabled, true),
  )).limit(500)

  const blocked: string[] = []
  const allowed: string[] = []
  for (const row of rows) {
    if (row.ruleType !== 'blocklist' && row.ruleType !== 'allowlist') continue
    const target = row.ruleType === 'blocklist' ? blocked : allowed
    for (const value of row.matchValues ?? []) {
      const entry = String(value).trim().toLowerCase()
      if (!entry) continue
      target.push(row.matchField === 'sender_domain' || entry.includes('@') ? entry : domainOf(entry) || entry)
    }
  }
  return { blocked: [...new Set(blocked)], allowed: [...new Set(allowed)] }
}

export const RULE_DEPARTMENT_CHOICES = DEPARTMENTS
export const RULE_CATEGORY_HINTS = Object.keys(CATEGORY_KEYWORDS)
