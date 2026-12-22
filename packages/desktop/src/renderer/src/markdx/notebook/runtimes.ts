import type { Runtime, RunTarget } from './runner'
import { createWorkerRuntime } from './workerRuntime'
import { createKernelRuntime } from './kernelRuntime'

// `new Worker(new URL(...))` has to be written out in full where it is used:
// the bundler finds the worker file by reading exactly that shape.
const createJsRuntime = (interrupted: string): Runtime =>
  createWorkerRuntime(() => new Worker(new URL('./worker/js.worker.ts', import.meta.url), { type: 'module' }), interrupted)

const createPythonRuntime = (interrupted: string): Runtime =>
  createWorkerRuntime(() => new Worker(new URL('./worker/python.worker.ts', import.meta.url), { type: 'module' }), interrupted)

const JS_LANGUAGES = ['javascript', 'js', 'mjs']
export const PYTHON_LANGUAGES = ['python', 'py', 'python3']

export interface RuntimeContext {
  /** Absolute path of the document, or '' when it has never been saved. */
  documentPath: string
  /** Said when a built-in runtime is stopped and loses its variables. */
  interruptedMessage: string
}

/** The runtime for a cell, or undefined when there is none. */
export const createRuntimeFor = (target: RunTarget, context: RuntimeContext): Runtime | undefined => {
  if (target.kernel) return createKernelRuntime(context.documentPath, target)
  if (JS_LANGUAGES.includes(target.language)) return createJsRuntime(context.interruptedMessage)
  if (PYTHON_LANGUAGES.includes(target.language)) return createPythonRuntime(context.interruptedMessage)
  return undefined
}
