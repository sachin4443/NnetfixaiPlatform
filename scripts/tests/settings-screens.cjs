// Screenshots for Settings / My profile / languages (Root, organisation administrator, company user).
// BASE_URL, ROOT_EMAIL/PASSWORD, ORG_EMAIL/PASSWORD, USER_EMAIL/PASSWORD.  Puts the languages back to English at the end.
const { chromium } = require('playwright')
const BASE = process.env.BASE_URL ?? 'http://localhost:3000'
const emails = [process.env.ROOT_EMAIL, process.env.ORG_EMAIL, process.env.USER_EMAIL]
const problems = []

async function hideEmails(page) {
  await page.evaluate((list) => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    for (let n = walker.nextNode(); n; n = walker.nextNode()) for (const e of list) if (e && n.nodeValue.includes(e)) n.nodeValue = n.nodeValue.split(e).join('signed-in user')
    for (const input of document.querySelectorAll('input')) for (const e of list) if (e && input.value.includes(e)) input.value = input.value.split(e).join('signed-in user')
  }, emails)
}
const shot = async (page, path) => { await hideEmails(page); await page.addStyleTag({ content: '[data-sonner-toaster],[data-sonner-toast],div.fixed.bottom-5.left-1\\/2[role=status]{display:none!important}' }); await page.screenshot({ path }); console.log('shot', path) }

async function login(browser, email, password) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })
  const page = await context.newPage()
  page.setDefaultTimeout(12000)
  for (let attempt = 0; attempt < 6; attempt++) {
    await page.goto(`${BASE}/sign-in`)
    await page.fill('input[type=email]', email)
    await page.fill('input[type=password]', password)
    await page.click('button[type=submit]')
    await page.waitForURL(`${BASE}/`, { timeout: 15000 }).catch(() => {})
    if (!page.url().includes('/sign-in')) break
    await page.waitForTimeout(11000)
  }
  await page.waitForTimeout(2500)
  const later = page.getByRole('button', { name: /Not now|Later|Skip/ }).first()
  if (await later.isVisible().catch(() => false)) await later.click()
  return page
}
async function open(page, menu) {
  const item = page.locator(`[data-nav="${menu}"]`).first()
  if (!(await item.isVisible().catch(() => false))) { problems.push(`menu "${menu}" not visible`); return false }
  await item.click(); await page.waitForTimeout(2000); return true
}
async function step(name, fn) { try { await fn() } catch (e) { problems.push(`${name}: ${e.message.split('\n')[0]}`) } }
async function setPortalLanguage(page, code) {
  await page.locator('select').filter({ has: page.locator('option[value="hinglish"]') }).filter({ hasNot: page.locator('option[value="te"]') }).first().selectOption(code)
  await page.locator('button').filter({ hasText: /Save language|भाषा सेव करें|மொழியைச் சேமி|Language save karein/ }).first().click()
  await page.waitForTimeout(1500)
}
async function photo(browser) {
  const page = await browser.newPage({ viewport: { width: 256, height: 256 } })
  await page.setContent('<body style="margin:0"><div style="width:256px;height:256px;background:linear-gradient(135deg,#0e7490,#102d4b);display:flex;align-items:center;justify-content:center;font:600 96px sans-serif;color:#fff">RA</div></body>')
  const buffer = await page.screenshot({ type: 'png' }); await page.close(); return buffer
}

;(async () => {
  const browser = await chromium.launch()
  const root = await login(browser, process.env.ROOT_EMAIL, process.env.ROOT_PASSWORD)
  await step('root dashboard', async () => {
    await open(root, 'Dashboard')
    if (await root.getByText(/Change (your )?password/i).first().isVisible().catch(() => false)) problems.push('dashboard still shows the password card')
    await shot(root, 'docs/screenshots/saas/01-root-dashboard.png')
  })
  await step('root settings', async () => {
    await open(root, 'Settings')
    await root.locator('input[type=file]').setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: await photo(browser) })
    await root.waitForTimeout(1800)
    await shot(root, 'docs/screenshots/guide/root-11-settings.png')
    if (!(await root.locator('img[src*="/api/account/photo"]').first().isVisible().catch(() => false))) problems.push('root photo not shown after upload')
  })

  const org = await login(browser, process.env.ORG_EMAIL, process.env.ORG_PASSWORD)
  await step('org settings', async () => { await open(org, 'Settings'); await shot(org, 'docs/screenshots/guide/org-10-settings.png') })
  await step('org hindi', async () => {
    await setPortalLanguage(org, 'hi')
    await open(org, 'Home')
    if (!(await org.getByText('होम').first().isVisible().catch(() => false))) problems.push('Hindi sidebar not shown')
    await shot(org, 'docs/screenshots/guide/org-13-portal-hindi.png')
    await org.locator('[data-help-launcher]').click(); await org.waitForTimeout(800)
    await org.locator('[data-help-ui] select').selectOption('hi'); await org.waitForTimeout(500)
    await org.getByLabel('Ask a question').fill('यूज़र को सक्रिय कैसे करें'); await org.getByLabel('Ask a question').press('Enter')
    await org.waitForTimeout(600); await org.locator('[data-thinking]').waitFor({ state: 'detached' }).catch(() => {}); await org.waitForTimeout(800)
    await shot(org, 'docs/screenshots/guide/org-14-help-hindi.png')
    await org.locator('[data-help-launcher]').click(); await org.waitForTimeout(500)
  })
  await step('org tamil', async () => {
    await open(org, 'Settings'); await setPortalLanguage(org, 'ta')
    await org.locator('[data-help-launcher]').click(); await org.waitForTimeout(600)
    await org.locator('[data-help-ui] select').selectOption('ta'); await org.waitForTimeout(500)
    await org.getByLabel('Ask a question').fill('portal ki setting kha hai'); await org.getByLabel('Ask a question').press('Enter')
    await org.waitForTimeout(600); await org.locator('[data-thinking]').waitFor({ state: 'detached' }).catch(() => {}); await org.waitForTimeout(800)
    await shot(org, 'docs/screenshots/guide/org-15-portal-and-help-tamil.png')
    await org.locator('[data-help-launcher]').click(); await org.waitForTimeout(500)
  })

  const user = await login(browser, process.env.USER_EMAIL, process.env.USER_PASSWORD)
  await step('user settings', async () => { await open(user, 'Settings'); await shot(user, 'docs/screenshots/guide/user-05-settings.png') })

  // Back to the defaults.
  for (const page of [root, org, user]) await page.evaluate(() => fetch('/api/account/profile', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ language: 'en', helpLanguage: 'en' }) }))
  await root.evaluate(() => fetch('/api/account/photo', { method: 'DELETE' }))
  await browser.close()
  console.log(problems.length ? `PROBLEMS:\n${problems.join('\n')}` : 'All settings screens captured.')
  process.exit(problems.length ? 1 : 0)
})()
