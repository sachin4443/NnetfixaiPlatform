// Screenshots of the SaaS screens for the user guide (real app, real data).
// BASE_URL, ROOT_EMAIL, ROOT_PASSWORD, ORG_EMAIL, ORG_PASSWORD, PENDING_EMAIL, PENDING_PASSWORD
const { chromium } = require('playwright')
const BASE = process.env.BASE_URL ?? 'http://localhost:3000'
const OUT = process.env.OUT_DIR ?? 'docs/screenshots/saas'

async function login(browser, email, password) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })
  const page = await context.newPage()
  await page.goto(`${BASE}/sign-in`)
  await page.fill('input[type=email]', email)
  await page.fill('input[type=password]', password)
  await page.click('button[type=submit]')
  await page.waitForURL(`${BASE}/`, { timeout: 30000 }).catch(() => {})
  await page.waitForTimeout(2500)
  return { context, page }
}
const shot = (page, name) => page.screenshot({ path: `${OUT}/${name}.png` })

;(async () => {
  const browser = await chromium.launch()
  // Root console
  const root = await login(browser, process.env.ROOT_EMAIL, process.env.ROOT_PASSWORD)
  await shot(root.page, '01-root-dashboard')
  await root.page.getByRole('button', { name: 'Organisations' }).first().click(); await root.page.waitForTimeout(1500)
  await shot(root.page, '02-root-organisations')
  await root.page.getByRole('button', { name: 'New organisation' }).click(); await root.page.waitForTimeout(800)
  await root.page.getByLabel('Plan *').selectOption('professional').catch(() => {})
  await shot(root.page, '03-root-new-organisation')
  await root.page.keyboard.press('Escape'); await root.page.getByRole('button', { name: 'Cancel' }).click(); await root.page.waitForTimeout(500)
  await root.page.getByRole('button', { name: 'Manage' }).first().click(); await root.page.waitForTimeout(1500)
  await shot(root.page, '04-root-organisation-manage')
  await root.page.getByRole('button', { name: 'Email (SMTP)' }).click(); await root.page.waitForTimeout(1200)
  await shot(root.page, '05-root-organisation-smtp')
  await root.page.getByLabel('Close').click(); await root.page.waitForTimeout(500)
  for (const [tab, name] of [['Plans', '06-root-plans'], ['Billing', '07-root-billing'], ['Email', '08-root-platform-smtp'], ['Audit', '09-root-audit']]) {
    await root.page.getByRole('button', { name: tab, exact: true }).first().click(); await root.page.waitForTimeout(1500)
    await shot(root.page, name)
  }
  // Organisation administrator
  const org = await login(browser, process.env.ORG_EMAIL, process.env.ORG_PASSWORD)
  await org.page.getByRole('button', { name: 'Settings' }).first().click(); await org.page.waitForTimeout(2000)
  await shot(org.page, '10-org-settings')
  await org.page.getByRole('button', { name: 'Integrations & data sources' }).first().click(); await org.page.waitForTimeout(2000)
  await shot(org.page, '11-org-tally')
  await org.page.getByRole('button', { name: 'Email (SMTP)' }).click(); await org.page.waitForTimeout(1500)
  await shot(org.page, '12-org-smtp')
  // New organisation: first sign-in (temporary password) and pending activation
  const pending = await login(browser, process.env.PENDING_EMAIL, process.env.PENDING_PASSWORD)
  await shot(pending.page, '13-first-login-password')
  await pending.page.fill('input[autocomplete=current-password]', process.env.PENDING_PASSWORD)
  const fields = pending.page.locator('input[autocomplete=new-password]')
  await fields.nth(0).fill('Pending@1234'); await fields.nth(1).fill('Pending@1234')
  await pending.page.getByRole('button', { name: 'Change password' }).click(); await pending.page.waitForTimeout(3000)
  await shot(pending.page, '14-pending-activation')
  // Root support session banner
  await root.page.getByRole('button', { name: 'Organisations' }).first().click(); await root.page.waitForTimeout(1200)
  await root.page.getByPlaceholder('Search name, code, number, email, GSTIN').fill('MARG'); await root.page.waitForTimeout(1200)
  await root.page.getByRole('button', { name: 'Manage' }).first().click(); await root.page.waitForTimeout(1200)
  root.page.once('dialog', (d) => d.accept('Screenshot for the user guide'))
  await root.page.getByRole('button', { name: 'Open organisation (support)' }).click(); await root.page.waitForTimeout(4000)
  await shot(root.page, '15-root-support-session')
  await root.page.getByRole('button', { name: 'Return to Root Admin' }).click(); await root.page.waitForTimeout(2500)
  await browser.close()
})().catch((error) => { console.error(error); process.exit(1) })
