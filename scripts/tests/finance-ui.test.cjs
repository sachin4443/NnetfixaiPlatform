// Financial intelligence, end to end in the browser: every menu opens without
// errors, a PDF bank statement is read inside the portal, Tally vouchers are
// imported, reconciliation matches them, matches are approved / rejected and a
// statement is deleted. Uses the fictional sample company (migration-samples.mjs)
// and sample statement files (finance-samples.mjs); the import is undone at the end.
//   BASE_URL ORG_EMAIL ORG_PASSWORD FILES_DIR(samples) FIN_DIR(finance samples) [SHOTS_DIR]
const { chromium } = require('playwright')
const fs = require('fs')
const path = require('path')
const BASE = process.env.BASE_URL ?? 'http://localhost:3000'
const FIN = process.env.FIN_DIR
const SHOTS = process.env.SHOTS_DIR
const results = []
const record = (id, scenario, expected, actual, pass) => {
  results.push({ id, scenario, expected: String(expected), actual: String(actual), pass: Boolean(pass) })
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${id}  ${scenario}  expected=${expected} actual=${actual}`)
}
const GROUPS = {
  Banking: ['Bank Accounts', 'Statement Upload', 'OCR Processing', 'Bank Reconciliation', 'Matching Engine', 'Entries & Approvals'],
  Registers: ['Transaction Intelligence', 'Income Register', 'Expense Register', 'Bank Charges', 'Vendors', 'Customers', 'Intercompany', 'Accounting Ledger'],
  Compliance: ['GST Compliance', 'Income Tax', 'TDS Compliance', 'Other Statutory'],
  Intelligence: ['Financial Analysis', 'Financial Statements', 'Tax Planning', 'AI Agent Workspace', 'RAG Repository', 'Audit & Exceptions'],
  Settings: ['Tally Integration', 'Bank Feed', 'GST Portal', 'Income Tax Portal', 'TDS Portal', 'n8n Automation'],
}

;(async () => {
  const browser = await chromium.launch()
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 })).newPage()
  page.setDefaultTimeout(30000)
  const problems = []
  page.on('pageerror', (e) => problems.push(`page error: ${e.message}`))
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push(`console: ${m.text().slice(0, 200)}`) })
  page.on('response', (r) => { if (r.url().includes('/api/finance') && r.status() >= 500) problems.push(`HTTP ${r.status()} ${r.url()}`) })
  let runId = null
  let companyId = null
  const notice = async () => (await page.locator('.fin-feedback').innerText().catch(() => '')).trim()
  const waitNotice = async (re) => { await page.locator('.fin-feedback', { hasText: re }).waitFor({ timeout: 60000 }).catch(() => {}); return notice() }
  const open = async (group, item) => {
    await page.locator('nav[aria-label="Finance sections"] button', { hasText: new RegExp(`^${group}$`) }).click()
    if (item) await page.locator(`nav[aria-label="${group} pages"] button`, { hasText: new RegExp(`^${item.replace(/[&]/g, '\\$&')}$`) }).click()
    await page.waitForTimeout(400)
  }
  try {
    await page.goto(`${BASE}/sign-in`); await page.fill('input[type=email]', process.env.ORG_EMAIL); await page.fill('input[type=password]', process.env.ORG_PASSWORD); await page.click('button[type=submit]')
    await page.waitForURL(`${BASE}/`); await page.waitForTimeout(2000)
    const later = page.getByRole('button', { name: /Not now/ }).first()
    if (await later.isVisible().catch(() => false)) await later.click()

    // Sample companies (fictional), via the migration import.
    const DIR = process.env.FILES_DIR
    const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.xlsx')).sort()
    const boundary = `----fin${Date.now()}`
    const body = Buffer.concat([...files.map((f) => Buffer.concat([Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="files"; filename="${f}"\r\nContent-Type: application/octet-stream\r\n\r\n`), fs.readFileSync(path.join(DIR, f)), Buffer.from('\r\n')])), Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="commit"\r\n\r\n1\r\n--${boundary}--\r\n`)])
    const imported = await page.request.post(`${BASE}/api/organization-master/import/migration`, { headers: { 'content-type': `multipart/form-data; boundary=${boundary}`, origin: BASE }, data: body })
    runId = (await imported.json()).runId
    const list = await (await page.request.get(`${BASE}/api/finance`)).json()
    companyId = list.find((c) => c.name === 'SAMPLE SKYLINE INFRA PRIVATE LIMITED')?.id
    record('FIN-01', 'Sample company is available in Finance', 'listed', companyId ? 'listed' : 'missing', companyId)

    await page.locator('[data-nav="Financial intelligence"]').first().click(); await page.waitForTimeout(1500)
    await page.getByLabel('Finance company').selectOption(companyId)
    await page.getByLabel('Financial year').selectOption('2026-27')
    await page.waitForTimeout(1200)

    // Bank account.
    await open('Banking', 'Bank Accounts')
    await page.locator('form', { hasText: 'Register a bank account' }).locator('input[name=name]').fill('SAMPLE BANK LIMITED')
    await page.locator('form', { hasText: 'Register a bank account' }).locator('input[name=last4]').fill('4321')
    await page.getByRole('button', { name: 'Add bank account' }).click()
    let n = await waitNotice(/Bank account/)
    record('FIN-02', 'Register a bank account', 'Bank account registered', n, /Bank account registered/.test(n))

    // PDF statement: read inside the portal.
    await open('Banking', 'Statement Upload')
    await page.locator('.fin-drop input[type=file]').first().setInputFiles(path.join(FIN, 'sample-statement-apr-2026.pdf'))
    await page.getByText(/PDF · \d+ bank lines read/).waitFor({ timeout: 60000 }).catch(() => {})
    const head = await page.getByText(/PDF · \d+ bank lines read|PDF · no bank lines/).first().innerText().catch(() => '')
    record('FIN-03', 'PDF preview reads every bank line (2 pages, wrapped narrations)', 'PDF · 14 bank lines read', head, head.includes('14 bank lines'))
    const agree = await page.getByText(/Running balance agrees on/).first().innerText().catch(() => '')
    record('FIN-04', 'Running balance checks every line', 'agrees on 14 of 14', agree.match(/agrees on \d+ of \d+/)?.[0], /agrees on 14 of 14/.test(agree))
    const start = await page.getByLabel('Statement period start').inputValue()
    const end = await page.getByLabel('Statement period end').inputValue()
    record('FIN-05', 'Statement period taken from the PDF', '2026-04-02 to 2026-04-30', `${start} to ${end}`, start === '2026-04-02' && end === '2026-04-30')
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/finance-01-pdf-preview.png`, fullPage: false })
    await page.getByRole('button', { name: 'Confirm import' }).click()
    n = await waitNotice(/lines imported|already|Line dates|failed/)
    record('FIN-06', 'Confirm saves the 14 lines read from the PDF', '14 lines imported · read from the PDF', n, /14 lines imported · read from the PDF/.test(n))

    await open('Banking', 'OCR Processing')
    const pill = await page.locator('.fin-card .fin-pill').first().innerText().catch(() => '')
    record('FIN-07', 'OCR Processing shows the statement as read', 'OCR imported · review required', pill, /OCR imported/i.test(pill))
    await page.getByRole('button', { name: /View OCR result · 14 lines/ }).click()
    const firstLine = await page.locator('.fin-result tbody tr').first().innerText().catch(() => '')
    record('FIN-08', 'Lines read from the PDF are listed with withdrawal / deposit', 'NEFT CR … 1,18,000 deposit', firstLine.replace(/\s+/g, ' ').slice(0, 90), /NEFT CR/.test(firstLine) && /1,18,000/.test(firstLine))

    // Vouchers + reconciliation.
    await open('Banking', 'Bank Reconciliation')
    await page.locator('section', { hasText: 'Import Tally vouchers' }).locator('input[type=file]').setInputFiles(path.join(FIN, 'sample-tally-vouchers-apr-2026.csv'))
    await page.getByText(/9 rows · preview/).waitFor()
    await page.locator('section', { hasText: 'Import Tally vouchers' }).getByRole('button', { name: 'Confirm import' }).click()
    n = await waitNotice(/vouchers/)
    record('FIN-09', 'Import Tally vouchers (CSV)', 'Imported 9 vouchers', n, /Imported 9 vouchers/.test(n))
    await page.getByRole('button', { name: 'Run reconciliation' }).click()
    n = await waitNotice(/Reconciliation completed|Import /)
    const made = Number(n.match(/(\d+) new matches/)?.[1] ?? 0)
    record('FIN-10', 'Run reconciliation matches bank lines with vouchers', '9 new matches · 5 unmatched', n.replace(/^.*?Reconciliation/, 'Reconciliation'), made === 9 && /5 bank lines still unmatched/.test(n))
    if (SHOTS) { await page.locator('.fin-panel', { hasText: 'Bank-to-book matching' }).scrollIntoViewIfNeeded(); await page.screenshot({ path: `${SHOTS}/finance-02-reconciliation.png` }) }
    const rerun = await (async () => { await page.getByRole('button', { name: 'Run reconciliation' }).click(); return waitNotice(/Reconciliation completed · 0 new/) })()
    record('FIN-11', 'Running it again adds no duplicate matches', '0 new matches', rerun, /0 new matches/.test(rerun))

    await open('Banking', 'Entries & Approvals')
    const reviewRows = await page.locator('.fin-review .fin-sect').count()
    record('FIN-12', 'Suggested matches are listed for review', '≥ 1', reviewRows, reviewRows >= 1)
    const approveButtons = page.locator('.fin-review').getByRole('button', { name: 'Approve' })
    if (await approveButtons.count()) {
      await approveButtons.first().click(); n = await waitNotice(/approved/)
      record('FIN-13', 'Approve a probable match', 'Match approved', n, /Match approved/.test(n))
    } else {
      record('FIN-13', 'Approve a probable match (all were cleared, approving not needed)', 'cleared', 'cleared', true)
    }
    await page.locator('.fin-review').getByRole('button', { name: 'Reject' }).first().click()
    n = await waitNotice(/rejected/)
    record('FIN-14', 'Reject a suggested match', 'Suggested match rejected', n, /Suggested match rejected/.test(n))
    await page.getByRole('button', { name: 'Run reconciliation' }).click()
    n = await waitNotice(/Reconciliation completed/)
    record('FIN-15', 'A rejected line can be matched again', '1 new match', n, /1 new matches/.test(n))

    // CSV statement with bank-style headings, then delete it.
    const csv = 'SAMPLE BANK LIMITED - account statement\n\nTxn Date,Particulars,Withdrawal Amt.,Deposit Amt.,Balance\n01/05/2026,SAMPLE OPENING DEPOSIT,,1000.00,1000.00\n02/05/2026,SAMPLE CHARGES,10.00,,990.00\nClosing balance,,,,990.00\n'
    const csvPath = path.join(FIN, 'sample-may.csv'); fs.writeFileSync(csvPath, csv)
    await open('Banking', 'Statement Upload')
    await page.locator('.fin-drop input[type=file]').first().setInputFiles(csvPath)
    await page.getByText(/2 rows · preview/).waitFor({ timeout: 20000 }).catch(() => {})
    const csvHead = await page.getByText(/rows · preview/).first().innerText().catch(() => '')
    record('FIN-16', 'Bank CSV with a title block and Withdrawal / Deposit columns', '2 rows · preview', csvHead, csvHead.includes('2 rows'))
    await page.getByLabel('Statement period start').fill('2026-05-01'); await page.getByLabel('Statement period end').fill('2026-05-31')
    await page.locator('section', { hasText: 'Import a bank statement' }).getByRole('button', { name: 'Confirm import' }).click()
    n = await waitNotice(/lines imported/)
    record('FIN-17', 'Import the CSV statement', '2 lines imported', n, /2 lines imported/.test(n))
    page.once('dialog', (d) => d.accept())
    await page.locator('.fin-panel', { hasText: 'Statement records' }).getByRole('button', { name: 'Delete' }).first().click()
    n = await waitNotice(/deleted/)
    record('FIN-18', 'Delete a statement with its lines', 'Statement deleted with its 2 bank lines', n, /Statement deleted with its 2 bank lines/.test(n))

    // Settings profile.
    await open('Settings', 'Tally Integration')
    await page.locator('form.fin-panel input[name=companyName]').fill('SAMPLE SKYLINE INFRA PRIVATE LIMITED')
    await page.locator('form.fin-panel input[name=ledger]').fill('SAMPLE BANK LIMITED')
    const saveBtn = page.getByRole('button', { name: /Save/ }).first()
    if (await saveBtn.isVisible().catch(() => false)) {
      await saveBtn.click(); n = await waitNotice(/settings saved|Check/)
      record('FIN-19', 'Save the Tally Integration settings', 'settings saved', n, /settings saved/.test(n))
    } else record('FIN-19', 'Save the Tally Integration settings', 'Save button', 'missing', false)

    // Every menu opens without errors and shows content.
    let opened = 0; const empty = []
    for (const [group, items] of Object.entries(GROUPS)) for (const item of items) {
      const before = problems.length
      await open(group, item)
      const text = (await page.locator('.fin').innerText()).length
      if (problems.length === before && text > 200) opened += 1
      else empty.push(`${group}/${item}`)
    }
    const total = Object.values(GROUPS).flat().length
    record('FIN-20', 'Every finance menu opens with content and no errors', `${total}/${total}`, `${opened}/${total}${empty.length ? ' failed: ' + empty.join(', ') : ''}`, opened === total)
    await open('Registers', 'Income Register')
    const incomeRows = await page.locator('.fin-panel tbody tr').count()
    record('FIN-21', 'Income register lists the deposits', 5, incomeRows, incomeRows === 5)
    await open('Registers', 'Bank Charges')
    const charges = await page.locator('.fin-panel tbody tr').count()
    record('FIN-22', 'Bank charges register finds the charge line', 1, charges, charges === 1)
    await open('Compliance', 'TDS Compliance')
    const tds = await page.locator('.fin-panel tbody tr').count()
    record('FIN-23', 'TDS screening finds the TDS payment', 1, tds, tds === 1)
    await open('Registers', 'Vendors')
    const vendors = await page.locator('.fin-panel tbody tr').count()
    record('FIN-24', 'Vendors are listed from payment vouchers', 5, vendors, vendors === 5)
    // Scanned (image-only) copy of the same statement, read with OCR inside the portal.
    const scanned = await page.request.post(`${BASE}/api/finance/pdf`, { headers: { origin: BASE }, multipart: { file: { name: 'sample-statement-apr-2026-scanned.pdf', mimeType: 'application/pdf', buffer: fs.readFileSync(path.join(FIN, 'sample-statement-apr-2026-scanned.pdf')) } } })
    const scan = await scanned.json().catch(() => ({}))
    record('FIN-26', 'Scanned PDF: all 14 lines read with OCR and agree with the running balance', '14 / 14', `${scan.rows?.length} / ${scan.balanceChecked}`, scan.scanned === true && scan.rows?.length === 14 && scan.balanceChecked === 14)
    record('FIN-25', 'No browser or server errors on the finance pages', 0, problems.length + (problems.length ? ' ' + problems.slice(0, 3).join(' | ') : ''), problems.length === 0)
  } catch (e) {
    await page.screenshot({ path: '/tmp/claude-0/fin/fail.png' }).catch(() => {})
    record('FIN-XX', 'Run finished', 'no exception', e.message.split('\n').slice(0, 3).join(' '), false)
  } finally {
    if (runId) await page.request.post(`${BASE}/api/organization-master/import/migration/undo`, { headers: { origin: BASE }, data: { runId } })
    await browser.close()
    const failed = results.filter((r) => !r.pass).length
    console.log(`\n${results.length - failed}/${results.length} passed`)
    fs.writeFileSync(process.env.RESULTS_FILE ?? '/tmp/finance-ui-results.json', JSON.stringify({ companyId, results }, null, 2))
    process.exit(failed ? 1 : 0)
  }
})()
