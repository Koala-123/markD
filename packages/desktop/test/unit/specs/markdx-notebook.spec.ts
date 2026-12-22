import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import fs from 'fs'
import os from 'os'
import path from 'path'
import {
  applyOp,
  createNotebook,
  findRoot,
  NotebookError,
  readTree,
  searchNotebook,
  validName
} from '../../../src/main/markdx/notebook/notebook'

let dir: string
const trashed: string[] = []
const trash = async(target: string): Promise<void> => {
  trashed.push(target)
  fs.rmSync(target, { recursive: true })
}
const write = (...parts: string[]): void => {
  const file = path.join(dir, ...parts.slice(0, -1))
  fs.mkdirSync(file, { recursive: true })
  fs.writeFileSync(path.join(file, parts[parts.length - 1]), '# x\n')
}
const shape = async(): Promise<Array<[string, string[]]>> =>
  (await readTree(dir)).sections.map((s) => [s.name, s.pages.map((p) => p.file)])
const code = async(promise: Promise<unknown>): Promise<string> => {
  try {
    await promise
  } catch (error) {
    return error instanceof NotebookError ? error.code : String(error)
  }
  return 'no error'
}

beforeEach(() => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'markdx-nb-')))
  trashed.length = 0
})
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

describe('names', () => {
  it('accepts ordinary names and refuses anything that could leave the notebook or break on Windows', () => {
    expect(validName('  Ideas for 2027  ')).toBe('Ideas for 2027')
    expect(validName('ends ')).toBe('ends')
    for (const bad of ['', '  ', '.hidden', '..', 'a/b', 'a\\b', 'a:b', 'what?', 'tab\tname', 'ends.', 'CON', 'nul.txt', 'x'.repeat(101), 5, null]) {
      expect(() => validName(bad)).toThrow(NotebookError)
    }
  })
})

describe('creating a notebook', () => {
  it('adopts an existing folder of notes: subfolders become sections, files become pages', async() => {
    write('Work', 'plan.md')
    write('Home', 'b.md')
    write('Home', 'a.md')
    write('Home', 'picture.png')
    write('loose.md')
    await createNotebook(dir)
    expect(await shape()).toEqual([
      ['', ['loose.md']],
      ['Home', ['a.md', 'b.md']],
      ['Work', ['plan.md']]
    ])
    expect(fs.existsSync(path.join(dir, '.markdx', 'notebook.json'))).toBe(true)
  })

  it('starts an empty folder with one section and one page, and does not touch an existing notebook', async() => {
    await createNotebook(dir)
    expect(await shape()).toEqual([['Notes', ['Welcome.md']]])
    fs.writeFileSync(path.join(dir, 'Notes', 'Welcome.md'), 'mine')
    await createNotebook(dir)
    expect(fs.readFileSync(path.join(dir, 'Notes', 'Welcome.md'), 'utf8')).toBe('mine')
  })

  it('finds the notebook that holds a file, from any depth, and none for a file outside', async() => {
    await createNotebook(dir)
    expect(await findRoot(path.join(dir, 'Notes', 'Welcome.md'))).toBe(dir)
    expect(await findRoot(path.join(dir, 'Notes', 'deeper', 'x.md'))).toBe(dir)
    expect(await findRoot(path.join(os.tmpdir(), 'not-in-a-notebook-xyz', 'x.md'))).toBeNull()
    expect(await findRoot('relative/x.md')).toBeNull()
  })
})

describe('changing a notebook', () => {
  beforeEach(async() => {
    await createNotebook(dir)
    await applyOp(dir, { kind: 'add-section', name: 'Ideas' }, trash)
  })

  it('adds sections and pages, with unique names for untitled pages', async() => {
    await applyOp(dir, { kind: 'add-page', section: 'Ideas' }, trash)
    const second = await applyOp(dir, { kind: 'add-page', section: 'Ideas' }, trash)
    const named = await applyOp(dir, { kind: 'add-page', section: 'Ideas', name: 'Trip plan' }, trash)
    expect((await shape()).find(([name]) => name === 'Ideas')?.[1]).toEqual(['Untitled.md', 'Untitled 2.md', 'Trip plan.md'])
    expect(second).toBe(path.join(dir, 'Ideas', 'Untitled 2.md'))
    expect(fs.readFileSync(named as string, 'utf8')).toBe('# Trip plan\n\n')
  })

  it('refuses a name that is taken, and never overwrites', async() => {
    await applyOp(dir, { kind: 'add-page', section: 'Ideas', name: 'A' }, trash)
    fs.writeFileSync(path.join(dir, 'Ideas', 'A.md'), 'keep me')
    expect(await code(applyOp(dir, { kind: 'add-page', section: 'Ideas', name: 'A' }, trash))).toBe('exists')
    expect(await code(applyOp(dir, { kind: 'add-section', name: 'Ideas' }, trash))).toBe('exists')
    expect(fs.readFileSync(path.join(dir, 'Ideas', 'A.md'), 'utf8')).toBe('keep me')
  })

  it('renames a page keeping its order, and a section keeping its pages', async() => {
    await applyOp(dir, { kind: 'add-page', section: 'Ideas', name: 'B' }, trash)
    await applyOp(dir, { kind: 'add-page', section: 'Ideas', name: 'A' }, trash)
    await applyOp(dir, { kind: 'move', section: 'Ideas', page: 'A.md', by: -1 }, trash)
    const renamed = await applyOp(dir, { kind: 'rename', section: 'Ideas', page: 'A.md', name: 'Alpha' }, trash)
    expect(renamed).toBe(path.join(dir, 'Ideas', 'Alpha.md'))
    await applyOp(dir, { kind: 'rename', section: 'Ideas', name: 'Plans' }, trash)
    expect((await shape()).find(([name]) => name === 'Plans')?.[1]).toEqual(['Alpha.md', 'B.md'])
    expect(fs.existsSync(path.join(dir, 'Ideas'))).toBe(false)
  })

  it('allows a rename that only changes the case, and refuses one onto another page', async() => {
    await applyOp(dir, { kind: 'add-page', section: 'Ideas', name: 'a' }, trash)
    await applyOp(dir, { kind: 'add-page', section: 'Ideas', name: 'b' }, trash)
    await applyOp(dir, { kind: 'rename', section: 'Ideas', page: 'a.md', name: 'A' }, trash)
    expect(fs.readdirSync(path.join(dir, 'Ideas')).sort()).toEqual(['A.md', 'b.md'])
    expect(await code(applyOp(dir, { kind: 'rename', section: 'Ideas', page: 'A.md', name: 'b' }, trash))).toBe('exists')
  })

  it('moves pages and sections one step, and stays put at the ends', async() => {
    for (const name of ['one', 'two', 'three']) await applyOp(dir, { kind: 'add-page', section: 'Ideas', name }, trash)
    await applyOp(dir, { kind: 'move', section: 'Ideas', page: 'three.md', by: -1 }, trash)
    await applyOp(dir, { kind: 'move', section: 'Ideas', page: 'one.md', by: -1 }, trash)
    expect((await shape()).find(([name]) => name === 'Ideas')?.[1]).toEqual(['one.md', 'three.md', 'two.md'])
    await applyOp(dir, { kind: 'move', section: 'Ideas', by: -1 }, trash)
    expect((await shape()).map(([name]) => name)).toEqual(['Ideas', 'Notes'])
    await applyOp(dir, { kind: 'move', section: 'Ideas', by: -1 }, trash)
    expect((await shape()).map(([name]) => name)).toEqual(['Ideas', 'Notes'])
  })

  it('removes through the trash, not by deleting', async() => {
    await applyOp(dir, { kind: 'add-page', section: 'Ideas', name: 'Gone' }, trash)
    await applyOp(dir, { kind: 'remove', section: 'Ideas', page: 'Gone.md' }, trash)
    await applyOp(dir, { kind: 'remove', section: 'Ideas' }, trash)
    expect(trashed).toEqual([path.join(dir, 'Ideas', 'Gone.md'), path.join(dir, 'Ideas')])
    expect((await shape()).map(([name]) => name)).toEqual(['Notes'])
  })

  it('cannot rename or remove the notebook folder itself, and cannot reach outside it', async() => {
    expect(await code(applyOp(dir, { kind: 'remove', section: '' }, trash))).toBe('unsupported')
    expect(await code(applyOp(dir, { kind: 'rename', section: '', name: 'x' }, trash))).toBe('unsupported')
    expect(await code(applyOp(dir, { kind: 'add-page', section: '../..', name: 'x' }, trash))).toBe('invalid-name')
    expect(await code(applyOp(dir, { kind: 'remove', section: 'Ideas', page: '../../x.md' }, trash))).toBe('invalid-name')
    expect(await code(applyOp(dir, { kind: 'remove', section: 'Ideas', page: 'notes.txt' }, trash))).toBe('invalid-name')
    expect(await code(applyOp(dir, { kind: 'remove', section: 'Missing', page: 'x.md' }, trash))).toBe('missing')
    expect(await code(applyOp(dir, { kind: 'explode' } as never, trash))).toBe('unsupported')
    expect(trashed).toEqual([])
  })

  it('refuses a folder that is not a notebook', async() => {
    const other = fs.mkdtempSync(path.join(os.tmpdir(), 'markdx-plain-'))
    try {
      expect(await code(applyOp(other, { kind: 'add-section', name: 'x' }, trash))).toBe('not-notebook')
      expect(await code(readTree(other))).toBe('not-notebook')
    } finally {
      fs.rmSync(other, { recursive: true, force: true })
    }
  })

  it('treats a section called __proto__ as a section like any other', async() => {
    await applyOp(dir, { kind: 'add-section', name: '__proto__' }, trash)
    await applyOp(dir, { kind: 'add-page', section: '__proto__', name: 'p' }, trash)
    expect((await shape()).find(([name]) => name === '__proto__')?.[1]).toEqual(['p.md'])
    expect(({} as Record<string, unknown>).md).toBeUndefined()
  })

  it('survives a damaged manifest by falling back to name order', async() => {
    fs.writeFileSync(path.join(dir, '.markdx', 'notebook.json'), '{ not json')
    expect((await shape()).map(([name]) => name)).toEqual(['Ideas', 'Notes'])
    fs.writeFileSync(path.join(dir, '.markdx', 'notebook.json'), JSON.stringify({ sections: [1, 'Notes', 'Notes', 'Gone'], pages: { Notes: 7 } }))
    expect((await shape()).map(([name]) => name)).toEqual(['Notes', 'Ideas'])
  })
})

describe('searching', () => {
  it('finds pages by title or text, with a snippet for text, in notebook order', async() => {
    await createNotebook(dir)
    await applyOp(dir, { kind: 'add-page', section: 'Notes', name: 'Groceries' }, trash)
    fs.writeFileSync(path.join(dir, 'Notes', 'Groceries.md'), '# Groceries\n\nbuy Oat milk and bread\n')
    fs.writeFileSync(path.join(dir, 'Notes', 'Welcome.md'), 'nothing here')
    const hits = await searchNotebook(dir, 'oat MILK')
    expect(hits.map((h) => h.file)).toEqual(['Groceries.md'])
    expect(hits[0].snippet).toContain('buy Oat milk and bread')
    expect((await searchNotebook(dir, 'welcome'))[0]).toMatchObject({ file: 'Welcome.md', snippet: '' })
    expect(await searchNotebook(dir, '   ')).toEqual([])
    expect(await searchNotebook(dir, 'zzz-not-there')).toEqual([])
  })
})
