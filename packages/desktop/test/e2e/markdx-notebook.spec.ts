import { expect, test } from '@playwright/test'
import type { ElectronApplication, Page } from 'playwright'
import fs from 'fs'
import path from 'path'
import { launchElectron, launchWithMarkdown, sendIpcToRenderer, waitForEditor } from './helpers'

// Phase 3: `{run}` cells in a Notebook-mode file. Nothing runs until the
// document is trusted; outputs are kept beside the file and survive a restart.

const fence = (info: string, body: string): string => ['```' + info, body, '```'].join('\n')

const NOTEBOOK = [
  '---',
  'markdx: notebook',
  '---',
  '',
  '# Analysis',
  '',
  fence('js {run}', [
    "var rows = [{ name: 'alpha', n: 1 }, { name: 'beta', n: 2 }]",
    "console.log('rows: ' + rows.length)",
    'display.table(rows)'
  ].join('\n')),
  '',
  fence('js {run}', [
    "display.vega({ $schema: 'https://vega.github.io/schema/vega-lite/v5.json', data: { values: rows }, mark: 'bar',",
    "  encoding: { x: { field: 'name', type: 'nominal' }, y: { field: 'n', type: 'quantitative' } } })"
  ].join('\n')),
  ''
].join('\n')

const runPaletteCommand = async(app: ElectronApplication, page: Page, title: string): Promise<void> => {
  await sendIpcToRenderer(app, 'mt::show-command-palette')
  const search = page.locator('.search-wrapper input.search, input.search').first()
  await expect(search).toBeVisible()
  await search.fill(title)
  await page.locator('.command-palette li, ul.commands li').filter({ hasText: title }).first().click()
}

test.describe('markDX notebook', () => {
  test.describe.configure({ mode: 'serial' })
  let app: ElectronApplication
  let page: Page
  let filePath: string

  test.beforeAll(async() => {
    ;({ app, page, filePath } = await launchWithMarkdown(NOTEBOOK))
  })

  test.afterAll(async() => {
    if (app) await app.close()
  })

  const pane = () => page.getByRole('region', { name: 'Notebook' })

  test('an untrusted document runs nothing, even when asked through a command', async() => {
    await expect(pane()).toBeVisible()
    await expect(pane().getByRole('group', { name: 'Trust this document' })).toBeVisible()
    await expect(pane().getByRole('button', { name: 'Run cell 1' })).toBeDisabled()
    await expect(pane().getByRole('button', { name: 'Run all' })).toBeDisabled()

    // The buttons are only a courtesy: the command reaches the runner anyway,
    // and the runner refuses.
    await runPaletteCommand(app, page, 'Notebook: Run all cells')
    await expect(pane().getByRole('status')).toHaveText('This document is not trusted, so nothing was run.')
    expect(page.workers()).toHaveLength(0)
    await expect(pane().getByRole('group', { name: /Output of cell/ })).toHaveCount(0)
    expect(fs.existsSync(path.join(path.dirname(filePath), '.markdx'))).toBe(false)
  })

  test('Trust and run runs the notebook top to bottom, with a table and a chart', async() => {
    await pane().getByRole('button', { name: 'Trust and run' }).click()
    const first = pane().getByRole('group', { name: 'Output of cell 1' })
    await expect(first).toContainText('rows: 2')
    const table = page.frameLocator('iframe[title="HTML output of cell 1"]')
    await expect(table.getByRole('columnheader', { name: 'name' })).toBeVisible()
    await expect(table.getByRole('cell', { name: 'beta' })).toBeVisible()

    // Cell 2 used `rows` from cell 1: the runtime keeps state between cells.
    const chart = pane().getByRole('img', { name: 'Image output of cell 2' })
    await expect(chart).toBeVisible()
    await expect(chart).toHaveAttribute('src', /^data:image\/svg\+xml/)
    expect(await chart.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true)
    await expect(pane().getByRole('status')).toHaveText('Cell 2 finished')
  })

  test('the outputs are kept beside the file, and the Markdown stays clean', async() => {
    const sidecar = path.join(path.dirname(filePath), '.markdx', `${path.basename(filePath)}.outputs.json`)
    await expect.poll(() => fs.existsSync(sidecar)).toBe(true)
    const saved = JSON.parse(fs.readFileSync(sidecar, 'utf8'))
    expect(saved.version).toBe(1)
    expect(saved.cells).toHaveLength(2)
    expect(fs.readFileSync(filePath, 'utf8')).toBe(NOTEBOOK)
  })

  test('after a restart the outputs are still there, and still nothing runs', async() => {
    await app.close()
    ;({ app, page } = await launchElectron([filePath]))
    await waitForEditor(page)
    await expect(pane().getByRole('group', { name: 'Output of cell 1' })).toContainText('rows: 2')
    await expect(pane().getByRole('img', { name: 'Image output of cell 2' })).toBeVisible()
    // A new profile does not know the document is trusted.
    await expect(pane().getByRole('button', { name: 'Trust and run' })).toBeVisible()
    expect(page.workers()).toHaveLength(0)
  })
})

test.describe('markDX notebook runtime', () => {
  test('an endless cell can be interrupted, and says so', async() => {
    const { app, page } = await launchWithMarkdown(
      ['---', 'markdx: notebook', '---', '', fence('js {run}', 'while (true) {}'), ''].join('\n')
    )
    try {
      const pane = page.getByRole('region', { name: 'Notebook' })
      await pane.getByRole('button', { name: 'Trust and run' }).click()
      const interrupt = pane.getByRole('button', { name: 'Interrupt' })
      await expect(interrupt).toBeEnabled()
      await interrupt.click()
      await expect(pane.getByRole('group', { name: 'Output of cell 1' })).toContainText('Stopped.')
      await expect(pane.getByRole('button', { name: 'Run cell 1' })).toBeEnabled()
    } finally {
      await app.close()
    }
  })
})
