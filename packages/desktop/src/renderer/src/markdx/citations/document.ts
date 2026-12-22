import { citationSettings } from 'common/markdx/citations/settings'
import type { CslItem } from '@shared/types/markdxZotero'
import { formatCitations } from './format'
import { styleFor } from './styles'

export interface CitedDocument {
  markdown: string
  missing: string[]
  unknownStyle: string | undefined
}

// ponytail: the first heading is found by pattern, so a "## References" line
// inside a code fence would be taken for it. Parse blocks if that ever happens.
const REFERENCES_HEADING = /^#{1,6}[ \t]+(?:References|Bibliography)[ \t]*#*[ \t]*$/im

/**
 * The text for export: each `[@key]` becomes the style's in-text form and the
 * cited works are listed under a "References" heading. A heading the author
 * already wrote ("References" or "Bibliography") gets the list; otherwise one is
 * added at the end. The open document is not changed.
 */
export const citeDocument = (markdown: string, library: readonly CslItem[], title: string): CitedDocument => {
  const { style: wanted } = citationSettings(markdown)
  const style = styleFor(wanted)
  const result = formatCitations(markdown, library, style.xml)
  const unknownStyle = style.known ? undefined : wanted
  if (!result.bibliography.length) return { markdown: result.markdown, missing: result.missing, unknownStyle }
  const entries = result.bibliography.join('\n\n')
  const heading = REFERENCES_HEADING.exec(result.markdown)
  if (heading) {
    const at = heading.index + heading[0].length
    const after = result.markdown.slice(at).replace(/^\s+/, '')
    return {
      markdown: `${result.markdown.slice(0, at)}\n\n${entries}\n${after ? `\n${after}` : ''}`,
      missing: result.missing,
      unknownStyle
    }
  }
  return { markdown: `${result.markdown.replace(/\s+$/, '')}\n\n## ${title}\n\n${entries}\n`, missing: result.missing, unknownStyle }
}
