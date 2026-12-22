import type { Cell } from './cells'

export type CellOutput =
  | { type: 'stream'; name: 'stdout' | 'stderr'; text: string }
  /** `data` is text, except `image/png` (base64) and Vega-Lite (JSON text). */
  | { type: 'display'; mime: string; data: string }
  | { type: 'error'; name: string; message: string; traceback?: string }

export interface StoredCell {
  sourceHash: string
  language: string
  index: number
  outputs: CellOutput[]
  ranAt: string
}

export interface OutputsFile {
  version: 1
  cells: StoredCell[]
  /** What an imported notebook said about itself (kernel, language); kept so an export can say it again. */
  notebook?: { metadata: Record<string, unknown>; nbformat: number; nbformat_minor: number }
}

export const VEGA_LITE_MIME = 'application/vnd.vegalite.v5+json'

const MAX_CELLS = 1000
const MAX_OUTPUTS_PER_CELL = 200
export const MAX_TEXT = 1_000_000

/** A short fingerprint to tell whether a cell's code changed. Not a security hash. */
export const hashSource = (code: string, language: string): string => {
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  const text = `${language}\n${code}`
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16)
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const text = (value: unknown): string | undefined =>
  typeof value === 'string' ? value.slice(0, MAX_TEXT) : undefined

const readOutput = (value: unknown): CellOutput | undefined => {
  if (!isRecord(value)) return undefined
  if (value.type === 'stream' && (value.name === 'stdout' || value.name === 'stderr')) {
    const body = text(value.text)
    return body === undefined ? undefined : { type: 'stream', name: value.name, text: body }
  }
  if (value.type === 'display') {
    const mime = text(value.mime)
    const data = typeof value.data === 'string' ? value.data : undefined
    return mime && data !== undefined && data.length <= MAX_TEXT * 8 ? { type: 'display', mime, data } : undefined
  }
  if (value.type === 'error') {
    const name = text(value.name)
    const message = text(value.message)
    if (name === undefined || message === undefined) return undefined
    return { type: 'error', name, message, traceback: text(value.traceback) }
  }
  return undefined
}

/**
 * Reads a sidecar file. It sits next to a document anyone may have sent, so it
 * is treated as untrusted: anything that is not the exact shape is dropped, and
 * sizes are capped. Outputs are only ever shown, never run.
 */
export const parseOutputsFile = (raw: string | null): OutputsFile => {
  const empty: OutputsFile = { version: 1, cells: [] }
  if (!raw) return empty
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return empty
  }
  if (!isRecord(parsed) || parsed.version !== 1 || !Array.isArray(parsed.cells)) return empty
  const cells: StoredCell[] = []
  for (const item of parsed.cells.slice(0, MAX_CELLS)) {
    if (!isRecord(item) || typeof item.sourceHash !== 'string' || !Array.isArray(item.outputs)) continue
    cells.push({
      sourceHash: item.sourceHash.slice(0, 32),
      language: typeof item.language === 'string' ? item.language.slice(0, 32) : '',
      index: Number.isInteger(item.index) ? (item.index as number) : cells.length,
      outputs: item.outputs
        .slice(0, MAX_OUTPUTS_PER_CELL)
        .map(readOutput)
        .filter((output): output is CellOutput => output !== undefined),
      ranAt: typeof item.ranAt === 'string' ? item.ranAt.slice(0, 40) : ''
    })
  }
  return { version: 1, cells, notebook: readNotebookInfo(parsed.notebook) }
}

const readNotebookInfo = (value: unknown): OutputsFile['notebook'] => {
  if (!isRecord(value) || !isRecord(value.metadata) || JSON.stringify(value.metadata).length > 100_000) return undefined
  return { metadata: value.metadata, nbformat: 4, nbformat_minor: Number(value.nbformat_minor) || 5 }
}

export interface CellView {
  cell: Cell
  outputs: CellOutput[]
  ranAt: string
  /** The code changed since these outputs were made. */
  stale: boolean
  /** Fingerprint of the code that made `outputs`: the old code's, when stale. */
  sourceHash: string
}

/**
 * Pairs each cell with what was stored for it. Same code means same outputs
 * even if the cell moved; otherwise the cell at the same position keeps its old
 * outputs, marked stale, so editing a cell does not silently drop its result.
 */
export const matchOutputs = (cells: Cell[], file: OutputsFile): CellView[] => {
  const used = new Set<StoredCell>()
  const hashes = cells.map((cell) => hashSource(cell.code, cell.language))
  const exact = hashes.map((hash) => {
    const found = file.cells.find((stored) => !used.has(stored) && stored.sourceHash === hash)
    if (found) used.add(found)
    return found
  })
  return cells.map((cell, i) => {
    const same = exact[i]
    const byPosition = same ?? file.cells.find((stored) => !used.has(stored) && stored.index === cell.index)
    if (!same && byPosition) used.add(byPosition)
    return {
      cell,
      outputs: byPosition?.outputs ?? [],
      ranAt: byPosition?.ranAt ?? '',
      stale: !!byPosition && !same,
      sourceHash: byPosition?.sourceHash ?? hashes[i]
    }
  })
}

export const toOutputsFile = (views: CellView[], notebook?: OutputsFile['notebook']): OutputsFile => ({
  version: 1,
  ...(notebook ? { notebook } : {}),
  cells: views
    .filter((view) => view.outputs.length > 0 || view.ranAt)
    .map((view) => ({
      sourceHash: view.sourceHash,
      language: view.cell.language,
      index: view.cell.index,
      outputs: view.outputs,
      ranAt: view.ranAt
    }))
})
