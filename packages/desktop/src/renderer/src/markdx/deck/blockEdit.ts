// Typing on a slide edits one top-level block's lines in the Markdown.
// `start` and `end` are zero-based source lines, end exclusive.

/** The Markdown a block was written as. */
export const blockText = (markdown: string, start: number, end: number): string =>
  markdown.split('\n').slice(start, end).join('\n')

/**
 * Puts `text` in place of the block. Returns the new document and the block's
 * new end line, because typing Enter or deleting a line changes its length.
 */
export const spliceBlock = (
  markdown: string,
  start: number,
  end: number,
  text: string
): { markdown: string; end: number } => {
  const lines = markdown.split('\n')
  const replacement = text.split('\n')
  lines.splice(start, end - start, ...replacement)
  return { markdown: lines.join('\n'), end: start + replacement.length }
}

export const NEW_BLOCK_TEXT = 'Text'

/**
 * Adds a one-line paragraph at the end of a slide that has no blocks. `slideEnd`
 * is the zero-based line where the next slide's `---` is, or the line count.
 * A blank line goes on both sides: right before a `---`, a text line would turn
 * into a heading.
 */
export const appendBlock = (
  markdown: string,
  slideEnd: number
): { markdown: string; start: number; end: number } => {
  const lines = markdown.split('\n')
  let at = Math.min(slideEnd, lines.length)
  while (at > 0 && !lines[at - 1].trim()) at--
  const inserted = ['', NEW_BLOCK_TEXT]
  if (at < lines.length && lines[at].trim()) inserted.push('')
  // A blank line is already there when the next line was blank before.
  lines.splice(at, 0, ...inserted)
  return { markdown: lines.join('\n'), start: at + 1, end: at + 2 }
}
