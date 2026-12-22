/** A fenced code block marked to run: ```` ```python {run} ````. */
export interface Cell {
  /** Position among the document's runnable cells, from 0. */
  index: number
  /** The first word of the info string, lowercase ('' when there is none). */
  language: string
  code: string
  /** Zero-based lines of the opening and closing fence. */
  startLine: number
  endLine: number
  /**
   * Set when the cell asks for a Jupyter kernel instead of the built-in
   * runtime: ```` ```python {run kernel} ```` for the default kernel of the
   * language, ```` {run kernel=ir} ```` for a named one.
   */
  kernel?: { name: string | null }
}

const RUN_MARK = /(^|\s)\{run(?:\s+kernel(?:=([A-Za-z0-9_.-]+))?)?\}(\s|$)/
const OPEN = /^( {0,3})(`{3,}|~{3,})[ \t]*(.*)$/

/**
 * Finds the runnable cells of a Markdown document. Every fence is tracked, not
 * only marked ones, so a ```` ``` ```` example inside a longer fence is never
 * mistaken for a cell. Pure; runs on every keystroke in Notebook mode.
 */
export const parseCells = (markdown: string): Cell[] => {
  const lines = markdown.split(/\r?\n/)
  const cells: Cell[] = []
  let i = 0
  while (i < lines.length) {
    const open = OPEN.exec(lines[i])
    // The info string of a backtick fence cannot contain a backtick.
    if (!open || (open[2][0] === '`' && open[3].includes('`'))) {
      i++
      continue
    }
    const [, indent, fence, info] = open
    const close = new RegExp(`^ {0,3}${fence[0]}{${fence.length},}[ \\t]*$`)
    let end = i + 1
    while (end < lines.length && !close.test(lines[end])) end++
    const mark = RUN_MARK.exec(info)
    if (mark) {
      const first = info.trim().split(/\s+/)[0] ?? ''
      cells.push({
        index: cells.length,
        language: first.startsWith('{') ? '' : first.toLowerCase(),
        code: lines
          .slice(i + 1, end)
          .map((line) => line.slice(Math.min(indent.length, line.length - line.trimStart().length)))
          .join('\n'),
        startLine: i,
        endLine: Math.min(end, lines.length - 1),
        ...(mark[0].includes('kernel') ? { kernel: { name: mark[2] ?? null } } : {})
      })
    }
    i = end + 1
  }
  return cells
}
