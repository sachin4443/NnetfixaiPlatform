import {
  badRequest, canConfigure, forbidden, json, requireActor, serverError,
} from '@/lib/email-intelligence/api'
import { getSettings, updateSettings, writeAudit } from '@/lib/email-intelligence/audit'
import { ensureEmailIntelligenceSchema } from '@/lib/email-intelligence/ddl'
import {
  BACKUP_FREQUENCIES, CONFIDENTIALITY_LEVELS, DEPARTMENTS, DIGEST_MODES, EMAIL_CATEGORIES,
  FOLDERS, INTENTS, NOTIFICATION_CHANNELS, PRIORITY_LEVELS, PROMPT_VERSION, SENTIMENTS,
  THREAT_TYPES, URGENCY_LEVELS,
} from '@/lib/email-intelligence/constants'
import { REPLY_TONES } from '@/lib/email-intelligence/ai-engine'
import { withTenant } from '@/lib/db/tenant-context'

export const dynamic = 'force-dynamic'

/** GET /api/email-intelligence/settings — current settings plus the vocabularies the UI needs. */
async function handleGET() {
  const context = await requireActor()
  if (!context.ok) return context.response
  try {
    await ensureEmailIntelligenceSchema()
    const settings = await getSettings(context.actor.id)
    return json({
      settings,
      canConfigure: canConfigure(context.actor),
      vocabulary: {
        categories: EMAIL_CATEGORIES,
        departments: DEPARTMENTS,
        priorities: PRIORITY_LEVELS,
        urgency: URGENCY_LEVELS,
        confidentiality: CONFIDENTIALITY_LEVELS,
        sentiments: SENTIMENTS,
        intents: INTENTS,
        folders: FOLDERS,
        threatTypes: THREAT_TYPES,
        notificationChannels: NOTIFICATION_CHANNELS,
        digestModes: DIGEST_MODES,
        backupFrequencies: BACKUP_FREQUENCIES,
        replyTones: REPLY_TONES,
        promptVersion: PROMPT_VERSION,
      },
    })
  } catch (error) {
    return serverError('Unable to load Email Intelligence settings.', error)
  }
}

const BOOLEAN_KEYS = [
  'aiEnabled', 'autoProcess', 'autoClassify', 'autoRoute', 'autoTag', 'autoTask',
  'autoArchive', 'autoDraft', 'autoNotify', 'summarizationEnabled', 'extractionEnabled',
  'sentimentEnabled', 'ragIndexingEnabled', 'attachmentAnalysisEnabled',
  'threatScanningEnabled', 'attachmentScanningEnabled', 'urlAnalysisEnabled',
  'senderVerificationEnabled', 'quarantineEnabled', 'backupEncrypted', 'restoreRequiresApproval',
] as const

const STRING_KEYS = ['aiProvider', 'aiModel', 'digestMode', 'backupFrequency'] as const

/**
 * privacy/accessControl are free-form jsonb, but they must stay plain, shallow
 * objects of primitives: this strips prototype-pollution keys, arrays, nested
 * objects and oversized strings before anything reaches the database.
 */
function sanitizeSettingsObject(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const out: Record<string, unknown> = {}
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue
    if (entry === null || entry === undefined) continue
    const type = typeof entry
    if (type === 'boolean' || type === 'number') out[key] = entry
    else if (type === 'string') out[key] = (entry as string).slice(0, 200)
  }
  return Object.keys(out).length ? out : null
}

/** PATCH /api/email-intelligence/settings — configuration change, restricted and audited. */
async function handlePATCH(request: Request) {
  const context = await requireActor(request)
  if (!context.ok) return context.response
  const { actor } = context
  if (!canConfigure(actor)) return forbidden('Only Super Admin, Admin, CEO or IT Administrator may change Email Intelligence settings.')

  try {
    await ensureEmailIntelligenceSchema()
    const body = await request.json().catch(() => null)
    if (!body || typeof body !== 'object') return badRequest('Provide a JSON body.')

    const before = await getSettings(actor.id)
    const patch: Record<string, unknown> = {}

    for (const key of BOOLEAN_KEYS) {
      if (typeof body[key] === 'boolean') patch[key] = body[key]
    }
    for (const key of STRING_KEYS) {
      if (typeof body[key] === 'string') patch[key] = body[key].slice(0, 120)
    }
    if (typeof body.confidenceThreshold === 'number' && body.confidenceThreshold >= 0 && body.confidenceThreshold <= 1) {
      patch.confidenceThreshold = body.confidenceThreshold
    }
    if (Array.isArray(body.notificationChannels)) {
      const channels = body.notificationChannels.map(String).filter((c: string) => NOTIFICATION_CHANNELS.includes(c as never))
      patch.notificationChannels = channels.length ? channels : ['in_app']
    }
    if (body.quietHours && typeof body.quietHours === 'object') {
      const quiet = body.quietHours as Record<string, unknown>
      patch.quietHours = {
        enabled: quiet.enabled === true,
        start: typeof quiet.start === 'string' ? quiet.start.slice(0, 5) : '22:00',
        end: typeof quiet.end === 'string' ? quiet.end.slice(0, 5) : '07:00',
      }
    }
    if (typeof body.backupRetentionDays === 'number') {
      patch.backupRetentionDays = Math.min(Math.max(Math.trunc(body.backupRetentionDays), 1), 3650)
    }
    if (typeof body.recoveryWindowDays === 'number') {
      patch.recoveryWindowDays = Math.min(Math.max(Math.trunc(body.recoveryWindowDays), 1), 365)
    }
    if (body.privacy && typeof body.privacy === 'object') {
      const privacy = sanitizeSettingsObject(body.privacy)
      if (privacy) patch.privacy = privacy
    }
    if (body.accessControl && typeof body.accessControl === 'object') {
      const accessControl = sanitizeSettingsObject(body.accessControl)
      if (accessControl) patch.accessControl = accessControl
    }

    if (!Object.keys(patch).length) return badRequest('No supported settings fields were provided.')
    if (patch.digestMode && !DIGEST_MODES.includes(patch.digestMode as never)) return badRequest('Unknown digest mode.')
    if (patch.backupFrequency && !BACKUP_FREQUENCIES.includes(patch.backupFrequency as never)) return badRequest('Unknown backup frequency.')

    const settings = await updateSettings(actor.id, patch)
    await writeAudit({
      ownerUserId: actor.id, actor, action: 'settings_changed', entityType: 'settings',
      entityId: actor.id, summary: `Email Intelligence settings changed: ${Object.keys(patch).join(', ')}.`,
      before: Object.fromEntries(Object.keys(patch).map((k) => [k, (before as Record<string, unknown>)[k]])),
      after: patch, request,
    })
    return json({ settings })
  } catch (error) {
    return serverError('Unable to update Email Intelligence settings.', error)
  }
}

// Each request runs in its own organisation context (see lib/db/tenant-context.ts).
export const GET = withTenant(handleGET)
export const PATCH = withTenant(handlePATCH)
