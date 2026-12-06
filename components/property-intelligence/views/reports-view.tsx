'use client'
import { Can } from '@/components/permissions-provider'

import { useState } from 'react'
import useSWR from 'swr'
import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import { CheckCircle2, Download, FileText, Play, ScrollText, ShieldCheck, UserCheck } from 'lucide-react'
import { APPROVAL_WORKFLOW, REPORT_SECTIONS, REPORT_STATUSES } from '@/lib/property-intelligence/constants'
import type { ViewContext } from '../workspace'
import { Badge, Button, Card, CardHeader, Empty, ErrorNotice, Loading, Metric, approvalTone, riskTone, titleCase } from '../primitives'
import { scopeQuery, useSurface } from './use-surface'

const fetcher = (url: string) => fetch(url).then((response) => response.json())

type ReportSection = {
  number: number
  title: string
  content: string
  findings: { code: string; label: string; status: string; score: number | null; finding: string | null }[]
  evidence: string[]
  legalProvisions: string[]
}

type GeneratedReport = {
  reportId: string
  reportCode: string
  sections: ReportSection[]
  missingDocuments: string[]
  correctiveActions: string[]
  riskLevel: string
}

type ReportRow = {
  id: string
  report_code: string | null
  title: string | null
  report_date: string | null
  status: string | null
  risk_level: string | null
  executive_summary: string | null
  overall_conclusion: string | null
  version_number: number | string | null
  is_ai_preliminary: boolean | string | null
  is_certified_opinion: boolean | string | null
  issued_on: string | null
  issued_to: string | null
  generated_by: string | null
}

type AuditRow = { action: string; entity_type: string; entity_id: string; summary: string | null; actor_email: string | null; created_at: string }

/**
 * Menu 21 · Reports, audit and professional approval.
 *
 * Generates the 25-section due diligence report from stored records, walks it
 * through the five-step professional approval workflow, and exports it. The
 * report is always marked as an AI preliminary assessment: nothing in this
 * module issues a certified legal opinion, and the UI says so on every surface.
 */
export function ReportsView({ context }: { context: ViewContext }) {
  const { companyId, propertyId, panel, onNotice, onNavigate } = context
  const [generating, setGenerating] = useState(false)
  const [generateError, setGenerateError] = useState<string | null>(null)
  const [report, setReport] = useState<GeneratedReport | null>(null)
  const [openSection, setOpenSection] = useState<number | null>(1)

  const scope = scopeQuery(companyId, propertyId)
  const stored = useSWR<{ rows: ReportRow[] }>(propertyId ? `/api/property-intelligence/records?entity=report&pageSize=50&sort=report_date&direction=desc&${scope.slice(1)}` : null, fetcher, { keepPreviousData: true })
  const audit = useSurface<{ logs: AuditRow[] }>('audit', { companyId, propertyId })

  async function generate() {
    if (!propertyId) return
    setGenerating(true)
    setGenerateError(null)
    const response = await fetch(`/api/property-intelligence/analyze${scope}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'report', propertyId }),
    })
    const body = await response.json().catch(() => null)
    setGenerating(false)
    if (!response.ok) {
      setGenerateError(body?.error ?? 'The report could not be generated')
      return
    }
    setReport(body as GeneratedReport)
    setOpenSection(1)
    onNotice(`${body.reportCode} generated with ${body.sections?.length ?? 0} sections. Stored as an AI preliminary assessment.`)
    void stored.mutate()
    void audit.mutate()
  }

  function exportPdf() {
    if (!report) return
    const document = new jsPDF({ unit: 'pt', format: 'a4' })
    const margin = 42
    let cursor = margin

    document.setFont('helvetica', 'bold')
    document.setFontSize(15)
    document.text('Property Due Diligence Report', margin, cursor)
    cursor += 18
    document.setFont('helvetica', 'normal')
    document.setFontSize(9)
    document.text(`${report.reportCode}  ·  Overall risk: ${report.riskLevel}  ·  AI preliminary assessment, not a certified legal opinion`, margin, cursor)
    cursor += 20

    autoTable(document, {
      startY: cursor,
      head: [['#', 'Section', 'Content']],
      body: report.sections.map((section) => [String(section.number), section.title, section.content]),
      styles: { font: 'helvetica', fontSize: 8, cellPadding: 5, lineColor: [226, 232, 240], lineWidth: 0.5 },
      headStyles: { fillColor: [8, 35, 63], textColor: 255, fontSize: 8 },
      columnStyles: { 0: { cellWidth: 24 }, 1: { cellWidth: 150, fontStyle: 'bold' }, 2: { cellWidth: 'auto' } },
      margin: { left: margin, right: margin },
    })

    const afterTable = (document as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 18
    document.setFont('helvetica', 'bold')
    document.setFontSize(10)
    document.text('Recommended corrective actions', margin, afterTable)
    document.setFont('helvetica', 'normal')
    document.setFontSize(8)
    const actions = report.correctiveActions.length > 0 ? report.correctiveActions : ['No corrective action is required from the records held.']
    document.text(actions.map((action, index) => `${index + 1}. ${action}`), margin, afterTable + 14, { maxWidth: 510 })

    document.save(`${report.reportCode}.pdf`)
    onNotice(`${report.reportCode} exported as PDF.`)
  }

  if (!propertyId) {
    return (
      <Card>
        <Empty
          title="Select a property to produce its due diligence report"
          body="The report consolidates the deeds, documents, government records, approvals, valuations, litigation and risk findings of one property. Choose it in the scope bar above."
          icon={FileText}
        />
        <div className="flex justify-center pb-6">
          <Button variant="secondary" onClick={() => onNavigate('Company Selection & Property Master')}>Open property master</Button>
        </div>
      </Card>
    )
  }

  const reports = stored.data?.rows ?? []
  const latest = reports[0] ?? null
  const logs = audit.data?.logs ?? []

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Metric label="Reports generated" value={reports.length} detail={latest?.report_code ? `Latest ${latest.report_code}` : 'None yet'} icon={FileText} />
        <Metric label="Sections per report" value={REPORT_SECTIONS.length} detail="Fixed structure, never reordered" icon={ScrollText} />
        <Metric label="Approval steps" value={APPROVAL_WORKFLOW.length} detail="AI preliminary to final sign-off" icon={UserCheck} />
        <Metric label="Audit entries" value={logs.length} detail="Every write is logged" icon={ShieldCheck} />
      </div>

      <Card>
        <CardHeader
          title="Generate the due diligence report"
          subtitle={`Panel · ${panel}. Assembled deterministically from stored records — the same rows the risk engine and compliance evaluation wrote.`}
          icon={Play}
          action={
            <>
              {latest?.status && <Badge tone={approvalTone(latest.status)}>{latest.status}</Badge>}
              <Button variant="primary" onClick={() => void generate()} disabled={generating}>
                <Play className="size-3.5" />{generating ? 'Assembling 25 sections…' : 'Generate report'}
              </Button>
            </>
          }
        />
        {generateError && <div className="px-5 pb-5"><ErrorNotice message={generateError} /></div>}
        <div className="border-t border-slate-100 px-5 py-4">
          <p className="flex items-start gap-2 text-[11px] leading-5 text-slate-500">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" />
            The generated report is stored with <code className="rounded bg-slate-100 px-1 py-0.5 text-[10px]">is_ai_preliminary = true</code> and <code className="rounded bg-slate-100 px-1 py-0.5 text-[10px]">is_certified_opinion = false</code>. Section 24 stays pending until an advocate records an opinion, and the report cannot be issued before the workflow completes.
          </p>
        </div>
      </Card>

      {report && (
        <Card>
          <CardHeader
            title={`${report.reportCode} · ${report.sections.length} sections`}
            subtitle="Open a section to read its content, the dimension findings behind it and the evidence cited."
            icon={ScrollText}
            action={
              <>
                <Badge tone={riskTone(report.riskLevel)}>Overall risk {titleCase(report.riskLevel)}</Badge>
                <Can surface="Property records" action="export"><Button variant="secondary" onClick={exportPdf}><Download className="size-3.5" />Export PDF</Button></Can>
              </>
            }
          />
          <ul className="divide-y divide-slate-50">
            {report.sections.map((section) => {
              const open = openSection === section.number
              return (
                <li key={section.number}>
                  <button
                    onClick={() => setOpenSection(open ? null : section.number)}
                    aria-expanded={open}
                    className="flex w-full items-center gap-3 px-5 py-3 text-left transition hover:bg-slate-50/70"
                  >
                    <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-slate-100 text-[10px] font-bold tabular-nums text-slate-600">{section.number}</span>
                    <span className="min-w-0 flex-1 truncate text-xs font-semibold text-[#102d4b]">{section.title}</span>
                    {section.findings.length > 0 && <Badge tone="neutral">{section.findings.length} finding{section.findings.length === 1 ? '' : 's'}</Badge>}
                    <span className={`shrink-0 text-slate-400 transition ${open ? 'rotate-90' : ''}`}>›</span>
                  </button>
                  {open && (
                    <div className="space-y-3 border-t border-slate-50 bg-[#f8fbfd] px-5 py-4">
                      <p className="text-[12px] leading-6 text-[#173a5b]">{section.content}</p>
                      {section.findings.length > 0 && (
                        <div>
                          <p className="mb-2 text-[9px] font-bold uppercase tracking-[0.14em] text-slate-400">Dimension findings</p>
                          <ul className="space-y-1.5">
                            {section.findings.map((finding) => (
                              <li key={finding.code} className="flex items-start gap-2 text-[11px] leading-4">
                                <code className="shrink-0 rounded bg-white px-1.5 py-0.5 text-[10px] text-slate-600">{finding.code}</code>
                                <span className="min-w-0 flex-1 text-slate-600"><strong className="font-semibold text-[#173a5b]">{finding.label}</strong> — {finding.finding || finding.status}</span>
                                <Badge tone={finding.status === 'No issue' ? 'success' : finding.status === 'Confirmed defect' ? 'danger' : 'warning'}>{finding.status}</Badge>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {section.legalProvisions.filter(Boolean).length > 0 && (
                        <div>
                          <p className="mb-1.5 text-[9px] font-bold uppercase tracking-[0.14em] text-slate-400">Legal provisions</p>
                          <p className="text-[11px] leading-5 text-slate-600">{[...new Set(section.legalProvisions.filter(Boolean))].join(' · ')}</p>
                        </div>
                      )}
                      {section.evidence.filter(Boolean).length > 0 && (
                        <div>
                          <p className="mb-1.5 text-[9px] font-bold uppercase tracking-[0.14em] text-slate-400">Evidence cited</p>
                          <ul className="space-y-1">
                            {[...new Set(section.evidence.filter(Boolean))].slice(0, 8).map((item) => (
                              <li key={item} className="flex items-start gap-1.5 text-[11px] leading-4 text-slate-500">
                                <span className="mt-1.5 size-1 shrink-0 rounded-full bg-cyan-500" />{item}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  )}
                </li>
              )
            })}
          </ul>

          {(report.missingDocuments.length > 0 || report.correctiveActions.length > 0) && (
            <div className="grid gap-4 border-t border-slate-100 p-5 lg:grid-cols-2">
              <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4">
                <p className="text-xs font-bold text-amber-900">Missing documents ({report.missingDocuments.length})</p>
                <ul className="mt-2 space-y-1">
                  {report.missingDocuments.map((item) => <li key={item} className="text-[11px] leading-4 text-amber-800">• {item}</li>)}
                </ul>
              </div>
              <div className="rounded-xl border border-rose-200 bg-rose-50/60 p-4">
                <p className="text-xs font-bold text-rose-900">Recommended corrective actions ({report.correctiveActions.length})</p>
                <ol className="mt-2 space-y-1">
                  {report.correctiveActions.map((item, index) => <li key={item} className="text-[11px] leading-4 text-rose-800">{index + 1}. {item}</li>)}
                </ol>
              </div>
            </div>
          )}
        </Card>
      )}

      <div className="grid gap-5 xl:grid-cols-2">
        <Card>
          <CardHeader
            title="Approval workflow"
            subtitle="Five steps between an AI preliminary assessment and an issued report."
            icon={UserCheck}
            action={latest?.status ? <Badge tone={approvalTone(latest.status)}>{latest.status}</Badge> : <Badge tone="muted">No report</Badge>}
          />
          <ol className="p-5">
            {APPROVAL_WORKFLOW.map((step, index) => {
              const reached = latest ? (REPORT_STATUSES as readonly string[]).indexOf(latest.status ?? '') >= index : false
              return (
                <li key={step.step} className="flex gap-3 pb-4 last:pb-0">
                  <span className={`flex size-7 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${reached ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-400'}`}>
                    {reached ? <CheckCircle2 className="size-3.5" /> : step.step}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-[#102d4b]">{step.role}</p>
                    <p className="mt-0.5 text-[11px] leading-4 text-slate-500">{step.detail}</p>
                  </div>
                </li>
              )
            })}
          </ol>
          <div className="border-t border-slate-100 px-5 py-4">
            <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Move the latest report</p>
            <div className="flex flex-wrap gap-1.5">
              {REPORT_STATUSES.map((status) => (
                <StatusButton key={status} status={status} reportId={latest?.id ?? null} companyId={companyId} propertyId={propertyId} current={latest?.status ?? null} onDone={onNotice} onChanged={() => void stored.mutate()} />
              ))}
            </div>
          </div>
        </Card>

        <Card>
          <CardHeader
            title="Audit log"
            subtitle="Every write to this property, with the actor and the summary recorded."
            icon={ShieldCheck}
            action={<Badge tone="info">{logs.length} entries</Badge>}
          />
          {audit.isLoading && !audit.data ? (
            <Loading label="Loading the audit log" />
          ) : logs.length === 0 ? (
            <p className="px-5 py-8 text-center text-xs text-slate-500">No audit entry yet for this property. Uploads, verifications, assessments and report generation all write here.</p>
          ) : (
            <ul className="max-h-[420px] divide-y divide-slate-50 overflow-y-auto">
              {logs.map((log, index) => (
                <li key={`${log.created_at}-${index}`} className="px-5 py-3">
                  <div className="flex items-center gap-2">
                    <code className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">{log.action}</code>
                    <span className="text-[10px] tabular-nums text-slate-400">{String(log.created_at).slice(0, 16).replace('T', ' ')}</span>
                  </div>
                  <p className="mt-1 text-[11px] leading-4 text-slate-600">{log.summary || `${log.entity_type} ${String(log.entity_id).slice(0, 8)}`}</p>
                  {log.actor_email && <p className="mt-0.5 text-[10px] text-slate-400">{log.actor_email}</p>}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card>
        <CardHeader
          title="Stored reports and exports"
          subtitle="Every generated version, and the formats it can be exported in."
          icon={Download}
          action={<Button variant="secondary" onClick={() => onNavigate('Reports, Audit & Professional Approval')}>Manage records</Button>}
        />
        {stored.isLoading && !stored.data ? (
          <Loading label="Loading stored reports" />
        ) : reports.length === 0 ? (
          <p className="px-5 py-8 text-center text-xs text-slate-500">No report stored yet. Generate one above — it is written to property_reports with its sections, evidence index and version number.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left">
              <thead>
                <tr className="border-b border-slate-100 text-[10px] uppercase tracking-[0.13em] text-slate-400">
                  <th className="px-5 py-3 font-semibold">Report</th>
                  <th className="px-3 py-3 font-semibold">Date</th>
                  <th className="px-3 py-3 font-semibold">Risk</th>
                  <th className="px-3 py-3 font-semibold">Status</th>
                  <th className="px-3 py-3 font-semibold">Version</th>
                  <th className="px-5 py-3 font-semibold">Exports</th>
                </tr>
              </thead>
              <tbody>
                {reports.map((row) => (
                  <tr key={row.id} className="border-b border-slate-50 text-xs text-[#173a5b] last:border-0 hover:bg-slate-50/70">
                    <td className="px-5 py-3">
                      <span className="block font-semibold">{row.report_code || row.id.slice(0, 8)}</span>
                      <span className="mt-0.5 block max-w-[280px] truncate text-[10px] text-slate-400">{row.title || row.executive_summary || '—'}</span>
                    </td>
                    <td className="px-3 py-3 tabular-nums text-slate-600">{row.report_date ? String(row.report_date).slice(0, 10) : '—'}</td>
                    <td className="px-3 py-3"><Badge tone={riskTone(row.risk_level ?? '')}>{titleCase(row.risk_level)}</Badge></td>
                    <td className="px-3 py-3"><Badge tone={approvalTone(row.status ?? '')}>{row.status ?? 'Draft'}</Badge></td>
                    <td className="px-3 py-3 tabular-nums text-slate-600">v{row.version_number ?? 1}</td>
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-1.5">
                        <a href={`/api/property-intelligence/export?entity=report&search=${encodeURIComponent(row.report_code ?? '')}${propertyId ? `&propertyId=${propertyId}` : ''}`} download className="rounded-md border border-slate-200 px-2 py-1 text-[10px] font-semibold text-slate-600 transition hover:bg-slate-50">CSV</a>
                        <Button variant="ghost" onClick={() => onNotice('PDF export is available on the report you generate above — open it and choose Export PDF.')}>PDF</Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  )
}

function StatusButton({ status, reportId, companyId, propertyId, current, onDone, onChanged }: {
  status: string
  reportId: string | null
  companyId: string | null
  propertyId: string | null
  current: string | null
  onDone: (message: string) => void
  onChanged: () => void
}) {
  const [busy, setBusy] = useState(false)
  const active = current === status

  async function move() {
    if (!reportId || active) return
    setBusy(true)
    const params = new URLSearchParams()
    if (companyId) params.set('companyId', companyId)
    if (propertyId) params.set('propertyId', propertyId)
    const response = await fetch(`/api/property-intelligence/records/report/${reportId}?${params.toString()}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ status, issuedOn: status === 'Issued' ? new Date().toISOString().slice(0, 10) : null }),
    })
    const body = await response.json().catch(() => null)
    setBusy(false)
    onDone(response.ok ? `Report moved to "${status}".` : body?.error ?? 'Could not update the report status')
    if (response.ok) onChanged()
  }

  return (
    <button
      onClick={() => void move()}
      disabled={!reportId || active || busy}
      aria-pressed={active}
      className={`rounded-lg px-2.5 py-1.5 text-[10.5px] font-semibold transition disabled:cursor-not-allowed ${active ? 'bg-primary text-white' : 'border border-slate-200 bg-white text-slate-500 hover:border-cyan-200 hover:text-[#102d4b] disabled:opacity-40'}`}
    >
      {status}
    </button>
  )
}
