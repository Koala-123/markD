import { app } from 'electron'
import fs from 'fs/promises'
import path from 'path'

// Where a notebook keeps what it computed, and which documents the user
// trusts to run code. Both are files the renderer cannot name: it passes the
// document's path and the main process derives everything else from it.

const MAX_SIDECAR_BYTES = 50 * 1024 * 1024

export const sidecarPath = (documentPath: string): string =>
  path.join(path.dirname(documentPath), '.markdx', `${path.basename(documentPath)}.outputs.json`)

const assertDocumentPath = (documentPath: unknown): string => {
  if (typeof documentPath !== 'string' || !path.isAbsolute(documentPath)) {
    throw new Error('A notebook needs the absolute path of a saved file.')
  }
  return path.normalize(documentPath)
}

/** The sidecar's text, or null when there is none yet. */
export const readOutputs = async(documentPath: unknown): Promise<string | null> => {
  const file = sidecarPath(assertDocumentPath(documentPath))
  try {
    const info = await fs.stat(file)
    if (info.size > MAX_SIDECAR_BYTES) throw new Error('The outputs file is larger than 50 MB.')
    return await fs.readFile(file, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

export const writeOutputs = async(documentPath: unknown, text: unknown): Promise<void> => {
  if (typeof text !== 'string' || text.length > MAX_SIDECAR_BYTES) throw new Error('Outputs are too large to keep.')
  const file = sidecarPath(assertDocumentPath(documentPath))
  await fs.mkdir(path.dirname(file), { recursive: true })
  // Write beside, then rename: a crash leaves the old file, not half of a new one.
  const temporary = `${file}.${process.pid}.tmp`
  await fs.writeFile(temporary, text, 'utf8')
  await fs.rename(temporary, file)
}

const trustFile = (): string => path.join(app.getPath('userData'), 'markdx-trust.json')

const readTrusted = async(): Promise<string[]> => {
  try {
    const parsed = JSON.parse(await fs.readFile(trustFile(), 'utf8')) as { trusted?: unknown }
    return Array.isArray(parsed.trusted) ? parsed.trusted.filter((item): item is string => typeof item === 'string') : []
  } catch {
    return []
  }
}

export const isTrusted = async(documentPath: unknown): Promise<boolean> =>
  (await readTrusted()).includes(assertDocumentPath(documentPath))

export const setTrusted = async(documentPath: unknown, trusted: unknown): Promise<void> => {
  const target = assertDocumentPath(documentPath)
  const others = (await readTrusted()).filter((item) => item !== target)
  const next = trusted === true ? [...others, target] : others
  await fs.writeFile(trustFile(), JSON.stringify({ trusted: next }, null, 2), 'utf8')
}
