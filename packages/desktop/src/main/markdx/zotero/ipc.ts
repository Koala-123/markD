import { ipcMain } from 'electron'
import { loadLibrary, pickCitation } from './zotero'
import type { LibraryRequest } from '../../../shared/types/markdxZotero'

// The renderer is untrusted input: keep only what the loader needs.
const asRequest = (value: unknown): LibraryRequest => {
  const { docPath, bibliography } = (value ?? {}) as Record<string, unknown>
  return {
    docPath: typeof docPath === 'string' && docPath.length < 4096 ? docPath : undefined,
    bibliography: Array.isArray(bibliography)
      ? bibliography.filter((name): name is string => typeof name === 'string' && name.length > 0 && name.length < 1024).slice(0, 10)
      : undefined
  }
}

export const registerZoteroHandlers = (): void => {
  ipcMain.handle('mt::markdx-zotero-pick', () => pickCitation())
  ipcMain.handle('mt::markdx-zotero-library', (_event, request: unknown) => loadLibrary(asRequest(request)))
}
