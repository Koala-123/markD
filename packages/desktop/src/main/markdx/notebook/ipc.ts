import { ipcMain } from 'electron'
import { registerJupyterHandlers } from '../jupyter/ipc'
import { registerPyodideProtocol } from '../python/protocol'
import { installPackages, planPackages } from '../python/packages'
import { isTrusted, readOutputs, setTrusted, writeOutputs } from './store'

export const registerNotebookHandlers = (): void => {
  registerPyodideProtocol()
  registerJupyterHandlers()
  ipcMain.handle('mt::markdx-python-plan', () => planPackages(true))
  ipcMain.handle('mt::markdx-python-install', () => installPackages())
  ipcMain.handle('mt::markdx-notebook-read', (_event, documentPath: unknown) => readOutputs(documentPath))
  ipcMain.handle('mt::markdx-notebook-write', (_event, documentPath: unknown, text: unknown) =>
    writeOutputs(documentPath, text)
  )
  ipcMain.handle('mt::markdx-trust-get', (_event, documentPath: unknown) => isTrusted(documentPath))
  ipcMain.handle('mt::markdx-trust-set', (_event, documentPath: unknown, trusted: unknown) =>
    setTrusted(documentPath, trusted)
  )
}
