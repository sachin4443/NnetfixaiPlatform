'use client'

import { useEffect, useMemo, useState } from 'react'
import { GROUP_CHANGE_EVENT } from './group-switcher'

export type PickerCompany = { id: string; name: string; code?: string | null; groupId: string | null; detail?: string | null }
type Group = { id: string; name: string; companies: number }
type GroupsState = { groups: Group[]; active: string }

let cached: Promise<GroupsState> | null = null
function loadGroups(fresh = false): Promise<GroupsState> {
  if (!cached || fresh) {
    cached = fetch('/api/business-groups', { cache: 'no-store' })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => ({ groups: (data?.groups ?? []) as Group[], active: String(data?.active ?? '') }))
      .catch(() => ({ groups: [], active: '' }))
  }
  return cached
}

const UNGROUPED = '__ungrouped__'

/**
 * Group first, then company. The company list shows only the companies of the
 * chosen group; the group starts at the one chosen in the header (or the
 * group of the company already selected). With no groups defined, only the
 * company list is shown.
 */
export function GroupCompanySelect({
  companies, value, onChange, allLabel, required, selectClass, labelClass, groupLabel = 'Group', companyLabel = 'Company', layout = 'row', disabled,
}: {
  companies: PickerCompany[]
  value: string
  onChange: (companyId: string) => void
  /** Text of the "no company" option, e.g. "All companies". Omit to force a choice. */
  allLabel?: string
  required?: boolean
  selectClass: string
  labelClass?: string
  groupLabel?: string
  companyLabel?: string
  layout?: 'row' | 'stack'
  disabled?: boolean
}) {
  const [state, setState] = useState<GroupsState | null>(null)
  const [group, setGroup] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    void loadGroups().then((loaded) => { if (alive) setState(loaded) })
    const follow = () => { void loadGroups(true).then((loaded) => { if (alive) { setState(loaded); setGroup(loaded.active || '') } }) }
    window.addEventListener(GROUP_CHANGE_EVENT, follow)
    return () => { alive = false; window.removeEventListener(GROUP_CHANGE_EVENT, follow) }
  }, [])

  // Start at the selected company's group, else the header's group.
  useEffect(() => {
    if (!state || group !== null) return
    const current = companies.find((company) => company.id === value)
    if (current) setGroup(current.groupId ?? UNGROUPED)
    else setGroup(state.active || '')
  }, [state, group, companies, value])

  const hasUngrouped = companies.some((company) => !company.groupId)
  const visible = useMemo(() => {
    if (!group) return companies
    if (group === UNGROUPED) return companies.filter((company) => !company.groupId)
    return companies.filter((company) => company.groupId === group)
  }, [companies, group])

  const changeGroup = (next: string) => {
    setGroup(next)
    // A company outside the new group is cleared rather than kept hidden.
    const current = companies.find((company) => company.id === value)
    const stillVisible = current && (!next || (next === UNGROUPED ? !current.groupId : current.groupId === next))
    if (!stillVisible) onChange(next && !allLabel && visibleFor(next).length === 1 ? visibleFor(next)[0]!.id : '')
  }
  const visibleFor = (next: string) => (next === UNGROUPED ? companies.filter((company) => !company.groupId) : companies.filter((company) => company.groupId === next))

  const groups = state?.groups ?? []
  const wrap = layout === 'row' ? 'grid gap-3 sm:grid-cols-2' : 'flex flex-col gap-3'
  const label = labelClass ?? 'flex flex-col gap-1.5 text-xs font-semibold text-slate-600'

  return (
    <div className={wrap}>
      {groups.length > 0 && (
        <label className={label}>
          {groupLabel}{required ? ' *' : ''}
          <select aria-label={groupLabel} data-group-select value={group ?? ''} onChange={(event) => changeGroup(event.target.value)} className={selectClass} disabled={disabled}>
            <option value="">All groups</option>
            {groups.map((item) => <option key={item.id} value={item.id}>{item.name} ({item.companies})</option>)}
            {hasUngrouped && <option value={UNGROUPED}>Companies in no group</option>}
          </select>
        </label>
      )}
      <label className={label}>
        {companyLabel}{required ? ' *' : ''}
        <select aria-label={companyLabel} data-company-select value={value} onChange={(event) => onChange(event.target.value)} className={selectClass} disabled={disabled}>
          <option value="">{allLabel ?? (visible.length ? 'Choose company' : 'No company in this group')}</option>
          {visible.map((company) => (
            <option key={company.id} value={company.id}>{company.name}{company.code ? ` · ${company.code}` : ''}{company.detail ? ` · ${company.detail}` : ''}</option>
          ))}
        </select>
      </label>
    </div>
  )
}
