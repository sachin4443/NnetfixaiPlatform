// Checks that every help article's "Open / Show me" location exists in the real UI.
// node scripts/tests/help-locators.mjs  (env: BASE_URL, ROOT_EMAIL/PASSWORD, ORG_EMAIL/PASSWORD)
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { chromium } = require('playwright')
const BASE = process.env.BASE_URL ?? 'http://localhost:3000'
const { ARTICLES } = await import(new URL('../../lib/help/content.ts', import.meta.url).href)

async function login(browser, email, password) {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
  // Production rate-limits sign-in: retry after a pause.
  for (let attempt = 0; attempt < 6; attempt++) {
  await page.goto(`${BASE}/sign-in`)
  await page.fill('input[type=email]', email); await page.fill('input[type=password]', password)
  await page.click('button[type=submit]'); await page.waitForURL(`${BASE}/`, { timeout: 15000 }).catch(() => {})
  if (!page.url().includes('/sign-in')) break
  await page.waitForTimeout(11000)
  }
  await page.waitForTimeout(2500)
  return page
}
const findScript = (text) => {
  const clean = (t) => (t ?? '').replace(/\s+/g, ' ').trim().toLowerCase()
  const wanted = clean(text)
  // "Help" is the assistant's own launcher (the tour highlights it the same way).
  if (wanted === 'help') { const launcher = document.querySelector('[data-help-launcher]'); if (launcher) { launcher.setAttribute('data-found', '1'); return true } }
  const els = [...document.querySelectorAll('button, a, [role="tab"], h1, h2, h3, label')].filter((el) => el.offsetParent !== null && !el.closest('[data-help-ui]'))
  const el = els.find((e) => clean(e.textContent) === wanted) ?? els.find((e) => clean(e.textContent).startsWith(wanted)) ?? els.find((e) => clean(e.getAttribute('aria-label')) === wanted)
  if (el) { el.setAttribute('data-found', '1'); return true }
  return false
}
let failures = 0, checked = 0
const browser = await chromium.launch()
for (const [audience, email, password] of [['root', process.env.ROOT_EMAIL, process.env.ROOT_PASSWORD], ['org-admin', process.env.ORG_EMAIL, process.env.ORG_PASSWORD]]) {
  const page = await login(browser, email, password)
  for (const a of ARTICLES.filter((x) => x.audiences.includes(audience) && x.where)) {
    const w = a.where
    // No menu: the location is on the current screen (e.g. the Help button itself).
    const nav = w.nav ? page.locator(`[data-nav="${w.nav}"]:visible`).first() : null
    let ok = nav ? await nav.count() > 0 : true
    if (nav && ok) { await nav.click(); await page.waitForTimeout(900) }
    if (ok && w.click) { ok = await page.evaluate(findScript, w.click); if (ok) { await page.locator('[data-found]').first().click(); await page.evaluate(() => document.querySelectorAll('[data-found]').forEach((e) => e.removeAttribute('data-found'))); await page.waitForTimeout(700) } }
    if (ok && w.highlight) { for (let i = 0; i < 10 && !(ok = await page.evaluate(findScript, w.highlight)); i++) await page.waitForTimeout(300); await page.evaluate(() => document.querySelectorAll('[data-found]').forEach((e) => e.removeAttribute('data-found'))) }
    checked++
    if (!ok) failures++
    console.log(`${ok ? 'OK  ' : 'FAIL'} ${audience.padEnd(9)} ${a.id.padEnd(28)} ${JSON.stringify(w)}`)
  }
}
await browser.close()
console.log(`\n${checked - failures}/${checked} locations found`)
process.exit(failures ? 1 : 0)
