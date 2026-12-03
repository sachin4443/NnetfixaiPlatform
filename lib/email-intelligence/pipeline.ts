import { put } from '@/lib/storage'
import { and, eq, sql } from 'drizzle-orm'
import { db } from '@/lib/db/index'
import {
  emailAccounts, emailActionItems, emailAttachments, emailContacts, emailIntelligence,
  emailMessages, emailSecurityAlerts, emailThreads,
} from '@/lib/db/schema'
import { analyzeEmail } from './ai-engine'
import { writeAudit, getSettings } from './audit'
import { classifyByRules, confidentialityOf, detectActionPhrases, detectDeadlines } from './classify'
import { internalDomainsOf, loadCompanyMaster, matchCompany, type CompanyRecord } from './company-match'
import { DOCUMENT_TYPE_PATTERNS, SENSITIVE_CATEGORIES, type PriorityLevel } from './constants'
import { ensureEmailIntelligenceSchema } from './ddl'
import { dispatchNotification, notificationTypeOf } from './notifications'
import { parseEml } from './parse-eml'
import { indexEmailKnowledge } from './rag-index'
import { evaluateRules, loadEnabledRules, loadSenderLists, recordRuleHits, seedDefaultRules, type RuleSubject } from './rules-engine'
import { scanAttachment, scanEmail, securityStatusOf } from './security-scan'
import {
  actionDedupeKey, contentFingerprint, domainOf, normalizeSubject, previewOf,
  sha256, stripHtml, threadKey, uniqueSorted,
} from './text'
import type { ParsedEmail, PipelineOutcome } from './types'

const MAX_RAW_EML_CHARS = 400_000

export type IngestInput = {
  ownerUserId: string
  actorEmail: string
  accountId: string
  email: ParsedEmail
  source: 'sync' | 'import' | 'manual'
  folder?: string
  providerMessageId?: string | null
  providerThreadId?: string | null
  companies?: CompanyRecord[]
  internalDomains?: string[]
  blockedSenders?: string[]
  allowedSenders?: string[]
  rules?: Awaited<ReturnType<typeof loadEnabledRules>>
  settings?: Awaited<ReturnType<typeof getSettings>>
  storeAttachments?: boolean
  /** Reprocessing only: the original row is deleted after a successful ingest, so dedupe must not short-circuit. */
  skipDedupe?: boolean
}

function documentTypeOf(filename: string, text: string): string {
  const haystack = `${filename}\n${text.slice(0, 600)}`
  for (const entry of DOCUMENT_TYPE_PATTERNS) {
    if (entry.patterns.some((pattern) => pattern.test(haystack))) return entry.type
  }
  return 'unknown'
}

async function upsertThread(input: {
  ownerUserId: string
  key: string
  subject: string
  accountId: string
  companyId: string | null
  participants: string[]
  receivedAt: Date
  category: string
  priority: string
  securityStatus: string
  unread: boolean
}): Promise<string> {
  const [thread] = await db.insert(emailThreads).values({
    ownerUserId: input.ownerUserId,
    threadKey: input.key,
    normalizedSubject: input.subject,
    accountId: input.accountId,
    companyId: input.companyId,
    participants: input.participants,
    messageCount: 1,
    unreadCount: input.unread ? 1 : 0,
    firstReceivedAt: input.receivedAt,
    lastReceivedAt: input.receivedAt,
    primaryCategory: input.category,
    priority: input.priority,
    securityStatus: input.securityStatus,
  }).onConflictDoUpdate({
    target: [emailThreads.ownerUserId, emailThreads.threadKey],
    set: {
      messageCount: sql`${emailThreads.messageCount} + 1`,
      unreadCount: sql`${emailThreads.unreadCount} + ${input.unread ? 1 : 0}`,
      lastReceivedAt: sql`greatest(coalesce(${emailThreads.lastReceivedAt}, ${input.receivedAt}), ${input.receivedAt})`,
      firstReceivedAt: sql`least(coalesce(${emailThreads.firstReceivedAt}, ${input.receivedAt}), ${input.receivedAt})`,
      participants: input.participants,
      companyId: sql`coalesce(${input.companyId}, ${emailThreads.companyId})`,
      primaryCategory: input.category,
      priority: input.priority,
      securityStatus: input.securityStatus,
      updatedAt: new Date(),
    },
  }).returning({ id: emailThreads.id })
  return thread!.id
}

async function upsertContacts(input: {
  ownerUserId: string
  addresses: { name: string; address: string }[]
  internalDomains: string[]
  companies: CompanyRecord[]
  receivedAt: Date
  companyId: string | null
}) {
  for (const entry of input.addresses) {
    const address = entry.address?.toLowerCase().trim()
    if (!address || !address.includes('@')) continue
    const domain = domainOf(address)
    const isInternal = input.internalDomains.includes(domain)
    const matched = input.companyId
      ? input.companies.find((c) => c.id === input.companyId)
      : null
    const contactType = isInternal ? 'employee' : matched ? 'customer' : 'unknown'
    try {
      await db.insert(emailContacts).values({
        ownerUserId: input.ownerUserId,
        emailAddress: address,
        displayName: entry.name || address,
        domain,
        contactType,
        companyId: input.companyId,
        isInternal,
        messageCount: 1,
        firstContactAt: input.receivedAt,
        lastContactAt: input.receivedAt,
      }).onConflictDoUpdate({
        target: [emailContacts.ownerUserId, emailContacts.emailAddress],
        set: {
          displayName: sql`case when length(${emailContacts.displayName}) = 0 then ${entry.name || address} else ${emailContacts.displayName} end`,
          messageCount: sql`${emailContacts.messageCount} + 1`,
          lastContactAt: input.receivedAt,
          companyId: sql`coalesce(${emailContacts.companyId}, ${input.companyId})`,
          contactType: sql`case when ${emailContacts.contactType} = 'unknown' then ${contactType} else ${emailContacts.contactType} end`,
          updatedAt: new Date(),
        },
      })
    } catch (error) {
      console.error('[v0] Contact upsert failed:', error instanceof Error ? error.message : error)
    }
  }
}

/**
 * Runs one email through the full intelligence pipeline:
 * normalize → dedupe → thread → participants → company → classify → security →
 * attachments → AI analysis → action items → RAG index → rules → notifications → audit.
 *
 * Every stage degrades independently: if the AI provider is down the message is
 * still stored, classified by rules, security-scanned and indexed.
 */
export async function ingestEmail(input: IngestInput): Promise<PipelineOutcome> {
  await ensureEmailIntelligenceSchema()
  const { email, ownerUserId, accountId } = input
  const settings = input.settings ?? await getSettings(ownerUserId)
  const companies = input.companies ?? await loadCompanyMaster(ownerUserId)
  const internalDomains = input.internalDomains ?? internalDomainsOf(companies)
  const senderLists = await loadSenderLists(ownerUserId)
  const blocked = input.blockedSenders ?? senderLists.blocked
  const allowed = input.allowedSenders ?? senderLists.allowed
  if (input.source === 'import' || input.source === 'manual') await seedDefaultRules(ownerUserId, input.actorEmail)
  const rules = input.rules ?? await loadEnabledRules(ownerUserId)

  // 1-2. Normalize.
  const bodyText = (email.bodyText || stripHtml(email.bodyHtml)).replace(/\u0000/g, '').trim()
  const senderAddress = email.from.address.toLowerCase()
  const senderDomain = domainOf(senderAddress)
  const recipients = uniqueSorted([...email.to, ...email.cc].map((r) => r.address))
  const receivedAt = email.date ?? new Date()
  const subject = email.subject || '(no subject)'
  const fingerprint = contentFingerprint({ sender: senderAddress, subject, receivedAt, bodyText })

  // 3. Duplicate detection — provider message id first, then content fingerprint.
  const providerMessageId = input.providerMessageId ?? email.messageIdHeader ?? null
  if (!input.skipDedupe && providerMessageId) {
    const [existing] = await db.select({ id: emailMessages.id }).from(emailMessages).where(and(
      eq(emailMessages.ownerUserId, ownerUserId),
      eq(emailMessages.accountId, accountId),
      eq(emailMessages.providerMessageId, providerMessageId),
    )).limit(1)
    if (existing) {
      return {
        messageId: existing.id, inserted: false, duplicate: true, threadUuid: null,
        classification: { category: 'Uncategorized', secondaryCategory: '', department: 'General', confidence: 0, matchedKeywords: [], priority: 'P2', actionRequired: false, folder: 'inbox', labels: [] },
        security: { classification: 'safe', riskScore: 0, threatTypes: [], findings: [], explanation: 'Duplicate skipped before scanning.', suspiciousUrls: [], attachmentRisk: 'none', authentication: { spf: 'unknown', dkim: 'unknown', dmarc: 'unknown' } },
        companyMatch: null, aiApplied: false, aiError: null, ragIndexed: false,
        actionItemsCreated: 0, notificationsCreated: 0, rulesTriggered: [],
      }
    }
  }
  const [fingerprintHit] = input.skipDedupe ? [] : await db.select({ id: emailMessages.id }).from(emailMessages).where(and(
    eq(emailMessages.ownerUserId, ownerUserId),
    eq(emailMessages.contentFingerprint, fingerprint),
  )).limit(1)
  if (fingerprintHit) {
    return {
      messageId: fingerprintHit.id, inserted: false, duplicate: true, threadUuid: null,
      classification: { category: 'Uncategorized', secondaryCategory: '', department: 'General', confidence: 0, matchedKeywords: [], priority: 'P2', actionRequired: false, folder: 'inbox', labels: [] },
      security: { classification: 'safe', riskScore: 0, threatTypes: [], findings: [], explanation: 'Duplicate skipped before scanning.', suspiciousUrls: [], attachmentRisk: 'none', authentication: { spf: 'unknown', dkim: 'unknown', dmarc: 'unknown' } },
      companyMatch: null, aiApplied: false, aiError: null, ragIndexed: false,
      actionItemsCreated: 0, notificationsCreated: 0, rulesTriggered: [],
    }
  }

  // 11-13. Security analysis runs before classification so a phishing message
  // that mentions "invoice" is classified Suspicious rather than Finance.
  const security = settings.threatScanningEnabled
    ? scanEmail({ email, bodyText, knownInternalDomains: internalDomains, knownCustomerDomains: companies.map((c) => domainOf(c.email ?? '')).filter(Boolean), blockedSenders: blocked, allowedSenders: allowed })
    : { classification: 'safe' as const, riskScore: 0, threatTypes: [], findings: [], explanation: 'Threat scanning is disabled in Email Intelligence settings.', suspiciousUrls: [], attachmentRisk: 'none' as const, authentication: { spf: email.authentication.spf, dkim: email.authentication.dkim, dmarc: email.authentication.dmarc } }

  const quarantine = settings.quarantineEnabled && (security.classification === 'critical' || (security.classification === 'high_risk' && security.threatTypes.includes('malware')))
  const securityStatus = securityStatusOf(security, quarantine)

  // 7-9. Company, department and topic identification.
  const companyMatch = matchCompany({ companies, sender: senderAddress, recipients, subject, bodyText, internalDomains })

  // 12-15. Deterministic classification.
  const ruleClassification = classifyByRules({
    subject, bodyText, sender: senderAddress, senderName: email.from.name,
    recipients, internalDomains, securityClassification: security.classification,
  })

  const ruleSubject: RuleSubject = {
    sender: senderAddress, senderName: email.from.name, senderDomain, recipients,
    subject, bodyText, category: ruleClassification.category, department: ruleClassification.department,
    priority: ruleClassification.priority, securityClassification: security.classification,
    riskScore: security.riskScore, hasAttachments: email.attachments.length > 0,
    attachmentNames: email.attachments.map((a) => a.filename), companyId: companyMatch?.companyId ?? null,
    actionRequired: ruleClassification.actionRequired,
  }
  const effects = evaluateRules(rules, ruleSubject)

  // Rules may override the deterministic result; first match wins per field.
  const department = effects.find((e) => e.department)?.department ?? ruleClassification.department
  const category = (effects.find((e) => e.category)?.category ?? ruleClassification.category) as string
  const priority = effects.find((e) => e.priority)?.priority ?? ruleClassification.priority
  const labels = uniqueSorted([...ruleClassification.labels, ...effects.flatMap((e) => e.labels ?? [])])
  // Quarantine always wins: a caller-supplied folder (an IMAP mailbox name or a
  // manual ingest choice) must not let a critical message bypass isolation.
  const folder = quarantine
    ? 'quarantine'
    : input.folder
      ?? (effects.find((e) => e.folder)?.folder
        ?? (effects.some((e) => e.archive) || settings.autoArchive && category === 'Marketing' ? 'archive' : ruleClassification.folder))
  const blockedByRule = effects.some((e) => e.block) || security.threatTypes.includes('blocked_sender')

  // 4. Thread identification.
  const key = threadKey({
    providerThreadId: input.providerThreadId,
    inReplyTo: email.inReplyTo,
    references: email.references,
    normalizedSubject: normalizeSubject(subject),
    participants: uniqueSorted([senderAddress, ...recipients]),
  })

  // 14-15. Deadlines and action phrases from the deterministic pass.
  const ruleDeadlines = detectDeadlines(bodyText, receivedAt)
  const actionPhrases = detectActionPhrases(bodyText)
  const actionRequired = ruleClassification.actionRequired || effects.some((e) => e.createTask)
  const confidentiality = confidentialityOf(category)

  // Persist the message.
  const [message] = await db.insert(emailMessages).values({
    ownerUserId,
    accountId,
    companyId: companyMatch?.companyId ?? null,
    providerMessageId,
    threadId: input.providerThreadId ?? key,
    direction: internalDomains.includes(senderDomain) ? 'internal' : recipients.some((r) => internalDomains.includes(domainOf(r))) ? 'outbound' : 'inbound',
    sender: senderAddress || email.from.name,
    senderName: email.from.name,
    senderDomain,
    recipients: [...email.to, ...email.cc, ...email.bcc].map((r) => ({ name: r.name, address: r.address, field: email.bcc.includes(r) ? 'bcc' : email.cc.includes(r) ? 'cc' : 'to' })),
    subject,
    preview: previewOf(bodyText),
    bodyText: bodyText.slice(0, 200_000),
    receivedAt,
    isRead: false,
    isStarred: priority === 'P0',
    category,
    secondaryCategory: ruleClassification.secondaryCategory,
    priority,
    securityStatus: blockedByRule ? 'blocked' : securityStatus,
    securityRiskScore: security.riskScore,
    messageIdHeader: email.messageIdHeader || null,
    inReplyTo: email.inReplyTo || null,
    referencesHeader: email.references || null,
    headers: Object.fromEntries(Object.entries(email.headers).slice(0, 60).map(([k, v]) => [k, v.slice(0, 2000)])),
    sizeBytes: email.raw.length,
    hasAttachments: email.attachments.length > 0,
    attachmentCount: email.attachments.length,
    folder: blockedByRule ? 'quarantine' : folder,
    labels,
    contentFingerprint: fingerprint,
    source: input.source,
    department,
    isSpam: category === 'Spam',
    threadUuid: null,
    aiStatus: settings.aiEnabled && settings.autoProcess ? 'pending' : 'disabled',
    needsReview: ruleClassification.confidence < settings.confidenceThreshold || security.classification === 'suspicious',
    rawEml: email.raw.length > MAX_RAW_EML_CHARS ? null : email.raw,
  }).returning()

  const messageId = message!.id

  const threadUuid = await upsertThread({
    ownerUserId, key, subject: normalizeSubject(subject), accountId,
    companyId: companyMatch?.companyId ?? null,
    participants: uniqueSorted([senderAddress, ...recipients]),
    receivedAt, category, priority, securityStatus: message!.securityStatus, unread: true,
  })
  await db.update(emailMessages).set({ threadUuid }).where(eq(emailMessages.id, messageId))

  // 13/20. Attachment processing: hash, type validation, static scan, safe storage.
  let attachmentText = ''
  for (const attachment of email.attachments) {
    const buffer = attachment.contentBase64 ? Buffer.from(attachment.contentBase64, 'base64') : Buffer.alloc(0)
    const hash = buffer.length ? sha256(buffer) : sha256(`${attachment.filename}:${attachment.sizeBytes}`)
    const scan = scanAttachment({ filename: attachment.filename, mimeType: attachment.mimeType, sizeBytes: attachment.sizeBytes, contentBase64: attachment.contentBase64 })
    let blobPathname: string | null = null
    let extracted = ''

    const safeToStore = input.storeAttachments !== false && buffer.length > 0 && scan.riskLevel !== 'critical'
    if (safeToStore) {
      try {
        const blob = await put(`email/${ownerUserId}/${accountId}/${messageId}/${attachment.filename.replace(/[\\/]/g, '_')}`, buffer, {
          access: 'private', contentType: attachment.mimeType || 'application/octet-stream', addRandomSuffix: true,
        })
        blobPathname = blob.pathname
      } catch (error) {
        console.error('[v0] Attachment storage failed:', error instanceof Error ? error.message : error)
      }
    }

    // Only plain-text families are extracted here. PDFs and Office files need the
    // document extraction pipeline, which runs in the attachment analysis job.
    if (settings.attachmentAnalysisEnabled && ['text', 'csv'].includes(scan.typeFamily) && buffer.length) {
      extracted = buffer.toString('utf8').slice(0, 20_000)
      attachmentText += `\n\n[${attachment.filename}]\n${extracted}`
    }

    try {
      await db.insert(emailAttachments).values({
        ownerUserId, messageId, accountId, companyId: companyMatch?.companyId ?? null,
        filename: attachment.filename.slice(0, 300), mimeType: attachment.mimeType,
        sizeBytes: attachment.sizeBytes, sha256: hash, blobPathname,
        typeFamily: scan.typeFamily,
        documentType: documentTypeOf(attachment.filename, extracted),
        extractedText: extracted,
        ocrStatus: scan.typeFamily === 'image' || scan.typeFamily === 'pdf' ? 'required' : 'not_required',
        scanStatus: settings.attachmentScanningEnabled ? 'static_scanned' : 'skipped',
        riskLevel: scan.riskLevel, riskReasons: scan.reasons,
        isArchive: scan.isArchive, isPasswordProtected: scan.isPasswordProtected,
        processingStatus: blobPathname ? 'stored' : buffer.length ? 'metadata_only' : 'empty',
      }).onConflictDoNothing()
    } catch (error) {
      console.error('[v0] Attachment record failed:', error instanceof Error ? error.message : error)
    }
  }

  // 19/21. Security alert record.
  let alertId: string | null = null
  if (security.findings.length && security.classification !== 'safe') {
    const [alert] = await db.insert(emailSecurityAlerts).values({
      ownerUserId, messageId, accountId,
      severity: security.classification,
      classification: security.classification,
      riskScore: security.riskScore,
      threatTypes: security.threatTypes,
      findings: security.findings,
      explanation: security.explanation,
      suspiciousUrls: security.suspiciousUrls,
      attachmentRisk: security.attachmentRisk,
      authentication: security.authentication,
      status: quarantine ? 'quarantined' : 'open',
    }).onConflictDoUpdate({
      target: [emailSecurityAlerts.ownerUserId, emailSecurityAlerts.messageId],
      set: {
        severity: security.classification, classification: security.classification,
        riskScore: security.riskScore, threatTypes: security.threatTypes,
        findings: security.findings, explanation: security.explanation,
        suspiciousUrls: security.suspiciousUrls, attachmentRisk: security.attachmentRisk,
        authentication: security.authentication,
      },
    }).returning({ id: emailSecurityAlerts.id })
    alertId = alert?.id ?? null
  }

  // 10/16-19/22-23. AI analysis, grounded and optional.
  let aiApplied = false
  let aiError: string | null = null
  let summaryText = ''
  let aiConfidence = ruleClassification.confidence
  let aiDeadlines = ruleDeadlines
  let aiActions: { title: string; owner: string; dueAt: string | null }[] = actionPhrases.map((phrase) => ({ title: `Review: ${phrase}`, owner: '', dueAt: null }))
  let aiCategory = category
  let aiDepartment = department
  let aiPriority = priority
  let aiConfidentiality = confidentiality
  let aiActionRequired = actionRequired
  let needsReview = message!.needsReview

  if (settings.aiEnabled && settings.autoProcess) {
    await db.update(emailMessages).set({ aiStatus: 'processing' }).where(eq(emailMessages.id, messageId))
    const analysis = await analyzeEmail({
      subject, sender: senderAddress, senderName: email.from.name, recipients,
      receivedAt: receivedAt.toISOString(), bodyText,
      attachmentNames: email.attachments.map((a) => a.filename),
      securitySummary: `${security.classification} (risk ${security.riskScore}/100). ${security.explanation}`,
      companyName: companyMatch?.legalName ?? null,
      ruleClassification: `${ruleClassification.category} / ${ruleClassification.department} / ${ruleClassification.priority} (confidence ${ruleClassification.confidence}, keywords: ${ruleClassification.matchedKeywords.slice(0, 6).join(', ') || 'none'})`,
      model: settings.aiModel || undefined,
    })

    if (analysis) {
      aiApplied = true
      summaryText = analysis.summaryText
      aiConfidence = analysis.categoryConfidence
      aiCategory = analysis.primaryCategory
      aiDepartment = analysis.department
      aiConfidentiality = SENSITIVE_CATEGORIES[analysis.primaryCategory] ?? analysis.confidentiality
      aiActionRequired = analysis.actionRequired || actionRequired
      // The AI may refine priority upward but never silently downgrade a P0/P1
      // that the deterministic security pass already raised.
      const rank = { P0: 0, P1: 1, P2: 2, P3: 3 } as const
      aiPriority = rank[analysis.importance] < rank[priority as keyof typeof rank] ? analysis.importance : priority
      if (analysis.detectedDeadlines.length) {
        const merged = new Map<string, { text: string; dueAt: string | null; confidence: number }>()
        for (const deadline of [...ruleDeadlines, ...analysis.detectedDeadlines]) merged.set(deadline.text.toLowerCase(), deadline)
        aiDeadlines = [...merged.values()]
      }
      if (analysis.detectedActions.length) {
        aiActions = analysis.detectedActions.map((a) => ({ title: a.title, owner: a.owner, dueAt: a.dueAt }))
      }
      needsReview = analysis.categoryConfidence < settings.confidenceThreshold

      await db.insert(emailIntelligence).values({
        ownerUserId, messageId, accountId, companyId: companyMatch?.companyId ?? null,
        primaryCategory: analysis.primaryCategory,
        secondaryCategory: analysis.secondaryCategory,
        categoryConfidence: analysis.categoryConfidence,
        classificationExplanation: analysis.classificationExplanation,
        supportingText: analysis.supportingText,
        department: analysis.department, topic: analysis.topic,
        businessEntity: analysis.businessEntity, financialYear: analysis.financialYear,
        region: analysis.region, importance: analysis.importance, urgency: analysis.urgency,
        confidentiality: aiConfidentiality, sentiment: analysis.sentiment, intent: analysis.intent,
        actionRequired: aiActionRequired, summaryText: analysis.summaryText,
        summary: analysis.summary as unknown as Record<string, unknown>,
        financial: analysis.financial as unknown as Record<string, unknown>,
        legal: analysis.legal as unknown as Record<string, unknown>,
        contracts: analysis.contracts as unknown as Record<string, unknown>,
        compliance: analysis.compliance as unknown as Record<string, unknown>,
        extractedEntities: analysis.extractedEntities,
        detectedDeadlines: aiDeadlines,
        detectedActions: aiActions,
        riskIndicators: analysis.riskIndicators,
        engine: 'ai+rules', model: analysis.model, tokensUsed: analysis.tokensUsed,
        status: 'completed', needsReview,
      }).onConflictDoUpdate({
        target: emailIntelligence.messageId,
        set: {
          primaryCategory: analysis.primaryCategory, secondaryCategory: analysis.secondaryCategory,
          categoryConfidence: analysis.categoryConfidence, classificationExplanation: analysis.classificationExplanation,
          supportingText: analysis.supportingText, department: analysis.department, topic: analysis.topic,
          businessEntity: analysis.businessEntity, financialYear: analysis.financialYear, region: analysis.region,
          importance: analysis.importance, urgency: analysis.urgency, confidentiality: aiConfidentiality,
          sentiment: analysis.sentiment, intent: analysis.intent, actionRequired: aiActionRequired,
          summaryText: analysis.summaryText, summary: analysis.summary as unknown as Record<string, unknown>,
          financial: analysis.financial as unknown as Record<string, unknown>,
          legal: analysis.legal as unknown as Record<string, unknown>,
          contracts: analysis.contracts as unknown as Record<string, unknown>,
          compliance: analysis.compliance as unknown as Record<string, unknown>,
          extractedEntities: analysis.extractedEntities, detectedDeadlines: aiDeadlines,
          detectedActions: aiActions, riskIndicators: analysis.riskIndicators,
          engine: 'ai+rules', model: analysis.model, tokensUsed: analysis.tokensUsed,
          status: 'completed', error: null, needsReview, updatedAt: new Date(),
        },
      })
    } else {
      aiError = 'AI provider unavailable; deterministic classification retained.'
      await db.insert(emailIntelligence).values({
        ownerUserId, messageId, accountId, companyId: companyMatch?.companyId ?? null,
        primaryCategory: category, secondaryCategory: ruleClassification.secondaryCategory,
        categoryConfidence: ruleClassification.confidence,
        classificationExplanation: `Rule-based classification matched: ${ruleClassification.matchedKeywords.slice(0, 8).join(', ') || 'no keywords'}.`,
        supportingText: previewOf(bodyText, 400),
        department, importance: priority, urgency: priority === 'P0' ? 'Immediate' : priority === 'P1' ? 'High' : 'Normal',
        confidentiality, actionRequired, detectedDeadlines: ruleDeadlines, detectedActions: aiActions,
        engine: 'rules', status: 'fallback', error: aiError, needsReview,
      }).onConflictDoNothing()
    }
  }

  // Write the refined classification back onto the message row.
  await db.update(emailMessages).set({
    category: aiCategory, secondaryCategory: ruleClassification.secondaryCategory,
    department: aiDepartment, priority: aiPriority, folder: blockedByRule ? 'quarantine' : folder,
    labels: uniqueSorted([...labels, ...(aiActionRequired ? ['action-required'] : []), ...(aiDeadlines.some((d) => d.dueAt) ? ['has-deadline'] : [])]),
    aiStatus: aiApplied ? 'completed' : settings.aiEnabled ? 'fallback' : 'disabled',
    aiProcessedAt: aiApplied ? new Date() : null,
    needsReview, updatedAt: new Date(),
  }).where(eq(emailMessages.id, messageId))

  // 25. Relationship mapping.
  await upsertContacts({
    ownerUserId,
    addresses: [email.from, ...email.to, ...email.cc],
    internalDomains, companies, receivedAt, companyId: companyMatch?.companyId ?? null,
  })

  // 17. Action items and deadlines, deduplicated per message.
  let actionItemsCreated = 0
  if (settings.autoTask || effects.some((e) => e.createTask)) {
    for (const action of aiActions.slice(0, 8)) {
      const title = action.title.trim().slice(0, 200)
      if (!title) continue
      const deadline = aiDeadlines.find((d) => d.dueAt && d.text.toLowerCase().includes(title.toLowerCase().slice(0, 20)))
      const dueAt = action.dueAt ? new Date(action.dueAt) : deadline?.dueAt ? new Date(deadline.dueAt) : null
      try {
        const [inserted] = await db.insert(emailActionItems).values({
          ownerUserId, messageId, threadUuid, companyId: companyMatch?.companyId ?? null,
          title, description: previewOf(bodyText, 400), assignedTo: action.owner,
          department: aiDepartment, dueAt: dueAt && !Number.isNaN(dueAt.getTime()) ? dueAt : null,
          priority, status: 'open', origin: aiApplied ? 'ai' : 'rules',
          dedupeKey: actionDedupeKey(messageId, title),
        }).onConflictDoNothing().returning({ id: emailActionItems.id })
        if (inserted) actionItemsCreated++
      } catch (error) {
        console.error('[v0] Action item creation failed:', error instanceof Error ? error.message : error)
      }
    }
    if (actionItemsCreated) {
      await db.update(emailThreads).set({ hasOpenAction: true }).where(eq(emailThreads.id, threadUuid))
    }
  }

  // 24. RAG indexing, permission-tagged at write time.
  let ragIndexed = false
  if (settings.ragIndexingEnabled && security.classification !== 'critical' && !blockedByRule) {
    const chunks = await indexEmailKnowledge({
      messageId, ownerUserId, accountId, companyId: companyMatch?.companyId ?? null,
      threadUuid, subject, sender: senderAddress, senderName: email.from.name,
      recipients, receivedAt, bodyText, category: aiCategory, department: aiDepartment,
      confidentiality: aiConfidentiality, securityStatus: message!.securityStatus,
      summaryText, attachmentText,
    })
    ragIndexed = chunks > 0
  }

  // 26-27. Notification evaluation and workflow triggering.
  let notificationsCreated = 0
  const notifyRoles = uniqueSorted(effects.flatMap((e) => e.notifyRoles ?? []))
  const hasDeadline = aiDeadlines.some((d) => d.dueAt)
  const shouldNotify = priority === 'P0' || priority === 'P1' || notifyRoles.length > 0
    || security.classification === 'critical' || security.classification === 'high_risk'
  if (shouldNotify && settings.autoNotify) {
    const result = await dispatchNotification({
      ownerUserId,
      candidate: {
        messageId, alertId, priority: priority as PriorityLevel,
        type: notificationTypeOf({ category: aiCategory, priority: priority as PriorityLevel, securityClassification: security.classification, hasDeadline }),
        title: `${priority} · ${aiCategory} · ${subject.slice(0, 120)}`,
        body: `${email.from.name || senderAddress} — ${previewOf(summaryText || bodyText, 400)}${companyMatch ? ` Company: ${companyMatch.legalName}.` : ''}${security.classification !== 'safe' ? ` Security: ${security.classification} (${security.riskScore}/100).` : ''}`,
        category: aiCategory, department: aiDepartment, extraRoles: notifyRoles,
      },
      channels: settings.notificationChannels,
      quietHours: settings.quietHours,
      digestMode: settings.digestMode,
      autoNotify: settings.autoNotify,
    })
    notificationsCreated = result.created
  }
  if (effects.length) await recordRuleHits(effects.map((e) => e.ruleId))

  // Account counters.
  await db.update(emailAccounts).set({
    totalMessages: sql`${emailAccounts.totalMessages} + 1`,
    unreadMessages: sql`${emailAccounts.unreadMessages} + 1`,
    aiProcessed: sql`${emailAccounts.aiProcessed} + ${aiApplied ? 1 : 0}`,
    securityAlerts: sql`${emailAccounts.securityAlerts} + ${alertId ? 1 : 0}`,
    pendingProcessing: sql`greatest(0, ${emailAccounts.pendingProcessing} - ${aiApplied ? 1 : 0})`,
    updatedAt: new Date(),
  }).where(and(eq(emailAccounts.id, accountId), eq(emailAccounts.ownerUserId, ownerUserId)))

  await writeAudit({
    ownerUserId, actor: { id: ownerUserId, email: input.actorEmail },
    action: 'email_imported', entityType: 'message', entityId: messageId, messageId, accountId,
    summary: `Ingested "${subject}" from ${senderAddress} via ${input.source}. Classified ${aiCategory}/${aiDepartment}, priority ${priority}, security ${security.classification}${companyMatch ? `, company ${companyMatch.legalName}` : ''}.`,
    after: { category: aiCategory, department: aiDepartment, priority, securityStatus: message!.securityStatus, folder, ragIndexed, notificationsCreated },
  })

  return {
    messageId, inserted: true, duplicate: false, threadUuid,
    classification: { ...ruleClassification, category: aiCategory as never, department: aiDepartment as never, priority: aiPriority },
    security, companyMatch, aiApplied, aiError, ragIndexed,
    actionItemsCreated, notificationsCreated, rulesTriggered: effects.map((e) => e.ruleName),
  }
}

/** Convenience wrapper: parse a raw RFC 5322 string and ingest it. */
export async function ingestRawEml(input: Omit<IngestInput, 'email'> & { raw: string }): Promise<PipelineOutcome> {
  return ingestEmail({ ...input, email: parseEml(input.raw) })
}
