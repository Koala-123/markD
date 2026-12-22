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
