import { describe, expect, it } from 'vitest'
import { outputFromMessage, stripAnsi } from '../../../src/main/markdx/jupyter/messages'
import { chooseKernel } from '../../../src/main/markdx/jupyter/kernels'

const message = (type: string, content: Record<string, unknown>) => ({ header: { msg_type: type }, content })

describe('Jupyter messages become notebook outputs', () => {
  it('streams keep their name and text', () => {
    expect(outputFromMessage(message('stream', { name: 'stderr', text: 'warn\n' }))).toEqual({ type: 'stream', name: 'stderr', text: 'warn\n' })
    expect(outputFromMessage(message('stream', { name: 'stdout', text: ['a', 'b'] }))).toEqual({ type: 'stream', name: 'stdout', text: 'ab' })
  })

  it('shows the richest representation: Vega-Lite, then HTML, SVG, PNG, text', () => {
    const data = { 'text/plain': 'plain', 'text/html': '<b>h</b>', 'image/png': 'AAAA' }
    expect(outputFromMessage(message('display_data', { data }))).toEqual({ type: 'display', mime: 'text/html', data: '<b>h</b>' })
    expect(outputFromMessage(message('execute_result', { data: { 'text/plain': ['1', '2'], 'image/png': 'AAAA' } }))).toEqual({ type: 'display', mime: 'image/png', data: 'AAAA' })
    const vega = { 'application/vnd.vegalite.v5+json': { mark: 'bar' }, 'text/html': '<div>x</div>' }
    expect(outputFromMessage(message('display_data', { data: vega }))).toEqual({
      type: 'display',
      mime: 'application/vnd.vegalite.v5+json',
      data: '{"mark":"bar"}'
    })
  })

  it('errors lose their terminal colours', () => {
    const out = outputFromMessage(message('error', { ename: 'ZeroDivisionError', evalue: 'division by zero', traceback: ['\u001b[0;31mTraceback\u001b[0m', 'line 1'] }))
    expect(out).toEqual({ type: 'error', name: 'ZeroDivisionError', message: 'division by zero', traceback: 'Traceback\nline 1' })
    expect(stripAnsi('\u001b[1;32mok\u001b[0m')).toBe('ok')
  })

  it('ignores status and other messages, and bundles it cannot draw', () => {
    expect(outputFromMessage(message('status', { execution_state: 'idle' }))).toBeUndefined()
    expect(outputFromMessage(message('display_data', { data: { 'application/x-unknown': 1 } }))).toBeUndefined()
    expect(outputFromMessage({})).toBeUndefined()
  })
})

describe('choosing a kernel', () => {
  const specs = [
    { name: 'python3', displayName: 'Python 3', language: 'python' },
    { name: 'ir', displayName: 'R', language: 'r' }
  ]
  it('uses the named one, or the first for the language', () => {
    expect(chooseKernel(specs, 'ir', 'python')).toBe('ir')
    expect(chooseKernel(specs, 'missing', 'python')).toBeUndefined()
    expect(chooseKernel(specs, null, 'py')).toBe('python3')
    expect(chooseKernel(specs, null, 'r')).toBe('ir')
    expect(chooseKernel(specs, null, 'cobol')).toBeUndefined()
  })
})
