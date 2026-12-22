import fs from 'fs/promises'
import path from 'path'
import type {
  NotebookErrorCode,
  NotebookHit,
  NotebookOp,
  NotebookPage,
  NotebookSection,
  NotebookTree
} from '../../../shared/types/markdxNotebook'

// The notebook on disk. Sections are folders, pages are Markdown files, and the
// manifest keeps only the order. Everything that touches a path goes through
// `inside`, so a bad name cannot reach outside the notebook.

export const MANIFEST_DIR = '.markdx'
export const MANIFEST_FILE = 'notebook.json'
const PAGE_EXTENSION = /\.(md|markdown)$/i
const MAX_NAME = 100
const MAX_SECTIONS = 500
const MAX_PAGES = 5000
const MAX_SEARCH_BYTES = 1024 * 1024
const MAX_HITS = 100

export class NotebookError extends Error {
  constructor(readonly code: NotebookErrorCode) {
    super(code)
  }
}

interface Manifest {
  version: 1
  sections: string[]
  /** Page file names in the order shown, by section name. */
  pages: Record<string, string[]>
}

const manifestPath = (root: string): string => path.join(root, MANIFEST_DIR, MANIFEST_FILE)

const exists = async(target: string): Promise<boolean> => {
  try {
    await fs.stat(target)
    return true
  } catch {
    return false
  }
}

export const isNotebook = async(root: string): Promise<boolean> => {
  try {
    return (await fs.stat(manifestPath(root))).isFile()
  } catch {
    return false
  }
}

/** The notebook that holds `file`, if any: the nearest folder above it with a manifest. */
export const findRoot = async(file: string): Promise<string | null> => {
  if (!path.isAbsolute(file)) return null
  let dir = path.dirname(file)
  for (let depth = 0; depth < 32; depth++) {
    if (await isNotebook(dir)) return dir
    const parent = path.dirname(dir)
    if (parent === dir) return null
    dir = parent
  }
  return null
}

/**
 * A name that is safe as a file or folder name on macOS, Windows and Linux.
 * Returns the trimmed name, or throws.
 */
export const validName = (raw: unknown): string => {
  if (typeof raw !== 'string') throw new NotebookError('invalid-name')
  const name = raw.trim()
  const bad =
    !name ||
    name.length > MAX_NAME ||
    name.startsWith('.') ||
    /[\\/:*?"<>|]/.test(name) ||
    [...name].some((char) => char.charCodeAt(0) < 32) ||
    /[. ]$/.test(name) ||
    /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(name)
  if (bad) throw new NotebookError('invalid-name')
  return name
}

/** A section name from the renderer: empty means the notebook folder itself. */
const sectionName = (raw: unknown): string => (raw === '' ? '' : validName(raw))

const pageFile = (raw: unknown): string => {
  const file = validName(raw)
  if (!PAGE_EXTENSION.test(file)) throw new NotebookError('invalid-name')
  return file
}

const inside = (root: string, ...parts: string[]): string => {
  const target = path.resolve(root, ...parts)
  const relative = path.relative(root, target)
  if (relative.startsWith('..') || path.isAbsolute(relative)) throw new NotebookError('invalid-name')
  return target
}

const readManifest = async(root: string): Promise<Manifest> => {
  // No prototype: a section may be called `__proto__`, and that must be a name like any other.
  const empty = (): Manifest => ({ version: 1, sections: [], pages: Object.create(null) })
  let parsed: unknown
  try {
    parsed = JSON.parse(await fs.readFile(manifestPath(root), 'utf8'))
  } catch {
    return empty()
  }
  if (typeof parsed !== 'object' || parsed === null) return empty()
  const { sections, pages } = parsed as Record<string, unknown>
  const strings = (value: unknown): string[] =>
    Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
  const result = empty()
  result.sections = strings(sections)
  if (typeof pages === 'object' && pages !== null && !Array.isArray(pages)) {
    for (const [key, value] of Object.entries(pages)) result.pages[key] = strings(value)
  }
  return result
}

const writeManifest = async(root: string, manifest: Manifest): Promise<void> => {
  const file = manifestPath(root)
  await fs.mkdir(path.dirname(file), { recursive: true })
  await fs.writeFile(`${file}.part`, JSON.stringify(manifest, null, 2) + '\n', 'utf8')
  await fs.rename(`${file}.part`, file)
}

const byName = (a: string, b: string): number => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })

/** The remembered order first; whatever it has not heard of after, by name. */
const ordered = (found: string[], remembered: string[] | undefined): string[] => {
  const known = new Set(found)
  const first = (remembered ?? []).filter((name, index, all) => known.has(name) && all.indexOf(name) === index)
  const rest = found.filter((name) => !first.includes(name)).sort(byName)
  return [...first, ...rest]
}

const listPages = async(root: string, section: string, remembered: string[] | undefined): Promise<NotebookPage[]> => {
  const dir = section ? inside(root, section) : root
  const entries = await fs.readdir(dir, { withFileTypes: true })
  const files = entries
    .filter((entry) => entry.isFile() && !entry.name.startsWith('.') && PAGE_EXTENSION.test(entry.name))
    .map((entry) => entry.name)
    .slice(0, MAX_PAGES)
  return ordered(files, remembered).map((file) => ({
    file,
    title: file.replace(PAGE_EXTENSION, ''),
    path: path.join(dir, file)
  }))
}

export const readTree = async(root: string): Promise<NotebookTree> => {
  if (!(await isNotebook(root))) throw new NotebookError('not-notebook')
  const manifest = await readManifest(root)
  const entries = await fs.readdir(root, { withFileTypes: true })
  const folders = entries
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.') && entry.name !== 'node_modules')
    .map((entry) => entry.name)
    .slice(0, MAX_SECTIONS)
  const sections: NotebookSection[] = []
  const loose = await listPages(root, '', manifest.pages[''])
  if (loose.length) sections.push({ name: '', pages: loose })
  for (const name of ordered(folders, manifest.sections)) {
    sections.push({ name, pages: await listPages(root, name, manifest.pages[name]) })
  }
  return { root, name: path.basename(root), sections }
}

const uniqueFile = async(dir: string, title: string): Promise<string> => {
  for (let n = 1; n < 1000; n++) {
    const file = `${title}${n === 1 ? '' : ` ${n}`}.md`
    if (!(await exists(path.join(dir, file)))) return file
  }
  throw new NotebookError('exists')
}

/**
 * Makes `dir` a notebook. Existing subfolders become sections and Markdown
 * files in them become pages, so a folder of notes can be adopted as it is. A
 * folder with nothing in it gets one section and one page to start from.
 */
export const createNotebook = async(dir: string): Promise<string> => {
  if (!path.isAbsolute(dir) || path.dirname(dir) === dir) throw new NotebookError('invalid-name')
  if (await isNotebook(dir)) return dir
  await writeManifest(dir, { version: 1, sections: [], pages: Object.create(null) })
  const tree = await readTree(dir)
  if (!tree.sections.length) {
    await fs.mkdir(path.join(dir, 'Notes'))
    await fs.writeFile(path.join(dir, 'Notes', 'Welcome.md'), '# Welcome\n\n', { encoding: 'utf8', flag: 'wx' })
  }
  return dir
}

const requireSection = async(root: string, section: string): Promise<string> => {
  const dir = section ? inside(root, section) : root
  try {
    if ((await fs.stat(dir)).isDirectory()) return dir
  } catch {
    // Falls through to the error below.
  }
  throw new NotebookError('missing')
}

/**
 * Saves the order the change asked for, then saves it again as the notebook now
 * shows it, so names the manifest had not heard of (files added outside the
 * app) get a fixed place instead of moving about with the alphabet.
 */
const settleOrder = async(root: string, manifest: Manifest): Promise<void> => {
  await writeManifest(root, manifest)
  const tree = await readTree(root)
  manifest.sections = tree.sections.filter((s) => s.name).map((s) => s.name)
  manifest.pages = Object.assign(Object.create(null), Object.fromEntries(tree.sections.map((s) => [s.name, s.pages.map((p) => p.file)])))
  await writeManifest(root, manifest)
}

export type Trash = (target: string) => Promise<void>

const caseOnlyChange = (from: string, to: string): boolean => from !== to && from.toLowerCase() === to.toLowerCase()

const failIfExists = (error: unknown): never => {
  throw (error as NodeJS.ErrnoException).code === 'EEXIST' ? new NotebookError('exists') : error
}

/** Applies one change and returns the page it made or renamed, if any. */
export const applyOp = async(root: string, op: NotebookOp, trash: Trash): Promise<string | undefined> => {
  if (!(await isNotebook(root))) throw new NotebookError('not-notebook')
  const manifest = await readManifest(root)
  let made: string | undefined
  switch (op.kind) {
    case 'add-section': {
      await fs.mkdir(inside(root, validName(op.name))).catch(failIfExists)
      break
    }
    case 'add-page': {
      const dir = await requireSection(root, sectionName(op.section))
      const file = op.name === undefined ? await uniqueFile(dir, 'Untitled') : validName(validName(op.name).replace(PAGE_EXTENSION, '') + '.md')
      const target = path.join(dir, file)
      await fs
        .writeFile(target, `# ${file.replace(PAGE_EXTENSION, '')}\n\n`, { encoding: 'utf8', flag: 'wx' })
        .catch(failIfExists)
      made = target
      break
    }
    case 'rename': {
      const section = sectionName(op.section)
      if (op.page === undefined) {
        if (!section) throw new NotebookError('unsupported')
        const to = validName(op.name)
        await requireSection(root, section)
        if (!caseOnlyChange(section, to) && (await exists(inside(root, to)))) throw new NotebookError('exists')
        await fs.rename(inside(root, section), inside(root, to))
        manifest.pages[to] = manifest.pages[section] ?? []
        delete manifest.pages[section]
        manifest.sections = manifest.sections.map((name) => (name === section ? to : name))
      } else {
        const dir = await requireSection(root, section)
        const file = pageFile(op.page)
        const to = validName(validName(op.name).replace(PAGE_EXTENSION, '') + (/\.[^.]+$/.exec(file)?.[0] ?? '.md'))
        if (!(await exists(path.join(dir, file)))) throw new NotebookError('missing')
        if (!caseOnlyChange(file, to) && (await exists(path.join(dir, to)))) throw new NotebookError('exists')
        await fs.rename(path.join(dir, file), path.join(dir, to))
        manifest.pages[section] = (manifest.pages[section] ?? []).map((name) => (name === file ? to : name))
        made = path.join(dir, to)
      }
      break
    }
    case 'remove': {
      const section = sectionName(op.section)
      if (op.page === undefined) {
        if (!section) throw new NotebookError('unsupported')
        await requireSection(root, section)
        await trash(inside(root, section))
        delete manifest.pages[section]
      } else {
        const target = path.join(await requireSection(root, section), pageFile(op.page))
        if (!(await exists(target))) throw new NotebookError('missing')
        await trash(target)
      }
      break
    }
    case 'move': {
      const section = sectionName(op.section)
      const tree = await readTree(root)
      const swap = (list: string[], item: string): string[] => {
        const at = list.indexOf(item)
        if (at < 0) throw new NotebookError('missing')
        const to = at + op.by
        if (to >= 0 && to < list.length) [list[at], list[to]] = [list[to], list[at]]
        return list
      }
      if (op.page === undefined) {
        manifest.sections = swap(tree.sections.filter((s) => s.name).map((s) => s.name), section)
      } else {
        const current = tree.sections.find((s) => s.name === section)
        if (!current) throw new NotebookError('missing')
        manifest.pages[section] = swap(current.pages.map((p) => p.file), pageFile(op.page))
      }
      break
    }
    default:
      throw new NotebookError('unsupported')
  }
  await settleOrder(root, manifest)
  return made
}

const snippetAround = (text: string, at: number, length: number): string => {
  const start = Math.max(0, at - 40)
  const end = at + length + 60
  const piece = text.slice(start, end).replace(/\s+/g, ' ').trim()
  return `${start > 0 ? '…' : ''}${piece}${end < text.length ? '…' : ''}`
}

/** Pages whose title or text contains `query`, in notebook order. */
export const searchNotebook = async(root: string, query: string): Promise<NotebookHit[]> => {
  const needle = query.trim().toLowerCase()
  if (!needle || needle.length > 200) return []
  const tree = await readTree(root)
  const hits: NotebookHit[] = []
  for (const section of tree.sections) {
    for (const page of section.pages) {
      if (hits.length >= MAX_HITS) return hits
      let text = ''
      try {
        if ((await fs.stat(page.path)).size <= MAX_SEARCH_BYTES) text = await fs.readFile(page.path, 'utf8')
      } catch {
        continue
      }
      const at = text.toLowerCase().indexOf(needle)
      if (at >= 0 || page.title.toLowerCase().includes(needle)) {
        hits.push({
          section: section.name,
          file: page.file,
          path: page.path,
          snippet: at >= 0 ? snippetAround(text, at, needle.length) : ''
        })
      }
    }
  }
  return hits
}
