import { pool } from '@/lib/db/index'
import { detectTally, fetchLedgers, fetchVouchers, TallyError, type TallyTarget } from './client'

export type ConnectionRow = {
  id: string; owner_user_id: string; name: string; host: string; port: number; tally_company: string; request_style: 'collection' | 'legacy' | null
  sync_from: string | null; product: string | null
}

export function targetOf(connection: ConnectionRow): TallyTarget {
  return { host: connection.host, port: connection.port, company: connection.tally_company || undefined, style: connection.request_style }
}

/** Test: edition, request style and open companies; saved on the connection. */
export async function testConnection(connection: ConnectionRow) {
  try {
    const result = await detectTally(targetOf(connection))
    const companyKnown = !connection.tally_company || result.companies.some((name) => name.toLowerCase() === connection.tally_company.toLowerCase())
    const message = companyKnown
      ? `${result.product} answered (${result.version}). Companies open: ${result.companies.join(', ') || 'none listed'}.`
      : `${result.product} answered, but company "${connection.tally_company}" is not open in Tally. Open: ${result.companies.join(', ') || 'none'}.`
    await pool.query(
      `UPDATE tally_connections SET product = $2, product_version = $3, request_style = $4, last_tested_at = now(), last_test_ok = $5, last_test_message = $6, updated_at = now() WHERE id = $1`,
      [connection.id, result.product, result.version, result.style, companyKnown, message])
    return { ok: companyKnown, message, ...result }
  } catch (error) {
    const message = error instanceof TallyError ? error.message : `Unexpected error: ${(error as Error).message}`
    await pool.query(`UPDATE tally_connections SET last_tested_at = now(), last_test_ok = false, last_test_message = $2, updated_at = now() WHERE id = $1`, [connection.id, message])
    return { ok: false, message }
  }
}

/**
 * Pulls ledgers and/or vouchers into this organisation's database. Rows are
 * matched on Tally's GUID, so running the sync again updates instead of
 * duplicating. Each run is recorded with counts or the error.
 */
export async function runSync(connection: ConnectionRow, kind: 'ledgers' | 'vouchers' | 'all', from: string, to: string, actorEmail: string) {
  const { rows: [run] } = await pool.query<{ id: string }>(
    `INSERT INTO tally_sync_runs (connection_id, kind, status, from_date, to_date, started_by) VALUES ($1, $2, 'running', $3, $4, $5) RETURNING id`,
    [connection.id, kind, from, to, actorEmail])
  let ledgers = 0
  let vouchers = 0
  try {
    let target = targetOf(connection)
    if (!target.style) {
      const detected = await detectTally(target)
      target = { ...target, style: detected.style }
      await pool.query('UPDATE tally_connections SET product = $2, product_version = $3, request_style = $4 WHERE id = $1', [connection.id, detected.product, detected.version, detected.style])
    }
    if (kind !== 'vouchers') {
      for (const ledger of await fetchLedgers(target)) {
        await pool.query(
          `INSERT INTO tally_ledgers (connection_id, guid, name, parent, gstin, opening_balance, closing_balance, alter_id, synced_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now())
           ON CONFLICT (connection_id, guid) DO UPDATE SET name = EXCLUDED.name, parent = EXCLUDED.parent, gstin = EXCLUDED.gstin,
             opening_balance = EXCLUDED.opening_balance, closing_balance = EXCLUDED.closing_balance, alter_id = EXCLUDED.alter_id, synced_at = now()`,
          [connection.id, ledger.guid, ledger.name, ledger.parent, ledger.gstin, ledger.openingBalance, ledger.closingBalance, ledger.alterId])
        ledgers++
      }
    }
    if (kind !== 'ledgers') {
      for (const voucher of await fetchVouchers(target, from, to)) {
        await pool.query(
          `INSERT INTO tally_vouchers (connection_id, guid, voucher_date, voucher_type, voucher_number, party_ledger, amount, narration, entries, is_cancelled, alter_id, synced_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, now())
           ON CONFLICT (connection_id, guid) DO UPDATE SET voucher_date = EXCLUDED.voucher_date, voucher_type = EXCLUDED.voucher_type, voucher_number = EXCLUDED.voucher_number,
             party_ledger = EXCLUDED.party_ledger, amount = EXCLUDED.amount, narration = EXCLUDED.narration, entries = EXCLUDED.entries,
             is_cancelled = EXCLUDED.is_cancelled, alter_id = EXCLUDED.alter_id, synced_at = now()`,
          [connection.id, voucher.guid, voucher.date, voucher.type, voucher.number, voucher.party, voucher.amount, voucher.narration, JSON.stringify(voucher.entries), voucher.cancelled, voucher.alterId])
        vouchers++
      }
    }
    await pool.query(`UPDATE tally_sync_runs SET status = 'success', ledgers_upserted = $2, vouchers_upserted = $3, finished_at = now() WHERE id = $1`, [run.id, ledgers, vouchers])
    await pool.query('UPDATE tally_connections SET last_synced_at = now(), updated_at = now() WHERE id = $1', [connection.id])
    return { ok: true as const, runId: run.id, ledgers, vouchers }
  } catch (error) {
    const message = error instanceof TallyError ? error.message : `Unexpected error: ${(error as Error).message}`
    await pool.query(`UPDATE tally_sync_runs SET status = 'failed', ledgers_upserted = $2, vouchers_upserted = $3, error = $4, finished_at = now() WHERE id = $1`, [run.id, ledgers, vouchers, message.slice(0, 2000)])
    return { ok: false as const, runId: run.id, ledgers, vouchers, error: message }
  }
}
