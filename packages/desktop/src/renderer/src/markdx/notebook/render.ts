import DOMPurify from 'dompurify'
import type { CellOutput } from './outputs'
import { VEGA_LITE_MIME } from './outputs'

const FORBIDDEN_TAGS = ['form', 'input', 'textarea', 'select', 'button', 'link', 'meta', 'base', 'object', 'embed', 'iframe', 'frame']

/** HTML output made by code (or read from a file) cleaned of anything active. */
export const sanitizeHtml = (html: string): string =>
  DOMPurify.sanitize(html, { FORBID_TAGS: FORBIDDEN_TAGS, FORBID_ATTR: ['srcset'] })

/**
 * The page a text/html output is shown in: a `sandbox=""` frame, so even
 * markup that got past the sanitiser has no script, no network and no way
 * out. Images can only be `data:` ones.
 */
export const htmlOutputFrame = (html: string): string =>
  '<!doctype html><meta charset="utf-8">' +
  '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:">' +
  '<style>body{margin:8px;font:14px/1.4 system-ui,sans-serif;color:#14141f;background:#fff}' +
  'table{border-collapse:collapse}th,td{border:1px solid #bbb;padding:3px 8px;text-align:left}th{background:#f1ede4}</style>' +
  sanitizeHtml(html)

/** A `data:` URL for an image output, or undefined when it is not one. */
export const imageSource = (output: CellOutput): string | undefined => {
  if (output.type !== 'display') return undefined
  if (output.mime === 'image/png' && /^[A-Za-z0-9+/=\s]+$/.test(output.data)) {
    return `data:image/png;base64,${output.data.replace(/\s/g, '')}`
  }
  // An <img> never runs script, even from an SVG that contains some.
  if (output.mime === 'image/svg+xml') return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(output.data)}`
  return undefined
}

export const isVegaLite = (output: CellOutput): boolean => output.type === 'display' && output.mime === VEGA_LITE_MIME

/**
 * Draws a Vega-Lite spec to an SVG picture, here in the renderer and not in
 * the document's code. `ast: true` makes Vega evaluate expressions with its
 * interpreter instead of `new Function`, which the app's CSP does not allow.
 */
export const vegaToImageSource = async(specJson: string): Promise<string> => {
  const { default: embed } = await import('vega-embed')
  const holder = document.createElement('div')
  const result = await embed(holder, JSON.parse(specJson), { actions: false, renderer: 'svg', ast: true })
  try {
    const svg = await result.view.toSVG()
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  } finally {
    result.finalize()
  }
}
