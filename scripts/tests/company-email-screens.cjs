// Screenshots of Integrations & data sources → Email (SMTP) → Company email.
// Loads the fictional sample companies (FILES_DIR, see migration-samples.mjs), gives one of
// them its own sender on a mock SMTP server, takes the shots, then undoes the import.
// BASE_URL, ORG_EMAIL/ORG_PASSWORD, FILES_DIR, OUT_DIR.
const { chromium } = require('playwright')
const fs = require('fs')
const path = require('path')
const BASE = process.env.BASE_URL ?? 'http://localhost:3000'
const OUT = process.env.OUT_DIR ?? 'docs/screenshots/guide'
const DIR = process.env.FILES_DIR
const hide = (page) => page.evaluate((e) => {
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  for (let n = walker.nextNode(); n; n = walker.nextNode()) if (e && n.nodeValue.includes(e)) n.nodeValue = n.nodeValue.split(e).join('signed-in user')
}, process.env.ORG_EMAIL)
const shot = async (page, name) => { await hide(page); await page.addStyleTag({ content: '[data-sonner-toaster],div.fixed.bottom-5.left-1\\/2[role=status]{display:none!important}' }); await page.screenshot({ path: `${OUT}/${name}.png` }); console.log('shot', name) }

;(async () => {
  const { startMockSmtp } = await import('./mock-smtp.mjs')
  const smtp = await startMockSmtp(2528)
  const browser = await chromium.launch()
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2 })).newPage()
  page.setDefaultTimeout(30000)
  let runId = null
  try {
    await page.goto(`${BASE}/sign-in`); await page.fill('input[type=email]', process.env.ORG_EMAIL); await page.fill('input[type=password]', process.env.ORG_PASSWORD); await page.click('button[type=submit]')
    await page.waitForURL(`${BASE}/`); await page.waitForTimeout(2500)
    const later = page.getByRole('button', { name: /Not now/ }).first()
    if (await later.isVisible().catch(() => false)) await later.click()

    const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.xlsx')).sort()
    const multipart = { commit: '1' }
    const form = files.map((f) => ({ name: 'files', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: fs.readFileSync(path.join(DIR, f)) }))
    // Playwright multipart cannot repeat a key, so build the body by hand.
    const boundary = `----shot${Date.now()}`
    const parts = [...form.map((f, i) => Buffer.concat([Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="files"; filename="${files[i]}"\r\nContent-Type: ${f.mimeType}\r\n\r\n`), f.buffer, Buffer.from('\r\n')])),
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="commit"\r\n\r\n${multipart.commit}\r\n--${boundary}--\r\n`)]
    const imported = await page.request.post(`${BASE}/api/organization-master/import/migration`, { headers: { 'content-type': `multipart/form-data; boundary=${boundary}`, origin: BASE }, data: Buffer.concat(parts) })
    runId = (await imported.json()).runId
    console.log('imported run', runId)

    const list = await (await page.request.get(`${BASE}/api/organization/company-email`)).json()
    const samples = list.companies.filter((c) => c.legalName.startsWith('SAMPLE'))
    const [first, second] = samples
    await page.request.put(`${BASE}/api/organization/company-email/${first.id}`, { headers: { origin: BASE }, data: { mode: 'smtp', host: '127.0.0.1', port: 2528, security: 'none', username: 'accounts', password: 'sample-only', fromName: first.legalName, fromEmail: 'accounts@sample-infra.example', replyTo: 'help@sample-infra.example' } })
    await page.request.post(`${BASE}/api/organization/company-email/${first.id}`, { headers: { origin: BASE }, data: { to: 'director@sample-infra.example' } })
    await page.request.put(`${BASE}/api/organization/company-email/${second.id}`, { headers: { origin: BASE }, data: { mode: 'smtp', host: 'smtp.office365.com', port: 587, security: 'starttls', username: 'alerts@sample-two.example', fromName: second.legalName, fromEmail: 'alerts@sample-two.example' } })

    await page.locator('[data-nav="Integrations & data sources"]').first().click(); await page.waitForTimeout(1500)
    await page.getByRole('button', { name: 'Email (SMTP)' }).click(); await page.waitForTimeout(1500)
    await page.getByLabel('Search company').fill('SAMPLE'); await page.waitForTimeout(500)
    await page.getByText('Company email (each company').evaluate((el) => el.scrollIntoView({ block: 'start' }))
    await page.waitForTimeout(500)
    await shot(page, 'company-email-01-list')
    await page.locator('[data-testid=company-email-row]', { hasText: first.legalName }).getByRole('button', { name: 'Change' }).click()
    await page.getByRole('dialog', { name: 'Company email' }).getByText('Emails of this company').waitFor()
    await page.waitForTimeout(800)
    await shot(page, 'company-email-02-own-server')
    await page.getByRole('dialog').getByText('Connected mailbox').click(); await page.waitForTimeout(500)
    await shot(page, 'company-email-03-mailbox')
  } catch (e) {
    console.log('problem:', e.message.split('\n')[0])
    process.exitCode = 1
  } finally {
    if (runId) console.log('undo', (await page.request.post(`${BASE}/api/organization-master/import/migration/undo`, { headers: { origin: BASE }, data: { runId } })).status())
    await browser.close()
    await smtp.close()
  }
})()
