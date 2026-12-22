const escapeHtml = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const cell = (value: unknown): string =>
  escapeHtml(typeof value === 'string' ? value : value === undefined ? '' : JSON.stringify(value) ?? String(value))

/**
 * An HTML table from an array of objects, or an array of arrays (the first is
 * the header). Every value is escaped; the output is still sanitised and shown
 * in a sandboxed frame like all HTML output.
 */
export const renderTableHtml = (rows: unknown): string => {
  if (!Array.isArray(rows) || rows.length === 0) return '<table></table>'
  const objects = rows.every((row) => typeof row === 'object' && row !== null && !Array.isArray(row))
  const header: unknown[] = objects
    ? [...new Set(rows.flatMap((row) => Object.keys(row as object)))]
    : (rows[0] as unknown[])
  const body = objects
    ? rows.map((row) => header.map((key) => (row as Record<string, unknown>)[key as string]))
    : (rows.slice(1) as unknown[][])
  const head = `<thead><tr>${header.map((name) => `<th scope="col">${cell(name)}</th>`).join('')}</tr></thead>`
  const lines = body.map((row) => `<tr>${(Array.isArray(row) ? row : [row]).map((value) => `<td>${cell(value)}</td>`).join('')}</tr>`)
  return `<table>${head}<tbody>${lines.join('')}</tbody></table>`
}
