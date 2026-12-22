import { expect, test } from '@playwright/test'
import type { ElectronApplication, Page } from 'playwright'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { launchWithMarkdown, sendIpcToRenderer } from './helpers'

// .ipynb import and export. The native file dialogs are replaced in the main
// process with ones that answer with fixed paths; everything after them is the
// real code.

const runPaletteCommand = async(app: ElectronApplication, page: Page, title: string): Promise<void> => {
  await sendIpcToRenderer(app, 'mt::show-command-palette')
  const search = page.locator('.search-wrapper input.search, input.search').first()
  await expect(search).toBeVisible()
  await search.fill(title)
  await page.locator('.command-palette li, ul.commands li').filter({ hasText: title }).first().click()
}

const NOTEBOOK = {
  nbformat: 4,
  nbformat_minor: 5,
  metadata: { kernelspec: { name: 'python3', language: 'python', display_name: 'Python 3' }, language_info: { name: 'python' } },
  cells: [
    { cell_type: 'markdown', source: ['# From Jupyter\n', '\n', 'Prose stays prose.'] },
    {
      cell_type: 'code',
      source: ['total = 6 * 7\n', 'print(total)'],
      outputs: [{ output_type: 'stream', name: 'stdout', text: ['saved output 42\n'] }]
    }
  ]
}

test.describe('markDX .ipynb', () => {
  test.setTimeout(90_000)

  test('importing writes Markdown and a sidecar next to the notebook, and shows the saved outputs', async() => {
    const { app, page } = await launchWithMarkdown('# placeholder\n')
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'markdx-ipynb-'))
    const source = path.join(dir, 'analysis.ipynb')
    fs.writeFileSync(source, JSON.stringify(NOTEBOOK))
    try {
      await app.evaluate(({ dialog }, file) => {
        dialog.showOpenDialog = (async() => ({ canceled: false, filePaths: [file] })) as typeof dialog.showOpenDialog
      }, source)
      await runPaletteCommand(app, page, 'Import a Jupyter notebook')

      const pane = page.getByRole('region', { name: 'Notebook' })
      await expect(pane.getByRole('group', { name: 'Output of cell 1' })).toContainText('saved output 42', { timeout: 20_000 })

      const markdown = fs.readFileSync(path.join(dir, 'analysis.md'), 'utf8')
      expect(markdown).toContain('markdx: notebook')
      expect(markdown).toContain('# From Jupyter')
      expect(markdown).toContain('```python {run}\ntotal = 6 * 7\nprint(total)\n```')
      expect(markdown).not.toContain('saved output')
      expect(fs.existsSync(path.join(dir, '.markdx', 'analysis.md.outputs.json'))).toBe(true)
      // The original is untouched.
      expect(JSON.parse(fs.readFileSync(source, 'utf8'))).toEqual(NOTEBOOK)

      // Importing again does not overwrite what is there.
      await runPaletteCommand(app, page, 'Import a Jupyter notebook')
      await expect.poll(() => fs.existsSync(path.join(dir, 'analysis (2).md'))).toBe(true)
    } finally {
      await app.close()
    }
  })

  test('exporting writes a notebook with cells and outputs', async() => {
    const { app, page, filePath } = await launchWithMarkdown(
      ['---', 'markdx: notebook', '---', '', '# Out', '', '```js {run}', "console.log('hello export')", '```', ''].join('\n')
    )
    const target = path.join(path.dirname(filePath), 'out.ipynb')
    try {
      const pane = page.getByRole('region', { name: 'Notebook' })
      await pane.getByRole('button', { name: 'Trust and run' }).click()
      await expect(pane.getByRole('group', { name: 'Output of cell 1' })).toContainText('hello export', { timeout: 30_000 })
      await app.evaluate(({ dialog }, file) => {
        dialog.showSaveDialog = (async() => ({ canceled: false, filePath: file })) as typeof dialog.showSaveDialog
      }, target)
      await runPaletteCommand(app, page, 'Export as Jupyter notebook')
      await expect.poll(() => fs.existsSync(target)).toBe(true)
      const exported = JSON.parse(fs.readFileSync(target, 'utf8'))
      expect(exported.nbformat).toBe(4)
      expect(exported.cells.map((cell: { cell_type: string }) => cell.cell_type)).toEqual(['markdown', 'code'])
      expect(exported.cells[1].source.join('')).toBe("console.log('hello export')")
      expect(JSON.stringify(exported.cells[1].outputs)).toContain('hello export')
    } finally {
      await app.close()
    }
  })
})
