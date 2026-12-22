// The three places a citation library can come from, best first:
//   1. Better BibTeX (its picker, and its export of the whole library)
//   2. Zotero 7's own local API
//   3. A .bib / CSL-JSON file
// Zotero is only ever reached on 127.0.0.1, and nothing is sent to it but GETs.
import fs from 'fs/promises'
import path from 'path'
import { findCitations } from '../../../common/markdx/citations/pandoc'
import { parseCslJson, parseLibraryText } from '../../../common/markdx/citations/bibtex'
import type {
  CslItem,
  LibraryRequest,
  LibraryResult,
  PickResult,
  TierAttempt,
  ZoteroErrorCode
} from '../../../shared/types/markdxZotero'

// Zotero listens on this port. A test can point markDX at its own stand-in with
// MARKDX_ZOTERO_BASE, but only on this machine's loopback address.
const override = process.env.MARKDX_ZOTERO_BASE
export const ZOTERO_BASE = override && /^http:\/\/127\.0\.0\.1:\d{2,5}$/.test(override) ? override : 'http://127.0.0.1:23119'

const PROBE_MS = 8_000
// The picker stays open until the person has chosen; five minutes is "gone".
const PICK_MS = 5 * 60_000
const MAX_BYTES = 50 * 1024 * 1024
export const MAX_FILE_BYTES = 20 * 1024 * 1024
export const MAX_ITEMS = 50_000
const API_PAGE = 100
const MAX_FILES = 10
const FILE_EXTENSIONS = new Set(['.bib', '.bibtex', '.biblatex', '.json'])

const HEADERS = { 'Zotero-Allowed-Request': '1', 'Zotero-API-Version': '3' }

type Fetched = { ok: true; text: string } | { ok: false; code: ZoteroErrorCode }

const get = async(url: string, timeoutMs: number): Promise<Fetched> => {
  try {
    const response = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(timeoutMs) })
    if (response.status === 403) return { ok: false, code: 'disabled' }
    if (!response.ok) return { ok: false, code: 'unavailable' }
    const length = Number(response.headers.get('content-length') ?? 0)
    if (length > MAX_BYTES) return { ok: false, code: 'too-big' }
    const text = await response.text()
    return text.length > MAX_BYTES ? { ok: false, code: 'too-big' } : { ok: true, text }
  } catch {
    // Refused, reset or timed out: from here they are all "not there".
    return { ok: false, code: 'unavailable' }
  }
}

/** Better BibTeX "Cite as you write": opens Zotero's picker and returns `[@key]`. */
export const pickCitation = async(base: string = ZOTERO_BASE, timeoutMs: number = PICK_MS): Promise<PickResult> => {
  const answer = await get(`${base}/better-bibtex/cayw?format=pandoc&brackets=1`, timeoutMs)
  if (!answer.ok) return { status: 'error', code: answer.code }
  const text = answer.text.trim()
  if (!text) return { status: 'error', code: 'canceled' }
  // Only a citation is ever inserted into a document, whatever the server sent.
  if (text.length > 4000 || findCitations(text).length === 0) return { status: 'error', code: 'bad-response' }
  return { status: 'ok', text }
}

// Better BibTeX serves the whole library at a URL named after the format. The
// extension picks the translator and has differed between releases, so the
// plausible ones are tried and the answer is judged by what it contains.
const BBT_EXPORTS = ['bibtex', 'bib', 'json']

const fromBetterBibtex = async(base: string, attempts: TierAttempt[]): Promise<CslItem[] | undefined> => {
  for (const extension of BBT_EXPORTS) {
    const target = `${base}/better-bibtex/export/library?/1/library.${extension}`
    const answer = await get(target, PROBE_MS)
    if (!answer.ok) {
      attempts.push({ tier: 'better-bibtex', target, outcome: answer.code })
      // Nothing listening or Zotero refusing: another extension will not help.
      if (answer.code !== 'unavailable') return undefined
      continue
    }
    try {
      const items = parseLibraryText(answer.text)
      attempts.push({ tier: 'better-bibtex', target, outcome: items.length ? 'ok' : 'bad-response' })
      if (items.length) return items
    } catch {
      attempts.push({ tier: 'better-bibtex', target, outcome: 'bad-response' })
    }
  }
  return undefined
}

const fromLocalApi = async(base: string, attempts: TierAttempt[]): Promise<CslItem[] | undefined> => {
  const items: CslItem[] = []
  for (let start = 0; start < MAX_ITEMS; start += API_PAGE) {
    const target = `${base}/api/users/0/items?format=csljson&limit=${API_PAGE}&start=${start}`
    const answer = await get(target, PROBE_MS)
    if (!answer.ok) {
      if (start === 0) attempts.push({ tier: 'zotero', target, outcome: answer.code })
      return start === 0 ? undefined : items
    }
    let page: CslItem[]
    try {
      page = parseCslJson(answer.text)
    } catch {
      if (start === 0) attempts.push({ tier: 'zotero', target, outcome: 'bad-response' })
      return start === 0 ? undefined : items
    }
    if (start === 0) attempts.push({ tier: 'zotero', target, outcome: 'ok' })
    items.push(...page)
    if (page.length < API_PAGE) break
  }
  return items
}

const fromFiles = async(names: string[], docPath: string | undefined, attempts: TierAttempt[]): Promise<CslItem[] | undefined> => {
  const merged = new Map<string, CslItem>()
  let any = false
  for (const name of names.slice(0, MAX_FILES)) {
    const file = path.isAbsolute(name) ? name : docPath ? path.resolve(path.dirname(docPath), name) : ''
    if (!file || !FILE_EXTENSIONS.has(path.extname(file).toLowerCase())) {
      attempts.push({ tier: 'file', target: name, outcome: 'io' })
      continue
    }
    try {
      const { size } = await fs.stat(file)
      if (size > MAX_FILE_BYTES) {
        attempts.push({ tier: 'file', target: name, outcome: 'too-big' })
        continue
      }
      const items = parseLibraryText(await fs.readFile(file, 'utf8'))
      for (const item of items) if (!merged.has(item.id)) merged.set(item.id, item)
      attempts.push({ tier: 'file', target: name, outcome: 'ok' })
      any = true
    } catch (error) {
      const parse = error instanceof SyntaxError || (error as Error).message === 'not a CSL-JSON list'
      attempts.push({ tier: 'file', target: name, outcome: parse ? 'bad-response' : 'io' })
    }
  }
  return any ? [...merged.values()].slice(0, MAX_ITEMS) : undefined
}

/**
 * A document that names its own `bibliography:` uses exactly those files, as it
 * would in Pandoc: the result must not depend on what Zotero holds today.
 * Otherwise the live Zotero library is used.
 */
export const loadLibrary = async(request: LibraryRequest, base: string = ZOTERO_BASE): Promise<LibraryResult> => {
  const attempts: TierAttempt[] = []
  if (request.bibliography?.length) {
    const items = await fromFiles(request.bibliography, request.docPath, attempts)
    return items
      ? { status: 'ok', source: 'file', items, attempts }
      : { status: 'error', code: 'no-library', attempts }
  }
  const bbt = await fromBetterBibtex(base, attempts)
  if (bbt) return { status: 'ok', source: 'better-bibtex', items: bbt.slice(0, MAX_ITEMS), attempts }
  // 403 from Better BibTeX means Zotero is up with the local API off; asking its API next would only repeat it.
  const zotero = await fromLocalApi(base, attempts)
  if (zotero) return { status: 'ok', source: 'zotero', items: zotero, attempts }
  const code: ZoteroErrorCode = attempts.some((a) => a.outcome === 'disabled')
    ? 'disabled'
    : attempts.every((a) => a.outcome === 'unavailable') ? 'unavailable' : 'no-library'
  return { status: 'error', code, attempts }
}
