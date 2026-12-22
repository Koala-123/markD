import type { Runtime } from './runner'
import { createWorkerRuntime } from './workerRuntime'

// `new Worker(new URL(...))` has to be written out in full where it is used:
// the bundler finds the worker file by reading exactly that shape.
const createJsRuntime = (): Runtime =>
  createWorkerRuntime(() => new Worker(new URL('./worker/js.worker.ts', import.meta.url), { type: 'module' }))

const createPythonRuntime = (): Runtime =>
  createWorkerRuntime(() => new Worker(new URL('./worker/python.worker.ts', import.meta.url), { type: 'module' }))

const JS_LANGUAGES = ['javascript', 'js', 'mjs']
export const PYTHON_LANGUAGES = ['python', 'py', 'python3']

/** The runtime for a cell's language, or undefined when there is none. */
export const createRuntimeFor = (language: string): Runtime | undefined => {
  if (JS_LANGUAGES.includes(language)) return createJsRuntime()
  if (PYTHON_LANGUAGES.includes(language)) return createPythonRuntime()
  return undefined
}
