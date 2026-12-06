// Builds the PDF user guides and the test report from the Markdown files in docs/.
//   node scripts/docs/build-pdfs.mjs
// Output: docs/pdf/*.pdf (served to signed-in users by /api/help/guides).
// Uses the Chromium that Playwright provides; screenshots are re-encoded as JPEG to keep the files small.
import { readFileSync, mkdirSync, writeFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const OUT = join(ROOT, 'docs/pdf')
const PRODUCT = 'NetfixAI Platform'

export const DOCUMENTS = [
  { file: 'NetfixAI-Root-Admin-Guide.pdf', title: 'Root Administrator guide', subtitle: 'Running the platform: organisations, plans, billing, email, audit and support', audience: 'For the Root Administrator', sources: ['docs/user-guide/guide-root-admin.md'] },
  { file: 'NetfixAI-Organisation-Admin-Guide.pdf', title: 'Organisation administrator guide', subtitle: 'Users, rights, companies, employees, imports, integrations and settings', audience: 'For the administrator of an organisation', sources: ['docs/user-guide/guide-organisation-admin.md'] },
  { file: 'NetfixAI-Company-User-Guide.pdf', title: 'Company user guide', subtitle: 'Signing in, finding your way and daily work', audience: 'For users of an organisation\'s portal', sources: ['docs/user-guide/guide-company-user.md'] },
  {
    file: 'NetfixAI-Test-Report.pdf', title: 'Test report', subtitle: 'Automated tests run against the real application and PostgreSQL', audience: 'For the Root Administrator',
    sources: ['docs/testing/test-summary.md', 'docs/testing/saas-test-report.md', 'docs/testing/user-rights-test-report.md', 'docs/testing/employees-imports-test-report.md', 'docs/testing/help-assistant-test-report.md'],
  },
]

// ───────────────────────────── a small Markdown converter (the subset used in docs/)

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
function inline(text, base) {
  const codes = []
  let s = text.replace(/`([^`]+)`/g, (_, c) => { codes.push(c); return `\u0000${codes.length - 1}\u0000` })
  s = esc(s)
  s = s.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_, alt, src) => `<img alt="${alt}" src="${pathToFileURL(resolve(base, src)).href}">`)
  s = s.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1')
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  s = s.replace(/(^|[\s(])\*([^*\s][^*]*?)\*(?=[\s).,:;]|$)/g, '$1<em>$2</em>')
  s = s.replace(/\\\*/g, '*')
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${esc(codes[Number(i)])}</code>`)
}
const indentOf = (line) => line.match(/^ */)[0].length
const ITEM = /^(\s*)([-*]|\d+\.)\s+(.*)$/
const slug = (s) => s.toLowerCase().replace(/<[^>]+>/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

function block(lines, base, ctx) {
  const html = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    const t = line.trim()
    if (!t) { i++; continue }
    if (t.startsWith('```')) {
      const body = []
      const pad = indentOf(line)
      for (i++; i < lines.length && !lines[i].trim().startsWith('```'); i++) body.push(lines[i].slice(Math.min(pad, indentOf(lines[i]))))
      i++
      html.push(`<pre>${esc(body.join('\n'))}</pre>`)
      continue
    }
    const h = t.match(/^(#{1,4})\s+(.*)$/)
    if (h) {
      const level = h[1].length + (ctx.shift ?? 0)
      const text = inline(h[2], base)
      const id = `${ctx.prefix ?? ''}${slug(text)}`
      if (level === 2) ctx.toc.push({ id, text })
      html.push(`<h${Math.min(level, 4)} id="${id}">${text}</h${Math.min(level, 4)}>`)
      i++
      continue
    }
    if (t.startsWith('|')) {
      const rows = []
      while (i < lines.length && lines[i].trim().startsWith('|')) rows.push(lines[i++].trim())
      const cells = (r) => r.replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => inline(c.trim().replace(/\\\|/g, '|'), base))
      const head = cells(rows[0])
      const body = rows.slice(2).map(cells)
      const results = head.length === 5 && head[0] === 'ID'
      const cols = results ? '<colgroup><col style="width:9%"><col style="width:37%"><col style="width:17%"><col style="width:28%"><col style="width:9%"></colgroup>' : ''
      html.push(`<table${results ? ' class="results"' : ''}>${cols}<thead><tr>${head.map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>${body.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`)
      continue
    }
    if (ITEM.test(line)) { const [out, next] = list(lines, i, base, ctx); html.push(out); i = next; continue }
    if (/^!\[[^\]]*\]\([^)]+\)$/.test(t)) {
      const [, alt] = t.match(/^!\[([^\]]*)\]/)
      html.push(`<figure>${inline(t, base)}${alt ? `<figcaption>${esc(alt)}</figcaption>` : ''}</figure>`)
      i++
      continue
    }
    if (t.startsWith('>')) {
      const q = []
      while (i < lines.length && lines[i].trim().startsWith('>')) q.push(lines[i++].trim().replace(/^>\s?/, ''))
      html.push(`<blockquote>${block(q, base, ctx)}</blockquote>`)
      continue
    }
    const para = []
    while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|\||```|>|!\[)/.test(lines[i].trim()) && !ITEM.test(lines[i])) para.push(lines[i++].trim())
    html.push(`<p>${inline(para.join(' '), base)}</p>`)
  }
  return html.join('\n')
}

function list(lines, start, base, ctx) {
  const first = lines[start].match(ITEM)
  const indent = first[1].length
  const ordered = /\d/.test(first[2])
  const items = []
  let i = start
  while (i < lines.length) {
    const m = lines[i].match(ITEM)
    if (!m || m[1].length !== indent || /\d/.test(m[2]) !== ordered) break
    const body = [m[3]]
    i++
    while (i < lines.length) {
      const l = lines[i]
      if (!l.trim()) {
        let j = i
        while (j < lines.length && !lines[j].trim()) j++
        if (j < lines.length && indentOf(lines[j]) > indent) { body.push(''); i = j; continue }
        break
      }
      if (indentOf(l) <= indent) break
      body.push(l.slice(indent + 2))
      i++
    }
    items.push(body)
  }
  const tag = ordered ? 'ol' : 'ul'
  const html = items.map((body) => {
    const [head, ...rest] = body
    const nested = rest.some((l) => l.trim())
    return `<li>${inline(head, base)}${nested ? block(rest, base, ctx) : ''}</li>`
  }).join('')
  return [`<${tag}>${html}</${tag}>`, i]
}

// ───────────────────────────── page

const CSS = `
@page { size: A4; margin: 18mm 16mm 18mm 16mm; }
* { box-sizing: border-box; }
body { font-family: "Inter", "Segoe UI", "Helvetica Neue", Arial, sans-serif; color: #10243a; font-size: 10.5pt; line-height: 1.5; margin: 0; }
.cover { height: 255mm; display: flex; flex-direction: column; justify-content: space-between; padding: 10mm 4mm; page-break-after: always; }
.brand { display: flex; align-items: center; gap: 12px; color: #0b5cad; font-weight: 700; letter-spacing: .18em; font-size: 12pt; }
.brand .mark { width: 38px; height: 38px; border-radius: 10px; background: linear-gradient(135deg, #0b5cad, #19b5d6); }
.cover h1 { font-size: 34pt; line-height: 1.1; margin: 0 0 10px; color: #0a2540; border: 0; padding: 0; }
.cover .subtitle { font-size: 14pt; color: #3c5a78; max-width: 150mm; }
.cover .band { height: 6px; width: 90px; background: linear-gradient(90deg, #0b5cad, #19b5d6); border-radius: 3px; margin: 18px 0; }
.cover .meta { font-size: 10pt; color: #52708e; border-top: 1px solid #d6e2ee; padding-top: 10px; display: flex; justify-content: space-between; }
.toc { page-break-after: always; }
.toc h2 { margin-top: 0; }
.toc ol { padding-left: 0; list-style: none; }
.toc li { padding: 4px 0; border-bottom: 1px dotted #c8d6e4; }
.toc a { color: #10243a; text-decoration: none; }
h1 { font-size: 20pt; color: #0a2540; margin: 0 0 12px; padding-bottom: 8px; border-bottom: 3px solid #19b5d6; }
h1.chapter { page-break-before: always; }
h2 { font-size: 15pt; color: #0b5cad; margin: 22px 0 8px; page-break-after: avoid; }
h2:not(:first-of-type) { }
h3 { font-size: 12pt; color: #0a2540; margin: 16px 0 6px; page-break-after: avoid; }
h4 { font-size: 10.5pt; margin: 12px 0 4px; }
p { margin: 6px 0; }
ul, ol { margin: 6px 0; padding-left: 20px; }
li { margin: 2px 0; }
code { font-family: "JetBrains Mono", Consolas, monospace; font-size: 8.8pt; background: #eef4fa; border: 1px solid #dbe6f0; border-radius: 4px; padding: 0 3px; }
pre { font-family: "JetBrains Mono", Consolas, monospace; font-size: 8pt; background: #f4f8fb; border: 1px solid #dbe6f0; border-radius: 6px; padding: 8px 10px; white-space: pre-wrap; page-break-inside: avoid; }
table { width: 100%; border-collapse: collapse; margin: 8px 0 12px; font-size: 9pt; page-break-inside: auto; }
thead { display: table-header-group; }
tr { page-break-inside: avoid; }
th { background: #0b5cad; color: #fff; text-align: left; padding: 5px 7px; font-weight: 600; }
table.results { table-layout: fixed; font-size: 8.3pt; }
table.results td:first-child { white-space: nowrap; font-weight: 600; }
td { overflow-wrap: anywhere; border-bottom: 1px solid #dde7f0; padding: 5px 7px; vertical-align: top; }
tbody tr:nth-child(even) td { background: #f6f9fc; }
figure { margin: 10px 0 14px; page-break-inside: avoid; text-align: center; }
figure img, li img { max-width: 100%; max-height: 120mm; border: 1px solid #cfdbe7; border-radius: 6px; box-shadow: 0 1px 4px rgba(16,36,58,.12); }
figcaption { font-size: 8.5pt; color: #52708e; margin-top: 4px; }
blockquote { margin: 8px 0; padding: 6px 12px; border-left: 4px solid #19b5d6; background: #f2f9fc; }
strong { color: #0a2540; }
`

function documentHtml(doc, date) {
  const ctx = { toc: [] }
  const chapters = doc.sources.map((src, n) => {
    const base = dirname(join(ROOT, src))
    const lines = readFileSync(join(ROOT, src), 'utf8').split('\n')
    // A single-source guide uses its own "# Title" on the cover; a multi-part report keeps each "#" as a chapter.
    if (doc.sources.length === 1) {
      const body = lines.filter((l, idx) => !(idx === lines.findIndex((x) => x.startsWith('# ')) && l.startsWith('# ')))
      return block(body, base, ctx)
    }
    const chapterCtx = { toc: [], shift: 1, prefix: `c${n}-` }
    const titleLine = lines.find((l) => l.startsWith('# '))
    const title = titleLine.replace(/^#\s+/, '')
    const id = `chapter-${n}`
    ctx.toc.push({ id, text: inline(title, base) })
    const rest = lines.filter((l) => l !== titleLine)
    return `<h1 class="chapter" id="${id}">${inline(title, base)}</h1>${block(rest, base, chapterCtx)}`
  })
  const toc = `<section class="toc"><h2>Contents</h2><ol>${ctx.toc.map((e) => `<li><a href="#${e.id}">${e.text}</a></li>`).join('')}</ol></section>`
  const cover = `<section class="cover"><div class="brand"><div class="mark"></div>${PRODUCT.toUpperCase()}</div>
    <div><div class="band"></div><h1>${esc(doc.title)}</h1><div class="subtitle">${esc(doc.subtitle)}</div></div>
    <div class="meta"><span>${esc(doc.audience)}</span><span>Edition: ${date}</span></div></section>`
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(doc.title)}</title><style>${CSS}</style></head><body>${cover}${toc}<main>${chapters.join('\n')}</main></body></html>`
}

async function shrinkImages(page) {
  await page.evaluate(async () => {
    const images = [...document.images]
    await Promise.all(images.map((img) => (img.complete ? null : new Promise((done) => { img.onload = img.onerror = done }))))
    for (const img of images) {
      if (!img.naturalWidth) continue
      const width = Math.min(1600, img.naturalWidth)
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = Math.round(img.naturalHeight * (width / img.naturalWidth))
      const g = canvas.getContext('2d')
      g.fillStyle = '#fff'
      g.fillRect(0, 0, canvas.width, canvas.height)
      g.drawImage(img, 0, 0, canvas.width, canvas.height)
      img.src = canvas.toDataURL('image/jpeg', 0.82)
    }
    await Promise.all([...document.images].map((img) => (img.complete ? null : new Promise((done) => { img.onload = img.onerror = done }))))
  })
}

async function main() {
  mkdirSync(OUT, { recursive: true })
  const date = new Date().toISOString().slice(0, 10)
  const browser = await chromium.launch({ args: ['--allow-file-access-from-files'] })
  const missing = []
  for (const doc of DOCUMENTS) {
    const html = documentHtml(doc, date)
    const tmp = join(ROOT, 'docs', `.build-${doc.file}.html`)
    writeFileSync(tmp, html)
    const page = await browser.newPage()
    await page.goto(pathToFileURL(tmp).href, { waitUntil: 'load' })
    const broken = await page.evaluate(() => [...document.images].filter((i) => !i.naturalWidth).map((i) => decodeURIComponent(i.src)))
    missing.push(...broken.map((b) => `${doc.file}: missing image ${b}`))
    await shrinkImages(page)
    await page.pdf({
      path: join(OUT, doc.file), format: 'A4', printBackground: true, displayHeaderFooter: true,
      margin: { top: '18mm', bottom: '18mm', left: '16mm', right: '16mm' },
      headerTemplate: '<span></span>',
      footerTemplate: `<div style="width:100%;font-size:7.5pt;color:#6b84a0;padding:0 16mm;display:flex;justify-content:space-between;font-family:Arial,sans-serif"><span>${PRODUCT} · ${esc(doc.title)}</span><span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span></div>`,
    })
    await page.close()
    const { unlinkSync } = await import('node:fs')
    unlinkSync(tmp)
    console.log(`${doc.file}  ${(statSync(join(OUT, doc.file)).size / 1024 / 1024).toFixed(1)} MB`)
  }
  await browser.close()
  if (missing.length) { console.error(missing.join('\n')); process.exit(1) }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main()
