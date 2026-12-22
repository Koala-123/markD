import CSL from 'citeproc'
import { findCitations, type CiteItem } from 'common/markdx/citations/pandoc'
import type { CslItem } from '@shared/types/markdxZotero'
import { CSL_LOCALE_EN_US } from './styles'

export interface FormattedCitations {
  /** The text with each resolvable `[@key]` replaced by its in-text form. */
  markdown: string
  /** One Markdown line per cited reference, in the style's order. */
  bibliography: string[]
  /** Keys cited in the text that the library does not have. Those citations stay as typed. */
  missing: string[]
}

const LABELS: Record<string, string> = { p: 'page', pp: 'page', ch: 'chapter', chap: 'chapter', sec: 'section', fig: 'figure' }

/** "p. 33" → a locator citeproc understands; anything else stays suffix text. */
const toCiteprocItem = ({ key, prefix, suffix, suppressAuthor }: CiteItem): Record<string, unknown> => {
  const item: Record<string, unknown> = { id: key }
  if (prefix) item.prefix = `${prefix} `
  if (suppressAuthor) item['suppress-author'] = true
  const locator = /^(p|pp|ch|chap|sec|fig)\.?\s*([\w\-–—]+(?:[,\s]+[\w\-–—]+)*)$/i.exec(suffix)
  if (locator) {
    item.label = LABELS[locator[1].toLowerCase()]
    item.locator = locator[2]
  } else if (suffix) item.suffix = ` ${suffix}`
  return item
}

// Text that goes back into Markdown must not turn into markup.
const escapeMarkdown = (text: string): string =>
  text.replace(/[\\*[\]<>`]/g, '\\$&').replace(/(^|\s)_|_(?=\s|$)/g, (all) => all.replace('_', '\\_'))

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00A0' }
const decode = (text: string): string =>
  text.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (all, code: string) => {
    if (code[0] === '#') {
      const n = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : Number(code.slice(1))
      return Number.isFinite(n) ? String.fromCodePoint(n) : all
    }
    return ENTITIES[code.toLowerCase()] ?? all
  })

/** citeproc's HTML for one reference → one line of Markdown. */
const entryToMarkdown = (html: string): string => {
  let out = ''
  for (const piece of html.replace(/<\/div>\s*<div[^>]*>/g, ' ').split(/(<[^>]+>)/)) {
    if (!piece.startsWith('<')) out += escapeMarkdown(decode(piece))
    else if (/^<(i|em)[\s>]/.test(piece) || /^<\/(i|em)>/.test(piece)) out += '*'
    else if (/^<(b|strong)[\s>]/.test(piece) || /^<\/(b|strong)>/.test(piece)) out += '**'
  }
  return out.replace(/\s+/g, ' ').trim()
}

export const formatCitations = (markdown: string, library: readonly CslItem[], styleXml: string): FormattedCitations => {
  const clusters = findCitations(markdown)
  if (!clusters.length) return { markdown, bibliography: [], missing: [] }
  const byId = new Map(library.map((item) => [item.id, item]))
  const missing = new Set<string>()
  const usable = clusters.filter((cluster) => {
    const gone = cluster.items.filter((item) => !byId.has(item.key))
    for (const item of gone) missing.add(item.key)
    return gone.length === 0
  })
  if (!usable.length) return { markdown, bibliography: [], missing: [...missing] }

  const engine = new CSL.Engine(
    { retrieveLocale: () => CSL_LOCALE_EN_US, retrieveItem: (id) => byId.get(id) },
    styleXml,
    'en-US'
  )
  engine.setOutputFormat('text')
  engine.updateItems([...new Set(usable.flatMap((cluster) => cluster.items.map((item) => item.key)))])
  const rendered = engine.rebuildProcessorState(
    usable.map((cluster, n) => ({
      citationID: `c${n}`,
      citationItems: cluster.items.map(toCiteprocItem),
      properties: { noteIndex: 0 }
    })),
    'text'
  )
  let out = markdown
  for (let n = usable.length - 1; n >= 0; n--) {
    const text = escapeMarkdown(rendered[n][2].replace(/\s+/g, ' '))
    out = out.slice(0, usable[n].start) + text + out.slice(usable[n].end)
  }
  engine.setOutputFormat('html')
  const bibliography = engine.makeBibliography()
  return {
    markdown: out,
    bibliography: bibliography ? bibliography[1].map(entryToMarkdown) : [],
    missing: [...missing]
  }
}
