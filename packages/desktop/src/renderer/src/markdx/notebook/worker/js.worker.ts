/// <reference lib="webworker" />
// Runs JavaScript cells. A worker has no DOM, no Node and no access to the
// app: it can compute and talk back. State lives in its global scope, so
// `var`, functions and `globalThis.x = ...` carry from one cell to the next.

import { renderTableHtml } from '../table'

type Out =
  | { type: 'stream'; name: 'stdout' | 'stderr'; text: string }
  | { type: 'display'; mime: string; data: string }
  | { type: 'error'; name: string; message: string; traceback?: string }

const post = (id: number, output: Out): void => postMessage({ kind: 'output', id, output })

const show = (value: unknown): string => {
  if (typeof value === 'string') return value
  try {
    return JSON.stringify(value, null, 2) ?? String(value)
  } catch {
    return String(value)
  }
}

const AsyncFunction = Object.getPrototypeOf(async function() {}).constructor as new (
  ...args: string[]
) => (...args: unknown[]) => Promise<unknown>

const run = async(id: number, code: string): Promise<boolean> => {
  const display = {
    text: (text: unknown) => post(id, { type: 'display', mime: 'text/plain', data: String(text) }),
    html: (html: unknown) => post(id, { type: 'display', mime: 'text/html', data: String(html) }),
    svg: (svg: unknown) => post(id, { type: 'display', mime: 'image/svg+xml', data: String(svg) }),
    png: (base64: unknown) => post(id, { type: 'display', mime: 'image/png', data: String(base64) }),
    table: (rows: unknown) =>
      post(id, { type: 'display', mime: 'text/html', data: renderTableHtml(rows) }),
    vega: (spec: unknown) =>
      post(id, { type: 'display', mime: 'application/vnd.vegalite.v5+json', data: JSON.stringify(spec) })
  }
  ;(globalThis as Record<string, unknown>).display = display
  const say = (name: 'stdout' | 'stderr') => (...args: unknown[]) =>
    post(id, { type: 'stream', name, text: args.map(show).join(' ') + '\n' })
  console.log = console.info = console.debug = say('stdout')
  console.warn = console.error = say('stderr')

  try {
    let result: unknown
    if (/\bawait\b/.test(code)) {
      // ponytail: top-level await runs the cell as an async function, so its
      // declarations stay local to the cell. Needs a real parser to hoist them.
      result = await new AsyncFunction(`return (async () => {\n${code}\n})()`)()
    } else {
      // ponytail: `let` and `const` at the start of a line become `var`, so
      // they are still there in the next cell. A parser would not touch the
      // inside of strings and comments.
      const hoisted = code.replace(/^(const|let)\s/gm, 'var ')
      // The worker exists to run code the user chose to trust; it has no DOM or Node.
      // eslint-disable-next-line no-eval
      result = await (0, eval)(hoisted)
    }
    if (result !== undefined) post(id, { type: 'display', mime: 'text/plain', data: show(result) })
    return true
  } catch (error) {
    const err = error instanceof Error ? error : new Error(String(error))
    post(id, { type: 'error', name: err.name, message: err.message, traceback: err.stack })
    return false
  }
}

self.addEventListener('message', async(event: MessageEvent<{ id: number; code: string }>) => {
  const { id, code } = event.data
  postMessage({ kind: 'done', id, ok: await run(id, code) })
})
