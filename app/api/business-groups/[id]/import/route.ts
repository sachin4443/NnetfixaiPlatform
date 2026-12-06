import { NextResponse } from 'next/server'
import { createRequire } from 'node:module'
import { z } from 'zod'
import { platformAudit } from '@/lib/db/master'
import { withTenant } from '@/lib/db/tenant-context'
import { matchCompanyList, moveCompanies } from '@/lib/groups/business-groups'
import { groupFailed } from '@/lib/groups/business-groups'
import { pool } from '@/lib/db/index'
import { apiAuthError, requireApiUser } from '@/lib/require-api-user'

export const dynamic = 'force-dynamic'
type Params = { params: Promise<{ id: string }> }
const XLSX = createRequire(`${process.cwd()}/package.json`)('xlsx') as typeof import('xlsx')

/**
 * Add the companies listed in an Excel / CSV file to this group.
 * commit=0 shows which rows were found (nothing changes); commit=1 moves the
 * found companies into the group. Rows naming no company of this organisation
 * are reported: create those companies first (Import center → Company data
 * migration, which can add them to this group directly).
 */
async function handlePOST(request: Request, { params }: Params) {
  const user = await requireApiUser(request)
  if (!user) return apiAuthError(request)
  const { id } = await params
  if (!z.string().uuid().safeParse(id).success) return NextResponse.json({ error: 'Group not found.' }, { status: 404 })
  const form = await request.formData().catch(() => null)
  const file = form?.get('file')
  if (!(file instanceof File) || !file.size) return NextResponse.json({ error: 'Choose an Excel or CSV file.' }, { status: 400 })
  if (file.size > 10_000_000) return NextResponse.json({ error: 'The file is larger than 10 MB.' }, { status: 413 })
  if (!/\.(xlsx|xls|csv)$/i.test(file.name)) return NextResponse.json({ error: 'Use an Excel (.xlsx, .xls) or CSV file.' }, { status: 400 })
  try {
    const { rows: [group] } = await pool.query<{ name: string }>('SELECT name FROM business_groups WHERE id = $1 AND owner_user_id = $2', [id, user.id])
    if (!group) return NextResponse.json({ error: 'Group not found.' }, { status: 404 })
    let book: import('xlsx').WorkBook
    try {
      book = XLSX.read(Buffer.from(await file.arrayBuffer()), { type: 'buffer', cellDates: false })
    } catch {
      return NextResponse.json({ error: 'The file could not be read as Excel or CSV.' }, { status: 400 })
    }
    const sheets = book.SheetNames.map((name) => ({ name, rows: XLSX.utils.sheet_to_json<unknown[]>(book.Sheets[name], { header: 1, raw: false, defval: '' }) }))
    const { rows, readSheets } = await matchCompanyList(user.id, sheets)
    if (!readSheets) return NextResponse.json({ error: 'No sheet has a Company code, Legal name / Company name, PAN, CIN or Group company code column.' }, { status: 400 })
    const found = [...new Set(rows.filter((r) => r.companyId).map((r) => r.companyId!))]
    const already = new Set(rows.filter((r) => r.companyId && r.currentGroup === id).map((r) => r.companyId!))
    const fromOther = new Set(rows.filter((r) => r.companyId && r.currentGroup && r.currentGroup !== id).map((r) => r.companyId!))
    const summary = { rows: rows.length, found: found.length, alreadyInGroup: already.size, movedFromOtherGroup: fromOther.size, notFound: rows.filter((r) => !r.companyId).length }
    if (form?.get('commit') !== '1') return NextResponse.json({ group: group.name, summary, rows: rows.slice(0, 2000) })
    const moved = found.length ? await moveCompanies(user.id, found, id) : 0
    await platformAudit({ actorUserId: user.actorId, actorEmail: user.email, action: 'business_group_import', organizationId: user.organization?.id ?? null, target: group.name, detail: { ...summary, file: file.name.slice(0, 120) } })
    return NextResponse.json({ group: group.name, summary: { ...summary, moved }, rows: rows.slice(0, 2000) })
  } catch (error) {
    return groupFailed(error)
  }
}

export const POST = withTenant(handlePOST)
