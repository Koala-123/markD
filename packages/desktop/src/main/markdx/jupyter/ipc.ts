import { app, ipcMain } from 'electron'
import { forgetKernels, interruptKernels, listKernelSpecs, restartKernels, runInKernel } from './kernels'
import { stopAllServers } from './server'
import { isTrusted } from '../notebook/store'

export const registerJupyterHandlers = (): void => {
  ipcMain.handle('mt::markdx-jupyter-specs', (_event, documentPath: unknown) => {
    if (typeof documentPath !== 'string' || !documentPath) {
      return { status: 'unavailable', reason: 'Save the file first: kernels run next to it.' }
    }
    return listKernelSpecs(documentPath)
  })

  ipcMain.handle(
    'mt::markdx-jupyter-run',
    async(event, documentPath: unknown, kernel: unknown, language: unknown, code: unknown, runId: unknown) => {
      if (typeof documentPath !== 'string' || typeof code !== 'string' || typeof runId !== 'number') {
        throw new Error('Bad request.')
      }
      // The renderer already asks, but a kernel is a whole process: it is
      // checked here too, against the trust the user saved.
      if (!(await isTrusted(documentPath))) throw new Error('This document is not trusted.')
      return runInKernel(
        {
          documentPath,
          kernel: typeof kernel === 'string' ? kernel : null,
          language: typeof language === 'string' ? language : ''
        },
        code,
        (output) => {
          if (!event.sender.isDestroyed()) event.sender.send('mt::markdx-jupyter-output', runId, output)
        }
      )
    }
  )

  ipcMain.handle('mt::markdx-jupyter-interrupt', (_event, documentPath: unknown) =>
    typeof documentPath === 'string' ? interruptKernels(documentPath) : undefined
  )
  ipcMain.handle('mt::markdx-jupyter-restart', (_event, documentPath: unknown) =>
    typeof documentPath === 'string' ? restartKernels(documentPath) : undefined
  )

  app.on('before-quit', () => {
    forgetKernels()
    stopAllServers()
  })
}
