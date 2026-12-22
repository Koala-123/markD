import { ipcMain } from 'electron'
import { isTrusted, readOutputs, setTrusted, writeOutputs } from './store'

export const registerNotebookHandlers = (): void => {
  ipcMain.handle('mt::markdx-notebook-read', (_event, documentPath: unknown) => readOutputs(documentPath))
  ipcMain.handle('mt::markdx-notebook-write', (_event, documentPath: unknown, text: unknown) =>
    writeOutputs(documentPath, text)
  )
  ipcMain.handle('mt::markdx-trust-get', (_event, documentPath: unknown) => isTrusted(documentPath))
  ipcMain.handle('mt::markdx-trust-set', (_event, documentPath: unknown, trusted: unknown) =>
    setTrusted(documentPath, trusted)
  )
}
