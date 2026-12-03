import { desc, eq } from 'drizzle-orm'
import { db } from '@/lib/db/index'
import { emailAuditLogs, emailSettings } from '@/lib/db/schema'
import { ensureEmailIntelligenceSchema } from './ddl'
import type { AuditAction } from './constants'
import type { EmailSettingsRow } from './types'

export type AuditEntry = {
  ownerUserId: string
  actor?: { id: string; email: string } | null
  action: AuditAction | string
  entityType?: string
  entityId?: string | null
  messageId?: string | null
  accountId?: string | null
  summary: string
  before?: Record<string, unknown> | null
  after?: Record<string, unknown> | null
  request?: Request
}

/**
 * The first XFF hop is client-controlled and trivially spoofed; Vercel sets
 * x-real-ip itself and appends the true client as the last XFF hop, so those
 * are the only values worth recording.
 */
function clientIpOf(request?: Request): string | null {
  if (!request) return null
  const real = request.headers.get('x-real-ip')?.trim()
  if (real) return real.slice(0, 45)
  const forwarded = request.headers.get('x-forwarded-for')
  if (!forwarded) return null
  const hops = forwarded.split(',')
  const last = (hops[hops.length - 1] ?? '').trim()
  return last ? last.slice(0, 45) : null
}

/**
 * Writes one audit record. Audit failures are logged but never abort the
 * operation that triggered them, so a monitoring problem cannot break ingestion.
 */
export async function writeAudit(entry: AuditEntry): Promise<void> {
  try {
    await ensureEmailIntelligenceSchema()
    await db.insert(emailAuditLogs).values({
      ownerUserId: entry.ownerUserId,
      actorUserId: entry.actor?.id ?? '',
      actorEmail: entry.actor?.email ?? '',
      action: entry.action,
      entityType: entry.entityType ?? 'message',
      entityId: entry.entityId ?? null,
      messageId: entry.messageId ?? null,
      accountId: entry.accountId ?? null,
      summary: entry.summary.slice(0, 1000),
      beforeData: entry.before ?? null,
      afterData: entry.after ?? null,
      ipAddress: clientIpOf(entry.request),
      userAgent: entry.request?.headers.get('user-agent')?.slice(0, 300) ?? null,
    })
  } catch (error) {
    console.error('[v0] Email audit write failed:', error instanceof Error ? error.message : error)
  }
}

export async function readAuditLog(ownerUserId: string, limit = 200) {
  await ensureEmailIntelligenceSchema()
  return db.select().from(emailAuditLogs)
    .where(eq(emailAuditLogs.ownerUserId, ownerUserId))
    .orderBy(desc(emailAuditLogs.createdAt))
    .limit(Math.min(limit, 500))
}

const DEFAULT_SETTINGS: EmailSettingsRow = {
  aiEnabled: true,
  aiProvider: 'vercel-ai-gateway',
  aiModel: '',
  autoProcess: true,
  autoClassify: true,
  autoRoute: true,
  autoTag: true,
  autoTask: false,
  autoArchive: false,
  autoDraft: false,
  autoNotify: true,
  summarizationEnabled: true,
  extractionEnabled: true,
  sentimentEnabled: true,
  ragIndexingEnabled: true,
  attachmentAnalysisEnabled: true,
  confidenceThreshold: 0.6,
  notificationChannels: ['in_app'],
  quietHours: {},
  digestMode: 'off',
  escalationEnabled: false,
  threatScanningEnabled: true,
  attachmentScanningEnabled: true,
  urlAnalysisEnabled: true,
  senderVerificationEnabled: true,
  quarantineEnabled: true,
  backupFrequency: 'daily',
  backupRetentionDays: 90,
  backupEncrypted: true,
  recoveryWindowDays: 30,
  restoreRequiresApproval: true,
  privacy: {},
  accessControl: {},
}

/** Reads the owner's Email Intelligence settings, creating the default row on first use. */
export async function getSettings(ownerUserId: string): Promise<EmailSettingsRow> {
  await ensureEmailIntelligenceSchema()
  const [row] = await db.select().from(emailSettings).where(eq(emailSettings.ownerUserId, ownerUserId)).limit(1)
  if (!row) {
    try {
      await db.insert(emailSettings).values({ ownerUserId: ownerUserId })
    } catch (error) {
      console.error('[v0] Email settings seed failed:', error instanceof Error ? error.message : error)
    }
    return { ...DEFAULT_SETTINGS }
  }
  const { ownerUserId: _owner, updatedAt: _updated, ...rest } = row
  return { ...DEFAULT_SETTINGS, ...rest } as EmailSettingsRow
}

export async function updateSettings(ownerUserId: string, patch: Partial<EmailSettingsRow>): Promise<EmailSettingsRow> {
  await ensureEmailIntelligenceSchema()
  const columns: Record<string, unknown> = { updatedAt: new Date() }
  const map: Record<string, keyof typeof emailSettings> = {
    aiEnabled: 'aiEnabled', aiProvider: 'aiProvider', aiModel: 'aiModel', autoProcess: 'autoProcess',
    autoClassify: 'autoClassify', autoRoute: 'autoRoute', autoTag: 'autoTag', autoTask: 'autoTask',
    autoArchive: 'autoArchive', autoDraft: 'autoDraft', autoNotify: 'autoNotify',
    summarizationEnabled: 'summarizationEnabled', extractionEnabled: 'extractionEnabled',
    sentimentEnabled: 'sentimentEnabled', ragIndexingEnabled: 'ragIndexingEnabled',
    attachmentAnalysisEnabled: 'attachmentAnalysisEnabled', confidenceThreshold: 'confidenceThreshold',
    notificationChannels: 'notificationChannels', quietHours: 'quietHours', digestMode: 'digestMode',
    escalationEnabled: 'escalationEnabled', threatScanningEnabled: 'threatScanningEnabled',
    attachmentScanningEnabled: 'attachmentScanningEnabled', urlAnalysisEnabled: 'urlAnalysisEnabled',
    senderVerificationEnabled: 'senderVerificationEnabled', quarantineEnabled: 'quarantineEnabled',
    backupFrequency: 'backupFrequency', backupRetentionDays: 'backupRetentionDays',
    backupEncrypted: 'backupEncrypted', recoveryWindowDays: 'recoveryWindowDays',
    restoreRequiresApproval: 'restoreRequiresApproval', privacy: 'privacy', accessControl: 'accessControl',
  }
  for (const [key, column] of Object.entries(map)) {
    if (patch[key as keyof EmailSettingsRow] !== undefined) columns[column as string] = patch[key as keyof EmailSettingsRow]
  }
  await db.insert(emailSettings).values({ ownerUserId, ...columns } as typeof emailSettings.$inferInsert)
    .onConflictDoUpdate({ target: emailSettings.ownerUserId, set: columns })
  return getSettings(ownerUserId)
}

export { DEFAULT_SETTINGS }
