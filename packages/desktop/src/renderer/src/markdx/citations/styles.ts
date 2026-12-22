import apa from './csl/apa.csl?raw'
import ieee from './csl/ieee.csl?raw'
import chicago from './csl/chicago-author-date.csl?raw'
import localeEnUs from './csl/locales-en-US.xml?raw'

// Unmodified files from the CSL project, CC BY-SA 3.0 (see csl/NOTICE.md).
export const CSL_STYLES: Readonly<Record<string, string>> = {
  apa,
  ieee,
  'chicago-author-date': chicago
}

export const DEFAULT_STYLE = 'apa'

export const CSL_LOCALE_EN_US = localeEnUs

/** The style a document asks for with `csl:` or `citation-style:`; unknown names fall back. */
export const styleFor = (name: string | undefined): { id: string; xml: string; known: boolean } => {
  const id = (name ?? '').trim().replace(/\.csl$/i, '')
  if (!id) return { id: DEFAULT_STYLE, xml: CSL_STYLES[DEFAULT_STYLE], known: true }
  const known = Object.hasOwn(CSL_STYLES, id)
  return { id: known ? id : DEFAULT_STYLE, xml: CSL_STYLES[known ? id : DEFAULT_STYLE], known }
}
