import { describe, expect, it, vi } from 'vitest'
import { parseCells } from '@/markdx/notebook/cells'
import {
  hashSource,
  matchOutputs,
  parseOutputsFile,
  toOutputsFile,
  type CellOutput
} from '@/markdx/notebook/outputs'
import { createRunner, NotTrustedError, type Runtime } from '@/markdx/notebook/runner'
import { renderTableHtml } from '@/markdx/notebook/table'
import { htmlOutputFrame, imageSource, sanitizeHtml } from '@/markdx/notebook/render'

const fence = (info: string, body: string): string => '```' + info + '\n' + body + '\n```'

describe('parseCells', () => {
  it('finds only fences marked {run}, with their language and lines', () => {
    const doc = ['# T', '', fence('js {run}', 'a()'), '', fence('python', 'no'), '', fence('Python {run}', 'x = 1\ny = 2')].join('\n')
    const cells = parseCells(doc)
    expect(cells.map((cell) => [cell.index, cell.language, cell.code])).toEqual([
      [0, 'js', 'a()'],
      [1, 'python', 'x = 1\ny = 2']
    ])
    expect(cells[0].startLine).toBe(2)
    expect(cells[0].endLine).toBe(4)
  })

  it('does not take a fence inside a longer fence for a cell', () => {
    const doc = ['````md', fence('js {run}', 'inner()'), '````', '', fence('js {run}', 'real()')].join('\n')
    expect(parseCells(doc).map((cell) => cell.code)).toEqual(['real()'])
  })

  it('reads {run kernel} and {run kernel=name} as a request for a Jupyter kernel', () => {
    const doc = [fence('python {run kernel}', 'a'), fence('r {run kernel=ir}', 'b'), fence('python {run}', 'c'), fence('python {run kernel=}', 'd')].join('\n')
    expect(parseCells(doc).map((cell) => [cell.code, cell.kernel])).toEqual([
      ['a', { name: null }],
      ['b', { name: 'ir' }],
      ['c', undefined]
    ])
  })

  it('handles tildes, a bare {run}, indentation and an unclosed fence', () => {
    expect(parseCells('~~~ {run}\nx\n~~~').map((cell) => [cell.language, cell.code])).toEqual([['', 'x']])
    expect(parseCells('  ```js {run}\n  a\n    b\n  ```').map((cell) => cell.code)).toEqual(['a\n  b'])
    expect(parseCells('```js {run}\nlast').map((cell) => cell.code)).toEqual(['last'])
    expect(parseCells('```js {runner}\nx\n```')).toEqual([])
    expect(parseCells('``` `js {run}\nx\n```')).toEqual([])
  })
})

describe('outputs', () => {
  const stdout = (text: string): CellOutput => ({ type: 'stream', name: 'stdout', text })
  const cellsOf = (...codes: string[]) => parseCells(codes.map((code) => fence('js {run}', code)).join('\n\n'))

  it('give a cell back its outputs when its code is the same, even after it moved', () => {
    const before = cellsOf('a', 'b').map((cell) => ({ cell, outputs: [stdout(cell.code)], ranAt: 't', stale: false, sourceHash: hashSource(cell.code, cell.language) }))
    const file = toOutputsFile(before)
    const after = matchOutputs(cellsOf('new', 'b', 'a'), file)
    expect(after.map((view) => [view.outputs.length, view.stale])).toEqual([[0, false], [1, false], [1, false]])
    expect(after[1].outputs[0]).toEqual(stdout('b'))
  })

  it('keep an edited cell\'s old outputs, marked outdated, and do not make them look new', () => {
    const run = cellsOf('a').map((cell) => ({ cell, outputs: [stdout('old')], ranAt: 't', stale: false, sourceHash: hashSource(cell.code, cell.language) }))
    const edited = matchOutputs(cellsOf('a edited'), toOutputsFile(run))
    expect(edited[0].stale).toBe(true)
    expect(edited[0].outputs).toEqual([stdout('old')])
    // Saving again keeps the old code's fingerprint, so it is still outdated next time.
    const again = matchOutputs(cellsOf('a edited'), toOutputsFile(edited))
    expect(again[0].stale).toBe(true)
  })

  it('treat the sidecar as untrusted input', () => {
    expect(parseOutputsFile(null).cells).toEqual([])
    expect(parseOutputsFile('not json').cells).toEqual([])
    expect(parseOutputsFile('{"version":2,"cells":[]}').cells).toEqual([])
    const hostile = JSON.stringify({
      version: 1,
      cells: [
        { sourceHash: 'x', outputs: [{ type: 'display', mime: 'text/html', data: '<script>1</script>' }, { type: 'nope' }, 5, { type: 'stream', name: 'other', text: 'x' }] },
        'not a cell',
        { sourceHash: 5, outputs: [] }
      ]
    })
    const parsed = parseOutputsFile(hostile)
    expect(parsed.cells).toHaveLength(1)
    // Kept as data; it is only ever sanitised and shown, never run.
    expect(parsed.cells[0].outputs).toEqual([{ type: 'display', mime: 'text/html', data: '<script>1</script>' }])
  })
})

describe('the trust gate', () => {
  const fake = (): Runtime => ({
    run: vi.fn(async() => ({ ok: true })),
    interrupt: vi.fn(),
    restart: vi.fn(),
    dispose: vi.fn()
  })

  it('stops an untrusted document before any runtime exists', async() => {
    const factory = vi.fn(fake)
    const runner = createRunner(() => false, factory)
    await expect(runner.run({ language: 'js' }, 'evil()', () => undefined)).rejects.toBeInstanceOf(NotTrustedError)
    expect(factory).not.toHaveBeenCalled()
  })

  it('asks again on every run, so revoking trust takes effect at once', async() => {
    let trusted = true
    const runtime = fake()
    const runner = createRunner(() => trusted, () => runtime)
    await runner.run({ language: 'js' }, '1', () => undefined)
    trusted = false
    await expect(runner.run({ language: 'js' }, '2', () => undefined)).rejects.toBeInstanceOf(NotTrustedError)
    expect(runtime.run).toHaveBeenCalledTimes(1)
  })

  it('keeps a kernel and the built-in runtime of the same language apart', async() => {
    const made: string[] = []
    const runner = createRunner(() => true, (target) => {
      made.push(target.kernel ? `kernel:${target.kernel.name ?? ''}` : 'builtin')
      return fake()
    })
    await runner.run({ language: 'python' }, '1', () => undefined)
    await runner.run({ language: 'python', kernel: { name: null } }, '1', () => undefined)
    await runner.run({ language: 'python', kernel: { name: 'other' } }, '1', () => undefined)
    await runner.run({ language: 'python' }, '1', () => undefined)
    expect(made).toEqual(['builtin', 'kernel:', 'kernel:other'])
  })

  it('reports a language it cannot run instead of guessing', async() => {
    const emitted: CellOutput[] = []
    const runner = createRunner(() => true, () => undefined)
    expect(await runner.run({ language: 'cobol' }, 'x', (output) => emitted.push(output))).toEqual({ ok: false })
    expect(emitted[0]).toMatchObject({ type: 'error', name: 'NoRuntime' })
  })
})

describe('output rendering', () => {
  it('escapes every value in a table', () => {
    const html = renderTableHtml([{ a: '<b>x</b>', b: 2 }, { a: 'y', c: null }])
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;')
    expect(html).not.toContain('<b>')
    expect(html).toContain('<th scope="col">c</th>')
    expect(renderTableHtml([['h1', 'h2'], [1, 2]])).toContain('<td>2</td>')
  })

  it('sanitises html output and still sandboxes it', () => {
    const dirty = '<p onclick="x()">hi</p><script>bad()</script><img src="javascript:bad()"><form><input></form>'
    const clean = sanitizeHtml(dirty)
    expect(clean).toContain('<p>hi</p>')
    expect(clean).not.toMatch(/script|onclick|javascript:|<form|<input/)
    expect(htmlOutputFrame(dirty)).toContain("default-src 'none'")
  })

  it('only turns real base64 into a png source', () => {
    expect(imageSource({ type: 'display', mime: 'image/png', data: 'iVBORw0KGgo=' })).toBe('data:image/png;base64,iVBORw0KGgo=')
    expect(imageSource({ type: 'display', mime: 'image/png', data: '"onerror="x' })).toBeUndefined()
  })
})
