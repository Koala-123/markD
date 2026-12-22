// What a notebook shows for one result that comes in several representations.
// Shared by the Jupyter bridge (main) and the .ipynb reader (renderer).

export const stripAnsi = (text: string): string =>
  text.replace(new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*[A-Za-z]`, 'g'), '')

/** Richest first: a chart, then HTML, SVG, a picture, plain text. */
const PREFERRED: Array<{ mime: string; json?: boolean }> = [
  { mime: 'application/vnd.vegalite.v5+json', json: true },
  { mime: 'text/html' },
  { mime: 'image/svg+xml' },
  { mime: 'image/png' },
  { mime: 'text/plain' }
]

// nbformat stores text as one string or as a list of lines.
export const joinText = (value: unknown): string => (Array.isArray(value) ? value.join('') : String(value))

export const outputFromBundle = (data: unknown): { mime: string; data: string } | undefined => {
  if (typeof data !== 'object' || data === null) return undefined
  const bundle = data as Record<string, unknown>
  for (const { mime, json } of PREFERRED) {
    if (mime in bundle) return { mime, data: json ? JSON.stringify(bundle[mime]) : joinText(bundle[mime]) }
  }
  return undefined
}
