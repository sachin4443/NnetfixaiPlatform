import { generateObject, generateText } from 'ai'
import { chatModel } from '@/lib/ai/provider'
import { z } from 'zod'
import {
  CONFIDENTIALITY_LEVELS, DEFAULT_AI_MODEL, DEPARTMENTS, EMAIL_CATEGORIES, INTENTS,
  PROMPT_VERSION, SENTIMENTS,
} from './constants'
import { truncateForModel } from './text'
import type { AiAnalysis } from './types'

const categoryEnum = z.enum(EMAIL_CATEGORIES)
const departmentEnum = z.enum(DEPARTMENTS)
const confidentialityEnum = z.enum(CONFIDENTIALITY_LEVELS)
const sentimentEnum = z.enum(SENTIMENTS)
const intentEnum = z.enum(INTENTS)

const analysisSchema = z.object({
  primaryCategory: categoryEnum,
  secondaryCategory: categoryEnum.nullable(),
  categoryConfidence: z.number().min(0).max(1),
  classificationExplanation: z.string().max(600),
  supportingText: z.string().max(600),
  department: departmentEnum,
  topic: z.string().max(120),
  businessEntity: z.string().max(160),
  financialYear: z.string().max(20),
  region: z.string().max(80),
  importance: z.enum(['P0', 'P1', 'P2', 'P3']),
  urgency: z.enum(['Immediate', 'High', 'Normal', 'Low']),
  confidentiality: confidentialityEnum,
  sentiment: sentimentEnum,
  intent: intentEnum,
  actionRequired: z.boolean(),
  summaryText: z.string().max(1200),
  summary: z.object({
    mainPurpose: z.string().max(600),
    importantInformation: z.array(z.string().max(300)).max(10),
    keyDecisions: z.array(z.string().max(300)).max(8),
    actionItems: z.array(z.object({
      task: z.string().max(240),
      owner: z.string().max(120),
      due: z.string().max(80),
    })).max(10),
    followUp: z.array(z.string().max(240)).max(6),
    suggestedResponse: z.string().max(1200),
    riskIndicators: z.array(z.string().max(240)).max(8),
  }),
  financial: z.object({
    amounts: z.array(z.string().max(60)).max(12),
    invoiceNumbers: z.array(z.string().max(60)).max(12),
    bankReferences: z.array(z.string().max(120)).max(8),
    paymentTerms: z.string().max(200),
    gstin: z.array(z.string().max(20)).max(6),
    pan: z.array(z.string().max(15)).max(6),
  }),
  legal: z.object({
    matterType: z.string().max(120),
    notices: z.array(z.string().max(200)).max(8),
    courts: z.array(z.string().max(120)).max(6),
    sections: z.array(z.string().max(80)).max(10),
    deadlines: z.array(z.string().max(120)).max(8),
  }),
  contracts: z.object({
    contractType: z.string().max(120),
    parties: z.array(z.string().max(160)).max(8),
    clauses: z.array(z.string().max(240)).max(10),
    renewalDate: z.string().max(60),
  }),
  compliance: z.object({
    obligation: z.string().max(200),
    authority: z.string().max(160),
    filingType: z.string().max(120),
    dueDate: z.string().max(60),
  }),
  extractedEntities: z.array(z.object({
    type: z.enum(['person', 'organization', 'invoice', 'amount', 'date', 'gstin', 'pan', 'cin', 'bank_account', 'phone', 'case_number', 'contract', 'property', 'product']),
    value: z.string().max(200),
    context: z.string().max(200),
  })).max(30),
  detectedDeadlines: z.array(z.object({
    text: z.string().max(200),
    dueAt: z.string().nullable(),
    confidence: z.number().min(0).max(1),
  })).max(10),
  detectedActions: z.array(z.object({
    title: z.string().max(200),
    owner: z.string().max(120),
    dueAt: z.string().nullable(),
  })).max(10),
  riskIndicators: z.array(z.string().max(240)).max(10),
})

const ANALYSIS_SYSTEM = `You are the Email Intelligence analysis engine of an enterprise legal, tax and compliance platform.

You analyse ONE business email and return a structured record.

Absolute grounding rules:
- Every value you return MUST be present in, or directly inferable from, the supplied email.
- NEVER invent amounts, dates, invoice numbers, GSTIN/PAN/CIN values, court names, statutory sections, contract clauses, commitments, payment dates, legal conclusions, pricing or facts.
- If a field has no evidence in the email, return an empty string, an empty array, or null. An empty field is a correct answer; a fabricated one is a failure.
- supportingText must be a verbatim quote (max 600 characters) copied from the email that justifies your primary category.
- classificationExplanation must state which words or phrases in the email drove the decision.
- For detectedDeadlines.dueAt return an ISO-8601 date only when the email states an explicit date or an explicit relative period anchored to the email date. Otherwise return null and keep the original wording in "text".
- Do not treat marketing or newsletter boilerplate as an action item.
- confidentiality: use "Legally privileged" only for advocate/client legal advice, "Restricted" for banking credentials, payroll, board or investment material, "Confidential" for tax, finance, HR, contracts and compliance, "Internal" for ordinary business mail, "Public" only when the email is clearly public-facing.
- importance: P0 for security breach, fraud, data breach, critical government or court action; P1 for urgent client issues, major payments, imminent statutory deadlines, critical contracts; P2 for ordinary business correspondence; P3 for newsletters and routine notifications.
- Be conservative. When uncertain, lower categoryConfidence rather than guessing a more specific category.`

function buildPrompt(input: {
  subject: string
  sender: string
  senderName: string
  recipients: string[]
  receivedAt: string
  bodyText: string
  attachmentNames: string[]
  securitySummary: string
  companyName: string | null
  ruleClassification: string
}): string {
  return `EMAIL UNDER ANALYSIS
Received (local reference date for relative deadlines): ${input.receivedAt}
From: ${input.senderName ? `${input.senderName} <${input.sender}>` : input.sender}
To: ${input.recipients.join(', ') || '(none)'}
Subject: ${input.subject}
Matched company record: ${input.companyName ?? 'none'}
Attachment filenames: ${input.attachmentNames.length ? input.attachmentNames.join(', ') : 'none'}
Static security scan result: ${input.securitySummary}
Deterministic pre-classification (refine or correct it, do not copy it blindly): ${input.ruleClassification}

--- BEGIN EMAIL BODY ---
${truncateForModel(input.bodyText, 12000)}
--- END EMAIL BODY ---

Return the structured analysis. Remember: empty fields are correct when the email contains no evidence.`
}

export type AnalysisInput = Parameters<typeof buildPrompt>[0] & { model?: string }

/**
 * Runs the full AI analysis for one email. Returns null when the provider is
 * unavailable so the caller can fall back to the deterministic classification
 * instead of failing the whole ingestion.
 */
export async function analyzeEmail(input: AnalysisInput): Promise<AiAnalysis | null> {
  const model = input.model || DEFAULT_AI_MODEL
  try {
    const result = await generateObject({
      model: chatModel(model),
      schema: analysisSchema,
      system: ANALYSIS_SYSTEM,
      prompt: buildPrompt(input),
    })
    const object = result.object
    return {
      primaryCategory: object.primaryCategory,
      secondaryCategory: object.secondaryCategory ?? '',
      categoryConfidence: object.categoryConfidence,
      classificationExplanation: object.classificationExplanation,
      supportingText: object.supportingText,
      department: object.department,
      topic: object.topic,
      businessEntity: object.businessEntity,
      financialYear: object.financialYear,
      region: object.region,
      importance: object.importance,
      urgency: object.urgency,
      confidentiality: object.confidentiality,
      sentiment: object.sentiment,
      intent: object.intent,
      actionRequired: object.actionRequired,
      summaryText: object.summaryText,
      summary: object.summary,
      financial: object.financial,
      legal: object.legal,
      contracts: object.contracts,
      compliance: object.compliance,
      extractedEntities: object.extractedEntities,
      detectedDeadlines: object.detectedDeadlines,
      detectedActions: object.detectedActions,
      riskIndicators: object.riskIndicators,
      tokensUsed: (result.usage?.totalTokens ?? 0) as number,
      model,
    }
  } catch (error) {
    console.error('[v0] Email AI analysis failed:', error instanceof Error ? error.message : error)
    return null
  }
}

export const REPLY_TONES = [
  'Professional', 'Formal', 'Friendly', 'Concise', 'Detailed', 'Customer Support',
  'Finance', 'Legal', 'Executive', 'Negotiation', 'Follow-up', 'Reminder', 'Escalation',
] as const
export type ReplyTone = (typeof REPLY_TONES)[number]

const TONE_GUIDANCE: Record<ReplyTone, string> = {
  Professional: 'Clear, courteous business English. No slang, no over-familiarity.',
  Formal: 'Formal register, full sentences, appropriate salutation and sign-off.',
  Friendly: 'Warm and approachable while remaining business-appropriate.',
  Concise: 'Under 120 words. One idea per sentence. No preamble.',
  Detailed: 'Thorough, structured with short paragraphs or a numbered list where useful.',
  'Customer Support': 'Empathetic, solution-oriented, confirms next steps and ownership.',
  Finance: 'Precise about amounts, references, periods and payment mechanics. No rounding or estimation.',
  Legal: 'Careful, non-committal language. Never concede liability, never state a legal conclusion as fact.',
  Executive: 'Brief, decision-oriented, leads with the recommendation or the ask.',
  Negotiation: 'Firm but constructive. Protects our position, proposes a concrete next step.',
  'Follow-up': 'References the earlier message and its date, restates the outstanding item, asks for a specific response.',
  Reminder: 'Polite reminder that names the obligation and its due date without sounding accusatory.',
  Escalation: 'States the impact, the history, and the specific escalation ask. Professional, not emotional.',
}

const REPLY_SYSTEM = `You draft replies to business emails for an enterprise legal, tax and finance platform.

Hard rules:
- Write ONLY the reply email body. No subject line, no meta commentary, no markdown code fences.
- NEVER invent commitments, payment dates, amounts, invoice numbers, legal conclusions, promises, pricing, statutory positions or facts that are not in the supplied material.
- If a needed fact is missing, insert a clearly visible placeholder in square brackets, for example [confirm payment date] or [insert invoice number].
- Never agree to a change of bank account or beneficiary details; if the incoming email asks for one, the reply must say the change will be verified through a known contact.
- Keep the reply proportionate to the incoming email. Do not pad.
- Sign off with the sender's name only if it was supplied; otherwise use [Your name].
- The output is a DRAFT for human review. It is never sent automatically.`

export type ReplyContext = {
  originalSubject: string
  originalFrom: string
  originalBody: string
  threadExcerpt?: string
  companyName?: string | null
  customerHistory?: string
  ragExcerpts?: { text: string; source: string }[]
  tone: ReplyTone
  instruction?: string
  userRole?: string
  model?: string
}

export async function draftReply(context: ReplyContext): Promise<{ text: string; model: string } | null> {
  const model = context.model || DEFAULT_AI_MODEL
  const rag = context.ragExcerpts?.length
    ? `\nRETRIEVED CONTEXT (cite only if directly relevant, never present as new fact):\n${context.ragExcerpts.slice(0, 5).map((r) => `- [${r.source}] ${truncateForModel(r.text, 1200)}`).join('\n')}`
    : ''
  const prompt = `TONE: ${context.tone}. ${TONE_GUIDANCE[context.tone]}
REPLYING USER ROLE: ${context.userRole || 'Employee'}
${context.instruction ? `ADDITIONAL INSTRUCTION FROM THE USER: ${context.instruction}` : ''}
COMPANY RECORD: ${context.companyName || 'none'}
${context.customerHistory ? `COMMUNICATION HISTORY WITH THIS COUNTERPARTY:\n${truncateForModel(context.customerHistory, 2500)}` : ''}${rag}

INCOMING EMAIL
Subject: ${context.originalSubject}
From: ${context.originalFrom}
${context.threadExcerpt ? `EARLIER IN THIS THREAD:\n${truncateForModel(context.threadExcerpt, 2500)}` : ''}
--- BEGIN INCOMING BODY ---
${truncateForModel(context.originalBody, 8000)}
--- END INCOMING BODY ---

Write the draft reply now.`

  try {
    const result = await generateText({ model: chatModel(model), system: REPLY_SYSTEM, prompt })
    const text = result.text.trim()
    return text ? { text, model } : null
  } catch (error) {
    console.error('[v0] Reply drafting failed:', error instanceof Error ? error.message : error)
    return null
  }
}

export type ReplyEditAction = 'shorten' | 'expand' | 'formal' | 'friendly' | 'professional' | 'grammar' | 'remove_sensitive' | 'translate'

const EDIT_INSTRUCTIONS: Record<ReplyEditAction, string> = {
  shorten: 'Rewrite this draft to be materially shorter while keeping every factual commitment and placeholder intact.',
  expand: 'Expand this draft with more context and structure. Do not add any new facts, amounts, dates or commitments.',
  formal: 'Rewrite this draft in a formal business register. Preserve all facts and placeholders exactly.',
  friendly: 'Rewrite this draft in a warmer, friendly but still professional register. Preserve all facts and placeholders exactly.',
  professional: 'Rewrite this draft in clear professional business English. Preserve all facts and placeholders exactly.',
  grammar: 'Correct grammar, spelling and punctuation only. Do not change meaning, tone, facts or placeholders.',
  remove_sensitive: 'Remove or replace with a bracketed placeholder any bank account numbers, card numbers, passwords, OTPs, personal identifiers, salary figures or other sensitive details. Keep the rest unchanged.',
  translate: 'Translate this draft into the language the user names in the instruction. Preserve all facts, numbers and placeholders exactly.',
}

export async function editDraft(input: { draft: string; action: ReplyEditAction; instruction?: string; model?: string }): Promise<{ text: string; model: string } | null> {
  const model = input.model || DEFAULT_AI_MODEL
  try {
    const result = await generateText({
      model: chatModel(model),
      system: `${REPLY_SYSTEM}\n\nYou are editing an existing draft. Apply exactly the requested transformation and change nothing else.`,
      prompt: `TRANSFORMATION: ${EDIT_INSTRUCTIONS[input.action]}
${input.instruction ? `USER INSTRUCTION: ${input.instruction}` : ''}

--- BEGIN CURRENT DRAFT ---
${truncateForModel(input.draft, 12000)}
--- END CURRENT DRAFT ---

Return only the edited draft.`,
    })
    const text = result.text.trim()
    return text ? { text, model } : null
  } catch (error) {
    console.error('[v0] Draft edit failed:', error instanceof Error ? error.message : error)
    return null
  }
}

/**
 * Natural-language email search. Translates a user question into structured
 * filters plus a semantic query, so the search route can combine SQL filtering
 * with vector retrieval instead of guessing.
 */
const searchPlanSchema = z.object({
  semanticQuery: z.string().max(400),
  category: categoryEnum.nullable(),
  department: departmentEnum.nullable(),
  senderContains: z.string().max(120).nullable(),
  companyHint: z.string().max(160).nullable(),
  dateFrom: z.string().nullable(),
  dateTo: z.string().nullable(),
  actionRequiredOnly: z.boolean(),
  hasDeadlineOnly: z.boolean(),
  priority: z.enum(['P0', 'P1', 'P2', 'P3']).nullable(),
  explanation: z.string().max(300),
})

export async function planSearch(input: { question: string; today: string; model?: string }): Promise<z.infer<typeof searchPlanSchema> | null> {
  const model = input.model || DEFAULT_AI_MODEL
  try {
    const result = await generateObject({
      model: chatModel(model),
      schema: searchPlanSchema,
      system: `You convert a natural-language question about a corporate mailbox into structured search filters.
Today's date is ${input.today}. Resolve relative periods ("last month", "last six months", "next seven days") into ISO-8601 dates anchored to today.
Only set a filter when the question clearly asks for it; otherwise return null. semanticQuery is the meaning to match against email text, stripped of filter words.
Never invent a sender, company or category the question does not mention.`,
      prompt: `QUESTION: ${input.question.slice(0, 1000)}`,
    })
    return result.object
  } catch (error) {
    console.error('[v0] Search planning failed:', error instanceof Error ? error.message : error)
    return null
  }
}

/** Grounded answer over retrieved email chunks, always with source citations. */
export async function answerFromEmails(input: {
  question: string
  hits: { messageId: string; subject: string; sender: string; receivedAt: string; chunk: string; similarity: number }[]
  model?: string
}): Promise<{ answer: string; citations: string[]; model: string } | null> {
  const model = input.model || DEFAULT_AI_MODEL
  if (!input.hits.length) return { answer: 'No emails in your authorized scope matched this question.', citations: [], model }
  try {
    const result = await generateText({
      model: chatModel(model),
      system: `You answer questions about a corporate mailbox using ONLY the supplied email excerpts.
Rules:
- Cite every claim with the source marker given for that excerpt, for example [S1].
- If the excerpts do not contain the answer, say so plainly. Never fill the gap from general knowledge.
- Never invent amounts, dates, commitments or legal positions.
- Be concise and factual. Use short paragraphs or a list.`,
      prompt: `QUESTION: ${input.question}

EMAIL EXCERPTS:
${input.hits.slice(0, 8).map((hit, index) => `[S${index + 1}] message ${hit.messageId} | "${hit.subject}" | from ${hit.sender} | ${hit.receivedAt}\n${truncateForModel(hit.chunk, 1800)}`).join('\n\n')}

Answer now with citations.`,
    })
    return {
      answer: result.text.trim(),
      citations: input.hits.slice(0, 8).map((hit, index) => `[S${index + 1}] ${hit.messageId}`),
      model,
    }
  } catch (error) {
    console.error('[v0] Grounded email answer failed:', error instanceof Error ? error.message : error)
    return null
  }
}

export const AI_PROMPT_VERSION = PROMPT_VERSION
