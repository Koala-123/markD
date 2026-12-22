import { expect, test } from '@playwright/test'
import { launchWithMarkdown } from './helpers'

// Python cells run in Pyodide, shipped in the app and served by the main
// process. Plain Python needs no download. numpy, pandas and matplotlib are
// downloaded once after the user agrees; that test needs the network and runs
// only with MARKDX_E2E_NETWORK=1.

const fence = (info: string, body: string): string => ['```' + info, body, '```'].join('\n')
const header = ['---', 'markdx: notebook', '---', ''].join('\n')

test.describe('markDX Python cells', () => {
  test.setTimeout(120_000)

  test('plain Python runs offline and keeps its variables between cells', async() => {
    const { app, page } = await launchWithMarkdown(
      [
        header,
        fence('python {run}', 'total = sum(range(10))\nprint("sum is", total)'),
        '',
        fence('python {run}', 'total * 2'),
        '',
        fence('python {run}', '1 / 0'),
        ''
      ].join('\n')
    )
    try {
      const pane = page.getByRole('region', { name: 'Notebook' })
      await pane.getByRole('button', { name: 'Trust and run' }).click()
      await expect(pane.getByRole('group', { name: 'Output of cell 1' })).toContainText('sum is 45', { timeout: 90_000 })
      await expect(pane.getByRole('group', { name: 'Output of cell 2' })).toContainText('90')
      // Run all stops at the failing cell, and says what failed.
      await expect(pane.getByRole('group', { name: 'Output of cell 3' })).toContainText('ZeroDivisionError')
      await expect(pane.getByRole('status')).toHaveText('Cell 3 failed')
    } finally {
      await app.close()
    }
  })

  test('numpy, pandas and matplotlib are downloaded after consent, then give a table and a plot', async() => {
    test.skip(!process.env.MARKDX_E2E_NETWORK, 'needs the network (set MARKDX_E2E_NETWORK=1)')
    test.setTimeout(300_000)
    const { app, page } = await launchWithMarkdown(
      [
        header,
        fence('python {run}', [
          'import pandas as pd',
          'import matplotlib.pyplot as plt',
          'df = pd.DataFrame({"name": ["alpha", "beta"], "n": [1, 2]})',
          'df.plot.bar(x="name", y="n")',
          'df'
        ].join('\n')),
        ''
      ].join('\n')
    )
    try {
      const pane = page.getByRole('region', { name: 'Notebook' })
      await pane.getByRole('button', { name: 'Trust and run' }).click()
      const consent = pane.getByRole('alertdialog', { name: 'Download Python packages?' })
      await expect(consent).toBeVisible({ timeout: 90_000 })
      await expect(consent).toContainText('cdn.jsdelivr.net')
      await consent.getByRole('button', { name: 'Download' }).click()
      const output = pane.getByRole('group', { name: 'Output of cell 1' })
      await expect(output.getByRole('img', { name: 'Image output of cell 1' })).toBeVisible({ timeout: 240_000 })
      const table = page.frameLocator('iframe[title="HTML output of cell 1"]')
      await expect(table.getByRole('cell', { name: 'beta' })).toBeVisible()
    } finally {
      await app.close()
    }
  })

  test('declining the download leaves the cell unrun and nothing downloaded', async() => {
    const { app, page } = await launchWithMarkdown(
      [header, fence('python {run}', 'import numpy\nnumpy.arange(3)'), ''].join('\n')
    )
    try {
      const pane = page.getByRole('region', { name: 'Notebook' })
      await pane.getByRole('button', { name: 'Trust and run' }).click()
      const consent = pane.getByRole('alertdialog', { name: 'Download Python packages?' })
      await expect(consent).toBeVisible({ timeout: 30_000 })
      await consent.getByRole('button', { name: 'Cancel' }).click()
      await expect(pane.getByRole('group', { name: 'Output of cell 1' })).toContainText('did not run')
      await expect(consent).toBeHidden()
    } finally {
      await app.close()
    }
  })
})
