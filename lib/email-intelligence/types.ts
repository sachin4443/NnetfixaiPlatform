import type {
  ConfidentialityLevel, Department, EmailCategory, Folder, Intent, PriorityLevel,
  SecurityClassification, Sentiment,
} from './constants'

export type ParsedAddress = { name: string; address: string }

export type ParsedAttachment = {
  filename: string
  mimeType: string
  encoding: string
  contentBase64: string
  sizeBytes: number
  isInline: boolean
}

export type ParsedEmail = {
  headers: Record<string, string>
  messageIdHeader: string
  inReplyTo: string
  references: string
  from: ParsedAddress
  to: ParsedAddress[]
  cc: ParsedAddress[]
  bcc: ParsedAddress[]
  subject: string
  date: Date | null
  bodyText: string
  bodyHtml: string
  attachments: ParsedAttachment[]
  authentication: { spf: string; dkim: string; dmarc: string; raw: string[] }
  raw: string
}

export type SecurityFinding = { code: string; detail: string; weight: number }

export type SecurityScanResult = {
  classification: SecurityClassification
  riskScore: number
  threatTypes: string[]
  findings: SecurityFinding[]
  explanation: string
  suspiciousUrls: { url: string; reasons: string[] }[]
  attachmentRisk: 'none' | 'low' | 'medium' | 'high' | 'critical'
  authentication: { spf: string; dkim: string; dmarc: string }
}

export type RuleClassification = {
  category: EmailCategory
  secondaryCategory: EmailCategory | ''
  department: Department
  confidence: number
  matchedKeywords: string[]
  priority: PriorityLevel
  actionRequired: boolean
  folder: Folder
  labels: string[]
}

export type ExtractedDeadline = { text: string; dueAt: string | null; confidence: number }
export type ExtractedAction = { title: string; owner: string; dueAt: string | null }
export type ExtractedEntity = { type: string; value: string; context: string }

export type AiAnalysis = {
  primaryCategory: EmailCategory
  secondaryCategory: EmailCategory | ''
  categoryConfidence: number
  classificationExplanation: string
  supportingText: string
  department: Department
  topic: string
  businessEntity: string
  financialYear: string
  region: string
  importance: PriorityLevel
  urgency: 'Immediate' | 'High' | 'Normal' | 'Low'
  confidentiality: ConfidentialityLevel
  sentiment: Sentiment
  intent: Intent
  actionRequired: boolean
  summaryText: string
  summary: {
    mainPurpose: string
    importantInformation: string[]
    keyDecisions: string[]
    actionItems: { task: string; owner: string; due: string }[]
    followUp: string[]
    suggestedResponse: string
    riskIndicators: string[]
  }
  financial: { amounts: string[]; invoiceNumbers: string[]; bankReferences: string[]; paymentTerms: string; gstin: string[]; pan: string[] }
  legal: { matterType: string; notices: string[]; courts: string[]; sections: string[]; deadlines: string[] }
  contracts: { contractType: string; parties: string[]; clauses: string[]; renewalDate: string }
  compliance: { obligation: string; authority: string; filingType: string; dueDate: string }
  extractedEntities: ExtractedEntity[]
  detectedDeadlines: ExtractedDeadline[]
  detectedActions: ExtractedAction[]
  riskIndicators: string[]
  tokensUsed: number
  model: string
}

export type CompanyMatch = {
  companyId: string
  legalName: string
  matchedOn: string
  confidence: number
}

export type PipelineOutcome = {
  messageId: string
  inserted: boolean
  duplicate: boolean
  threadUuid: string | null
  classification: RuleClassification
  security: SecurityScanResult
  companyMatch: CompanyMatch | null
  aiApplied: boolean
  aiError: string | null
  ragIndexed: boolean
  actionItemsCreated: number
  notificationsCreated: number
  rulesTriggered: string[]
}

export type ImportSummary = {
  jobId: string
  total: number
  inserted: number
  updated: number
  duplicates: number
  skipped: number
  failed: number
  errors: { item: string; error: string }[]
}

export type EmailSettingsRow = {
  aiEnabled: boolean
  aiProvider: string
  aiModel: string
  autoProcess: boolean
  autoClassify: boolean
  autoRoute: boolean
  autoTag: boolean
  autoTask: boolean
  autoArchive: boolean
  autoDraft: boolean
  autoNotify: boolean
  summarizationEnabled: boolean
  extractionEnabled: boolean
  sentimentEnabled: boolean
  ragIndexingEnabled: boolean
  attachmentAnalysisEnabled: boolean
  confidenceThreshold: number
  notificationChannels: string[]
  quietHours: Record<string, unknown>
  digestMode: string
  escalationEnabled: boolean
  threatScanningEnabled: boolean
  attachmentScanningEnabled: boolean
  urlAnalysisEnabled: boolean
  senderVerificationEnabled: boolean
  quarantineEnabled: boolean
  backupFrequency: string
  backupRetentionDays: number
  backupEncrypted: boolean
  recoveryWindowDays: number
  restoreRequiresApproval: boolean
  privacy: Record<string, unknown>
  accessControl: Record<string, unknown>
}
