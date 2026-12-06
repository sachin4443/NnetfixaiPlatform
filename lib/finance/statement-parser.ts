/**
 * Reads bank statement lines from the text of a PDF e-statement (the text
 * layer the bank's net-banking export contains), without any outside service.
 *
 * Handles the usual Indian layouts: a transaction starts with a date
 * (02/04/2026, 02-04-26, 02 Apr 2026, 02-APR-2026, 2026-04-02); the narration
 * may wrap over several lines; the row ends with the amount and the running
 * balance (withdrawal and deposit in separate columns, or one amount with
 * Dr / Cr). Whether a row is a withdrawal or a deposit is taken, in order, from
 * the change of the running balance, a Dr / Cr mark, then words in the
 * narration; rows decided by words alone are reported as warnings.
 */

export type ParsedLine = { date: string; narration: string; amount: string; balance: string | null }
export type ParsedStatement = {
  rows: ParsedLine[]
  openingBalance: string | null
  closingBalance: string | null
  /** Rows whose running balance agrees with the previous row. */
  balanceChecked: number
  warnings: string[]
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
}
const DATE_AT_START = [
  /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})\b/,
  /^(\d{1,2})[\s-]([A-Za-z]{3,9})[\s,-]*(\d{4}|\d{2})\b/,
  /^(\d{4})-(\d{2})-(\d{2})\b/,
]
// Money always has two decimals in a statement; this keeps cheque and reference numbers out.
const AMOUNT = /(?<![\w.,/-])(\d{1,3}(?:,\d{2,3})+\.\d{2}|\d+\.\d{2})(?:\s*(Dr|Cr|DR|CR|dr|cr)\.?)?(?![\w.])/g
const STOP = /^(page\s*\d+|--\s*\d+\s*of\s*\d+\s*--|date\b.*\b(narration|description|particulars|details)\b|closing balance|opening balance|statement (of|summary)|total\b|grand total|\*+|this is a (computer|system) generated)/i
const OPENING = /opening\s+balance[^\d-]*(-?[\d,]+\.\d{2})\s*(dr|cr)?/i
const CLOSING = /closing\s+balance[^\d-]*(-?[\d,]+\.\d{2})\s*(dr|cr)?/i
const DEBIT_WORDS = /\b(dr|debit|withdrawal|wdl|atm|paid|chq paid|charges?|fee|purchase|pos|to\s+transfer|transfer to|payment|bill|emi|tds|gst|salary|tax)\b|\/dr\/|-dr-|\bdr-/i
const CREDIT_WORDS = /\b(cr|credit|deposit|received|interest credit|refund|reversal|transfer from|by\s+transfer|by\s+clg|dividend)\b|\/cr\/|-cr-|\bcr-/i

const money = (text: string) => Number(text.replace(/,/g, ''))
const pad = (n: number) => String(n).padStart(2, '0')

export function parseDateAtStart(text: string): { iso: string; length: number } | null {
  for (const [index, pattern] of DATE_AT_START.entries()) {
    const m = text.match(pattern)
    if (!m) continue
    let day: number, month: number, year: number
    if (index === 2) [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])]
    else {
      day = Number(m[1])
      month = index === 1 ? MONTHS[m[2].slice(0, 4).toLowerCase()] ?? MONTHS[m[2].slice(0, 3).toLowerCase()] ?? 0 : Number(m[2])
      year = Number(m[3])
      if (year < 100) year += 2000
    }
    const check = new Date(Date.UTC(year, month - 1, day))
    if (!month || check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) continue
    return { iso: `${year}-${pad(month)}-${pad(day)}`, length: m[0].length }
  }
  return null
}

type Raw = { date: string; text: string }

/** Groups the text into transactions: a dated line plus its wrapped continuation lines. */
function group(text: string): { raws: Raw[]; opening: number | null; closing: number | null } {
  const raws: Raw[] = []
  let opening: number | null = null
  let closing: number | null = null
  let current: Raw | null = null
  let continuation = 0
  for (const rawLine of text.replace(/\r/g, '').split('\n')) {
    const line = rawLine.replace(/\t/g, ' ').replace(/\s{2,}/g, ' ').trim()
    if (!line) continue
    const open = line.match(OPENING)
    if (open && opening === null) opening = money(open[1]) * (open[2]?.toLowerCase() === 'dr' ? -1 : 1)
    const close = line.match(CLOSING)
    if (close) closing = money(close[1]) * (close[2]?.toLowerCase() === 'dr' ? -1 : 1)
    const date = parseDateAtStart(line)
    if (date) {
      let rest = line.slice(date.length).trim()
      // A value date right after the transaction date is dropped.
      const valueDate = parseDateAtStart(rest)
      if (valueDate) rest = rest.slice(valueDate.length).trim()
      current = { date: date.iso, text: rest }
      raws.push(current)
      continuation = 0
      continue
    }
    if (STOP.test(line)) { current = null; continue }
    // Wrapped narration / amounts of the open transaction (a few lines at most).
    if (current && continuation < 4) {
      current.text += ` ${line}`
      continuation += 1
    }
  }
  return { raws, opening, closing }
}

export function parseStatementText(text: string, limit = 5000): ParsedStatement {
  const { raws, opening, closing } = group(text)
  const warnings: string[] = []
  type Work = { date: string; narration: string; value: number; sign: number; balance: number | null; how: 'balance' | 'mark' | 'columns' | 'words' | 'none' }
  const work: Work[] = []
  let skipped = 0
  for (const raw of raws) {
    const found = [...raw.text.matchAll(AMOUNT)]
    if (!found.length) { skipped += 1; continue }
    const narration = raw.text.slice(0, found[0].index).replace(/\s{2,}/g, ' ').replace(/[\s|:-]+$/, '').trim()
    let value: number
    let sign = 0
    let balance: number | null = null
    let how: Work['how'] = 'none'
    const mark = (m: RegExpMatchArray) => (m[2] ? (m[2].toLowerCase() === 'dr' ? -1 : 1) : 0)
    if (found.length >= 3) {
      // Withdrawal, deposit and balance all printed (one of the first two usually 0.00).
      const [w, d, b] = found.slice(-3)
      balance = money(b[1]) * (mark(b) || 1)
      if (money(w[1]) && !money(d[1])) { value = money(w[1]); sign = -1; how = 'columns' }
      else if (money(d[1]) && !money(w[1])) { value = money(d[1]); sign = 1; how = 'columns' }
      else { value = money(found.at(-2)![1]); sign = mark(found.at(-2)!) }
    } else if (found.length === 2) {
      value = money(found[0][1])
      sign = mark(found[0])
      if (sign) how = 'mark'
      balance = money(found[1][1]) * (mark(found[1]) === -1 ? -1 : 1)
    } else {
      value = money(found[0][1])
      sign = mark(found[0])
      if (sign) how = 'mark'
    }
    if (!value) { skipped += 1; continue }
    work.push({ date: raw.date, narration: narration || '(no narration)', value, sign, balance, how })
  }

  // Running balance decides the direction wherever two balances are known.
  let previous = opening
  let checked = 0
  for (const row of work) {
    if (row.balance !== null && previous !== null) {
      const diff = Math.round((row.balance - previous) * 100) / 100
      if (Math.abs(Math.abs(diff) - row.value) < 0.011) {
        const byBalance = Math.sign(diff)
        if (row.how === 'columns' || row.how === 'mark') { if (byBalance === row.sign) checked += 1 }
        else { row.sign = byBalance; row.how = 'balance'; checked += 1 }
      }
    }
    if (row.balance !== null) previous = row.balance
  }
  let guessed = 0
  for (const row of work) {
    if (row.sign) continue
    const debit = DEBIT_WORDS.test(row.narration)
    const credit = CREDIT_WORDS.test(row.narration)
    row.sign = credit && !debit ? 1 : -1
    row.how = 'words'
    guessed += 1
  }
  if (guessed) warnings.push(`${guessed} line${guessed === 1 ? '' : 's'}: withdrawal or deposit was read from the narration words (no running balance to check). Check ${guessed === 1 ? 'it' : 'them'} against the PDF.`)
  if (skipped) warnings.push(`${skipped} dated line${skipped === 1 ? '' : 's'} without an amount ${skipped === 1 ? 'was' : 'were'} left out.`)
  if (work.length > limit) warnings.push(`Only the first ${limit} lines are read.`)
  const last = [...work].reverse().find((row) => row.balance !== null)
  if (closing !== null && last?.balance !== undefined && last.balance !== null && Math.abs(closing - last.balance) > 0.011) {
    warnings.push(`The closing balance printed on the statement (${closing.toFixed(2)}) does not equal the last line's balance (${last.balance.toFixed(2)}). Some lines may be missing.`)
  }
  return {
    rows: work.slice(0, limit).map((row) => ({ date: row.date, narration: row.narration.slice(0, 600), amount: (row.sign * row.value).toFixed(2), balance: row.balance === null ? null : row.balance.toFixed(2) })),
    openingBalance: opening === null ? null : opening.toFixed(2),
    closingBalance: closing === null ? null : closing.toFixed(2),
    balanceChecked: checked,
    warnings,
  }
}
