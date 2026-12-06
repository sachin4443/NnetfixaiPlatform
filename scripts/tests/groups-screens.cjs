// Screenshots of Entity management → Company groups and the Group selector at the top.
// Loads the fictional sample companies (FILES_DIR, see migration-samples.mjs) outside every
// group, makes two sample groups, uploads a sample Excel list, takes the shots, then removes
// the groups and undoes the import.
// BASE_URL, ORG_EMAIL/ORG_PASSWORD, FILES_DIR, OUT_DIR.
const { chromium } = require('playwright')
const fs = require('fs')
const os = require('os')
const path = require('path')
const XLSX = require('xlsx')
const BASE = process.env.BASE_URL ?? 'http://localhost:3000'
const OUT = process.env.OUT_DIR ?? 'docs/screenshots/guide'
const DIR = process.env.FILES_DIR
const hide = (page) => page.evaluate((e) => {
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  for (let n = walker.nextNode(); n; n = walker.nextNode()) if (e && n.nodeValue.includes(e)) n.nodeValue = n.nodeValue.split(e).join('signed-in user')
}, process.env.ORG_EMAIL)
const shot = async (page, name, clip) => { await hide(page); await page.addStyleTag({ content: '[data-sonner-toaster],div.fixed.bottom-5.left-1\\/2[role=status]{display:none!important}' }); await page.screenshot({ path: `${OUT}/${name}.png`, ...(clip ? { clip } : {}) }); console.log('shot', name) }

;(async () => {
  const browser = await chromium.launch()
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2 })).newPage()
  page.setDefaultTimeout(30000)
  let runId = null
  const groups = []
  const post = (url, data, method = 'post') => page.request[method](`${BASE}${url}`, { headers: { origin: BASE }, data })
  try {
    await page.goto(`${BASE}/sign-in`); await page.fill('input[type=email]', process.env.ORG_EMAIL); await page.fill('input[type=password]', process.env.ORG_PASSWORD); await page.click('button[type=submit]')
    await page.waitForURL(`${BASE}/`); await page.waitForTimeout(2500)
    const later = page.getByRole('button', { name: /Not now/ }).first()
    if (await later.isVisible().catch(() => false)) await later.click()

    const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.xlsx')).sort()
    const boundary = `----shot${Date.now()}`
    const parts = [...files.map((f) => Buffer.concat([Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="files"; filename="${f}"\r\nContent-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet\r\n\r\n`), fs.readFileSync(path.join(DIR, f)), Buffer.from('\r\n')])),
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="commit"\r\n\r\n1\r\n--${boundary}\r\nContent-Disposition: form-data; name="groupId"\r\n\r\nnone\r\n--${boundary}--\r\n`)]
    const imported = await page.request.post(`${BASE}/api/organization-master/import/migration`, { headers: { 'content-type': `multipart/form-data; boundary=${boundary}`, origin: BASE }, data: Buffer.concat(parts) })
    runId = (await imported.json()).runId
    console.log('imported run', runId)
    const loose = (await (await page.request.get(`${BASE}/api/business-groups/ungrouped/companies`)).json()).companies.filter((c) => c.legalName.startsWith('SAMPLE'))

    for (const name of ['SAMPLE North Group', 'SAMPLE South Group']) groups.push((await (await post('/api/business-groups', { name, description: 'Sample group for the guide' })).json()).id)
    await page.request.patch(`${BASE}/api/business-groups/${groups[1]}/companies`, { headers: { origin: BASE }, data: { companyIds: loose.slice(2).map((c) => c.id) } })

    // Excel list for the North group (fictional companies).
    const book = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['Company code', 'Company name', 'PAN'], ...loose.slice(0, 2).map((c) => [c.companyCode, c.legalName, c.pan ?? '']), ['', 'SAMPLE UNKNOWN TRADERS LLP', '']]), 'North')
    const listFile = path.join(os.tmpdir(), 'sample-north-group.xlsx')
    XLSX.writeFile(book, listFile)

    await page.locator('[data-nav="Company groups"]').first().click(); await page.waitForTimeout(1500)
    await page.locator(`[data-group="SAMPLE North Group"]`).click(); await page.waitForTimeout(1000)
    await page.getByLabel('Group Excel file').setInputFiles(listFile)
    await page.getByRole('button', { name: 'Check file' }).click()
    await page.locator('[data-group-preview]').waitFor(); await page.waitForTimeout(600)
    await shot(page, 'groups-01-upload-check')
    await page.getByRole('button', { name: /^Add 2 companies to this group/ }).click()
    await page.getByText(/companies are now in/).waitFor(); await page.waitForTimeout(800)
    await page.evaluate(() => window.scrollTo(0, 0))
    await shot(page, 'groups-02-group-companies')

    await page.locator(`[data-group="SAMPLE South Group"]`).click(); await page.waitForTimeout(1000)
    await page.getByLabel('Search company').fill('SAMPLE')
    await page.locator('tr[data-company] input[type=checkbox]').first().check()
    await page.getByLabel('Move selected to').selectOption({ label: 'SAMPLE North Group' })
    await page.locator('[data-company-groups]').getByText('Companies in SAMPLE South Group').evaluate((el) => el.scrollIntoView({ block: 'start' }))
    await page.waitForTimeout(500)
    await shot(page, 'groups-03-move')

    await page.locator(`[data-group="SAMPLE North Group"]`).click(); await page.waitForTimeout(800)
    await page.getByRole('button', { name: 'Rename' }).click(); await page.waitForTimeout(400)
    await page.evaluate(() => window.scrollTo(0, 0))
    await shot(page, 'groups-04-rename')
    await page.getByRole('button', { name: 'Cancel' }).click()

    // Work in the North group: the header selector and a company dropdown follow it.
    await page.getByRole('button', { name: 'Work in this group' }).click()
    await page.waitForLoadState('load'); await page.waitForTimeout(2500)
    await page.locator('[data-nav="Financial intelligence"]').first().click(); await page.waitForTimeout(2500)
    await shot(page, 'groups-05-selector', { x: 0, y: 0, width: 1440, height: 420 })
  } catch (e) {
    console.log('problem:', e.message.split('\n')[0])
    await page.screenshot({ path: path.join(os.tmpdir(), 'groups-fail.png') }).catch(() => {})
    process.exitCode = 1
  } finally {
    await page.context().clearCookies({ name: 'nf_group' }).catch(() => {})
    for (const id of groups) if (id) await page.request.delete(`${BASE}/api/business-groups/${id}`, { headers: { origin: BASE } })
    if (runId) console.log('undo', (await page.request.post(`${BASE}/api/organization-master/import/migration/undo`, { headers: { origin: BASE }, data: { runId } })).status())
    await browser.close()
  }
})()
