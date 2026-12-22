import { expect, test } from '@playwright/test'
import type { ElectronApplication, Page } from 'playwright'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { launchElectron, waitForEditor, waitForMenuReady, sendIpcToRenderer } from './helpers'

// Notebook mode: a folder of Markdown files, shown as section tabs and a list
// of pages. The files on disk are what is being tested as much as the screen.

const makeNotebook = (): { dir: string; plan: string } => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'markdx-notebook-')))
  const put = (section: string, file: string, text: string): string => {
    fs.mkdirSync(path.join(dir, section), { recursive: true })
    const full = path.join(dir, section, file)
    fs.writeFileSync(full, text)
    return full
  }
  const plan = put('Work', 'plan.md', '# Plan\n\nthe plan text\n')
  put('Work', 'ideas.md', '# Ideas\n\nsome ideas about llamas\n')
  put('Home', 'list.md', '# List\n\nbuy milk\n')
  fs.mkdirSync(path.join(dir, '.markdx'))
  fs.writeFileSync(path.join(dir, '.markdx', 'notebook.json'), JSON.stringify({ version: 1 }))
  return { dir, plan }
}

const runPaletteCommand = async(app: ElectronApplication, page: Page, title: string): Promise<void> => {
  await sendIpcToRenderer(app, 'mt::show-command-palette')
  const search = page.locator('.search-wrapper input.search, input.search').first()
  await expect(search).toBeVisible()
  await search.fill(title)
  await page.locator('.command-palette li, ul.commands li').filter({ hasText: title }).first().click()
}

test.describe('markDX notebook (sections and pages)', () => {
  test.describe.configure({ mode: 'serial' })
  test.setTimeout(90_000)
  let app: ElectronApplication
  let page: Page
  let dir: string

  test.beforeAll(async() => {
    const made = makeNotebook()
    dir = made.dir
    ;({ app, page } = await launchElectron([made.plan]))
    await waitForEditor(page)
    await waitForMenuReady(app)
  })

  test.afterAll(async() => {
    if (app) await app.close()
    if (dir) fs.rmSync(dir, { recursive: true, force: true })
  })

  const tabs = () => page.getByRole('tablist', { name: 'Sections' })
  const pageList = (section: string) => page.getByRole('list', { name: `Pages in ${section}` })
  const status = () => page.getByRole('region', { name: 'Notebook' }).getByRole('status')

  test('a file inside a notebook folder opens in Notebook mode, on its own section', async() => {
    await expect(page.getByRole('radiogroup', { name: 'View mode' }).getByRole('radio', { name: 'Notebook', exact: true })).toBeChecked({ timeout: 20_000 })
    await expect(tabs().getByRole('tab')).toHaveText(['Home', 'Work'])
    await expect(tabs().getByRole('tab', { name: 'Work' })).toHaveAttribute('aria-selected', 'true')
    await expect(pageList('Work').getByRole('button')).toHaveText(['ideas', 'plan'])
    await expect(pageList('Work').getByRole('button', { name: 'plan' })).toHaveAttribute('aria-current', 'page')
    await expect(page.locator('.editor-component')).toContainText('the plan text')
  })

  test('section tabs work with the arrow keys, and pages open in the editor', async() => {
    await tabs().getByRole('tab', { name: 'Work' }).focus()
    await page.keyboard.press('ArrowLeft')
    await expect(tabs().getByRole('tab', { name: 'Home' })).toHaveAttribute('aria-selected', 'true')
    await expect(tabs().getByRole('tab', { name: 'Home' })).toBeFocused()
    await pageList('Home').getByRole('button', { name: 'list' }).click()
    await expect(page.locator('.editor-component')).toContainText('buy milk')
    await expect(pageList('Home').getByRole('button', { name: 'list' })).toHaveAttribute('aria-current', 'page')
  })

  test('a new page is a new file in the section, and opens', async() => {
    await tabs().getByRole('tab', { name: 'Work' }).click()
    await page.getByRole('toolbar', { name: 'Actions for the open page' }).getByRole('button', { name: 'New page' }).click()
    await expect.poll(() => fs.existsSync(path.join(dir, 'Work', 'Untitled.md'))).toBe(true)
    await expect(pageList('Work').getByRole('button', { name: 'Untitled' })).toHaveAttribute('aria-current', 'page', { timeout: 15_000 })
    await expect(status()).toHaveText('New page added')
  })

  test('renaming the open page renames the file, and the tab follows it', async() => {
    const bar = page.getByRole('toolbar', { name: 'Actions for the open page' })
    await bar.getByRole('button', { name: 'Rename' }).click()
    const field = page.getByLabel('New name for the page "Untitled"')
    await expect(field).toBeFocused()
    await field.fill('Meeting notes')
    await field.press('Enter')
    await expect.poll(() => fs.existsSync(path.join(dir, 'Work', 'Meeting notes.md'))).toBe(true)
    expect(fs.existsSync(path.join(dir, 'Work', 'Untitled.md'))).toBe(false)
    await expect(pageList('Work').getByRole('button', { name: 'Meeting notes' })).toHaveAttribute('aria-current', 'page')
    // Typing still goes to the file under its new name.
    await page.locator('.editor-component').click()
    await page.keyboard.type('written after the rename')
    // A key press from the test does not reach the native menu, so ask for the save the way the menu does.
    await sendIpcToRenderer(app, 'mt::editor-ask-file-save')
    await expect
      .poll(() => fs.readFileSync(path.join(dir, 'Work', 'Meeting notes.md'), 'utf8'))
      .toContain('written after the rename')
    expect(fs.existsSync(path.join(dir, 'Work', 'Untitled.md'))).toBe(false)
  })

  test('a name that cannot be a file name is refused and nothing changes', async() => {
    const bar = page.getByRole('toolbar', { name: 'Actions for the open page' })
    await bar.getByRole('button', { name: 'Rename' }).click()
    const field = page.getByLabel('New name for the page "Meeting notes"')
    await field.fill('a/b')
    await field.press('Enter')
    await expect(status()).toContainText('That name cannot be used')
    await field.press('Escape')
    expect(fs.existsSync(path.join(dir, 'Work', 'Meeting notes.md'))).toBe(true)
    expect(fs.readdirSync(path.join(dir, 'Work')).sort()).toEqual(['Meeting notes.md', 'ideas.md', 'plan.md'])
  })

  test('a new section asks for its name, and renaming moves the folder', async() => {
    await page.getByRole('toolbar', { name: 'Section actions' }).getByRole('button', { name: 'New section' }).click()
    expect(fs.existsSync(path.join(dir, 'New section'))).toBe(true)
    const field = page.getByLabel('New name for the section "New section"')
    await expect(field).toBeFocused()
    await field.fill('Recipes')
    await field.press('Enter')
    await expect(tabs().getByRole('tab')).toHaveText(['Home', 'Work', 'Recipes'])
    expect(fs.existsSync(path.join(dir, 'Recipes'))).toBe(true)
    expect(fs.existsSync(path.join(dir, 'New section'))).toBe(false)
    await expect(tabs().getByRole('tab', { name: 'Recipes' })).toBeFocused()
  })

  test('sections and pages can be put in another order, and the order is remembered', async() => {
    await page.getByRole('toolbar', { name: 'Section actions' }).getByRole('button', { name: 'Move left' }).click()
    await expect(tabs().getByRole('tab')).toHaveText(['Home', 'Recipes', 'Work'])
    await tabs().getByRole('tab', { name: 'Work' }).click()
    await pageList('Work').getByRole('button', { name: 'plan' }).click()
    await page.getByRole('toolbar', { name: 'Actions for the open page' }).getByRole('button', { name: 'Move up' }).click()
    await expect(pageList('Work').getByRole('button')).toHaveText(['plan', 'ideas', 'Meeting notes'])
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, '.markdx', 'notebook.json'), 'utf8'))
    expect(manifest.sections).toEqual(['Home', 'Recipes', 'Work'])
    expect(manifest.pages.Work).toEqual(['plan.md', 'ideas.md', 'Meeting notes.md'])
  })

  test('search finds pages by what is in them, and opens one', async() => {
    await page.getByRole('searchbox', { name: 'Search this notebook' }).fill('llamas')
    const results = page.getByRole('list', { name: 'Search results' })
    await expect(results.getByRole('button')).toHaveCount(1)
    await expect(results).toContainText('some ideas about llamas')
    await expect(status()).toHaveText('1 found')
    await results.getByRole('button').click()
    await expect(page.locator('.editor-component')).toContainText('some ideas about llamas')
    await expect(page.getByRole('searchbox', { name: 'Search this notebook' })).toHaveValue('')
  })

  test('deleting asks first, then sends the file to the trash', async() => {
    await app.evaluate(({ shell }) => {
      const g = global as unknown as { __trashed: string[] }
      g.__trashed = []
      // The real trash would take the file out of the test's folder; do that
      // ourselves so the test can see what was asked for.
      shell.trashItem = async(target: string) => {
        g.__trashed.push(target)
        process.getBuiltinModule('fs').rmSync(target, { recursive: true })
      }
    })
    const bar = page.getByRole('toolbar', { name: 'Actions for the open page' })
    await bar.getByRole('button', { name: 'Delete' }).click()
    const confirm = page.getByRole('alertdialog')
    await expect(confirm).toContainText('Move the page "ideas" to the trash?')
    await expect(confirm.getByRole('button', { name: 'Cancel' })).toBeFocused()
    await confirm.getByRole('button', { name: 'Cancel' }).click()
    expect(fs.existsSync(path.join(dir, 'Work', 'ideas.md'))).toBe(true)
    await bar.getByRole('button', { name: 'Delete' }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: 'Move to trash' }).click()
    await expect.poll(() => fs.existsSync(path.join(dir, 'Work', 'ideas.md'))).toBe(false)
    expect(await app.evaluate(() => (global as unknown as { __trashed: string[] }).__trashed)).toEqual([path.join(dir, 'Work', 'ideas.md')])
    await expect(pageList('Work').getByRole('button')).toHaveText(['plan', 'Meeting notes'])
  })

  test('the loose-notes rule: a folder that is not a notebook offers to make one', async() => {
    const plain = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'markdx-plain-')))
    fs.writeFileSync(path.join(plain, 'a.md'), '# a\n')
    try {
      await app.evaluate(({ dialog }, folder) => {
        dialog.showOpenDialog = (async() => ({ canceled: false, filePaths: [folder] })) as typeof dialog.showOpenDialog
      }, plain)
      await runPaletteCommand(app, page, 'Create a notebook in a folder')
      await expect.poll(() => fs.existsSync(path.join(plain, '.markdx', 'notebook.json'))).toBe(true)
      // The folder's own file became a page of the "Notes" tab; nothing else was touched.
      await expect(tabs().getByRole('tab', { name: 'Notes' })).toBeVisible()
      expect(fs.readFileSync(path.join(plain, 'a.md'), 'utf8')).toBe('# a\n')
      expect(fs.readdirSync(plain).sort()).toEqual(['.markdx', 'a.md'])
    } finally {
      fs.rmSync(plain, { recursive: true, force: true })
    }
  })
})
