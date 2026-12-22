import { BrowserWindow, dialog, ipcMain, shell } from 'electron'
import type { NotebookOp, NotebookResult, NotebookStart } from '../../../shared/types/markdxNotebook'
import { applyOp, createNotebook, findRoot, isNotebook, NotebookError, readTree, searchNotebook } from './notebook'

const asRoot = (value: unknown): string => {
  if (typeof value !== 'string' || !value) throw new NotebookError('invalid-name')
  return value
}

const failure = (error: unknown): { status: 'error'; code: NotebookError['code'] } => ({
  status: 'error',
  code: error instanceof NotebookError ? error.code : 'io'
})

export const registerNotebookHandlers = (): void => {
  ipcMain.handle('mt::markdx-nb-find', (_event, file: unknown) => (typeof file === 'string' ? findRoot(file) : null))

  ipcMain.handle('mt::markdx-nb-start', async(event, kind: unknown): Promise<NotebookStart> => {
    if (kind !== 'create' && kind !== 'open') return { status: 'error', code: 'unsupported' }
    const parent = BrowserWindow.fromWebContents(event.sender)
    const options = {
      properties: ['openDirectory' as const, ...(kind === 'create' ? ['createDirectory' as const] : [])]
    }
    const choice = await (parent ? dialog.showOpenDialog(parent, options) : dialog.showOpenDialog(options))
    const folder = choice.filePaths[0]
    if (choice.canceled || !folder) return { status: 'canceled' }
    try {
      if (kind === 'open') {
        return (await isNotebook(folder)) ? { status: 'ok', root: folder } : { status: 'error', code: 'not-notebook' }
      }
      return { status: 'ok', root: await createNotebook(folder) }
    } catch (error) {
      return failure(error)
    }
  })

  ipcMain.handle('mt::markdx-nb-read', async(_event, root: unknown): Promise<NotebookResult> => {
    try {
      return { status: 'ok', tree: await readTree(asRoot(root)) }
    } catch (error) {
      return failure(error)
    }
  })

  ipcMain.handle('mt::markdx-nb-op', async(_event, root: unknown, op: unknown): Promise<NotebookResult> => {
    try {
      const folder = asRoot(root)
      const path = await applyOp(folder, op as NotebookOp, (target) => shell.trashItem(target))
      return { status: 'ok', tree: await readTree(folder), ...(path ? { path } : {}) }
    } catch (error) {
      return failure(error)
    }
  })

  ipcMain.handle('mt::markdx-nb-search', async(_event, root: unknown, query: unknown) => {
    try {
      return typeof query === 'string' ? await searchNotebook(asRoot(root), query) : []
    } catch {
      return []
    }
  })
}
