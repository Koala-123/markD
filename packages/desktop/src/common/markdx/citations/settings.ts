// The citation settings a document carries in its YAML front matter, using
// Pandoc's names: `bibliography:` (one file or several) and `csl:`.

const FRONT = /^\uFEFF?---[ \t]*\r?\n(?:([\s\S]*?)\r?\n)?(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/

export interface CitationSettings {
  bibliography: string[]
  /** `csl:` or `citation-style:`; a built-in style id such as `ieee`. */
  style?: string
}

const unquote = (value: string): string => value.replace(/^(["'])(.*)\1$/, '$2').trim()
const withoutComment = (value: string): string => {
  const at = value.search(/[ \t]#/)
  return (at === -1 ? value : value.slice(0, at)).trim()
}

/**
 * ponytail: reads `key: value`, `key: [a, b]` and a `- item` list under the
 * key, which is how these two keys are written. Not a YAML parser.
 */
export const citationSettings = (markdown: string): CitationSettings => {
  const front = FRONT.exec(markdown)?.[1]
  const settings: CitationSettings = { bibliography: [] }
  if (!front) return settings
  const lines = front.split(/\r?\n/)
  lines.forEach((line, index) => {
    const head = /^(bibliography|csl|citation-style)[ \t]*:(?=[ \t]|$)(.*)$/.exec(line)
    if (!head) return
    const value = withoutComment(head[2])
    if (head[1] !== 'bibliography') {
      settings.style ??= unquote(value) || undefined
    } else if (value.startsWith('[')) {
      settings.bibliography.push(...value.replace(/^\[|\]$/g, '').split(',').map(unquote).filter(Boolean))
    } else if (value) {
      settings.bibliography.push(unquote(value))
    } else {
      for (const next of lines.slice(index + 1)) {
        const item = /^[ \t]+-[ \t]+(.*)$/.exec(next)
        if (!item) break
        settings.bibliography.push(unquote(withoutComment(item[1])))
      }
    }
  })
  return settings
}
