import type { Runtime } from './runner'
import type { CellOutput } from './outputs'
import { MAX_TEXT } from './outputs'

interface Message {
  kind: 'output' | 'done'
  id: number
  output?: CellOutput
  ok?: boolean
}

/**
 * Runs code in a Web Worker that is started on first use and thrown away on
 * interrupt or restart. The worker speaks one protocol: it is sent
 * `{ id, code }` and answers with `output` messages and one `done`.
 */
export const createWorkerRuntime = (spawn: () => Worker, interruptedMessage: string): Runtime => {
  let worker: Worker | undefined
  let nextId = 1
  let pending: { id: number; finish: (result: { ok: boolean }) => void; emit: (output: CellOutput) => void } | undefined

  const stop = (): void => {
    worker?.terminate()
    worker = undefined
  }

  return {
    run(code, emit) {
      worker ??= spawn()
      const id = nextId++
      const active = worker
      return new Promise((resolve) => {
        let size = 0
        pending = { id, finish: resolve, emit }
        active.onmessage = (event: MessageEvent<Message>) => {
          const message = event.data
          if (message.id !== id) return
          if (message.kind === 'output' && message.output) {
            // A cell that prints forever must not fill the app's memory.
            size += JSON.stringify(message.output).length
            if (size <= MAX_TEXT * 4) emit(message.output)
            else if (size - JSON.stringify(message.output).length <= MAX_TEXT * 4) {
              emit({ type: 'stream', name: 'stderr', text: '\n[output truncated]\n' })
            }
          } else if (message.kind === 'done') {
            pending = undefined
            resolve({ ok: !!message.ok })
          }
        }
        active.onerror = (event) => {
          emit({ type: 'error', name: 'WorkerError', message: event.message || 'The worker failed.' })
          pending = undefined
          stop()
          resolve({ ok: false })
        }
        active.postMessage({ id, code })
      })
    },
    interrupt() {
      if (!pending) return
      // A running script cannot be stopped from outside; the worker is dropped
      // and the next run starts a fresh one.
      stop()
      pending.emit({ type: 'error', name: 'Interrupted', message: interruptedMessage })
      pending.finish({ ok: false })
      pending = undefined
    },
    restart: stop,
    dispose: stop
  }
}
