// Screenshots for the PDF user guides (organisation administrator and company user).
// BASE_URL, ORG_EMAIL/PASSWORD, USER_EMAIL/PASSWORD
const { chromium } = require('playwright')
const BASE = process.env.BASE_URL ?? 'http://localhost:3000'
const OUT = process.env.OUT_DIR ?? 'docs/screenshots/guide'
const emails = [process.env.ORG_EMAIL, process.env.USER_EMAIL]
const problems = []

async function hideEmails(page) {
  await page.evaluate((list) => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    for (let n = walker.nextNode(); n; n = walker.nextNode()) for (const e of list) if (e && n.nodeValue.includes(e)) n.nodeValue = n.nodeValue.split(e).join('signed-in user')
    for (const input of document.querySelectorAll('input')) for (const e of list) if (e && input.value.includes(e)) input.value = input.value.split(e).join('signed-in user')
  }, emails)
}
const shot = async (page, name, full = false) => { await hideEmails(page); await page.addStyleTag({ content: '[data-sonner-toaster],[data-sonner-toast],div.fixed.bottom-5.left-1\\/2[role=status]{display:none!important}' }); await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: full }); console.log('shot', name) }

async function login(browser, email, password) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, acceptDownloads: true })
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
  // Skip the tour offer so it does not cover the screen.
  const later = page.getByRole('button', { name: /Not now|Later|Skip/ }).first()
  if (await later.isVisible().catch(() => false)) await later.click()
  return page
}
async function open(page, menu) {
  const item = page.locator(`[data-nav="${menu}"]`).first()
  if (!(await item.isVisible().catch(() => false))) { problems.push(`menu "${menu}" not visible`); return false }
  await item.click()
  await page.waitForTimeout(2200)
  return true
}
async function step(name, fn) { try { await fn() } catch (e) { problems.push(`${name}: ${e.message.split('\n')[0]}`) } }

;(async () => {
  const browser = await chromium.launch()
  const org = await login(browser, process.env.ORG_EMAIL, process.env.ORG_PASSWORD)
  await step('org home', async () => { await open(org, 'Home'); await shot(org, 'org-01-home') })
  await step('org master', async () => { await open(org, 'Organisation master'); await shot(org, 'org-02-organisation-master') })
  await step('user rights', async () => { await open(org, 'User rights'); await shot(org, 'org-03-user-rights') })
  await step('add user', async () => {
    await org.getByRole('button', { name: 'Add user', exact: true }).first().click()
    await org.waitForTimeout(900)
    await org.locator('dialog[open] button[aria-pressed]', { hasText: 'Add user' }).click()
    await org.waitForTimeout(700)
    await shot(org, 'org-04-add-user')
    await org.getByRole('button', { name: 'Close user dialog' }).click(); await org.waitForTimeout(600)
  })
  await step('users', async () => {
    await org.getByRole('tab', { name: 'Users' }).click(); await org.waitForTimeout(1200)
    await shot(org, 'org-05-users')
    await org.locator('table tbody tr').filter({ hasText: 'Rights Tester' }).first().locator('button').first().click()
    await org.waitForTimeout(1500)
    const detail = org.getByRole('button', { name: /Create login \/ reset password/ }).first()
    await detail.scrollIntoViewIfNeeded(); await org.waitForTimeout(500)
    await shot(org, 'org-06-user-detail')
    const rights = org.getByText(/^Rights for /).first()
    if (await rights.count()) { await rights.scrollIntoViewIfNeeded(); await org.waitForTimeout(500); await shot(org, 'org-07-user-rights-matrix') }
    else problems.push('"Rights for …" not found')
  })
  await step('roles', async () => {
    await org.getByRole('tab', { name: 'Roles & permissions' }).click(); await org.waitForTimeout(1200)
    await shot(org, 'org-08-roles')
  })
  await step('audit', async () => {
    await org.getByRole('tab', { name: 'Audit trail' }).click(); await org.waitForTimeout(1200)
    await shot(org, 'org-09-audit-trail')
  })
  await step('settings', async () => {
    await open(org, 'Settings'); await shot(org, 'org-10-settings')
  })
  await step('help', async () => {
    await org.getByRole('button', { name: 'Help', exact: true }).click(); await org.waitForTimeout(800)
    await org.getByRole('button', { name: 'Guides' }).click()
    await org.getByRole('link', { name: /Download/ }).first().waitFor()
    await shot(org, 'org-12-help-guides')
    const [download] = await Promise.all([org.waitForEvent('download'), org.getByRole('link', { name: /Download Company user guide/ }).click()])
    const path = await download.path()
    const head = require('fs').readFileSync(path).subarray(0, 5).toString()
    if (head !== '%PDF-') problems.push('downloaded guide is not a PDF')
    else console.log('downloaded', download.suggestedFilename())
  })

  const user = await login(browser, process.env.USER_EMAIL, process.env.USER_PASSWORD)
  await step('user home', async () => { await open(user, 'Home'); await shot(user, 'user-01-home') })
  await step('user master', async () => { await open(user, 'Organisation master'); await shot(user, 'user-02-companies') })
  await step('user employees', async () => { await open(user, 'Employees'); await shot(user, 'user-03-employees') })
  await step('user settings', async () => {
    await open(user, 'Settings'); await shot(user, 'user-05-settings')
  })
  await step('user help', async () => {
    await user.getByRole('button', { name: 'Help', exact: true }).click(); await user.waitForTimeout(800)
    await user.getByRole('button', { name: 'Guides' }).click()
    await user.getByRole('link', { name: /Download/ }).first().waitFor()
    await shot(user, 'user-07-help-guides')
    const names = await user.locator('[data-help-ui] .font-semibold.text-\\[\\#102d4b\\]').allInnerTexts()
    if (names.join('|') !== 'Company user guide') problems.push(`company user sees guides: ${names.join(', ')}`)
  })
  await browser.close()
  console.log(problems.length ? `PROBLEMS:\n${problems.join('\n')}` : 'All guide screens captured.')
  process.exit(problems.length ? 1 : 0)
})()
