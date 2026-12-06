// Organisation master with groups: Step 1 lists the groups, Step 2 picks the group, then its company.
// Loads the fictional sample companies (FILES_DIR) into a sample group, takes the shots, cleans up.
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
  const browser = await chromium.launch()
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2 })).newPage()
  page.setDefaultTimeout(30000)
  let runId = null
  let groupId = null
  const problems = []
  page.on('pageerror', (e) => problems.push(e.message))
  try {
    await page.goto(`${BASE}/sign-in`); await page.fill('input[type=email]', process.env.ORG_EMAIL); await page.fill('input[type=password]', process.env.ORG_PASSWORD); await page.click('button[type=submit]')
    await page.waitForURL(`${BASE}/`); await page.waitForTimeout(2500)
    const later = page.getByRole('button', { name: /Not now/ }).first()
    if (await later.isVisible().catch(() => false)) await later.click()
    groupId = (await (await page.request.post(`${BASE}/api/business-groups`, { headers: { origin: BASE }, data: { name: 'SAMPLE Infra Group', description: 'Sample group for the guide' } })).json()).id
    const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.xlsx')).sort()
    const boundary = `----shot${Date.now()}`
    const parts = [...files.map((f) => Buffer.concat([Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="files"; filename="${f}"\r\nContent-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet\r\n\r\n`), fs.readFileSync(path.join(DIR, f)), Buffer.from('\r\n')])),
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="commit"\r\n\r\n1\r\n--${boundary}\r\nContent-Disposition: form-data; name="groupId"\r\n\r\n${groupId}\r\n--${boundary}--\r\n`)]
    runId = (await (await page.request.post(`${BASE}/api/organization-master/import/migration`, { headers: { 'content-type': `multipart/form-data; boundary=${boundary}`, origin: BASE }, data: Buffer.concat(parts) })).json()).runId

    await page.locator('[data-nav="Organisation master"]').first().click(); await page.waitForTimeout(2000)
    await page.locator('[data-business-group="SAMPLE Infra Group"]').click(); await page.waitForTimeout(2000)
    const options = await page.locator('#organization-select option').allTextContents()
    console.log('company options:', options.length - 1, options.slice(1).every((o) => o.startsWith('SAMPLE')) ? 'all SAMPLE' : 'MIXED')
    console.log('header group:', await page.locator('[data-group-switcher]').inputValue() === groupId ? 'follows' : 'NOT following')
    await page.locator('[aria-label="Group company master"]').evaluate((el) => el.scrollIntoView({ block: 'start' }))
    await page.evaluate(() => window.scrollBy(0, -90)); await page.waitForTimeout(500)
    await shot(page, 'org-master-groups-01')
    await page.locator('#organization-select').evaluate((el) => el.scrollIntoView({ block: 'center' })); await page.waitForTimeout(400)
    await shot(page, 'org-master-groups-02')
    if (problems.length) { console.log('page errors:', problems.slice(0, 3)); process.exitCode = 1 }
  } catch (e) {
    console.log('problem:', e.message.split('\n')[0]); process.exitCode = 1
  } finally {
    if (runId) console.log('undo', (await page.request.post(`${BASE}/api/organization-master/import/migration/undo`, { headers: { origin: BASE }, data: { runId } })).status())
    if (groupId) await page.request.delete(`${BASE}/api/business-groups/${groupId}`, { headers: { origin: BASE } })
    await page.context().clearCookies({ name: 'nf_group' }).catch(() => {})
    await browser.close()
  }
})()
