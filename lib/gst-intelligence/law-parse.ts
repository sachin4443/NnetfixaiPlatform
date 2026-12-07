/**
 * Parsing of official statute text (CBIC / GST Council HTML and PDF) into
 * sections. Pure functions, no I/O: used by the loader and by the script that
 * refreshes the bundled snapshots (scripts/gst/build-law-snapshots.mts).
 */

export type ParsedSection = {
  /** "16", "74A", "Schedule I" */
  number: string
  heading: string
  chapter: string | null
  text: string
  ordinal: number
  kind: 'SECTION' | 'SCHEDULE' | 'ARTICLE'
}

const ENTITIES: Record<string, string> = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', hellip: '…' }
function decode(text: string) {
  return text
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&([a-z]+);/gi, (match, name) => ENTITIES[name.toLowerCase()] ?? match)
}

const ROMAN = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii', 'xiii', 'xiv', 'xv', 'xvi', 'xvii', 'xviii', 'xix', 'xx']
function marker(type: string, index: number) {
  if (type === 'a') return `(${String.fromCharCode(97 + (index % 26))})`
  if (type === 'A') return `(${String.fromCharCode(65 + (index % 26))})`
  if (type === 'i') return `(${ROMAN[index] ?? index + 1})`
  return `(${index + 1})`
}

/**
 * HTML of an Act page to plain text. Lists keep their clause labels
 * ((a), (b) … for the CBIC "sub-section-ol-la" lists), block elements become
 * line breaks, scripts and navigation are dropped.
 */
export function htmlToLegalText(html: string): string {
  const body = html.replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style|noscript|head|nav|footer)\b[\s\S]*?<\/\1>/gi, '')
  const lists: { type: string; index: number }[] = []
  let out = ''
  const tokens = body.split(/(<[^>]+>)/)
  for (const token of tokens) {
    if (!token.startsWith('<')) { out += decode(token).replace(/\s+/g, ' '); continue }
    const tag = /^<\/?\s*([a-z0-9]+)/i.exec(token)?.[1]?.toLowerCase() ?? ''
    const closing = token.startsWith('</')
    if (tag === 'ol' || tag === 'ul') {
      if (closing) lists.pop()
      else {
        const cls = /class="([^"]*)"/i.exec(token)?.[1] ?? ''
        const typeAttr = /type="([^"]*)"/i.exec(token)?.[1] ?? ''
        const type = tag === 'ul' ? 'ul' : typeAttr || (/-la\b/.test(cls) ? 'a' : /-lr\b/.test(cls) ? 'i' : /-ua\b/.test(cls) ? 'A' : '1')
        lists.push({ type, index: 0 })
      }
      out += '\n'
      continue
    }
    if (tag === 'li' && !closing) {
      const list = lists[lists.length - 1]
      out += '\n'
      if (list && list.type !== 'ul') { out += `${marker(list.type, list.index)} `; list.index += 1 }
      continue
    }
    if (/^(br|p|div|tr|h[1-6]|li|table|td|th|dt|dd|section|article|blockquote)$/.test(tag)) out += '\n'
  }
  return out.split('\n').map((line) => line.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n')
}

/** PDF text: drops page markers, running headers and bare page numbers; joins hyphenated breaks. */
export function cleanPdfLegalText(text: string): string {
  const lines = text.replace(/\r/g, '').split('\n')
  const out: string[] = []
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!.replace(/\s+/g, ' ').trim()
    if (!line) continue
    if (/^--\s*\d+\s+of\s+\d+\s*--$/.test(line)) continue
    if (/^\d{1,4}$/.test(line)) continue
    // Running header: a CHAPTER line directly followed by a page number line.
    if (/^CHAPTER\s+[IVXLC]+[A-Z]?\b/.test(line) && /^\d{1,4}$/.test((lines[i + 1] ?? '').trim())) { i++; continue }
    out.push(line)
  }
  // Re-flow hard-wrapped lines: a line continues the previous one unless it starts a clause,
  // proviso, explanation, section, chapter, schedule or footnote.
  const structural = /^(?:\[?\s*\(|Provided\b|Explanation\b|Illustration\b|\[?\d{1,3}[A-Z]{0,3}\s*\.|CHAPTER\b|(?:THE\s+)?[A-Z]+\s+SCHEDULE\b|SCHEDULE\b|\d{1,3}\s+[A-Z])/
  const flowed: string[] = []
  for (const line of out) {
    const previous = flowed[flowed.length - 1]
    if (previous !== undefined && !structural.test(line) && !/[:;]$/.test(previous)) flowed[flowed.length - 1] = `${previous} ${line}`
    else flowed.push(line)
  }
  return flowed.join('\n').replace(/―|‖/g, '"').replace(/(\w)- (\w)/g, '$1$2')
}

const SECTION_NUMBER = /^\[?\s*(\d{1,3}[A-Z]{0,3})\s*\.\s*\[?\s*(.*)$/

/**
 * "16. Eligibility and conditions for taking input tax credit.— (1) Every …" (PDF),
 * "16. Eligibility and conditions for taking input tax credit." on its own line (HTML),
 * "15. Value of taxable supply" or "63. Assessment of unregistered persons. Notwithstanding …".
 */
function sectionStart(line: string): { number: string; heading: string; rest: string } | null {
  const match = SECTION_NUMBER.exec(line)
  if (!match) return null
  const body = match[2]!.trim()
  if (!/^[A-Z“"‘']/.test(body)) return null
  const dash = /^(.{2,220}?)\.?\s*\]?\s*[—–]{1,2}\s*(.*)$/.exec(body)
  if (dash && !/\.\s+[A-Z(]/.test(dash[1]!)) return { number: match[1]!, heading: dash[1]!, rest: dash[2] ?? '' }
  const alone = /^((?:[^.]|\.(?=[,;)]))(?:[^.]|\.(?=[,;)])){1,219})\.?\]?$/.exec(body)
  if (alone) return { number: match[1]!, heading: alone[1]!, rest: '' }
  const sentence = /^((?:[^.]|\.(?=[,;)])){2,140})\.\s+(\S.*)$/.exec(body)
  if (sentence) return { number: match[1]!, heading: sentence[1]!, rest: sentence[2]! }
  return null
}

const CHAPTER = /^CHAPTER\s+([IVXLC]+[A-Z]?)\b\s*[-–—:.]?\s*(.*)$/i
// Upper case only: "Schedule II, and" inside a sentence is a cross-reference, not a schedule.
const SCHEDULE = /^(?:\[?\s*)?(?:THE\s+)?((?:FIRST|SECOND|THIRD|FOURTH|FIFTH|SIXTH|SEVENTH|EIGHTH)\s+SCHEDULE|SCHEDULE\s*[-–—]?\s*[IVXLC0-9]+)\]?\.?(?:\s+([\[(A-Z].*))?$/
const ARRANGEMENT = /^ARRANGEMENT OF SECTIONS$/i

function sectionValue(number: string) {
  const match = /^(\d+)([A-Z]*)$/.exec(number)
  if (!match) return 0
  const suffix = match[2] ? match[2].split('').reduce((sum, ch) => sum * 27 + (ch.charCodeAt(0) - 64), 0) : 0
  return Number(match[1]) * 1000 + Math.min(suffix, 999)
}

/**
 * Splits an Act into sections. A line is a section start only when its number
 * follows the previous one in order (allowing omitted sections and inserted
 * "A/B" sections) — so cross-references such as "16. of the Act" inside a
 * definition never start a section. The table of contents ("ARRANGEMENT OF
 * SECTIONS") is skipped by restarting when numbering goes back to 1.
 */
export function splitActSections(text: string, options: { maxGap?: number } = {}): ParsedSection[] {
  const maxGap = options.maxGap ?? 12
  const lines = text.split('\n').map((line) => line.trim()).filter(Boolean)
  let sections: ParsedSection[] = []
  let current: ParsedSection | null = null
  let chapter: string | null = null
  let last = 0
  let inSchedules = false
  const flush = () => { if (current) { current.text = current.text.trim(); sections.push(current); current = null } }

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]!
    if (ARRANGEMENT.test(line)) continue
    // Table-of-contents entries end with a page number ("CHAPTER V INPUT TAX CREDIT 38", "SCHEDULE I 197").
    if (/^(?:CHAPTER|SCHEDULE)\b.*\s\d{1,4}$/i.test(line)) continue
    const chapterMatch = CHAPTER.exec(line)
    if (chapterMatch && line.length < 160) {
      const title = chapterMatch[2]?.trim() || lines[index + 1]?.trim() || ''
      chapter = `Chapter ${chapterMatch[1]!.toUpperCase()}${title && !sectionStart(title) ? ` — ${title.replace(/\.$/, '')}` : ''}`
      if (!current) continue
    }
    const scheduleMatch = SCHEDULE.exec(line)
    if (scheduleMatch && line.length < 140 && sections.length + (current ? 1 : 0) > 3) {
      flush()
      inSchedules = true
      const label = scheduleMatch[1]!.replace(/\s+/g, ' ').replace(/^schedule/i, 'Schedule').replace(/\bSCHEDULE\b/, 'Schedule')
      const name = /^schedule/i.test(label) ? label.replace(/\s*[-–—]\s*/, ' ') : label.replace(/(\w+) Schedule/i, (_, w: string) => `${w[0]!.toUpperCase()}${w.slice(1).toLowerCase()} Schedule`)
      current = { number: name, heading: scheduleMatch[2]?.trim() || name, chapter: null, text: '', ordinal: sections.length + 1, kind: 'SCHEDULE' }
      continue
    }
    const start = sectionStart(line)
    if (start) {
      const value = sectionValue(start.number)
      // Numbering back at 1 after many sections: what came before was the table of contents.
      const seen = sections.length + (current ? 1 : 0)
      const bodyChars = sections.reduce((sum, section) => sum + section.text.length, 0) + (current?.text.length ?? 0)
      const restart = value === 1000 && last > 3000 && seen > 3 && bodyChars < seen * 60
      if (inSchedules && !restart) { if (current) current.text += `\n${line}`; continue }
      if (restart) inSchedules = false
      const inOrder = value > last && value - last <= maxGap * 1000
      if (restart) { sections = []; current = null; last = 0 }
      if (restart || inOrder) {
        flush()
        current = { number: start.number, heading: start.heading.replace(/[.\]]+$/, '').trim(), chapter, text: start.rest, ordinal: sections.length + 1, kind: 'SECTION' }
        last = value
        continue
      }
    }
    if (current) current.text += `${current.text ? '\n' : ''}${line}`
  }
  flush()
  // The same schedule heading can appear twice (title page and body): keep one, with all its text.
  const merged: ParsedSection[] = []
  for (const section of sections) {
    const twin = section.kind === 'SCHEDULE' ? merged.find((item) => item.kind === 'SCHEDULE' && item.number === section.number) : undefined
    if (twin) twin.text = `${twin.text}\n${section.text}`.trim()
    else merged.push(section)
  }
  sections = merged
  // A table of contents parsed as sections has (almost) no body text: drop those.
  return sections.filter((section) => section.kind === 'SCHEDULE' || section.text.length > 20 || section.heading.length > 3).map((section, i) => ({ ...section, ordinal: i + 1 }))
}

/** Articles of a constitutional amendment Act ("2. Insertion of new article 246A.— …"). */
export function splitAmendmentAct(text: string): ParsedSection[] {
  return splitActSections(text).map((section) => ({ ...section, kind: 'ARTICLE' as const }))
}

export function normaliseForCompare(text: string) {
  return text.toLowerCase().replace(/\[|\]|\d+(?=\s|$)/g, '').replace(/[^a-z]+/g, ' ').trim()
}
