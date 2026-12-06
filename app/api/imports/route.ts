import { NextResponse } from 'next/server'
import { pool } from '@/lib/db/index'
import { withTenant } from '@/lib/db/tenant-context'
import { apiAuthError, requireApiUser } from '@/lib/require-api-user'
import { allowedTypes, describe } from '@/lib/imports/api'

export const dynamic = 'force-dynamic'

/** Import types the user may import, and the organisation's import history (for those types). */
async function handleGET(request: Request) {
  const user = await requireApiUser(request)
  if (!user) return apiAuthError(request)
  const types = allowedTypes(user)
  const { rows: history } = await pool.query(
    `SELECT id, import_type AS "type", file_name AS "fileName", status, mode, total_rows AS "total", valid_rows AS "valid", error_rows AS "errors",
       imported_rows AS "imported", failure, created_by AS "createdBy", created_at AS "createdAt", completed_at AS "completedAt"
     FROM data_import_batches WHERE owner_user_id = $1 AND import_type = ANY($2::text[]) ORDER BY created_at DESC LIMIT 100`,
    [user.id, types.map((t) => t.key)])
  return NextResponse.json({ types: types.map(describe), history })
}

export const GET = withTenant(handleGET)
