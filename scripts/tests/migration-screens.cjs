// Screenshots of Import center → Company data migration (and Root → Data reset).
// FILES_DIR: folder with the .xlsx files to load; OUT_DIR: where shots go; IMPORT=1 to import and then undo.
// BASE_URL, ORG_EMAIL/PASSWORD, ROOT_EMAIL/PASSWORD (Root shots only when ROOT_SHOTS=1).
const { chromium } = require('playwright')
const fs = require('fs')
const BASE = process.env.BASE_URL ?? 'http://localhost:3000'
const OUT = process.env.OUT_DIR ?? 'docs/screenshots/guide'
const DIR = process.env.FILES_DIR
const emails = [process.env.ORG_EMAIL, process.env.ROOT_EMAIL]
const problems = []
const hide = (page) => page.evaluate((list) => {
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  for (let n = walker.nextNode(); n; n = walker.nextNode()) for (const e of list) if (e && n.nodeValue.includes(e)) n.nodeValue = n.nodeValue.split(e).join('signed-in user')
}, emails)
const shot = async (page, name, full = false) => { await hide(page); await page.addStyleTag({ content: '[data-sonner-toaster],div.fixed.bottom-5.left-1\\/2[role=status]{display:none!important}' }); await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: full }); console.log('shot', name) }
async function login(browser, email, password) {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2 })).newPage()
  page.setDefaultTimeout(30000)
  for (let i = 0; i < 6; i++) {
    await page.goto(`${BASE}/sign-in`); await page.fill('input[type=email]', email); await page.fill('input[type=password]', password); await page.click('button[type=submit]')
    await page.waitForURL(`${BASE}/`, { timeout: 15000 }).catch(() => {})
    if (!page.url().includes('/sign-in')) break
    await page.waitForTimeout(11000)
  }
  await page.waitForTimeout(2500)
  const later = page.getByRole('button', { name: /Not now/ }).first()
  if (await later.isVisible().catch(() => false)) await later.click()
  return page
}
;(async () => {
  fs.mkdirSync(OUT, { recursive: true })
  const browser = await chromium.launch()
  const page = await login(browser, process.env.ORG_EMAIL, process.env.ORG_PASSWORD)
  try {
    await page.locator('[data-nav="Import center"]').first().click(); await page.waitForTimeout(1500)
    await page.getByRole('tab', { name: /Company data migration/ }).click(); await page.waitForTimeout(800)
    const files = fs.readdirSync(DIR).filter((f) => /\.(xlsx|xls|csv)$/i.test(f)).sort().map((f) => `${DIR}/${f}`)
    await page.getByLabel('Migration files').setInputFiles(files); await page.waitForTimeout(500)
    await shot(page, 'migration-01-files')
    await page.getByRole('button', { name: 'Check files' }).click()
    await page.getByText('What will be imported').waitFor({ timeout: 120000 })
    for (const d of await page.locator('[data-migration-sheet] details').all()) await d.evaluate((el) => { el.open = true })
    await page.waitForTimeout(500)
    await page.getByText('What will be imported').scrollIntoViewIfNeeded()
    await shot(page, 'migration-02-check', true)
    if (process.env.IMPORT === '1') {
      await page.getByRole('button', { name: 'Import now' }).click()
      await page.getByText(/^Imported:/).waitFor({ timeout: 300000 })
      await page.getByText('Migration history').scrollIntoViewIfNeeded(); await page.waitForTimeout(500)
      console.log('result:', await page.getByText(/^Imported:/).innerText())
      await shot(page, 'migration-03-imported')
      await page.getByRole('button', { name: 'Undo' }).first().click()
      await page.getByRole('dialog', { name: 'Undo import' }).waitFor()
      await shot(page, 'migration-04-undo')
      await page.getByRole('button', { name: 'Yes, undo import' }).click()
      await page.getByText(/^Undone:/).waitFor({ timeout: 120000 })
      console.log('undo:', await page.getByText(/^Undone:/).innerText())
    }
  } catch (e) { problems.push(`org: ${e.message.split('\n')[0]}`) }

  if (process.env.ROOT_SHOTS === '1') {
    const root = await login(browser, process.env.ROOT_EMAIL, process.env.ROOT_PASSWORD)
    try {
      await root.locator('[data-nav="Organisations"]').click(); await root.waitForTimeout(1500)
      await root.getByRole('row').filter({ hasText: 'MARG' }).first().getByRole('button').first().click(); await root.waitForTimeout(1500)
      await root.getByRole('button', { name: 'Data reset' }).click()
      await root.getByText('Reset organisation data').waitFor()
      await root.waitForTimeout(800)
      await shot(root, 'root-12-data-reset')
    } catch (e) { problems.push(`root: ${e.message.split('\n')[0]}`) }
  }
  await browser.close()
  console.log(problems.length ? `PROBLEMS:\n${problems.join('\n')}` : 'Done.')
  process.exit(problems.length ? 1 : 0)
})()
