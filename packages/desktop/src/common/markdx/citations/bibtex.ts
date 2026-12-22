// BibTeX / BibLaTeX → CSL-JSON, for the plain-file tier of the library.
//
// ponytail: a small reader for what Zotero and Better BibTeX write, not a
// LaTeX engine. Accents and the common escapes are converted; macros, math and
// custom commands are left as written. Swap for a full parser if a library
// turns out to need it.
import type { CslItem, CslName } from '../../../shared/types/markdxZotero'

type Fields = Record<string, string>
export interface BibEntry {
  type: string
  key: string
  fields: Fields
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

/** Reads one `{...}` or `"..."` or bare value starting at `at`. */
const readValue = (src: string, at: number, macros: Fields): { text: string; end: number } => {
  let i = at
  let text = ''
  for (;;) {
    while (/\s/.test(src[i] ?? '')) i++
    const c = src[i]
    if (c === '{') {
      let depth = 0
      const from = i + 1
      for (; i < src.length; i++) {
        if (src[i] === '\\') i++
        else if (src[i] === '{') depth++
        else if (src[i] === '}' && --depth === 0) break
      }
      text += src.slice(from, i)
      i++
    } else if (c === '"') {
      const from = ++i
      for (let depth = 0; i < src.length && !(src[i] === '"' && depth === 0); i++) {
        if (src[i] === '\\') i++
        else if (src[i] === '{') depth++
        else if (src[i] === '}') depth--
      }
      text += src.slice(from, i)
      i++
    } else {
      const bare = /^[^\s,#{}"=)]+/.exec(src.slice(i))
      if (!bare) return { text, end: i }
      const word = bare[0]
      text += /^\d+$/.test(word) ? word : (macros[word.toLowerCase()] ?? word)
      i += word.length
    }
    while (/\s/.test(src[i] ?? '')) i++
    if (src[i] !== '#') return { text, end: i }
    i++
  }
}

export const parseBibEntries = (src: string): BibEntry[] => {
  const entries: BibEntry[] = []
  const macros: Fields = Object.fromEntries(MONTHS.map((m, n) => [m, String(n + 1)]))
  const head = /@([A-Za-z]+)\s*([{(])/g
  for (let m = head.exec(src); m; m = head.exec(src)) {
    const kind = m[1].toLowerCase()
    let i = head.lastIndex
    if (kind === 'comment' || kind === 'preamble') continue
    if (kind === 'string') {
      const name = /^\s*([^\s=]+)\s*=/.exec(src.slice(i))
      if (name) {
        const value = readValue(src, i + name[0].length, macros)
        macros[name[1].toLowerCase()] = value.text
        head.lastIndex = value.end
      }
      continue
    }
    const key = /^\s*([^\s,]+)\s*,/.exec(src.slice(i))
    if (!key) continue
    i += key[0].length
    const fields: Fields = {}
    for (;;) {
      const field = /^\s*,?\s*([A-Za-z][\w-]*)\s*=/.exec(src.slice(i))
      if (!field) break
      const value = readValue(src, i + field[0].length, macros)
      fields[field[1].toLowerCase()] = value.text
      i = value.end
    }
    head.lastIndex = i
    entries.push({ type: kind, key: key[1], fields })
  }
  return entries
}

const COMBINING: Record<string, string> = {
  "'": '\u0301', '`': '\u0300', '^': '\u0302', '"': '\u0308', '~': '\u0303', '=': '\u0304', '.': '\u0307', c: '\u0327', v: '\u030C', u: '\u0306', H: '\u030B'
}
const LETTERS: Record<string, string> = { '\\ss': 'ß', '\\o': 'ø', '\\O': 'Ø', '\\ae': 'æ', '\\AE': 'Æ', '\\aa': 'å', '\\AA': 'Å', '\\l': 'ł', '\\L': 'Ł', '\\i': 'ı' }

/** LaTeX text → plain text. Braces only protect capitals in BibTeX, so they go. */
export const unTex = (value: string): string =>
  value
    .replace(/\\([^\sA-Za-z])\s*\{?(\\?[A-Za-z])\}?/g, (all, mark: string, letter: string) =>
      COMBINING[mark] ? `${letter === '\\i' ? 'i' : letter}${COMBINING[mark]}` : all)
    .replace(/\\([cvuH])\s*\{(\w)\}/g, (_all, mark: string, letter: string) => letter + COMBINING[mark])
    .replace(/\\(?:ss|o|O|ae|AE|aa|AA|l|L|i)(?![A-Za-z])\s?/g, (all) => LETTERS[all.trim()] ?? all)
    .replace(/\\([&%$#_{}])/g, '$1')
    .replace(/--+/g, (dashes) => (dashes.length === 2 ? '–' : '—'))
    .replace(/[{}]/g, '')
    .replace(/~/g, '\u00A0')
    .replace(/\s+/g, ' ')
    .trim()
    .normalize('NFC')

// "van der Berg" → particle "van der", family "Berg", as CSL wants them.
const familyName = (raw: string): CslName => {
  const family = unTex(raw)
  const particle = /^((?:[a-z]+\s+)+)(\S.*)$/.exec(family)
  return particle ? { 'non-dropping-particle': particle[1].trim(), family: particle[2] } : { family }
}

const parseName = (raw: string): CslName => {
  const name = raw.trim()
  // "{World Health Organization}": one unit, not Given Family.
  if (/^\{[^]*\}$/.test(name)) return { literal: unTex(name) }
  const comma = name.split(/\s*,\s*/)
  if (comma.length >= 2) return { ...familyName(comma[0]), given: unTex(comma.slice(1).join(' ')) }
  const words = name.split(/\s+/)
  if (words.length === 1) return familyName(words[0])
  // Lower-case particles ("van", "de la") belong to the family name.
  let split = words.length - 1
  while (split > 1 && /^[a-z]/.test(words[split - 1])) split--
  return { ...familyName(words.slice(split).join(' ')), given: unTex(words.slice(0, split).join(' ')) }
}

const parseNames = (raw: string): CslName[] =>
  raw.split(/\s+and\s+/i).filter((n) => n.trim()).map(parseName)

const TYPES: Record<string, string> = {
  article: 'article-journal',
  book: 'book',
  booklet: 'pamphlet',
  inbook: 'chapter',
  incollection: 'chapter',
  inproceedings: 'paper-conference',
  conference: 'paper-conference',
  manual: 'book',
  mastersthesis: 'thesis',
  phdthesis: 'thesis',
  thesis: 'thesis',
  proceedings: 'book',
  techreport: 'report',
  report: 'report',
  unpublished: 'manuscript',
  online: 'webpage',
  electronic: 'webpage',
  www: 'webpage',
  misc: 'document'
}

const parseIssued = (fields: Fields): CslItem['issued'] | undefined => {
  const date = /^(\d{4})(?:-(\d{1,2}))?(?:-(\d{1,2}))?/.exec(fields.date ?? '')
  if (date) return { 'date-parts': [[date[1], date[2], date[3]].filter(Boolean).map(Number)] }
  const year = /\d{4}/.exec(fields.year ?? '')
  if (!year) return fields.year ? { literal: unTex(fields.year) } : undefined
  const month = /^\d{1,2}$/.test(fields.month ?? '') ? Number(fields.month) : MONTHS.indexOf((fields.month ?? '').slice(0, 3).toLowerCase()) + 1
  return { 'date-parts': [month >= 1 && month <= 12 ? [Number(year[0]), month] : [Number(year[0])]] }
}

export const bibEntryToCsl = ({ type, key, fields }: BibEntry): CslItem => {
  const item: CslItem = { id: key, type: TYPES[type] ?? 'document' }
  const text = (name: string): string | undefined => (fields[name] ? unTex(fields[name]) : undefined)
  const set = (csl: string, ...bib: string[]): void => {
    for (const name of bib) {
      const value = text(name)
      if (value) {
        item[csl] = value
        return
      }
    }
  }
  set('title', 'title')
  if (fields.author) item.author = parseNames(fields.author)
  if (fields.editor) item.editor = parseNames(fields.editor)
  const issued = parseIssued(fields)
  if (issued) item.issued = issued
  set('container-title', 'journal', 'journaltitle', 'booktitle')
  set('volume', 'volume')
  set('issue', 'number', 'issue')
  set('page', 'pages')
  set('publisher', 'publisher', 'institution', 'school', 'organization')
  set('publisher-place', 'address', 'location')
  set('edition', 'edition')
  set('DOI', 'doi')
  set('URL', 'url')
  set('ISBN', 'isbn')
  set('ISSN', 'issn')
  set('abstract', 'abstract')
  if (typeof item.page === 'string') item.page = item.page.replace(/\s*[–—-]+\s*/, '–')
  return item
}

/** `.bib` text → CSL items. Entries without a title or author are kept: a citation can still resolve. */
export const parseBibtex = (src: string): CslItem[] => parseBibEntries(src).map(bibEntryToCsl)

/** Reads CSL-JSON: an array of items, or `{ items: [...] }` as Zotero's API sends. */
export const parseCslJson = (src: string): CslItem[] => {
  const data = JSON.parse(src) as unknown
  const list = Array.isArray(data) ? data : (data as { items?: unknown }).items
  if (!Array.isArray(list)) throw new Error('not a CSL-JSON list')
  return list.flatMap((entry): CslItem[] => {
    if (!entry || typeof entry !== 'object') return []
    const item = entry as CslItem
    // Zotero's local API names items by a URL; Better BibTeX by the citation key.
    const key = typeof item['citation-key'] === 'string' && item['citation-key'] ? item['citation-key'] : String(item.id ?? '')
    const id = key.replace(/^.*\/items\//, '')
    return id ? [{ ...item, id }] : []
  })
}

/** CSL-JSON when the text starts like JSON, BibTeX otherwise. */
export const parseLibraryText = (src: string): CslItem[] =>
  /^\s*[[{]/.test(src) ? parseCslJson(src) : parseBibtex(src)
