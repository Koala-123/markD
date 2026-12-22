/// <reference lib="webworker" />
// Runs Python cells with Pyodide. The runtime and its packages are served by
// the main process under `markdx-pyodide://`, so nothing is fetched from the
// network here.

const INDEX = 'markdx-pyodide://runtime/'

type Out =
  | { type: 'stream'; name: 'stdout' | 'stderr'; text: string }
  | { type: 'display'; mime: string; data: string }
  | { type: 'error'; name: string; message: string; traceback?: string }

interface Py {
  globals: { get: (name: string) => ((...args: unknown[]) => { toJs: () => unknown; destroy: () => void } | undefined) | undefined }
  setStdout: (options: { batched: (text: string) => void }) => void
  setStderr: (options: { batched: (text: string) => void }) => void
  runPythonAsync: (code: string) => Promise<unknown>
  runPython: (code: string) => unknown
  loadPackagesFromImports: (code: string) => Promise<void>
}

// Python-side helpers. `display` works like IPython's; figures made with
// matplotlib are collected after each cell, as a notebook would.
const PRELUDE = `
import base64, io, os, sys
os.environ["MPLBACKEND"] = "Agg"

def _markdx_format(obj):
    for attr, mime in (("_repr_html_", "text/html"), ("_repr_svg_", "image/svg+xml"), ("_repr_png_", "image/png")):
        method = getattr(obj, attr, None)
        if method is None:
            continue
        try:
            value = method()
        except Exception:
            continue
        if value:
            if isinstance(value, bytes):
                value = base64.b64encode(value).decode("ascii")
            return [mime, value]
    return ["text/plain", repr(obj)]

def _markdx_figures():
    found = []
    pyplot = sys.modules.get("matplotlib.pyplot")
    if pyplot is not None:
        for number in pyplot.get_fignums():
            buffer = io.BytesIO()
            pyplot.figure(number).savefig(buffer, format="png", dpi=100, bbox_inches="tight")
            found.append(base64.b64encode(buffer.getvalue()).decode("ascii"))
        pyplot.close("all")
    return found
`

let booting: Promise<Py> | undefined
const boot = (): Promise<Py> => {
  booting ??= (async() => {
    const { loadPyodide } = await import(/* @vite-ignore */ `${INDEX}pyodide.mjs`)
    const py = (await loadPyodide({ indexURL: INDEX })) as Py
    await py.runPythonAsync(PRELUDE)
    return py
  })()
  return booting
}

const post = (id: number, output: Out): void => postMessage({ kind: 'output', id, output })

const pair = (py: Py, value: unknown): [string, string] => {
  const format = py.globals.get('_markdx_format')
  const result = format?.(value)
  const [mime, data] = (result?.toJs() as [string, string]) ?? ['text/plain', String(value)]
  result?.destroy()
  return [mime, data]
}

const run = async(id: number, code: string): Promise<boolean> => {
  let py: Py
  try {
    py = await boot()
  } catch (error) {
    booting = undefined
    post(id, { type: 'error', name: 'StartError', message: `Python could not start: ${(error as Error).message}` })
    return false
  }
  py.setStdout({ batched: (text) => post(id, { type: 'stream', name: 'stdout', text: text + '\n' }) })
  py.setStderr({ batched: (text) => post(id, { type: 'stream', name: 'stderr', text: text + '\n' }) })
  try {
    await py.loadPackagesFromImports(code)
    const result = await py.runPythonAsync(code)
    if (result !== undefined && result !== null) {
      const [mime, data] = pair(py, result)
      post(id, { type: 'display', mime, data })
    }
    const figures = py.runPython('_markdx_figures()') as { toJs: () => string[]; destroy: () => void }
    for (const png of figures.toJs()) post(id, { type: 'display', mime: 'image/png', data: png })
    figures.destroy()
    return true
  } catch (error) {
    const err = error as Error & { type?: string }
    // A Python error's message is its whole traceback; the last line says what happened.
    const lines = String(err.message).trim().split('\n')
    const last = lines[lines.length - 1]
    const split = last.indexOf(': ')
    post(id, {
      type: 'error',
      name: err.type ?? (split > 0 ? last.slice(0, split) : 'Error'),
      message: split > 0 ? last.slice(split + 2) : last,
      traceback: lines.length > 1 ? lines.join('\n') : undefined
    })
    return false
  }
}

self.addEventListener('message', async(event: MessageEvent<{ id: number; code: string }>) => {
  const { id, code } = event.data
  postMessage({ kind: 'done', id, ok: await run(id, code) })
})
