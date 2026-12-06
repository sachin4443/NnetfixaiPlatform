import 'server-only'
import { pool } from '@/lib/db/index'
import { mask } from '@/lib/finance-engine'

export type BookVoucher = { date: string; vno: string; amount: string; party: string; ledger: string; ref: string; fy: string }

const fyOf = (iso: string) => {
  const [y, m] = iso.split('-').map(Number)
  const start = m >= 4 ? y : y - 1
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`
}

/**
 * Receipt and payment vouchers synced from Tally (Integrations → Tally) for
 * the Tally connections linked to this company, in the shape of the finance
 * voucher import, so "Run reconciliation" can match bank lines against the
 * books without a separate voucher file. Receipts are money in (+), payments
 * money out (−); cancelled vouchers and other voucher types are left out.
 */
export async function tallyVouchersFor(owner: string, companyId: string, fy?: string): Promise<BookVoucher[]> {
  const exists = await pool.query(`SELECT to_regclass('public.tally_vouchers') AS t`)
  if (!exists.rows[0]?.t) return []
  const { rows } = await pool.query<{ guid: string; date: string; type: string; number: string | null; party: string | null; amount: string; narration: string | null }>(
    `SELECT v.guid, to_char(v.voucher_date, 'YYYY-MM-DD') AS date, v.voucher_type AS type, v.voucher_number AS number,
            v.party_ledger AS party, abs(v.amount)::text AS amount, v.narration
     FROM tally_vouchers v JOIN tally_connections c ON c.id = v.connection_id
     WHERE c.owner_user_id = $1 AND c.company_id = $2 AND NOT v.is_cancelled AND v.voucher_date IS NOT NULL
       AND v.amount IS NOT NULL AND v.amount <> 0 AND lower(v.voucher_type) ~ '(receipt|payment)'
     ORDER BY v.voucher_date LIMIT 20000`, [owner, companyId])
  return rows
    .map((row) => {
      const out = /receipt/i.test(row.type) ? 1 : -1
      const number = (row.number || row.guid.slice(-8)).slice(0, 100)
      return {
        date: row.date,
        vno: `TALLY ${row.type.slice(0, 3).toUpperCase()} ${number}`.slice(0, 120),
        amount: (out * Number(row.amount)).toFixed(2),
        party: mask(row.party || row.type).slice(0, 120),
        ledger: mask(row.type).slice(0, 120),
        ref: mask(`${number} ${row.narration ?? ''}`.trim()).slice(0, 120),
        fy: fyOf(row.date),
      }
    })
    .filter((v) => !fy || v.fy === fy)
}
