/**
 * Shared domain vocabulary for the Email Intelligence module.
 * Every list here is the single source of truth used by the classifier,
 * the AI prompts, the API validators and the UI, so the module cannot drift
 * into competing category sets.
 */

export const EMAIL_CATEGORIES = [
  'Business', 'Customer', 'Sales', 'Marketing', 'Finance', 'Banking', 'Accounting',
  'GST', 'Income Tax', 'Payroll', 'HR', 'Recruitment', 'Legal', 'Compliance',
  'Contracts', 'Vendor', 'Supplier', 'Purchase', 'Operations', 'Technology',
  'IT Support', 'Cybersecurity', 'Property', 'Investment', 'Management', 'CEO',
  'Board', 'Government', 'Personal', 'Travel', 'Education', 'Healthcare',
  'Notifications', 'Spam', 'Suspicious', 'Uncategorized',
] as const
export type EmailCategory = (typeof EMAIL_CATEGORIES)[number]

export const DEPARTMENTS = [
  'Finance', 'Legal', 'HR', 'Operations', 'Technology', 'Purchase', 'Sales',
  'Marketing', 'Compliance', 'Management', 'CEO Office', 'IT Support', 'General',
] as const
export type Department = (typeof DEPARTMENTS)[number]

export const PRIORITY_LEVELS = ['P0', 'P1', 'P2', 'P3'] as const
export type PriorityLevel = (typeof PRIORITY_LEVELS)[number]

export const PRIORITY_LABELS: Record<PriorityLevel, string> = {
  P0: 'Critical',
  P1: 'High',
  P2: 'Normal',
  P3: 'Low',
}

export const FOLDERS = [
  'inbox', 'sent', 'drafts', 'archive', 'trash', 'spam', 'quarantine',
  'important', 'priority', 'follow_up', 'action_required', 'waiting_response',
  'completed', 'customer', 'vendor', 'finance', 'legal', 'hr', 'operations',
  'projects',
] as const
export type Folder = (typeof FOLDERS)[number]

export const FOLDER_LABELS: Record<string, string> = {
  inbox: 'Inbox', sent: 'Sent', drafts: 'Drafts', archive: 'Archive', trash: 'Trash',
  spam: 'Spam', quarantine: 'Quarantine', important: 'Important', priority: 'Priority',
  follow_up: 'Follow-up', action_required: 'Action required', waiting_response: 'Waiting for response',
  completed: 'Completed', customer: 'Customer', vendor: 'Vendor', finance: 'Finance',
  legal: 'Legal', hr: 'HR', operations: 'Operations', projects: 'Projects',
}

export const SECURITY_CLASSIFICATIONS = ['safe', 'informational', 'suspicious', 'high_risk', 'critical'] as const
export type SecurityClassification = (typeof SECURITY_CLASSIFICATIONS)[number]

export const SECURITY_LABELS: Record<SecurityClassification, string> = {
  safe: 'Safe', informational: 'Informational', suspicious: 'Suspicious',
  high_risk: 'High risk', critical: 'Critical',
}

export const CONFIDENTIALITY_LEVELS = ['Public', 'Internal', 'Confidential', 'Restricted', 'Legally privileged'] as const
export type ConfidentialityLevel = (typeof CONFIDENTIALITY_LEVELS)[number]

export const SENTIMENTS = ['Positive', 'Neutral', 'Negative', 'Urgent', 'Angry'] as const
export type Sentiment = (typeof SENTIMENTS)[number]

export const INTENTS = [
  'Informational', 'Request', 'Complaint', 'Approval', 'Payment', 'Reminder',
  'Escalation', 'Negotiation', 'Notice', 'Confirmation', 'Meeting', 'Delivery',
] as const
export type Intent = (typeof INTENTS)[number]

export const NOTIFICATION_ROLES = [
  'Super Admin', 'CEO', 'Admin', 'CFO', 'Finance Manager', 'Legal Manager',
  'HR Manager', 'Department Head', 'IT Administrator', 'Employee',
] as const
export type NotificationRole = (typeof NOTIFICATION_ROLES)[number]

export const NOTIFICATION_CHANNELS = ['in_app', 'desktop', 'email', 'mobile_push', 'sms'] as const

export const EMAIL_PROVIDERS = [
  'Microsoft 365', 'Google Workspace', 'Gmail', 'Outlook', 'Exchange', 'IMAP', 'SMTP',
  'Yahoo', 'Zoho', 'iCloud',
] as const

export const JOB_TYPES = [
  'import', 'sync', 'ai_process', 'backup', 'recovery', 'attachment_scan', 'rag_index',
] as const
export type JobType = (typeof JOB_TYPES)[number]

export const RULE_TYPES = [
  'routing', 'classification', 'notification', 'allowlist', 'blocklist',
  'auto_archive', 'auto_tag', 'auto_task',
] as const
export type RuleType = (typeof RULE_TYPES)[number]

export const AUDIT_ACTIONS = [
  'account_connected', 'account_updated', 'account_disconnected', 'account_reauthenticated',
  'account_tested', 'account_default_set', 'test_email_sent', 'n8n_configured',
  'workflow_dispatched', 'workflow_callback',
  'sync_started', 'sync_failed', 'email_synced', 'email_imported', 'email_read',
  'email_deleted', 'email_restored', 'email_archived', 'email_moved', 'ai_processed',
  'ai_classified', 'user_correction', 'reply_generated', 'reply_sent', 'draft_saved',
  'security_alert', 'quarantined', 'released', 'backup_created', 'backup_verified',
  'backup_restored', 'recovery_started', 'recovery_completed', 'permission_changed',
  'rule_created', 'rule_updated', 'rule_deleted', 'settings_updated', 'attachment_scanned',
  'attachment_downloaded', 'rag_indexed', 'task_created', 'task_updated', 'contact_updated',
  'notification_sent', 'knowledge_rebuilt',
] as const
export type AuditAction = (typeof AUDIT_ACTIONS)[number]

/** Lifecycle of an extracted action item / task. */
export const ACTION_STATUSES = ['open', 'in_progress', 'completed', 'cancelled', 'overdue'] as const
export type ActionStatus = (typeof ACTION_STATUSES)[number]

/** How a contact relates to the organisation, derived during ingestion. */
export const CONTACT_TYPES = [
  'internal', 'client', 'vendor', 'government', 'bank', 'auditor', 'legal',
  'consultant', 'newsletter', 'unknown',
] as const
export type ContactType = (typeof CONTACT_TYPES)[number]

export const URGENCY_LEVELS = ['Critical', 'High', 'Normal', 'Low'] as const
export type UrgencyLevel = (typeof URGENCY_LEVELS)[number]

export const IMPORTANCE_LEVELS = ['Critical', 'High', 'Normal', 'Low'] as const

/** Threat classifications raised by the security scanner. */
export const THREAT_TYPES = [
  'phishing', 'malware', 'suspicious_url', 'spoofing', 'auth_failure', 'data_leak',
  'financial_fraud', 'impersonation', 'dangerous_attachment', 'password_protected_archive',
  'bulk_sender', 'lookalike_domain',
] as const
export type ThreatType = (typeof THREAT_TYPES)[number]

export const BACKUP_FREQUENCIES = ['hourly', 'daily', 'weekly', 'monthly', 'manual'] as const
export type BackupFrequency = (typeof BACKUP_FREQUENCIES)[number]

export const DIGEST_MODES = ['off', 'hourly', 'daily', 'weekly'] as const
export type DigestMode = (typeof DIGEST_MODES)[number]

export const NOTIFICATION_TYPES = [
  'email', 'security', 'task', 'digest', 'sync_failure', 'backup_failure', 'system',
] as const
export type NotificationType = (typeof NOTIFICATION_TYPES)[number]

export const DELIVERY_STATUSES = ['pending', 'delivered', 'failed', 'read', 'acknowledged'] as const

/** Security alert triage states. */
export const ALERT_STATUSES = ['open', 'acknowledged', 'quarantined', 'resolved', 'false_positive'] as const
export type AlertStatus = (typeof ALERT_STATUSES)[number]

export const ATTACHMENT_RISK_LEVELS = ['none', 'low', 'medium', 'high', 'critical', 'unknown'] as const

export const AI_STATUSES = ['pending', 'processing', 'completed', 'failed', 'skipped'] as const

export const CONNECTION_STATUSES = ['setup_required', 'connected', 'error', 'disconnected'] as const
export const SYNC_STATUSES = ['not_connected', 'idle', 'syncing', 'failed'] as const

/** Who may read mail from a mailbox or company mapping; one vocabulary governs both. */
export const ACCESS_POLICIES = ['owner_only', 'department', 'company', 'admin'] as const

/**
 * Deterministic keyword routing used by the rules classifier. This runs on every
 * message regardless of AI availability, so classification never silently fails.
 */
export const CATEGORY_KEYWORDS: Record<string, { keywords: string[]; department: Department; weight: number }> = {
  GST: { department: 'Finance', weight: 3, keywords: ['gstin', 'gstr-1', 'gstr-3b', 'gstr-9', 'gst notice', 'input tax credit', 'itc mismatch', 'eway bill', 'e-way bill', 'gst return', 'gst portal', 'goods and services tax'] },
  'Income Tax': { department: 'Finance', weight: 3, keywords: ['income tax', 'assessment year', 'financial year', 'reassessment', 'section 143', 'section 148', 'section 142', 'tds return', 'form 26as', 'ais ', 'tis ', 'income tax notice', 'scrutiny', 'appeal commissioner', 'it return', 'itr-'] },
  Legal: { department: 'Legal', weight: 3, keywords: ['legal notice', 'litigation', 'court', 'tribunal', 'advocate', 'counsel', 'plaintiff', 'defendant', 'petition', 'affidavit', 'arbitration', 'injunction', 'summons', 'hearing date', 'case number', 'suit no'] },
  Contracts: { department: 'Legal', weight: 2, keywords: ['agreement', 'contract', 'moa', 'aoa', 'sla', 'nda', 'non-disclosure', 'terms and conditions', 'renewal clause', 'termination clause', 'execution of agreement', 'stamp duty', 'annexure'] },
  Compliance: { department: 'Compliance', weight: 2, keywords: ['compliance', 'statutory', 'regulatory', 'roc filing', 'annual return', 'dir-3 kyc', 'adjudication', 'penalty proceedings', 'dpdp', 'data protection', 'audit committee'] },
  Banking: { department: 'Finance', weight: 3, keywords: ['bank statement', 'account number', 'ifsc', 'neft', 'rtgs', 'imps', 'cheque', 'demand draft', 'credit facility', 'overdraft', 'cash credit', 'loan sanction', 'emi ', 'bank confirmation', 'hypothecation', 'lc opening', 'letter of credit'] },
  Finance: { department: 'Finance', weight: 2, keywords: ['invoice', 'payment', 'receipt', 'ledger', 'reconciliation', 'cash flow', 'budget', 'expense', 'reimbursement', 'debit note', 'credit note', 'outstanding', 'due date', 'tax liability', 'turnover', 'balance sheet', 'p&l', 'profit and loss'] },
  Accounting: { department: 'Finance', weight: 2, keywords: ['journal entry', 'general ledger', 'trial balance', 'voucher', 'tally', 'book of accounts', 'accounting entry', 'depreciation', 'amortization', 'provision entry'] },
  Payroll: { department: 'HR', weight: 3, keywords: ['payroll', 'salary slip', 'payslip', 'stipend', 'bonus payout', 'pf contribution', 'epfo', 'esi contribution', 'professional tax', 'form 16', 'full and final', 'arrears'] },
  HR: { department: 'HR', weight: 2, keywords: ['employee', 'leave application', 'attendance', 'appraisal', 'performance review', 'increment', 'promotion', 'resignation', 'relieving letter', 'experience letter', 'offer letter', 'joining report', 'policy update', 'hr circular'] },
  Recruitment: { department: 'HR', weight: 3, keywords: ['resume', 'cv attached', 'candidate', 'interview', 'shortlist', 'job application', 'recruitment', 'hiring', 'position open', 'reference check', 'onboarding'] },
  Vendor: { department: 'Purchase', weight: 2, keywords: ['vendor', 'supplier registration', 'vendor code', 'purchase order', 'quotation', 'rate contract', 'supply order', 'delivery challan', 'vendor payment', 'msme vendor'] },
  Supplier: { department: 'Purchase', weight: 2, keywords: ['supplier', 'material supply', 'goods received', 'grn ', 'consignment', 'dispatch details', 'packing list'] },
  Purchase: { department: 'Purchase', weight: 2, keywords: ['procurement', 'tender', 'rfq', 'request for quotation', 'bid submission', 'purchase requisition', 'po number', 'work order'] },
  Sales: { department: 'Sales', weight: 2, keywords: ['sales order', 'proposal', 'quotation for', 'pricing', 'discount', 'revenue target', 'customer order', 'booking', 'pipeline', 'upsell', 'renewal offer'] },
  Marketing: { department: 'Marketing', weight: 2, keywords: ['campaign', 'newsletter', 'promotion', 'unsubscribe', 'marketing', 'brand', 'social media', 'lead generation', 'webinar invitation'] },
  Customer: { department: 'General', weight: 2, keywords: ['customer complaint', 'client request', 'service request', 'support ticket', 'customer feedback', 'escalation from client', 'client query', 'customer issue'] },
  'IT Support': { department: 'IT Support', weight: 3, keywords: ['ticket', 'helpdesk', 'password reset', 'access request', 'vpn ', 'laptop issue', 'system down', 'server outage', 'software license', 'it support', 'mfa reset'] },
  Cybersecurity: { department: 'Technology', weight: 3, keywords: ['security incident', 'breach', 'vulnerability', 'malware', 'ransomware', 'phishing', 'unauthorized access', 'cyber', 'soc alert', 'zero-day', 'patch critical'] },
  Technology: { department: 'Technology', weight: 1, keywords: ['deployment', 'release notes', 'api integration', 'development', 'staging environment', 'production release', 'code review', 'infrastructure'] },
  Property: { department: 'Operations', weight: 2, keywords: ['property', 'lease deed', 'rent agreement', 'tenancy', 'landlord', 'occupancy certificate', 'property tax', 'registration of property', 'possession letter'] },
  Investment: { department: 'Management', weight: 3, keywords: ['investment', 'funding round', 'equity infusion', 'valuation', 'term sheet', 'share subscription', 'venture capital', 'investor update', 'due diligence'] },
  Board: { department: 'Management', weight: 3, keywords: ['board meeting', 'board resolution', 'minutes of meeting', 'mom ', 'director appointment', 'board circular', 'shareholder meeting', 'egm ', 'agm '] },
  CEO: { department: 'CEO Office', weight: 3, keywords: ['strategic partnership', 'major dispute', 'government notice', 'urgent business decision', 'critical customer', 'major investment', 'ceo review', 'confidential to ceo'] },
  Management: { department: 'Management', weight: 1, keywords: ['management review', 'strategy', 'business plan', 'kpi ', 'okr ', 'quarterly review', 'departmental head'] },
  Government: { department: 'Compliance', weight: 3, keywords: ['government of india', 'ministry of', 'department of revenue', 'municipal corporation', 'statutory authority', 'registrar of companies', 'cbic', 'incometaxindia', 'gstn', 'epfo portal', 'official gazette'] },
  Travel: { department: 'Operations', weight: 1, keywords: ['flight booking', 'itinerary', 'hotel reservation', 'travel request', 'visa application', 'boarding pass', 'travel allowance'] },
  Education: { department: 'General', weight: 1, keywords: ['training program', 'certification course', 'workshop registration', 'educational', 'student', 'curriculum'] },
  Healthcare: { department: 'General', weight: 1, keywords: ['health insurance', 'medical claim', 'hospital', 'health checkup', 'insurance policy claim'] },
  Personal: { department: 'General', weight: 1, keywords: ['personal', 'family', 'birthday', 'personal leave'] },
  Notifications: { department: 'General', weight: 1, keywords: ['no-reply', 'noreply', 'do not reply', 'automated notification', 'system generated', 'alert notification'] },
  Spam: { department: 'General', weight: 3, keywords: ['you have won', 'lottery winner', 'prize claim', 'act now', 'limited time offer', 'click here to claim', 'congratulations you have been selected', 'wire transfer fee', 'inheritance fund'] },
}

/** Keyword sets that escalate a message to a specific priority band. */
export const PRIORITY_SIGNALS: { priority: PriorityLevel; keywords: string[] }[] = [
  { priority: 'P0', keywords: ['security breach', 'data breach', 'system compromise', 'ransomware', 'fraud alert', 'critical legal notice', 'injunction granted', 'attachment of property', 'government raid', 'search and seizure', 'immediate suspension', 'business emergency'] },
  { priority: 'P1', keywords: ['urgent', 'immediately', 'critical', 'escalation', 'final reminder', 'last notice', 'deadline today', 'due today', 'major payment', 'significant investment', 'critical contract', 'client escalation', 'hearing tomorrow', 'respond within 24'] },
  { priority: 'P3', keywords: ['newsletter', 'unsubscribe', 'weekly digest', 'monthly update', 'promotional', 'marketing campaign', 'no action required', 'for information only'] },
]

/** Categories whose content is sensitive and must not leak through RAG to unauthorized roles. */
export const SENSITIVE_CATEGORIES: Record<string, ConfidentialityLevel> = {
  'Income Tax': 'Confidential',
  GST: 'Confidential',
  Banking: 'Restricted',
  Finance: 'Confidential',
  Payroll: 'Restricted',
  HR: 'Confidential',
  Recruitment: 'Confidential',
  Legal: 'Legally privileged',
  Contracts: 'Confidential',
  Compliance: 'Confidential',
  CEO: 'Restricted',
  Board: 'Restricted',
  Investment: 'Restricted',
  Cybersecurity: 'Restricted',
  Personal: 'Restricted',
}

/** Role → categories that role is entitled to see. Used by RBAC and RAG filtering. */
export const ROLE_CATEGORY_ACCESS: Record<string, string[]> = {
  'Super Admin': ['*'],
  CEO: ['*'],
  Admin: ['*'],
  CFO: ['Finance', 'Banking', 'Accounting', 'GST', 'Income Tax', 'Payroll', 'Investment', 'Compliance', 'Business', 'Customer', 'Vendor', 'Supplier', 'Purchase', 'Management', 'Board', 'Government', 'Operations', 'Property', 'Notifications', 'Uncategorized'],
  'Finance Manager': ['Finance', 'Banking', 'Accounting', 'GST', 'Income Tax', 'Vendor', 'Supplier', 'Purchase', 'Compliance', 'Business', 'Notifications', 'Uncategorized'],
  'Legal Manager': ['Legal', 'Contracts', 'Compliance', 'Government', 'Property', 'Board', 'Business', 'Customer', 'Notifications', 'Uncategorized'],
  'HR Manager': ['HR', 'Recruitment', 'Payroll', 'Compliance', 'Business', 'Notifications', 'Uncategorized'],
  'Department Head': ['Business', 'Customer', 'Sales', 'Marketing', 'Operations', 'Technology', 'IT Support', 'Vendor', 'Supplier', 'Purchase', 'Notifications', 'Uncategorized'],
  'IT Administrator': ['Technology', 'IT Support', 'Cybersecurity', 'Notifications', 'Uncategorized'],
  Employee: ['Business', 'Customer', 'Operations', 'Technology', 'IT Support', 'Notifications', 'Uncategorized'],
}

/**
 * Directory role strings arrive from two vocabularies (the email module's
 * NOTIFICATION_ROLES and the user-rights catalog's DEFAULT_ROLES) with
 * arbitrary casing. Everything maps to the canonical ROLE_CATEGORY_ACCESS
 * keys; unknown roles fall back to Employee (least privilege).
 */
const ROLE_ALIASES: Record<string, string> = {
  'super admin': 'Super Admin',
  'super administrator': 'Super Admin',
  superadmin: 'Super Admin',
  ceo: 'CEO',
  'ceo / platform owner': 'CEO',
  'platform owner': 'CEO',
  admin: 'Admin',
  administrator: 'Admin',
  cfo: 'CFO',
  'chief financial officer': 'CFO',
  'finance manager': 'Finance Manager',
  'finance team': 'Finance Manager',
  finance: 'Finance Manager',
  'legal manager': 'Legal Manager',
  'legal team': 'Legal Manager',
  legal: 'Legal Manager',
  'hr manager': 'HR Manager',
  hr: 'HR Manager',
  'human resources': 'HR Manager',
  'department head': 'Department Head',
  'it administrator': 'IT Administrator',
  'it admin': 'IT Administrator',
  it: 'IT Administrator',
  employee: 'Employee',
  staff: 'Employee',
  'advocate workspace': 'Employee',
}

export function canonicalNotificationRole(role: string | null | undefined): string {
  const key = (role ?? '').trim().toLowerCase()
  return ROLE_ALIASES[key] ?? 'Employee'
}

/** Attachment extensions that must never be auto-opened or auto-trusted. */
export const DANGEROUS_EXTENSIONS = [
  'exe', 'bat', 'cmd', 'com', 'msi', 'scr', 'pif', 'vbs', 'vbe', 'js', 'jse',
  'wsf', 'wsh', 'ps1', 'psm1', 'jar', 'app', 'dll', 'sys', 'drv', 'cpl', 'hta',
  'reg', 'lnk', 'iso', 'img', 'vhd', 'vhdx',
] as const

export const MACRO_EXTENSIONS = ['docm', 'xlsm', 'pptm', 'xlam', 'dotm', 'xltm'] as const
export const ARCHIVE_EXTENSIONS = ['zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'xz', 'cab'] as const
export const DOCUMENT_EXTENSIONS = ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'csv', 'ppt', 'pptx', 'txt', 'rtf', 'odt', 'ods'] as const
export const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'gif', 'bmp', 'tiff', 'webp', 'heic'] as const

export const DOCUMENT_TYPE_PATTERNS: { type: string; patterns: RegExp[] }[] = [
  { type: 'invoice', patterns: [/invoice/i, /tax invoice/i, /bill of supply/i, /^inv[-_ ]?\d/i] },
  { type: 'receipt', patterns: [/receipt/i, /payment acknowledgement/i, /paid in full/i] },
  { type: 'bank_statement', patterns: [/bank statement/i, /statement of account/i, /account summary/i] },
  { type: 'contract', patterns: [/agreement/i, /contract/i, /memorandum of understanding/i, /\bmoa\b/i, /\baoa\b/i] },
  { type: 'legal_notice', patterns: [/legal notice/i, /show ?cause/i, /demand notice/i, /notice under section/i] },
  { type: 'gst_document', patterns: [/gstr[- ]?\d/i, /gst return/i, /gst notice/i, /input tax credit/i] },
  { type: 'tax_document', patterns: [/form 16/i, /form 26as/i, /income tax/i, /assessment order/i, /computation of income/i] },
  { type: 'purchase_order', patterns: [/purchase order/i, /\bpo\b ?\d/i, /work order/i] },
  { type: 'employee_document', patterns: [/offer letter/i, /appointment letter/i, /relieving letter/i, /experience letter/i, /payslip/i] },
  { type: 'resume', patterns: [/resume/i, /curriculum vitae/i, /\bcv\b/i] },
  { type: 'financial_statement', patterns: [/balance sheet/i, /profit and loss/i, /financial statement/i, /audited accounts/i] },
  { type: 'payment_confirmation', patterns: [/payment confirmation/i, /payment received/i, /transaction successful/i, /neft|rtgs|imps/i] },
  { type: 'government_document', patterns: [/government of india/i, /ministry of/i, /registrar of companies/i, /municipal/i, /official gazette/i] },
]

/** Well-known free-mail domains: a sender on one of these is never "internal". */
export const FREE_MAIL_DOMAINS = [
  'gmail.com', 'yahoo.com', 'yahoo.in', 'outlook.com', 'hotmail.com', 'live.com',
  'rediffmail.com', 'protonmail.com', 'proton.me', 'icloud.com', 'aol.com', 'zoho.com',
  'gmx.com', 'mail.com', 'yandex.com',
] as const

/** Domains frequently abused in phishing and lookalike attacks. */
export const HIGH_RISK_TLDS = [
  '.zip', '.mov', '.top', '.xyz', '.click', '.link', '.gdn', '.work', '.date',
  '.racing', '.win', '.bid', '.download', '.stream', '.loan', '.party', '.science',
] as const

export const URL_SHORTENERS = [
  'bit.ly', 'tinyurl.com', 'goo.gl', 't.co', 'ow.ly', 'is.gd', 'buff.ly', 'rebrand.ly',
  'cutt.ly', 'shorturl.at', 'rb.gy', 'tiny.cc',
] as const

export const PHISHING_PHRASES = [
  'verify your account', 'account will be suspended', 'unusual sign-in activity',
  'confirm your password', 'update your payment details', 'click the link below to avoid',
  'your mailbox is full', 'final notice before closure', 'kindly revert with your credentials',
  'share your otp', 'one time password', 'urgent payment request', 'change of bank account',
  'please update the beneficiary', 'wire the amount', 'gift card', 'ceo wants you to',
] as const

export const ACTION_TRIGGER_PHRASES = [
  'please submit', 'kindly send', 'please confirm', 'need approval', 'complete by',
  'follow up', 'pending with you', 'due on', 'due by', 'awaiting your', 'action required',
  'please provide', 'requesting you to', 'kindly arrange', 'please revert', 'to be completed',
  'ensure that', 'please review and', 'kindly approve', 'please share', 'reminder for',
] as const

export const DEADLINE_PATTERNS: RegExp[] = [
  /\b(?:by|before|on|until|no later than)\s+(?:the\s+)?(\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]{3,9}\s+\d{4})/gi,
  /\b(?:by|before|on|until)\s+(?:the\s+)?([A-Za-z]{3,9}\s+\d{1,2},?\s+\d{4})/gi,
  /\b(?:due|deadline|last date|cut-?off)\s*(?:date)?\s*[:\-]?\s*(\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4})/gi,
  /\b(?:within|in)\s+(\d{1,3})\s*(day|days|week|weeks|hour|hours|business day|business days)\b/gi,
  /\b(?:by|before)\s+(end of day|eod|close of business|cob|tomorrow|next week|this week|month ?end|quarter ?end|year ?end)\b/gi,
]

export const GSTIN_PATTERN = /\b\d{2}[A-Z]{5}\d{4}[A-Z]\d[Z][A-Z\d]\b/g
export const PAN_PATTERN = /\b[A-Z]{5}\d{4}[A-Z]\b/g
export const CIN_PATTERN = /\b[UL]\d{5}[A-Z]{2}\d{4}[A-Z]{3}\d{6}\b/g
export const INVOICE_PATTERN = /\b(?:invoice|inv|bill)\s*(?:no\.?|number|#)?\s*[:\-]?\s*([A-Z0-9][A-Z0-9\-/]{2,24})\b/gi
export const AMOUNT_PATTERN = /(?:₹|rs\.?|inr|usd|\$|€|£)\s?([\d,]+(?:\.\d{1,2})?)/gi
export const PHONE_PATTERN = /(?:\+91[\s\-]?)?(?:\b[6-9]\d{9}\b|\b\d{3,5}[\s\-]?\d{6,8}\b)/g

export const DEFAULT_AI_MODEL = 'openai/gpt-6.1-sol-fast'
export const EMBEDDING_MODEL = 'openai/text-embedding-3-small'
export const PROMPT_VERSION = 'email-intel-v1'
