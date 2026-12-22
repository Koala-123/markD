// citeproc-js ships no types; only what markdx/citations/format.ts calls.
declare module 'citeproc' {
  interface Engine {
    setOutputFormat(format: 'html' | 'text'): void
    updateItems(ids: string[]): void
    rebuildProcessorState(citations: unknown[], mode?: string): Array<[string, number, string]>
    makeBibliography(): [Record<string, unknown>, string[]] | false
  }
  interface Sys {
    retrieveLocale(lang: string): string
    retrieveItem(id: string): unknown
  }
  const CSL: { Engine: new (sys: Sys, style: string, lang?: string, forceLang?: boolean) => Engine }
  export default CSL
}
declare module '*.csl?raw' {
  const text: string
  export default text
}
declare module '*.xml?raw' {
  const text: string
  export default text
}
