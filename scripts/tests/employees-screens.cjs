// Screenshots of Employees and the Import center for the user guide (real app, real data).
// BASE_URL, ORG_EMAIL, ORG_PASSWORD
const { chromium } = require('playwright')
const XLSX = require('xlsx')
const fs = require('node:fs')
const BASE = process.env.BASE_URL ?? 'http://localhost:3000'
const OUT = process.env.OUT_DIR ?? 'docs/screenshots/employees'
// The signed-in administrator's email is replaced on screen before each screenshot.
const shot = async (page, name) => {
  await page.evaluate((email) => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) if (node.nodeValue.includes(email)) node.nodeValue = node.nodeValue.split(email).join('administrator')
  }, process.env.ORG_EMAIL)
  await page.screenshot({ path: `${OUT}/${name}.png` })
}
const wait = (page, ms = 1500) => page.waitForTimeout(ms)

;(async () => {
  const browser = await chromium.launch()
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, acceptDownloads: true })
  const page = await context.newPage()
  await page.goto(`${BASE}/sign-in`)
  await page.fill('input[type=email]', process.env.ORG_EMAIL)
  await page.fill('input[type=password]', process.env.ORG_PASSWORD)
  await page.click('button[type=submit]')
  await page.waitForURL(`${BASE}/`, { timeout: 30000 }).catch(() => {})
  await wait(page, 2500)

  await page.getByRole('button', { name: 'Employees', exact: true }).first().click(); await wait(page, 2500)
  await shot(page, '01-employee-directory')
  await page.getByRole('button', { name: 'New employee' }).click(); await wait(page, 1200)
  await shot(page, '02-new-employee-form')
  await page.getByRole('button', { name: 'Save employee' }).click(); await wait(page, 1200)
  await shot(page, '03-form-validation')
  await page.getByRole('dialog', { name: 'New employee' }).getByLabel('Close').click(); await wait(page, 600)
  await page.locator('tbody tr').first().click(); await wait(page, 2000)
  await shot(page, '04-employee-profile')
  await page.getByRole('button', { name: /^documents/i }).click(); await wait(page, 1000)
  await shot(page, '05-employee-documents')
  await page.getByRole('button', { name: 'History' }).click(); await wait(page, 1000)
  await shot(page, '06-employee-history')
  await page.getByRole('dialog', { name: 'Employee profile' }).getByLabel('Close').click(); await wait(page, 600)
  await page.getByRole('button', { name: 'Departments & designations' }).click(); await wait(page, 1500)
  await shot(page, '07-departments-designations')

  await page.getByRole('button', { name: 'Import center' }).first().click(); await wait(page, 2000)
  await shot(page, '08-import-choose-type')
  await page.getByRole('button', { name: /Employee master with/ }).click(); await wait(page, 800)
  // A small file with one good row and one with mistakes.
  const stamp = Date.now().toString().slice(-5)
  const file = `/tmp/claude-0/guide-employees-${stamp}.xlsx`
  const company = process.env.COMPANY_CODE
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['Employee ID', 'Full name', 'Company code', 'Email', 'Joining date', 'PAN'],
    [`G${stamp}1`, 'Farah Khan', company, `farah.${stamp}@example.com`, '01/08/2024', 'AFKPK1234L'],
    [`G${stamp}2`, 'Gopal Iyer', 'UNKNOWN', 'gopal@', '2024-02-30', 'BAD']]), 'Data')
  XLSX.writeFile(book, file)
  await page.getByLabel('Excel file').setInputFiles(file); await wait(page, 500)
  await shot(page, '09-import-upload')
  await page.getByRole('button', { name: 'Upload & validate' }).click(); await wait(page, 2500)
  await shot(page, '10-import-preview-errors')
  await page.getByRole('button', { name: 'Confirm import' }).click(); await wait(page, 2500)
  await shot(page, '11-import-summary')
  await page.mouse.wheel(0, 1200); await wait(page, 800)
  await shot(page, '12-import-history')
  fs.rmSync(file, { force: true })
  await browser.close()
})().catch((e) => { console.error(e); process.exit(1) })
