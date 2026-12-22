import { joinText, outputFromBundle, stripAnsi } from 'common/markdx/mime'
import { parseCells } from './cells'
import { hashSource, VEGA_LITE_MIME, type CellOutput, type CellView, type OutputsFile } from './outputs'

// Jupyter notebooks (.ipynb, nbformat 4) to and from Markdown, in the manner of
// Jupytext: prose stays prose, a code cell becomes a ```` ```lang {run} ````
// fence, and what the cell printed goes to the sidecar, not into the text.
// Kept: the order of cells, their text, outputs, and the notebook's metadata
// (kernel and language). Not kept: cell metadata, ids, attachments, execution
// counts, and the exact line breaks of "raw" cells.

const BUILTIN = new Set(['python', 'py', 'python3', 'javascript', 'js', 'mjs'])

interface NotebookCell {
  cell_type?: string
  source?: unknown
  outputs?: unknown
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const fenceFor = (code: string): string => {
  const longest = Math.max(0, ...(code.match(/`+/g) ?? []).map((run) => run.length))
  return '`'.repeat(Math.max(3, longest + 1))
}

const outputFromNotebook = (raw: unknown): CellOutput | undefined => {
  if (!isRecord(raw)) return undefined
  switch (raw.output_type) {
    case 'stream':
      return { type: 'stream', name: raw.name === 'stderr' ? 'stderr' : 'stdout', text: joinText(raw.text ?? '') }
    case 'display_data':
    case 'execute_result': {
      const shown = outputFromBundle(raw.data)
      return shown ? { type: 'display', ...shown } : undefined
    }
    case 'error':
      return {
        type: 'error',
        name: String(raw.ename ?? 'Error'),
        message: stripAnsi(String(raw.evalue ?? '')),
        traceback: Array.isArray(raw.traceback) ? stripAnsi(raw.traceback.join('\n')) : undefined
      }
    default:
      return undefined
  }
}

export interface ImportedNotebook {
  markdown: string
  outputs: OutputsFile
}

/** Reads a notebook file's text. Throws a readable Error when it is not one. */
export const fromIpynb = (text: string): ImportedNotebook => {
  let notebook: unknown
  try {
    notebook = JSON.parse(text)
  } catch {
    throw new Error('This is not a notebook file: it is not valid JSON.')
  }
  if (!isRecord(notebook) || notebook.nbformat !== 4 || !Array.isArray(notebook.cells)) {
    throw new Error('Only Jupyter notebooks of format 4 can be opened.')
  }
  const metadata = isRecord(notebook.metadata) ? notebook.metadata : {}
  const info = isRecord(metadata.language_info) ? metadata.language_info : {}
  const spec = isRecord(metadata.kernelspec) ? metadata.kernelspec : {}
  const language = String(info.name ?? spec.language ?? 'python').toLowerCase().replace(/[^a-z0-9_+#.-]/g, '') || 'python'

  const parts: string[] = []
  const pendingOutputs: CellOutput[][] = []
  for (const cell of notebook.cells as NotebookCell[]) {
    const source = joinText(cell.source ?? '').replace(/\r\n/g, '\n')
    if (cell.cell_type === 'markdown') {
      if (source.trim()) parts.push(source.trimEnd())
    } else if (cell.cell_type === 'code') {
      const fence = fenceFor(source)
      const mark = BUILTIN.has(language) ? '{run}' : '{run kernel}'
      parts.push(`${fence}${language} ${mark}\n${source.replace(/\n$/, '')}\n${fence}`)
      pendingOutputs.push(
        (Array.isArray(cell.outputs) ? cell.outputs : []).map(outputFromNotebook).filter((o): o is CellOutput => !!o)
      )
    } else if (cell.cell_type === 'raw' && source.trim()) {
      const fence = fenceFor(source)
      parts.push(`${fence}raw\n${source.replace(/\n$/, '')}\n${fence}`)
    }
  }
  const markdown = `---\nmarkdx: notebook\n---\n\n${parts.join('\n\n')}\n`

  // Outputs are attached to cells by position; the fingerprint comes from the
  // cell exactly as the Markdown parser will read it back.
  const cells = parseCells(markdown)
  return {
    markdown,
    outputs: {
      version: 1,
      cells: cells.map((cell, index) => ({
        sourceHash: hashSource(cell.code, cell.language),
        language: cell.language,
        index,
        outputs: pendingOutputs[index] ?? [],
        ranAt: ''
      })),
      notebook: { metadata, nbformat: 4, nbformat_minor: Number(notebook.nbformat_minor) || 5 }
    }
  }
}

const lines = (text: string): string[] => text.split('\n').map((line, i, all) => (i < all.length - 1 ? `${line}\n` : line))

const toNotebookOutput = (output: CellOutput): Record<string, unknown> => {
  if (output.type === 'stream') return { output_type: 'stream', name: output.name, text: lines(output.text) }
  if (output.type === 'error') {
    return {
      output_type: 'error',
      ename: output.name,
      evalue: output.message,
      traceback: output.traceback ? output.traceback.split('\n') : []
    }
  }
  const value = output.mime === VEGA_LITE_MIME ? safeJson(output.data) : output.mime === 'image/png' ? output.data : lines(output.data)
  return { output_type: 'display_data', data: { [output.mime]: value }, metadata: {} }
}

const safeJson = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

const KERNELSPECS: Record<string, { display_name: string; name: string; language: string }> = {
  python: { display_name: 'Python 3', name: 'python3', language: 'python' },
  javascript: { display_name: 'JavaScript', name: 'javascript', language: 'javascript' }
}

const FRONT_MATTER_ONLY_MARKDX = /^---\r?\nmarkdx:\s*notebook\s*\r?\n---\r?\n/

/**
 * Builds a notebook from the document and what its cells printed. `metadata`
 * is what an earlier import kept; without it the kernel is guessed from the
 * language of the first cell.
 */
export const toIpynb = (markdown: string, views: CellView[], metadata?: Record<string, unknown>): string => {
  const body = markdown.replace(FRONT_MATTER_ONLY_MARKDX, '')
  const bodyLines = body.split(/\r?\n/)
  const cells = parseCells(body)
  const notebookCells: unknown[] = []
  let id = 0
  const nextId = (): string => `cell-${++id}`

  const addProse = (from: number, to: number): void => {
    const text = bodyLines.slice(from, to).join('\n').trim()
    if (text) notebookCells.push({ cell_type: 'markdown', id: nextId(), metadata: {}, source: lines(text) })
  }
  let cursor = 0
  cells.forEach((cell, i) => {
    addProse(cursor, cell.startLine)
    const outputs = (views[i]?.outputs ?? []).map(toNotebookOutput)
    notebookCells.push({
      cell_type: 'code',
      id: nextId(),
      metadata: {},
      execution_count: null,
      source: cell.code ? lines(cell.code) : [],
      outputs
    })
    cursor = cell.endLine + 1
  })
  addProse(cursor, bodyLines.length)

  const first = cells[0]?.language ?? 'python'
  const guessed = KERNELSPECS[first === 'js' ? 'javascript' : first === 'py' ? 'python' : first]
  return JSON.stringify(
    {
      cells: notebookCells,
      metadata: metadata ?? {
        ...(guessed ? { kernelspec: guessed } : {}),
        language_info: { name: guessed?.language ?? first }
      },
      nbformat: 4,
      nbformat_minor: 5
    },
    null,
    1
  ) + '\n'
}
