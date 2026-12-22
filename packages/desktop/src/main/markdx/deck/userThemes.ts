import { app, shell } from 'electron'
import fs from 'fs/promises'
import path from 'path'
import type { UserThemes } from '../../../shared/types/markdxDeck'

const MAX_FILES = 100
const MAX_BYTES = 256 * 1024

/** Where a user drops Marp theme `.css` files. Inside the app's own data folder. */
export const themesFolder = (): string => path.join(app.getPath('userData'), 'markdx-themes')

export const listUserThemes = async(folder = themesFolder()): Promise<UserThemes> => {
  const result: UserThemes = { folder, themes: [], skipped: [] }
  let names: string[]
  try {
    names = (await fs.readdir(folder)).filter((name) => /\.css$/i.test(name)).sort()
  } catch {
    // No folder yet means no themes; opening it creates it.
    return result
  }
  for (const file of names.slice(0, MAX_FILES)) {
    try {
      const full = path.join(folder, file)
      const info = await fs.stat(full)
      if (!info.isFile()) continue
      if (info.size > MAX_BYTES) {
        result.skipped.push({ file, reason: 'larger than 256 KB' })
        continue
      }
      result.themes.push({ file, css: await fs.readFile(full, 'utf8') })
    } catch (error) {
      result.skipped.push({ file, reason: (error as Error).message })
    }
  }
  for (const file of names.slice(MAX_FILES)) result.skipped.push({ file, reason: `more than ${MAX_FILES} files` })
  return result
}

/** Creates the folder if needed and shows it in the file manager. Returns its path. */
export const openThemesFolder = async(): Promise<string> => {
  const folder = themesFolder()
  await fs.mkdir(folder, { recursive: true })
  await shell.openPath(folder)
  return folder
}
