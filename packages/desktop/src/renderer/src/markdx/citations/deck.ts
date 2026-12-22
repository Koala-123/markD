import { citationSettings } from 'common/markdx/citations/settings'
import type { CslItem } from '@shared/types/markdxZotero'
import { formatCitations } from './format'
import { styleFor } from './styles'

export interface CitedDeck {
  markdown: string
  /**
   * Zero-based line where the generated References slides begin. A slide that
   * starts here or later is not in the file, so it must not be editable.
   */
  generatedFromLine: number | undefined
  missing: string[]
  /** `csl:` named a style that is not built in, so the default was used. */
  unknownStyle: string | undefined
}

// A References slide that is too full is cut off by the slide's edge, not
// scrolled, so references are spread over as many slides as they need.
const MAX_CHARS_PER_SLIDE = 1100

const pages = (entries: string[]): string[][] => {
  const result: string[][] = [[]]
  let used = 0
  for (const entry of entries) {
    if (used + entry.length > MAX_CHARS_PER_SLIDE && result[result.length - 1].length) {
      result.push([])
      used = 0
    }
    result[result.length - 1].push(entry)
    used += entry.length
  }
  return result
}

/**
 * Replaces `[@key]` in a deck with the style's in-text form and appends the
 * references as slides. Line count above the appended slides is unchanged
 * (a citation never spans lines), so slide numbers and line maps still hold.
 */
export const citeDeck = (markdown: string, library: readonly CslItem[], title: string): CitedDeck => {
  const { style: wanted } = citationSettings(markdown)
  const style = styleFor(wanted)
  const result = formatCitations(markdown, library, style.xml)
  const unknownStyle = style.known ? undefined : wanted
  if (!result.bibliography.length) {
    return { markdown: result.markdown, generatedFromLine: undefined, missing: result.missing, unknownStyle }
  }
  const body = result.markdown.replace(/\s+$/, '')
  const slides = pages(result.bibliography).map(
    (page, index, all) =>
      `# ${title}${all.length > 1 ? ` (${index + 1}/${all.length})` : ''}\n\n${page.map((entry) => `- ${entry}`).join('\n')}`
  )
  return {
    markdown: `${body}\n\n---\n\n${slides.join('\n\n---\n\n')}\n`,
    generatedFromLine: body.split('\n').length,
    missing: result.missing,
    unknownStyle
  }
}
