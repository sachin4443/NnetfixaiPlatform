'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Can } from '@/components/permissions-provider'
import { api, Badge, Button, Card, Field, fmtDate, inputClass, Message, Table, Td } from '@/components/saas/ui'
import { setActiveGroup } from './group-switcher'

type Group = { id: string; code: string; name: string; description: string | null; companies: number; updatedAt: string }
type Overview = { groups: Group[]; ungrouped: number; total: number; active: string | null }
type Company = { id: string; companyCode: string; legalName: string; pan: string | null; cin: string | null; status: string; businessGroupId: string | null }
type ImportRow = { row: number; sheet: string; text: string; companyId: string | null; legalName: string | null; currentGroup: string | null; how: string | null }
type ImportResult = { group: string; summary: { rows: number; found: number; alreadyInGroup: number; movedFromOtherGroup: number; notFound: number; moved?: number }; rows: ImportRow[] }

const HOW: Record<string, string> = { companyCode: 'Company code', groupCompanyCode: 'Group company code', pan: 'PAN', cin: 'CIN', legalName: 'Company name' }
const ALL = 'all'
const UNGROUPED = 'ungrouped'

function downloadCsv(name: string, rows: string[][]) {
  const text = rows.map((row) => row.map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n')
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([`﻿${text}`], { type: 'text/csv;charset=utf-8' }))
  link.download = name
  link.click()
  URL.revokeObjectURL(link.href)
}

/**
 * Entity management → Company groups. Groups of the organisation's companies:
 * create / rename / delete, add companies by uploading an Excel list, and move
 * companies between groups. The group picked at the top of the portal filters
 * every company list.
 */
export function CompanyGroups() {
  const [data, setData] = useState<Overview | null>(null)
  const [selected, setSelected] = useState<string>(ALL)
  const [companies, setCompanies] = useState<Company[]>([])
  const [checked, setChecked] = useState<Set<string>>(new Set())
  const [query, setQuery] = useState('')
  const [moveTo, setMoveTo] = useState('')
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)
  const [editing, setEditing] = useState<{ id: string | null; name: string; description: string } | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<ImportResult | null>(null)
  const [busy, setBusy] = useState(false)

  const groups = useMemo(() => data?.groups ?? [], [data])
  const group = groups.find((g) => g.id === selected) ?? null
  const groupName = useCallback((id: string | null) => (id ? groups.find((g) => g.id === id)?.name ?? '—' : 'No group'), [groups])

  const load = useCallback(async () => {
    const result = await api<Overview>('/api/business-groups')
    if (!result.ok) { setMessage({ tone: 'error', text: result.data.error ?? 'Could not load the groups.' }); return }
    setData(result.data)
  }, [])
  const loadCompanies = useCallback(async (key: string) => {
    const result = await api<{ companies: Company[] }>(`/api/business-groups/${key}/companies`)
    if (!result.ok) { setMessage({ tone: 'error', text: result.data.error ?? 'Could not load the companies.' }); return }
    setCompanies(result.data.companies)
    setChecked(new Set())
  }, [])
  useEffect(() => { void load() }, [load])
  useEffect(() => { void loadCompanies(selected); setPreview(null); setFile(null) }, [selected, loadCompanies])

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    return companies.filter((c) => !q || `${c.legalName} ${c.companyCode} ${c.pan ?? ''} ${c.cin ?? ''}`.toLowerCase().includes(q))
  }, [companies, query])

  async function refresh(text: string) {
    setMessage({ tone: 'ok', text })
    await Promise.all([load(), loadCompanies(selected)])
  }

  async function saveGroup() {
    if (!editing) return
    setBusy(true)
    const body = { name: editing.name, description: editing.description || undefined }
    const result = editing.id
      ? await api(`/api/business-groups/${editing.id}`, { method: 'PATCH', json: body })
      : await api<{ id: string }>('/api/business-groups', { method: 'POST', json: body })
    setBusy(false)
    if (!result.ok) { setMessage({ tone: 'error', text: result.data.error ?? 'The group was not saved.' }); return }
    const created = !editing.id ? (result.data as { id?: string }).id : null
    setEditing(null)
    await refresh(editing.id ? `Group renamed to “${editing.name}”.` : `Group “${editing.name}” created. Upload its Excel list or move companies into it.`)
    if (created) setSelected(created)
  }

  async function removeGroup(target: Group) {
    if (!window.confirm(`Delete the group “${target.name}”? Its ${target.companies} companies are not deleted; they move to “No group”.`)) return
    const result = await api(`/api/business-groups/${target.id}`, { method: 'DELETE' })
    if (!result.ok) { setMessage({ tone: 'error', text: result.data.error ?? 'The group was not deleted.' }); return }
    if (data?.active === target.id) setActiveGroup(null)
    setSelected(ALL)
    await refresh(`Group “${target.name}” deleted. Its companies are now in no group.`)
  }

  async function move() {
    if (!moveTo || !checked.size) return
    setBusy(true)
    const result = await api<{ moved: number }>(`/api/business-groups/${moveTo}/companies`, { method: 'PATCH', json: { companyIds: [...checked] } })
    setBusy(false)
    if (!result.ok) { setMessage({ tone: 'error', text: result.data.error ?? 'The companies were not moved.' }); return }
    await refresh(`${result.data.moved} compan${result.data.moved === 1 ? 'y' : 'ies'} moved to “${moveTo === UNGROUPED ? 'No group' : groupName(moveTo)}”.`)
    setMoveTo('')
  }

  async function upload(commit: boolean) {
    if (!group || !file) return
    setBusy(true)
    const form = new FormData()
    form.set('file', file)
    form.set('commit', commit ? '1' : '0')
    const result = await api<ImportResult>(`/api/business-groups/${group.id}/import`, { method: 'POST', body: form })
    setBusy(false)
    if (!result.ok) { setMessage({ tone: 'error', text: result.data.error ?? 'The file was not read.' }); setPreview(null); return }
    if (!commit) { setPreview(result.data); setMessage(null); return }
    setPreview(result.data)
    setFile(null)
    await refresh(`${result.data.summary.moved ?? 0} companies are now in “${group.name}”.${result.data.summary.notFound ? ` ${result.data.summary.notFound} row${result.data.summary.notFound === 1 ? '' : 's'} did not match a company.` : ''}`)
  }

  const allVisibleChecked = visible.length > 0 && visible.every((c) => checked.has(c.id))
  const tabClass = (key: string) => `flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs font-semibold ${selected === key ? 'bg-cyan-50 text-cyan-800 ring-1 ring-cyan-200' : 'text-slate-600 hover:bg-slate-50'}`

  return (
    <div className="mx-auto max-w-[1500px] px-4 py-7 sm:px-7 lg:px-9" data-company-groups>
      <div className="mb-6">
        <div className="mb-2 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.18em] text-primary"><span className="size-1.5 rounded-full bg-cyan-500" />Entity management</div>
        <h1 className="text-[28px] font-semibold tracking-[-0.04em] text-[#102d4b]">Company groups</h1>
        <p className="mt-1 max-w-3xl text-[13px] text-slate-500">
          Put the companies of your organisation into groups (for example one group per business house). Choose a group at the top of the portal:
          every company list and company dropdown then shows only that group&apos;s companies. Choose <b>All groups</b> to see every company.
        </p>
      </div>
      {message && <div className="mb-4"><Message tone={message.tone}>{message.text}</Message></div>}
      <div className="grid gap-5 lg:grid-cols-[300px_1fr]">
        <Card title="Groups" actions={<Can surface="Organisation records" action="add"><Button onClick={() => setEditing({ id: null, name: '', description: '' })}>New group</Button></Can>}>
          <div className="flex flex-col gap-1" role="list" aria-label="Groups">
            <button type="button" className={tabClass(ALL)} onClick={() => setSelected(ALL)}><span>All companies</span><span className="text-slate-400">{data?.total ?? 0}</span></button>
            {groups.map((g) => (
              <button key={g.id} type="button" role="listitem" data-group={g.name} className={tabClass(g.id)} onClick={() => setSelected(g.id)}>
                <span className="truncate">{g.name}<span className="ml-1 font-normal text-slate-400">{g.code}</span></span>
                <span className="text-slate-400">{g.companies}</span>
              </button>
            ))}
            <button type="button" className={tabClass(UNGROUPED)} onClick={() => setSelected(UNGROUPED)}><span>No group</span><span className="text-slate-400">{data?.ungrouped ?? 0}</span></button>
          </div>
          {editing && (
            <div className="mt-4 space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3" data-group-form>
              <p className="text-xs font-bold text-[#102d4b]">{editing.id ? 'Rename group' : 'New group'}</p>
              <Field label="Group name"><input aria-label="Group name" className={`${inputClass} w-full`} value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} maxLength={120} /></Field>
              <Field label="Description (optional)"><input aria-label="Group description" className={`${inputClass} w-full`} value={editing.description} onChange={(e) => setEditing({ ...editing, description: e.target.value })} maxLength={500} /></Field>
              <div className="flex gap-2"><Button disabled={busy || editing.name.trim().length < 2} onClick={() => void saveGroup()}>Save group</Button><Button variant="secondary" onClick={() => setEditing(null)}>Cancel</Button></div>
            </div>
          )}
        </Card>

        <div className="space-y-5">
          {group && (
            <Card title={<>{group.name} <span className="font-normal text-slate-400">· {group.code} · {group.companies} companies</span></>} actions={<>
              <Button variant="secondary" onClick={() => { setActiveGroup(group.id); window.location.reload() }} disabled={data?.active === group.id}>{data?.active === group.id ? 'Working in this group' : 'Work in this group'}</Button>
              <Can surface="Organisation records" action="edit"><Button variant="secondary" onClick={() => setEditing({ id: group.id, name: group.name, description: group.description ?? '' })}>Rename</Button></Can>
              <Can surface="Organisation records" action="delete"><Button variant="danger" onClick={() => void removeGroup(group)}>Delete group</Button></Can>
            </>}>
              {group.description && <p className="mb-3 text-xs text-slate-500">{group.description}</p>}
              <p className="text-xs text-slate-500">Updated {fmtDate(group.updatedAt)}.</p>
              <Can surface="Organisation records" action="import">
                <div className="mt-4 rounded-lg border border-dashed border-cyan-300 bg-cyan-50/40 p-4" data-group-upload>
                  <p className="text-sm font-bold text-[#102d4b]">Add companies from Excel</p>
                  <p className="mt-1 text-xs text-slate-500">
                    Upload an Excel or CSV list of companies. Each row needs one of: <b>Company code</b>, <b>Legal name</b> / <b>Company name</b>, <b>PAN</b>, <b>CIN</b> or <b>Group company code</b>.
                    Every company found is added to <b>{group.name}</b> (a company already in another group moves here). Companies not yet in the portal are listed; add them first in Import center → Company data migration.
                  </p>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <input key={group.id} aria-label="Group Excel file" type="file" accept=".xlsx,.xls,.csv" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setPreview(null) }} className="text-xs" />
                    <Button variant="secondary" disabled={!file || busy} onClick={() => void upload(false)}>Check file</Button>
                    <Button disabled={!file || busy || !preview || !preview.summary.found || preview.summary.moved !== undefined} onClick={() => void upload(true)}>Add {preview?.summary.found ?? ''} companies to this group</Button>
                    <button type="button" className="text-xs font-semibold text-cyan-700 underline" onClick={() => downloadCsv('group-companies-template.csv', [['Company code', 'Legal name', 'PAN', 'CIN']])}>Download template</button>
                  </div>
                  {preview && (
                    <div className="mt-4" data-group-preview>
                      <div className="mb-2 flex flex-wrap gap-2 text-xs">
                        <span className="rounded-md bg-white px-2 py-1 ring-1 ring-slate-200">Rows <b>{preview.summary.rows}</b></span>
                        <span className="rounded-md bg-emerald-50 px-2 py-1 text-emerald-800 ring-1 ring-emerald-200">Found <b>{preview.summary.found}</b></span>
                        <span className="rounded-md bg-white px-2 py-1 ring-1 ring-slate-200">Already in group <b>{preview.summary.alreadyInGroup}</b></span>
                        <span className="rounded-md bg-amber-50 px-2 py-1 text-amber-800 ring-1 ring-amber-200">From another group <b>{preview.summary.movedFromOtherGroup}</b></span>
                        <span className="rounded-md bg-rose-50 px-2 py-1 text-rose-800 ring-1 ring-rose-200">Not found <b>{preview.summary.notFound}</b></span>
                        {preview.summary.moved !== undefined && <span className="rounded-md bg-cyan-100 px-2 py-1 text-cyan-900">Added <b>{preview.summary.moved}</b></span>}
                      </div>
                      <div className="max-h-72 overflow-auto">
                        <Table head={['Row', 'In the file', 'Company', 'Matched by', 'Group now']} empty={!preview.rows.length}>
                          {preview.rows.slice(0, 500).map((row) => (
                            <tr key={`${row.sheet}-${row.row}`} className={row.companyId ? '' : 'bg-rose-50/50'}>
                              <Td>{row.sheet} · {row.row}</Td><Td>{row.text}</Td>
                              <Td>{row.legalName ?? <span className="text-rose-700">Not found</span>}</Td>
                              <Td>{row.how ? HOW[row.how] ?? row.how : '—'}</Td>
                              <Td>{row.companyId ? (preview.summary.moved !== undefined ? group.name : groupName(row.currentGroup)) : '—'}</Td>
                            </tr>
                          ))}
                        </Table>
                      </div>
                    </div>
                  )}
                </div>
              </Can>
            </Card>
          )}

          <Card title={selected === ALL ? 'All companies' : selected === UNGROUPED ? 'Companies in no group' : `Companies in ${group?.name ?? ''}`} actions={
            <Button variant="secondary" disabled={!visible.length} onClick={() => downloadCsv(`companies-${(group?.code ?? selected).toLowerCase()}.csv`, [['Company code', 'Legal name', 'PAN', 'CIN', 'Group'], ...visible.map((c) => [c.companyCode, c.legalName, c.pan ?? '', c.cin ?? '', groupName(c.businessGroupId)])])}>Download list</Button>
          }>
            <div className="mb-3 flex flex-wrap items-end gap-3">
              <Field label="Search company"><input aria-label="Search company" className={`${inputClass} w-72`} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name, code, PAN or CIN" /></Field>
              <Can surface="Organisation records" action="edit">
                <Field label={`Move ${checked.size} selected to`}>
                  <select aria-label="Move selected to" className={inputClass} value={moveTo} onChange={(e) => setMoveTo(e.target.value)}>
                    <option value="">Choose a group…</option>
                    {groups.filter((g) => g.id !== selected).map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                    {selected !== UNGROUPED && <option value={UNGROUPED}>No group (remove from group)</option>}
                  </select>
                </Field>
                <Button disabled={!checked.size || !moveTo || busy} onClick={() => void move()}>Move</Button>
              </Can>
              <p className="pb-2 text-xs text-slate-500">{visible.length} of {companies.length} companies shown.</p>
            </div>
            <div className="max-h-[560px] overflow-auto">
              <Table head={[<input key="all" type="checkbox" aria-label="Select all companies" checked={allVisibleChecked} onChange={() => setChecked(allVisibleChecked ? new Set() : new Set(visible.map((c) => c.id)))} />, 'Code', 'Company', 'PAN', 'CIN', 'Group', 'Status']} empty={!visible.length}>
                {visible.slice(0, 2000).map((c) => (
                  <tr key={c.id} data-company={c.legalName}>
                    <Td><input type="checkbox" aria-label={`Select ${c.legalName}`} checked={checked.has(c.id)} onChange={() => { const next = new Set(checked); if (next.has(c.id)) next.delete(c.id); else next.add(c.id); setChecked(next) }} /></Td>
                    <Td>{c.companyCode}</Td><Td className="font-medium text-[#102d4b]">{c.legalName}</Td><Td>{c.pan ?? '—'}</Td><Td>{c.cin ?? '—'}</Td>
                    <Td>{groupName(c.businessGroupId)}</Td><Td><Badge value={c.status} /></Td>
                  </tr>
                ))}
              </Table>
            </div>
          </Card>
        </div>
      </div>
    </div>
  )
}
