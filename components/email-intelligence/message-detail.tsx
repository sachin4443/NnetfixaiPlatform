'use client'

import { useCallback, useEffect, useState } from 'react'
import useSWR from 'swr'
import {
  Archive, Bot, CheckCircle2, FileText, Flag, LoaderCircle, Paperclip, RotateCcw,
  ShieldAlert, ShieldCheck, Sparkles, Star, Trash2, X,
} from 'lucide-react'
import {
  Badge, Button, Card, ErrorNotice, Loading, priorityTone, severityTone, statusTone, titleCase,
} from './primitives'
import {
  apiFetch, apiSend, formatBytes, formatDateTime, formatRelative, recipientAddresses,
} from './types'

type Intelligence = {
  summary: string | null; keyPoints: unknown; entities: unknown; amounts: unknown
  dates: unknown; sentiment: string | null; intent: string | null; urgency: string | null
  confidence: number; actionRequired: boolean; deadline: string | null
  suggestedReply: string | null; model: string | null; promptVersion: string | null
  tokensUsed: number; processedAt: string | null
}

type Attachment = {
  id: string; filename: string; contentType: string; sizeBytes: number; extension: string
  riskLevel: string; scanStatus: string; extractedText: string | null; indexed: boolean
}

type DetailResponse = {
  message: Record<string, unknown> & {
    id: string; subject: string; sender: string; senderName: string | null; receivedAt: string
    bodyText: string; bodyHtml: string | null; recipients: unknown; cc: unknown; bcc: unknown
    category: string; department: string; priority: string; folder: string; labels: string[]
    securityStatus: string; securityRiskScore: number; isStarred: boolean; isRead: boolean
    needsReview: boolean; legalHold: boolean; confidentiality: string; companyName: string | null
    threadUuid: string | null; quarantined?: boolean
  }
  intelligence: Intelligence | null
  security: { id: string; threatType: string; severity: string; status: string; title: string; detail: string; riskScore: number } | null
  attachments: Attachment[]
  actionItems: { id: string; title: string; status: string; priority: string; dueAt: string | null }[]
  thread: { threadUuid: string; messageCount: number; participantCount: number } | null
  canManageSecurity: boolean
}

const REPLY_TONES = [
  'Professional', 'Formal', 'Friendly', 'Concise', 'Detailed', 'Customer Support',
  'Finance', 'Legal', 'Executive', 'Negotiation', 'Follow-up', 'Reminder', 'Escalation',
]

/**
 * Slide-over showing one email with every layer the pipeline derived from it:
 * classification, AI intelligence, security verdict, attachments, action items
 * and thread position. All mutations go through the message route so each change
 * is audited server-side.
 */
export function MessageDetail({ messageId, onClose, onChanged, onNotice }: {
  messageId: string
  onClose: () => void
  onChanged: () => void
  onNotice: (message: string) => void
}) {
  const { data, error, isLoading, mutate } = useSWR<DetailResponse>(
    `/api/email-intelligence/messages/${messageId}`, apiFetch,
  )
  const [tone, setTone] = useState('Professional')
  const [draft, setDraft] = useState('')
  const [draftId, setDraftId] = useState<string | null>(null)
  const [drafting, setDrafting] = useState(false)
  const [busy, setBusy] = useState(false)

  // Escape closes the drawer, matching the rest of the command center.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  const patch = useCallback(async (changes: Record<string, unknown>, successMessage: string) => {
    setBusy(true)
    const result = await apiSend(`/api/email-intelligence/messages/${messageId}`, 'PATCH', changes)
    setBusy(false)
    if (!result.ok) { onNotice(result.error ?? 'Unable to update this email.'); return }
    onNotice(successMessage)
    await mutate()
    onChanged()
  }, [messageId, mutate, onChanged, onNotice])

  async function generateDraft() {
    setDrafting(true)
    const result = await apiSend<{ draftId: string | null; draft: string; subject: string; model: string }>(
      '/api/email-intelligence/reply', 'POST', { messageId, tone },
    )
    setDrafting(false)
    if (!result.ok || !result.data) { onNotice(result.error ?? 'Unable to generate a draft.'); return }
    setDraft(result.data.draft)
    setDraftId(result.data.draftId)
    onNotice(`Draft generated with ${result.data.model || 'the configured model'}.`)
  }

  async function refineDraft() {
    if (!draft.trim()) { onNotice('There is no draft to refine yet.'); return }
    setDrafting(true)
    const result = await apiSend<{ draft: string }>('/api/email-intelligence/reply', 'POST', {
      action: 'refine', messageId, draft, tone, draftId,
    })
    setDrafting(false)
    if (!result.ok || !result.data) { onNotice(result.error ?? 'Unable to refine the draft.'); return }
    setDraft(result.data.draft)
    onNotice('Draft refined.')
  }

  const message = data?.message
  const to = message ? recipientAddresses(message.recipients) : []
  const cc = message ? recipientAddresses(message.cc) : []

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-[#08233f]/30" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={message ? `Email: ${message.subject}` : 'Email detail'}
        className="flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="flex shrink-0 items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-primary">Message intelligence</span>
          <button onClick={onClose} aria-label="Close message" className="rounded-lg p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600">
            <X className="size-4" />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto p-5 sm:p-6">
          {isLoading && <Loading label="Loading email" />}
          {error && <ErrorNotice message={error.message} onRetry={() => void mutate()} />}

          {message && (
            <div className="space-y-5">
              <div>
                <div className="mb-2 flex flex-wrap items-center gap-1.5">
                  <Badge tone={priorityTone(message.priority)}>{message.priority}</Badge>
                  <Badge tone="info">{message.category}</Badge>
                  <Badge>{message.department}</Badge>
                  <Badge tone={statusTone(message.securityStatus)}>{titleCase(message.securityStatus)}</Badge>
                  {message.legalHold && <Badge tone="warning"><Flag className="size-2.5" />Legal hold</Badge>}
                  {message.needsReview && <Badge tone="warning">Needs review</Badge>}
                </div>
                <h2 className="text-balance text-xl font-semibold leading-7 text-[#102d4b]">{message.subject || '(no subject)'}</h2>
                <div className="mt-3 space-y-1 border-b border-slate-100 pb-4 text-xs leading-5 text-slate-500">
                  <p><span className="font-semibold text-[#173a5b]">From:</span> {message.senderName ? `${message.senderName} <${message.sender}>` : message.sender}</p>
                  {to.length > 0 && <p><span className="font-semibold text-[#173a5b]">To:</span> {to.join(', ')}</p>}
                  {cc.length > 0 && <p><span className="font-semibold text-[#173a5b]">Cc:</span> {cc.join(', ')}</p>}
                  {message.companyName && <p><span className="font-semibold text-[#173a5b]">Company:</span> {message.companyName}</p>}
                  <p><span className="font-semibold text-[#173a5b]">Received:</span> {formatDateTime(message.receivedAt)} · {formatRelative(message.receivedAt)}</p>
                  <p><span className="font-semibold text-[#173a5b]">Confidentiality:</span> {message.confidentiality}</p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button onClick={() => void patch({ isStarred: !message.isStarred }, message.isStarred ? 'Removed from important.' : 'Marked as important.')} disabled={busy}>
                  <Star className={message.isStarred ? 'size-3.5 fill-amber-400 text-amber-400' : 'size-3.5'} />
                  {message.isStarred ? 'Starred' : 'Star'}
                </Button>
                <Button onClick={() => void patch({ isRead: !message.isRead }, message.isRead ? 'Marked as unread.' : 'Marked as read.')} disabled={busy}>
                  <CheckCircle2 className="size-3.5" />{message.isRead ? 'Mark unread' : 'Mark read'}
                </Button>
                <Button onClick={() => void patch({ folder: 'archive' }, 'Moved to archive.')} disabled={busy}>
                  <Archive className="size-3.5" />Archive
                </Button>
                <Button onClick={() => void patch({ needsReview: !message.needsReview }, message.needsReview ? 'Review flag cleared.' : 'Flagged for review.')} disabled={busy}>
                  <Flag className="size-3.5" />{message.needsReview ? 'Clear review' : 'Needs review'}
                </Button>
                {data?.canManageSecurity && (
                  <Button
                    variant={message.legalHold ? 'danger' : 'secondary'}
                    onClick={() => void patch({ legalHold: !message.legalHold }, message.legalHold ? 'Legal hold released.' : 'Legal hold applied — this email cannot be deleted.')}
                    disabled={busy}
                    title="Legal hold blocks deletion and retention expiry"
                  >
                    <Flag className="size-3.5" />{message.legalHold ? 'Release hold' : 'Legal hold'}
                  </Button>
                )}
                {data?.canManageSecurity && message.folder !== 'quarantine' && (
                  <Button variant="danger" onClick={() => void patch({ folder: 'quarantine' }, 'Moved to quarantine.')} disabled={busy}>
                    <ShieldAlert className="size-3.5" />Quarantine
                  </Button>
                )}
                {data?.canManageSecurity && message.folder === 'quarantine' && (
                  <Button onClick={() => void patch({ folder: 'inbox' }, 'Released to inbox.')} disabled={busy}>
                    <RotateCcw className="size-3.5" />Release
                  </Button>
                )}
              </div>

              {data?.intelligence?.summary && (
                <Card className="border-cyan-100 bg-cyan-50/40">
                  <div className="px-4 py-3.5">
                    <div className="mb-2 flex items-center gap-2">
                      <Sparkles className="size-3.5 text-primary" />
                      <h3 className="text-[11px] font-bold uppercase tracking-wider text-primary">AI summary</h3>
                      <span className="ml-auto text-[10px] font-medium text-slate-400">
                        confidence {Math.round((data.intelligence.confidence ?? 0) * 100)}%
                      </span>
                    </div>
                    <p className="text-xs leading-5 text-slate-700">{data.intelligence.summary}</p>
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {data.intelligence.sentiment && <Badge tone="muted">Sentiment: {data.intelligence.sentiment}</Badge>}
                      {data.intelligence.intent && <Badge tone="muted">Intent: {data.intelligence.intent}</Badge>}
                      {data.intelligence.urgency && <Badge tone="muted">Urgency: {data.intelligence.urgency}</Badge>}
                      {data.intelligence.deadline && <Badge tone="warning">Deadline: {formatDateTime(data.intelligence.deadline)}</Badge>}
                      {data.intelligence.actionRequired && <Badge tone="warning">Action required</Badge>}
                    </div>
                  </div>
                </Card>
              )}

              {data?.security && (
                <Card className="border-rose-100 bg-rose-50/40">
                  <div className="px-4 py-3.5">
                    <div className="mb-2 flex items-center gap-2">
                      <ShieldAlert className="size-3.5 text-rose-600" />
                      <h3 className="text-[11px] font-bold uppercase tracking-wider text-rose-700">Security finding</h3>
                      <Badge tone={severityTone(data.security.severity)} className="ml-auto">{data.security.severity}</Badge>
                    </div>
                    <p className="text-xs font-semibold text-[#102d4b]">{data.security.title}</p>
                    <p className="mt-1 text-xs leading-5 text-slate-600">{data.security.detail}</p>
                    <p className="mt-2 text-[10px] font-medium text-slate-400">
                      {titleCase(data.security.threatType)} · risk score {data.security.riskScore} · {titleCase(data.security.status)}
                    </p>
                  </div>
                </Card>
              )}

              <div>
                <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">Message body</h3>
                <p className="rounded-xl border border-slate-200 bg-[#f8fbfd] p-4 text-sm leading-6 whitespace-pre-wrap text-slate-700">
                  {message.bodyText || 'No message body available.'}
                </p>
              </div>

              {data?.attachments && data.attachments.length > 0 && (
                <div>
                  <h3 className="mb-2 flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    <Paperclip className="size-3" />Attachments ({data.attachments.length})
                  </h3>
                  <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                    {data.attachments.map((attachment) => (
                      <li key={attachment.id} className="flex items-center justify-between gap-3 px-4 py-3">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <FileText className="size-4 shrink-0 text-slate-400" />
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-[#173a5b]">{attachment.filename}</p>
                            <p className="text-[10px] text-slate-400">
                              {attachment.contentType || 'unknown'} · {formatBytes(attachment.sizeBytes)}
                              {attachment.indexed ? ' · indexed' : ''}
                            </p>
                          </div>
                        </div>
                        <Badge tone={attachment.riskLevel === 'critical' || attachment.riskLevel === 'high' ? 'danger' : attachment.riskLevel === 'medium' ? 'warning' : 'success'}>
                          {titleCase(attachment.riskLevel)}
                        </Badge>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {data?.actionItems && data.actionItems.length > 0 && (
                <div>
                  <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">Action items</h3>
                  <ul className="space-y-1.5">
                    {data.actionItems.map((item) => (
                      <li key={item.id} className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 px-3.5 py-2.5">
                        <span className="min-w-0 truncate text-xs font-medium text-[#173a5b]">{item.title}</span>
                        <span className="flex shrink-0 items-center gap-1.5">
                          {item.dueAt && <span className="text-[10px] text-slate-400">{formatDateTime(item.dueAt)}</span>}
                          <Badge tone={statusTone(item.status)}>{titleCase(item.status)}</Badge>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {data?.thread && (
                <p className="text-[11px] text-slate-400">
                  Thread {data.thread.threadUuid.slice(0, 8)} · {data.thread.messageCount} message(s) · {data.thread.participantCount} participant(s)
                </p>
              )}

              <Card>
                <div className="border-b border-slate-100 px-4 py-3">
                  <div className="flex items-center gap-2">
                    <Bot className="size-3.5 text-primary" />
                    <h3 className="text-[11px] font-bold uppercase tracking-wider text-primary">Draft a reply</h3>
                  </div>
                  <p className="mt-1 text-[10px] leading-4 text-slate-400">
                    Grounded in this thread, the sender history and the email knowledge base. Nothing is sent automatically.
                  </p>
                </div>
                <div className="p-4">
                  <div className="mb-3 flex flex-wrap items-center gap-2">
                    <label className="flex items-center gap-2 text-[11px] font-semibold text-slate-600">
                      Tone
                      <select value={tone} onChange={(event) => setTone(event.target.value)} className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs">
                        {REPLY_TONES.map((option) => <option key={option}>{option}</option>)}
                      </select>
                    </label>
                    <Button variant="primary" onClick={generateDraft} disabled={drafting}>
                      {drafting ? <LoaderCircle className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
                      {draft ? 'Regenerate' : 'Generate draft'}
                    </Button>
                    {draft && <Button onClick={refineDraft} disabled={drafting}>Refine</Button>}
                  </div>
                  {draft ? (
                    <textarea
                      value={draft}
                      onChange={(event) => setDraft(event.target.value)}
                      rows={10}
                      aria-label="Reply draft"
                      className="w-full rounded-xl border border-slate-200 bg-[#f8fbfd] p-3.5 text-xs leading-5 text-slate-700 outline-none focus:border-cyan-400 focus:ring-4 focus:ring-cyan-500/10"
                    />
                  ) : (
                    <p className="rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center text-[11px] text-slate-400">
                      No draft yet. Generate one to review before sending.
                    </p>
                  )}
                  {draft && (
                    <p className="mt-2 flex items-center gap-1.5 text-[10px] text-slate-400">
                      <ShieldCheck className="size-3 text-emerald-600" />
                      Drafts are saved for review. Sending happens from your mailbox client, not from this workspace.
                    </p>
                  )}
                </div>
              </Card>

              {data?.canManageSecurity && (
                <Button
                  variant="danger"
                  className="w-full"
                  disabled={busy || message.legalHold}
                  onClick={() => {
                    if (message.legalHold) { onNotice('This email is under legal hold and cannot be deleted.'); return }
                    if (window.confirm('Delete this email? It moves to trash and stays in the audit trail.')) {
                      void patch({ folder: 'trash' }, 'Moved to trash.')
                    }
                  }}
                >
                  <Trash2 className="size-3.5" />
                  {message.legalHold ? 'Deletion blocked by legal hold' : 'Move to trash'}
                </Button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
