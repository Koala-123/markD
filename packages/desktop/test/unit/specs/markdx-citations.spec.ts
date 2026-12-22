import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import fs from 'fs'
import http from 'http'
import os from 'os'
import path from 'path'
import { findCitations } from '../../../src/common/markdx/citations/pandoc'
import { parseBibtex, parseCslJson, parseLibraryText, unTex } from '../../../src/common/markdx/citations/bibtex'
import { formatCitations } from '../../../src/renderer/src/markdx/citations/format'
import { citeDocument } from '../../../src/renderer/src/markdx/citations/document'
import { citeDeck } from '../../../src/renderer/src/markdx/citations/deck'
import { citationSettings } from '../../../src/common/markdx/citations/settings'
import { CSL_STYLES, styleFor } from '../../../src/renderer/src/markdx/citations/styles'
import { loadLibrary, pickCitation } from '../../../src/main/markdx/zotero/zotero'

const BIB = `% a comment
@string{nat = "Nature"}
@article{smith2020,
  author = {Smith, Jane and van der Berg, Wei},
  title = {{DNA} repair in \\"uber cells},
  journal = nat,
  year = 2020, month = mar,
  volume = {5}, number = {2}, pages = {10--20},
  doi = {10.1/x}
}
@book{doe2019, author = {John Doe}, title = "A Book", publisher = {Press}, year = {2019}}
@comment{ignored}
`

describe('findCitations', () => {
  it('reads keys, prefixes, suffixes and suppressed authors', () => {
    const [cluster] = findCitations('As shown [see @smith2020, p. 33; -@doe2019] here.')
    expect(cluster.raw).toBe('[see @smith2020, p. 33; -@doe2019]')
    expect(cluster.items).toEqual([
      { key: 'smith2020', prefix: 'see', suffix: 'p. 33', suppressAuthor: false },
      { key: 'doe2019', prefix: '', suffix: '', suppressAuthor: true }
    ])
  })

  it('keeps internal punctuation in a key but not a final full stop', () => {
    expect(findCitations('[@a.b:c-d] and [@end.]')[1].items[0].key).toBe('end')
    expect(findCitations('[@a.b:c-d]')[0].items[0].key).toBe('a.b:c-d')
  })

  it('leaves code, front matter, links and e-mail alone', () => {
    const text = [
      '---', 'title: "[@front]"', '---', '',
      'inline `[@code]` and [@real]', '',
      '```', '[@fenced]', '```', '',
      '[@link](https://x.test) ![@img](a.png) [@ref][1] [@def]: x', '',
      '[mail me@example.com] \\[@escaped]'
    ].join('\n')
    expect(findCitations(text).map((c) => c.items[0].key)).toEqual(['real'])
  })

  it('does not treat a bracket without a key in every part as a citation', () => {
    expect(findCitations('[@a; nothing here]')).toEqual([])
  })
})

describe('bibtex', () => {
  it('maps entries to CSL-JSON', () => {
    const [smith, doe] = parseBibtex(BIB)
    expect(smith).toMatchObject({
      id: 'smith2020',
      type: 'article-journal',
      title: 'DNA repair in über cells',
      'container-title': 'Nature',
      issued: { 'date-parts': [[2020, 3]] },
      volume: '5',
      issue: '2',
      page: '10–20',
      DOI: '10.1/x'
    })
    expect(smith.author).toEqual([
      { family: 'Smith', given: 'Jane' },
      { 'non-dropping-particle': 'van der', family: 'Berg', given: 'Wei' }
    ])
    expect(doe.author).toEqual([{ family: 'Doe', given: 'John' }])
  })

  it('takes a corporate author in braces as one name', () => {
    expect(parseBibtex('@misc{who, author = {{World Health Organization}}, title = {T}, year = {2020}}')[0].author)
      .toEqual([{ literal: 'World Health Organization' }])
  })

  it('converts common LaTeX escapes', () => {
    expect(unTex('M{\\"u}ller \\& S{\\o}ren, 10--20')).toBe('Müller & Søren, 10–20')
  })

  it('reads CSL-JSON, preferring a citation key to Zotero\'s item URL', () => {
    const items = parseCslJson(JSON.stringify({
      items: [
        { id: 'http://zotero.org/users/local/abc/items/ZZ11', 'citation-key': 'kept2021', type: 'book' },
        { id: 'http://zotero.org/users/local/abc/items/YY22', type: 'book' }
      ]
    }))
    expect(items.map((item) => item.id)).toEqual(['kept2021', 'YY22'])
  })

  it('tells JSON from BibTeX by its first character', () => {
    expect(parseLibraryText('[{"id":"a","type":"book"}]')).toHaveLength(1)
    expect(parseLibraryText(BIB)).toHaveLength(2)
  })
})

describe('formatCitations', () => {
  const library = parseBibtex(BIB)
  const text = 'One [@smith2020, p. 12]. Two [@doe2019]. Gone [@missing].'

  it('writes author-year citations and a sorted bibliography (APA)', () => {
    const result = formatCitations(text, library, CSL_STYLES.apa)
    expect(result.markdown).toBe('One (Smith & van der Berg, 2020, p. 12). Two (Doe, 2019). Gone [@missing].')
    expect(result.bibliography).toHaveLength(2)
    expect(result.bibliography[0]).toMatch(/^Doe, J\. \(2019\)\. \*A Book\*\. Press\.$/)
    expect(result.missing).toEqual(['missing'])
  })

  it('numbers citations for a numeric style (IEEE)', () => {
    const result = formatCitations(text, library, CSL_STYLES.ieee)
    expect(result.markdown).toBe('One \\[1, p. 12\\]. Two \\[2\\]. Gone [@missing].')
    expect(result.bibliography[0]).toMatch(/^\\\[1\\\] J\. Smith/)
  })

  it('returns the text untouched when nothing is cited', () => {
    expect(formatCitations('no citations', library, CSL_STYLES.apa)).toEqual({ markdown: 'no citations', bibliography: [], missing: [] })
  })

  it('does not let a title turn into markup', () => {
    const risky = parseBibtex('@book{x, author = {A B}, title = {*Bold* [not] a link}, year = {2000}}')
    const result = formatCitations('[@x]', risky, CSL_STYLES.apa)
    expect(result.bibliography[0]).toContain('\\*Bold\\* \\[not\\] a link')
  })

  it('falls back to the default style and says so', () => {
    expect(styleFor('nonsense')).toMatchObject({ id: 'apa', known: false })
    expect(styleFor('ieee.csl')).toMatchObject({ id: 'ieee', known: true })
    expect(styleFor('__proto__').known).toBe(false)
  })
})

describe('citeDocument and citeDeck', () => {
  const library = parseBibtex(BIB)

  it('adds a References heading at the end of an exported document', () => {
    const out = citeDocument('Text [@smith2020].\n', library, 'References')
    expect(out.markdown).toMatch(/^Text \(Smith & van der Berg, 2020\)\.\n\n## References\n\nDoe|^Text \(Smith & van der Berg, 2020\)\.\n\n## References\n\nSmith/)
    expect(out.markdown.trimEnd().split('\n\n')).toHaveLength(3)
  })

  it('puts the list under a References heading the author already wrote', () => {
    const out = citeDocument('A [@doe2019].\n\n## Bibliography\n\nafter\n', library, 'References')
    expect(out.markdown).toBe('A (Doe, 2019).\n\n## Bibliography\n\nDoe, J. (2019). *A Book*. Press.\n\nafter\n')
  })

  it('leaves a document with no usable citation as it was', () => {
    expect(citeDocument('plain', library, 'References').markdown).toBe('plain')
    expect(citeDocument('[@nope]', library, 'References')).toMatchObject({ markdown: '[@nope]', missing: ['nope'] })
  })

  it('a deck keeps its line numbers and marks where the generated slides begin', () => {
    const deck = '---\nmarp: true\n---\n\n# A\n\ntext [@doe2019]\n\n\n'
    const out = citeDeck(deck, library, 'References')
    const lines = out.markdown.split('\n')
    expect(lines.slice(0, 7)).toEqual(deck.split('\n').slice(0, 7).map((line) => line.replace('[@doe2019]', '(Doe, 2019)')))
    expect(out.generatedFromLine).toBe(7)
    expect(lines[8]).toBe('---')
    expect(lines[10]).toBe('# References')
  })

  it('splits a long reference list over several slides', () => {
    const many = Array.from({ length: 30 }, (_v, n) => `@book{k${n}, author = {Author, A}, title = {${'Long title '.repeat(8)}${n}}, publisher = {Press}, year = {2000}}`).join('\n')
    const keys = Array.from({ length: 30 }, (_v, n) => `[@k${n}]`).join(' ')
    const out = citeDeck(`${keys}\n`, parseBibtex(many), 'References')
    expect(out.markdown).toMatch(/# References \(1\/\d+\)/)
  })
})

describe('citationSettings', () => {
  it('reads bibliography as a value, a flow list or a block list, and csl', () => {
    expect(citationSettings('---\nbibliography: refs.bib\ncsl: ieee\n---\n')).toEqual({ bibliography: ['refs.bib'], style: 'ieee' })
    expect(citationSettings('---\nbibliography: [a.bib, "b c.json"]\n---\n').bibliography).toEqual(['a.bib', 'b c.json'])
    expect(citationSettings('---\nbibliography:\n  - a.bib\n  - b.bib # two\ntitle: x\n---\n').bibliography).toEqual(['a.bib', 'b.bib'])
  })

  it('finds nothing without front matter, and ignores the body', () => {
    expect(citationSettings('bibliography: x.bib')).toEqual({ bibliography: [] })
  })
})

describe('Zotero tiers', () => {
  let server: http.Server
  let base: string
  let routes: Record<string, (res: http.ServerResponse) => void>
  let dir: string

  beforeEach(async() => {
    routes = {}
    server = http.createServer((req, res) => {
      const handler = routes[(req.url ?? '').split('?')[0]]
      if (handler) handler(res)
      else {
        res.statusCode = 404
        res.end('no')
      }
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'markdx-bib-'))
  })
  afterEach(async() => {
    await new Promise((resolve) => server.close(resolve))
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it('picks a citation through Better BibTeX', async() => {
    routes['/better-bibtex/cayw'] = (res) => res.end('[@smith2020]')
    expect(await pickCitation(base)).toEqual({ status: 'ok', text: '[@smith2020]' })
  })

  it('reports a closed picker, a missing plugin and nonsense separately', async() => {
    routes['/better-bibtex/cayw'] = (res) => res.end('')
    expect(await pickCitation(base)).toEqual({ status: 'error', code: 'canceled' })
    routes['/better-bibtex/cayw'] = (res) => res.end('<script>alert(1)</script>')
    expect(await pickCitation(base)).toEqual({ status: 'error', code: 'bad-response' })
    delete routes['/better-bibtex/cayw']
    expect(await pickCitation(base)).toEqual({ status: 'error', code: 'unavailable' })
  })

  it('says unavailable when nothing is listening', async() => {
    await new Promise((resolve) => server.close(resolve))
    expect(await pickCitation(base)).toEqual({ status: 'error', code: 'unavailable' })
    server = http.createServer()
  })

  it('tier 1: reads the library from Better BibTeX', async() => {
    routes['/better-bibtex/export/library'] = (res) => res.end(BIB)
    const result = await loadLibrary({}, base)
    expect(result).toMatchObject({ status: 'ok', source: 'better-bibtex' })
    expect(result.status === 'ok' && result.items.map((i) => i.id)).toEqual(['smith2020', 'doe2019'])
  })

  it('tier 2: falls to the Zotero local API, paging until a short page', async() => {
    const page = (n: number) => JSON.stringify({ items: Array.from({ length: n }, (_v, i) => ({ id: `http://zotero.org/users/local/x/items/K${i}`, type: 'book' })) })
    let calls = 0
    routes['/api/users/0/items'] = (res) => res.end(calls++ === 0 ? page(100) : page(3))
    const result = await loadLibrary({}, base)
    expect(result).toMatchObject({ status: 'ok', source: 'zotero' })
    expect(result.status === 'ok' && result.items).toHaveLength(103)
  })

  it('says Zotero is unavailable when every tier gets no answer', async() => {
    const result = await loadLibrary({}, base)
    expect(result).toMatchObject({ status: 'error', code: 'unavailable' })
    expect(result.attempts.map((a) => a.tier)).toEqual(['better-bibtex', 'better-bibtex', 'better-bibtex', 'zotero'])
  })

  it('says the local API is off when Zotero answers 403', async() => {
    routes['/better-bibtex/export/library'] = (res) => { res.statusCode = 403; res.end('off') }
    const result = await loadLibrary({}, base)
    expect(result).toMatchObject({ status: 'error', code: 'disabled' })
  })

  it('tier 3: a document that names a bibliography uses only that file', async() => {
    fs.writeFileSync(path.join(dir, 'refs.bib'), BIB)
    let asked = false
    routes['/better-bibtex/export/library'] = (res) => { asked = true; res.end('[]') }
    const result = await loadLibrary({ docPath: path.join(dir, 'doc.md'), bibliography: ['refs.bib'] }, base)
    expect(result).toMatchObject({ status: 'ok', source: 'file' })
    expect(asked).toBe(false)
  })

  it('refuses files that are not bibliographies or are missing', async() => {
    fs.writeFileSync(path.join(dir, 'secret.txt'), '@book{a, title={x}}')
    const result = await loadLibrary({ docPath: path.join(dir, 'doc.md'), bibliography: ['secret.txt', 'nope.bib', '../outside'] }, base)
    expect(result).toMatchObject({ status: 'error', code: 'no-library' })
    expect(result.attempts.map((a) => a.outcome)).toEqual(['io', 'io', 'io'])
  })

  it('reports a file that is not valid JSON or BibTeX content as unusable', async() => {
    fs.writeFileSync(path.join(dir, 'bad.json'), '{ not json')
    const result = await loadLibrary({ docPath: path.join(dir, 'doc.md'), bibliography: ['bad.json'] }, base)
    expect(result).toMatchObject({ status: 'error' })
    expect(result.attempts[0].outcome).toBe('bad-response')
  })
})
