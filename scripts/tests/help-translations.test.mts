// Coverage check for the built-in Hindi and Tamil help: every article, menu and tour step is translated,
// and every menu label has a Hindi/Tamil sidebar name.  Run: node --experimental-strip-types --import ./scripts/tests/ts-resolve.mjs scripts/tests/help-translations.test.mts
import { ARTICLES, ORG_MENUS, ROOT_MENUS, TOURS } from '../../lib/help/content.ts'
import { HELP_TRANSLATIONS } from '../../lib/help/i18n/index.ts'
import { MENU_TEXT } from '../../lib/i18n/messages.ts'

let failed = 0
const check = (ok: boolean, what: string) => { if (!ok) { failed++; console.log(`FAIL  ${what}`) } }
let checks = 0
for (const lang of ['hi', 'ta'] as const) {
  const tr = HELP_TRANSLATIONS[lang]
  for (const a of ARTICLES) {
    checks++
    const t = tr.articles[a.id]
    check(Boolean(t?.title && t?.summary), `${lang} article ${a.id}`)
    if (t) check(t.steps.length === a.steps.length, `${lang} article ${a.id} steps ${t.steps.length}/${a.steps.length}`)
  }
  for (const m of [...ROOT_MENUS, ...ORG_MENUS]) { checks++; check(Boolean(tr.menus[m.label]), `${lang} menu description ${m.label}`); check(Boolean(MENU_TEXT[m.label]?.[lang]), `${lang} sidebar name ${m.label}`) }
  for (const tour of TOURS) { checks++; check(tr.tours[tour.audience]?.length === tour.steps.length, `${lang} tour ${tour.audience} ${tr.tours[tour.audience]?.length}/${tour.steps.length}`) }
}
console.log(`\n${checks - failed}/${checks} translation checks passed`)
process.exit(failed ? 1 : 0)
