import { type BrowserWindow, dialog } from 'electron'
import fs from 'fs/promises'
import path from 'path'
import { writeOutputs } from './store'

// File dialogs and writes for .ipynb import and export. The conversion itself
// is in the renderer (`markdx/notebook/ipynb.ts`), where it is tested; this
// side only reads and writes the files the user picked.

const MAX_BYTES = 50 * 1024 * 1024

export type IpynbOpen = { status: 'ok'; path: string; text: string } | { status: 'canceled' }
export type IpynbSave = { status: 'saved'; path: string } | { status: 'canceled' }

export const openIpynb = async(parent: BrowserWindow | null): Promise<IpynbOpen> => {
  const options = { properties: ['openFile' as const], filters: [{ name: 'Jupyter notebook', extensions: ['ipynb'] }] }
  const choice = await (parent ? dialog.showOpenDialog(parent, options) : dialog.showOpenDialog(options))
  const file = choice.filePaths[0]
  if (choice.canceled || !file) return { status: 'canceled' }
  if ((await fs.stat(file)).size > MAX_BYTES) throw new Error('This notebook is larger than 50 MB.')
  return { status: 'ok', path: file, text: await fs.readFile(file, 'utf8') }
}

/** Writes the converted notebook next to the .ipynb, never over an existing file. */
export const writeImport = async(source: unknown, markdown: unknown, sidecar: unknown): Promise<string> => {
  if (typeof source !== 'string' || !path.isAbsolute(source) || !/\.ipynb$/i.test(source)) {
    throw new Error('Bad request.')
  }
  if (typeof markdown !== 'string' || typeof sidecar !== 'string' || markdown.length > MAX_BYTES) throw new Error('Bad request.')
  const base = source.replace(/\.ipynb$/i, '')
  for (let n = 1; n < 1000; n++) {
    const target = `${base}${n === 1 ? '' : ` (${n})`}.md`
    try {
      await fs.writeFile(target, markdown, { encoding: 'utf8', flag: 'wx' })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') continue
      throw error
    }
    await writeOutputs(target, sidecar)
    return target
  }
  throw new Error('Too many files with that name already exist.')
}

export const saveIpynb = async(parent: BrowserWindow | null, suggested: unknown, text: unknown): Promise<IpynbSave> => {
  if (typeof suggested !== 'string' || typeof text !== 'string' || text.length > MAX_BYTES) throw new Error('Bad request.')
  const options = {
    defaultPath: suggested.replace(/\.(md|markdown|mdown|mkd|txt)$/i, '') + '.ipynb',
    filters: [{ name: 'Jupyter notebook', extensions: ['ipynb'] }]
  }
  const choice = await (parent ? dialog.showSaveDialog(parent, options) : dialog.showSaveDialog(options))
  if (choice.canceled || !choice.filePath) return { status: 'canceled' }
  await fs.writeFile(choice.filePath, text, 'utf8')
  return { status: 'saved', path: choice.filePath }
}
