import { describe, expect, it } from 'vitest'
import { fromIpynb, toIpynb } from '@/markdx/notebook/ipynb'
import { parseCells } from '@/markdx/notebook/cells'
import { matchOutputs } from '@/markdx/notebook/outputs'

const notebook = (cells: unknown[], extra: Record<string, unknown> = {}): string =>
  JSON.stringify({
    nbformat: 4,
    nbformat_minor: 5,
    metadata: { kernelspec: { name: 'python3', language: 'python', display_name: 'Python 3' }, language_info: { name: 'python' } },
    cells,
    ...extra
  })

const SAMPLE = notebook([
  { cell_type: 'markdown', source: ['# Title\n', '\n', 'Some text.'] },
  {
    cell_type: 'code',
    source: ['x = 1\n', 'print(x)'],
    outputs: [
      { output_type: 'stream', name: 'stdout', text: ['1\n'] },
      { output_type: 'execute_result', data: { 'text/plain': ['1'], 'text/html': ['<b>1</b>'] } },
      { output_type: 'display_data', data: { 'image/png': 'AAAA', 'text/plain': ['<Figure>'] } }
    ]
  },
  { cell_type: 'markdown', source: 'Between' },
  { cell_type: 'code', source: '1 / 0', outputs: [{ output_type: 'error', ename: 'ZeroDivisionError', evalue: 'division by zero', traceback: ['\u001b[31mTraceback\u001b[0m'] }] }
])

describe('importing a notebook', () => {
  it('turns prose into prose and code into {run} fences, in order', () => {
    const { markdown } = fromIpynb(SAMPLE)
    expect(markdown).toBe(
      ['---', 'markdx: notebook', '---', '', '# Title\n\nSome text.', '', '```python {run}', 'x = 1\nprint(x)', '```', '', 'Between', '', '```python {run}', '1 / 0', '```', ''].join('\n')
    )
  })

  it('puts outputs in the sidecar, matched to the cells as the parser reads them back', () => {
    const { markdown, outputs } = fromIpynb(SAMPLE)
    const views = matchOutputs(parseCells(markdown), outputs)
    expect(views.map((view) => view.stale)).toEqual([false, false])
    expect(views[0].outputs.map((o) => (o.type === 'display' ? o.mime : o.type))).toEqual(['stream', 'text/html', 'image/png'])
    expect(views[1].outputs[0]).toMatchObject({ type: 'error', name: 'ZeroDivisionError', traceback: 'Traceback' })
  })

  it('keeps the notebook metadata for export', () => {
    expect(fromIpynb(SAMPLE).outputs.notebook?.metadata).toMatchObject({ kernelspec: { name: 'python3' } })
  })

  it('uses a longer fence when the code contains backticks', () => {
    const { markdown } = fromIpynb(notebook([{ cell_type: 'code', source: 'print("```")', outputs: [] }]))
    expect(parseCells(markdown).map((cell) => cell.code)).toEqual(['print("```")'])
  })

  it('asks for a kernel when the language has no built-in runtime', () => {
    const r = notebook([{ cell_type: 'code', source: 'x <- 1', outputs: [] }], {
      metadata: { language_info: { name: 'R' }, kernelspec: { name: 'ir', language: 'R' } }
    })
    const cells = parseCells(fromIpynb(r).markdown)
    expect(cells[0]).toMatchObject({ language: 'r', kernel: { name: null } })
  })

  it('refuses what is not a format 4 notebook, with a readable message', () => {
    expect(() => fromIpynb('not json')).toThrow('not valid JSON')
    expect(() => fromIpynb(JSON.stringify({ nbformat: 3, cells: [] }))).toThrow('format 4')
  })

  it('does not trust a notebook that says its outputs are huge or odd', () => {
    const { outputs } = fromIpynb(notebook([{ cell_type: 'code', source: 'a', outputs: [{ output_type: 'weird' }, 5, null] }]))
    expect(outputs.cells[0].outputs).toEqual([])
  })
})

describe('exporting a notebook', () => {
  it('round-trips cells, prose and outputs', () => {
    const imported = fromIpynb(SAMPLE)
    const views = matchOutputs(parseCells(imported.markdown), imported.outputs)
    const exported = JSON.parse(toIpynb(imported.markdown, views, imported.outputs.notebook?.metadata))
    expect(exported.nbformat).toBe(4)
    expect(exported.metadata.kernelspec.name).toBe('python3')
    expect(exported.cells.map((cell: { cell_type: string }) => cell.cell_type)).toEqual(['markdown', 'code', 'markdown', 'code'])
    expect(exported.cells[0].source.join('')).toBe('# Title\n\nSome text.')
    expect(exported.cells[1].source.join('')).toBe('x = 1\nprint(x)')
    expect(exported.cells[1].outputs.map((o: { output_type: string }) => o.output_type)).toEqual(['stream', 'display_data', 'display_data'])
    expect(exported.cells[3].outputs[0]).toMatchObject({ output_type: 'error', ename: 'ZeroDivisionError' })
    // Importing the export gives back the same Markdown.
    expect(fromIpynb(JSON.stringify(exported)).markdown).toBe(imported.markdown)
  })

  it('exports a document that was never a notebook, guessing the kernel from the first cell', () => {
    const md = ['---', 'markdx: notebook', '---', '', '# Hi', '', '```js {run}', 'console.log(1)', '```', ''].join('\n')
    const out = JSON.parse(toIpynb(md, []))
    expect(out.metadata.kernelspec.name).toBe('javascript')
    expect(out.cells.map((cell: { cell_type: string }) => cell.cell_type)).toEqual(['markdown', 'code'])
    expect(out.cells[1].outputs).toEqual([])
  })

  it('writes Vega-Lite as JSON and PNG as a string', () => {
    const md = '```python {run}\nx\n```\n'
    const views = matchOutputs(parseCells(md), {
      version: 1,
      cells: [{
        sourceHash: matchOutputs(parseCells(md), { version: 1, cells: [] })[0].sourceHash,
        language: 'python',
        index: 0,
        ranAt: '',
        outputs: [
          { type: 'display', mime: 'application/vnd.vegalite.v5+json', data: '{"mark":"bar"}' },
          { type: 'display', mime: 'image/png', data: 'AAAA' }
        ]
      }]
    })
    const out = JSON.parse(toIpynb(md, views))
    expect(out.cells[0].outputs[0].data['application/vnd.vegalite.v5+json']).toEqual({ mark: 'bar' })
    expect(out.cells[0].outputs[1].data['image/png']).toBe('AAAA')
  })
})
