import { expect, test } from '@playwright/test'
import { launchWithMarkdown } from './helpers'

// ```python {run kernel}``` cells run in a real Jupyter kernel that the main
// process starts on 127.0.0.1 behind a token. The success path needs Jupyter
// with ipykernel; point MARKDX_E2E_JUPYTER at its `jupyter` executable to run it.

const fence = (info: string, body: string): string => ['```' + info, body, '```'].join('\n')
const header = ['---', 'markdx: notebook', '---', ''].join('\n')

test.describe('markDX Jupyter kernels', () => {
  test.setTimeout(120_000)

  test('cells run in a real kernel with state, a table and a plot', async() => {
    const jupyter = process.env.MARKDX_E2E_JUPYTER
    test.skip(!jupyter, 'needs Jupyter with ipykernel (set MARKDX_E2E_JUPYTER)')
    process.env.MARKDX_JUPYTER = jupyter
    const { app, page } = await launchWithMarkdown(
      [
        header,
        fence('python {run kernel}', 'x = 41\nprint("kernel says hi")'),
        '',
        fence('python {run kernel}', 'x + 1'),
        '',
        fence('python {run kernel}', [
          'import pandas as pd, matplotlib.pyplot as plt',
          'df = pd.DataFrame({"name": ["alpha", "beta"], "n": [1, 2]})',
          'df.plot.bar(x="name", y="n")',
          'plt.show()',
          'df'
        ].join('\n')),
        '',
        fence('python {run kernel}', '1 / 0'),
        ''
      ].join('\n')
    )
    try {
      const pane = page.getByRole('region', { name: 'Notebook' })
      await pane.getByRole('button', { name: 'Trust and run' }).click()
      await expect(pane.getByRole('group', { name: 'Output of cell 1' })).toContainText('kernel says hi', { timeout: 90_000 })
      await expect(pane.getByRole('group', { name: 'Output of cell 2' })).toContainText('42')
      await expect(pane.getByRole('group', { name: 'Output of cell 3' }).getByRole('img', { name: 'Image output of cell 3' })).toBeVisible()
      const table = page.frameLocator('iframe[title="HTML output of cell 3"]')
      await expect(table.getByRole('cell', { name: 'beta' })).toBeVisible()
      await expect(pane.getByRole('group', { name: 'Output of cell 4' })).toContainText('ZeroDivisionError')
      await expect(pane.getByRole('status')).toHaveText('Cell 4 failed')
    } finally {
      await app.close()
      delete process.env.MARKDX_JUPYTER
    }
  })

  test('a computer without Jupyter gets a clear message, and nothing else breaks', async() => {
    process.env.MARKDX_JUPYTER = '/definitely/not/here/jupyter'
    const { app, page } = await launchWithMarkdown([header, fence('python {run kernel}', '1 + 1'), ''].join('\n'))
    try {
      const pane = page.getByRole('region', { name: 'Notebook' })
      await pane.getByRole('button', { name: 'Trust and run' }).click()
      await expect(pane.getByRole('group', { name: 'Output of cell 1' })).toContainText('Jupyter was not found')
      await expect(pane.getByRole('button', { name: 'Run cell 1' })).toBeEnabled()
    } finally {
      await app.close()
      delete process.env.MARKDX_JUPYTER
    }
  })
})
