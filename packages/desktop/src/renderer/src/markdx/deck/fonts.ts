// The fonts Marp's gaia theme asks a web server for. They are bundled (SIL OFL
// 1.1, latin subset) and embedded as data URIs, so drawing or exporting a
// gaia deck needs no network. Other scripts fall back to the theme's system
// font stack.
import lato400 from '@fontsource/lato/files/lato-latin-400-normal.woff2?inline'
import lato900 from '@fontsource/lato/files/lato-latin-900-normal.woff2?inline'
import mono400 from '@fontsource/roboto-mono/files/roboto-mono-latin-400-normal.woff2?inline'
import mono700 from '@fontsource/roboto-mono/files/roboto-mono-latin-700-normal.woff2?inline'

const face = (family: string, weight: number, url: string): string =>
  `@font-face{font-family:'${family}';font-style:normal;font-weight:${weight};font-display:block;src:url(${url}) format('woff2')}`

export const GAIA_FONT_CSS = [
  face('Lato', 400, lato400),
  face('Lato', 900, lato900),
  face('Roboto Mono', 400, mono400),
  face('Roboto Mono', 700, mono700)
].join('')
