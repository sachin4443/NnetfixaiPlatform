// Browser check of the help assistant and the guided tours (root, organisation admin, company user),
// with screenshots for the user guide. Fails if a tour step cannot find what it should highlight.
// BASE_URL, ROOT_EMAIL/PASSWORD, ORG_EMAIL/PASSWORD, USER_EMAIL/PASSWORD
const { chromium } = require('playwright')
const BASE = process.env.BASE_URL ?? 'http://localhost:3000'
const OUT = process.env.OUT_DIR ?? 'docs/screenshots/help'
const emails = [process.env.ROOT_EMAIL, process.env.ORG_EMAIL, process.env.USER_EMAIL]
const problems = []
const shot = async (page, name) => {
  await page.evaluate((list) => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    for (let n = walker.nextNode(); n; n = walker.nextNode()) for (const e of list) if (e && n.nodeValue.includes(e)) n.nodeValue = n.nodeValue.split(e).join('signed-in user')
  }, emails)
  await page.screenshot({ path: `${OUT}/${name}.png` })
}

async function login(browser, email, password) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })
  const page = await context.newPage()
  // Production rate-limits sign-in: retry after a pause.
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
  return page
}

async function runTour(page, name, prefix, shots) {
  const offer = page.getByRole('button', { name: 'Start tour' })
  if (await offer.isVisible().catch(() => false)) { if (shots) await shot(page, `${prefix}-00-tour-offer`); await offer.click() }
  else { await page.getByRole('button', { name: 'Help', exact: true }).click(); await page.getByRole('button', { name: 'Tour' }).click() }
  const dialog = page.locator('[data-help-ui][role=dialog]').first()
  for (let i = 1; i < 30; i++) {
    await page.waitForFunction(() => !document.body.innerText.includes('Opening…'), null, { timeout: 8000 })
    await page.waitForTimeout(500)
    const label = await dialog.getAttribute('aria-label')
    const heading = await dialog.locator('h3').innerText()
    const spotlight = await page.locator('[data-help-ui] .ring-4').count()
    const isWelcome = i === 1
    if (!isWelcome && !spotlight) problems.push(`${name}: step ${i} "${heading}" found nothing to highlight`)
    console.log(`${name} step ${i}: ${heading} — ${spotlight ? 'highlighted' : 'centred'}`)
    if (shots && shots.includes(i)) await shot(page, `${prefix}-${String(i).padStart(2, '0')}-tour-${heading.toLowerCase().replace(/[^a-z]+/g, '-').replace(/-$/, '')}`)
    const next = dialog.getByRole('button', { name: 'Next', exact: true })
    if (await next.isVisible().catch(() => false)) await next.click()
    else { await dialog.getByRole('button', { name: 'Done', exact: true }).click(); break }
    if (!label) break
  }
}

async function askAndShow(page, question, prefix, open) {
  await page.getByRole('button', { name: 'Help', exact: true }).click()
  await page.getByLabel('Ask a question').fill(question)
  await page.getByRole('button', { name: 'Send' }).click()
  await page.waitForFunction(() => !document.body.innerText.includes('Soch raha hoon'), null, { timeout: 30000 })
  await page.waitForTimeout(600)
  await shot(page, `${prefix}-answer`)
  if (open) {
    await page.getByRole('button', { name: 'Show me' }).last().click()
    await page.waitForFunction(() => !document.body.innerText.includes('Opening…'), null, { timeout: 8000 })
    await page.waitForTimeout(700)
    const spotlight = await page.locator('[data-help-ui] .ring-4').count()
    if (!spotlight) problems.push(`"${question}": Show me highlighted nothing`)
    await shot(page, `${prefix}-show-me`)
    await page.locator('[data-help-ui][role=dialog]').getByRole('button', { name: 'Done', exact: true }).click()
  }
}

;(async () => {
  const browser = await chromium.launch()
  const root = await login(browser, process.env.ROOT_EMAIL, process.env.ROOT_PASSWORD)
  await runTour(root, 'root', 'root', [1, 4, 5])
  await askAndShow(root, 'organisation ko active kaise kare', 'root-01', true)

  const org = await login(browser, process.env.ORG_EMAIL, process.env.ORG_PASSWORD)
  await runTour(org, 'org-admin', 'org', [1, 7, 9])
  await org.getByRole('button', { name: 'Help', exact: true }).click(); await org.waitForTimeout(500)
  await shot(org, 'org-02-help-panel')
  await org.getByRole('button', { name: 'Help', exact: true }).click()
  await askAndShow(org, 'user ko active kaise kru', 'org-03', true)
  await askAndShow(org, 'rights kaise dete hai', 'org-04', false)
  await org.reload(); await org.waitForTimeout(2500)
  await askAndShow(org, 'tally kahan hai', 'org-05', true)

  const user = await login(browser, process.env.USER_EMAIL, process.env.USER_PASSWORD)
  await runTour(user, 'user', 'user', [6])
  await askAndShow(user, 'naya user kaise add kare', 'user-01', false)

  await browser.close()
  if (problems.length) { console.error('PROBLEMS:\n' + problems.join('\n')); process.exit(1) }
  console.log('All tour steps highlighted their target.')
})().catch((e) => { console.error(e); process.exit(1) })
