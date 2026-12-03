import {
  ACTION_TRIGGER_PHRASES, CATEGORY_KEYWORDS, DEADLINE_PATTERNS, PRIORITY_SIGNALS,
  SENSITIVE_CATEGORIES, type Department, type EmailCategory, type Folder, type PriorityLevel,
} from './constants'
import { domainOf } from './text'
import type { RuleClassification } from './types'

const PRIORITY_RANK: Record<PriorityLevel, number> = { P0: 0, P1: 1, P2: 2, P3: 3 }

/** Category → the folder a message lands in when no rule overrides it. */
const CATEGORY_FOLDER: Partial<Record<EmailCategory, Folder>> = {
  Finance: 'finance', Banking: 'finance', Accounting: 'finance', GST: 'finance',
  'Income Tax': 'finance', Legal: 'legal', Contracts: 'legal', Compliance: 'legal',
  HR: 'hr', Payroll: 'hr', Recruitment: 'hr', Vendor: 'vendor', Supplier: 'vendor',
  Customer: 'customer', Sales: 'customer', Spam: 'spam', Suspicious: 'quarantine',
}

export function detectDeadlines(text: string, receivedAt: Date): { text: string; dueAt: string | null; confidence: number }[] {
  const found: { text: string; dueAt: string | null; confidence: number }[] = []
  const seen = new Set<string>()
  for (const pattern of DEADLINE_PATTERNS) {
    pattern.lastIndex = 0
    let match: RegExpExecArray | null
    while ((match = pattern.exec(text)) !== null) {
      const phrase = match[0].trim()
      const key = phrase.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      let dueAt: string | null = null
      let confidence = 0.45

      const explicit = match[1]
      if (explicit && /\d/.test(explicit)) {
        const parsed = new Date(explicit)
        if (!Number.isNaN(parsed.getTime())) { dueAt = parsed.toISOString(); confidence = 0.85 }
      }
      if (!dueAt && match[1] && match[2]) {
        const count = Number(match[1])
        const unit = String(match[2]).toLowerCase()
        if (!Number.isNaN(count) && count > 0 && count < 400) {
          const due = new Date(receivedAt)
          if (unit.startsWith('day')) due.setDate(due.getDate() + count)
          else if (unit.startsWith('week')) due.setDate(due.getDate() + count * 7)
          else if (unit.startsWith('hour')) due.setHours(due.getHours() + count)
          dueAt = due.toISOString()
          confidence = 0.7
        }
      }
      if (!dueAt) {
        const relative = explicit?.toLowerCase() ?? ''
        const due = new Date(receivedAt)
        if (relative.includes('tomorrow')) { due.setDate(due.getDate() + 1); dueAt = due.toISOString(); confidence = 0.6 }
        else if (relative.includes('this week')) { due.setDate(due.getDate() + (7 - due.getDay())); dueAt = due.toISOString(); confidence = 0.5 }
        else if (relative.includes('next week')) { due.setDate(due.getDate() + (14 - due.getDay())); dueAt = due.toISOString(); confidence = 0.5 }
        else if (relative.includes('month')) { due.setMonth(due.getMonth() + 1, 0); dueAt = due.toISOString(); confidence = 0.5 }
        else if (relative.includes('eod') || relative.includes('end of day') || relative.includes('cob') || relative.includes('close of business')) {
          due.setHours(18, 0, 0, 0); dueAt = due.toISOString(); confidence = 0.6
        }
      }
      found.push({ text: phrase, dueAt, confidence })
      if (found.length >= 12) return found
    }
  }
  return found
}

export function detectActionPhrases(text: string): string[] {
  const lower = text.toLowerCase()
  return ACTION_TRIGGER_PHRASES.filter((phrase) => lower.includes(phrase))
}

/**
 * Deterministic classification. Runs on every message with no external
 * dependency, so a message is never left "Unclassified" just because the AI
 * provider is unavailable. The AI layer refines this result when enabled.
 */
export function classifyByRules(input: {
  subject: string
  bodyText: string
  sender: string
  senderName: string
  recipients: string[]
  internalDomains: string[]
  securityClassification: string
  isSpamMarked?: boolean
}): RuleClassification {
  const haystack = `${input.subject}\n${input.bodyText}`.toLowerCase()
  const subjectLower = input.subject.toLowerCase()
  const scores = new Map<string, { score: number; matched: string[]; department: Department }>()

  for (const [category, rule] of Object.entries(CATEGORY_KEYWORDS)) {
    const matched: string[] = []
    let score = 0
    for (const keyword of rule.keywords) {
      if (!haystack.includes(keyword)) continue
      // A keyword in the subject is a much stronger signal than one in the body.
      score += subjectLower.includes(keyword) ? rule.weight * 2 : rule.weight
      matched.push(keyword)
    }
    if (matched.length) scores.set(category, { score, matched, department: rule.department })
  }

  const ranked = [...scores.entries()].sort((a, b) => b[1].score - a[1].score)
  const top = ranked[0]
  const second = ranked[1]

  let category: EmailCategory = (top?.[0] ?? 'Uncategorized') as EmailCategory
  let department: Department = top?.[1].department ?? 'General'
  const matchedKeywords = top?.[1].matched ?? []

  // Security verdicts override topical classification: a phishing message that
  // mentions "invoice" must land in Suspicious, not Finance.
  if (input.securityClassification === 'critical' || input.securityClassification === 'high_risk') {
    category = 'Suspicious'
    department = 'Technology'
  } else if (input.isSpamMarked || input.securityClassification === 'suspicious') {
    if (category !== 'Suspicious') category = input.isSpamMarked ? 'Spam' : category
  }

  // Internal senders discussing their own domain are Management/HR traffic,
  // not customer traffic.
  const senderDomain = domainOf(input.sender)
  const isInternal = input.internalDomains.includes(senderDomain)
  if (category === 'Uncategorized' && isInternal) { category = 'Business'; department = 'General' }

  const totalScore = top?.[1].score ?? 0
  const runnerUp = second?.[1].score ?? 0
  // Confidence reflects both absolute evidence and how clearly the winner leads.
  const confidence = totalScore === 0
    ? 0.15
    : Math.min(0.95, 0.35 + Math.min(totalScore, 20) / 40 + (runnerUp === 0 ? 0.2 : Math.max(0, (totalScore - runnerUp) / totalScore) * 0.2))

  let priority: PriorityLevel = 'P2'
  for (const signal of PRIORITY_SIGNALS) {
    if (signal.keywords.some((keyword) => haystack.includes(keyword))) {
      if (PRIORITY_RANK[signal.priority] < PRIORITY_RANK[priority]) priority = signal.priority
    }
  }
  if (category === 'Spam' || category === 'Notifications') priority = 'P3'
  if (category === 'CEO' || category === 'Board' || category === 'Investment') {
    if (PRIORITY_RANK.P1 < PRIORITY_RANK[priority]) priority = 'P1'
  }
  if (input.securityClassification === 'critical') priority = 'P0'
  else if (input.securityClassification === 'high_risk' && PRIORITY_RANK.P1 < PRIORITY_RANK[priority]) priority = 'P1'

  const actionPhrases = detectActionPhrases(input.bodyText)
  const deadlines = detectDeadlines(input.bodyText, new Date())
  const actionRequired = actionPhrases.length > 0 || deadlines.some((d) => d.dueAt) || priority === 'P0' || priority === 'P1'

  const labels: string[] = []
  if (actionRequired) labels.push('action-required')
  if (deadlines.some((d) => d.dueAt)) labels.push('has-deadline')
  if (isInternal) labels.push('internal')
  if (SENSITIVE_CATEGORIES[category]) labels.push('sensitive')
  if (matchedKeywords.length >= 3) labels.push('strong-signal')

  let folder: Folder = CATEGORY_FOLDER[category] ?? 'inbox'
  if (priority === 'P0') folder = 'priority'
  else if (actionRequired && folder === 'inbox') folder = 'action_required'
  if (category === 'Suspicious') folder = 'quarantine'
  if (category === 'Spam') folder = 'spam'

  return {
    category,
    secondaryCategory: (second?.[0] ?? '') as EmailCategory | '',
    department,
    confidence: Number(confidence.toFixed(3)),
    matchedKeywords,
    priority,
    actionRequired,
    folder,
    labels,
  }
}

/** Maps a category onto the confidentiality level used for RAG access filtering. */
export function confidentialityOf(category: string, explicit?: string): string {
  if (explicit) return explicit
  return SENSITIVE_CATEGORIES[category] ?? 'Internal'
}
