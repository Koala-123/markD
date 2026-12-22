import type { Runtime, RunTarget } from './runner'
import type { CellOutput } from './outputs'

const ipc = (): Window['electron']['ipcRenderer'] => window.electron.ipcRenderer

let nextRun = 1

/**
 * Runs cells in a Jupyter kernel that the main process manages. The renderer
 * only sends code and receives outputs; the server, its token and the kernel
 * connection stay in the main process.
 */
export const createKernelRuntime = (documentPath: string, target: RunTarget): Runtime => ({
  async run(code, emit) {
    if (!documentPath) {
      emit({ type: 'error', name: 'NotSaved', message: 'Save the file first: kernels run next to it.' })
      return { ok: false }
    }
    const runId = nextRun++
    const stop = ipc().on('mt::markdx-jupyter-output', (_event, id, output) => {
      if (id === runId) emit(output as CellOutput)
    })
    try {
      return await ipc().invoke('mt::markdx-jupyter-run', documentPath, target.kernel?.name ?? null, target.language, code, runId)
    } catch (error) {
      emit({ type: 'error', name: 'KernelError', message: (error as Error).message })
      return { ok: false }
    } finally {
      stop()
    }
  },
  interrupt() {
    if (documentPath) ipc().invoke('mt::markdx-jupyter-interrupt', documentPath).catch(() => undefined)
  },
  restart() {
    if (documentPath) ipc().invoke('mt::markdx-jupyter-restart', documentPath).catch(() => undefined)
  },
  // Kernels outlive a tab on purpose: they end with the app.
  dispose() {}
})
