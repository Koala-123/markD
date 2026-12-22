import { expect, test } from '@playwright/test'
import type { ElectronApplication, Page } from 'playwright'
import fs from 'fs'
import http from 'http'
import os from 'os'
import path from 'path'
import { launchWithMarkdown, placeCaretInEditor, sendIpcToRenderer } from './helpers'

// Citations: `[@key]` in the document, the Zotero picker, and the deck with its
// References. Zotero itself is not needed: a small server on a free loopback
// port answers the way Zotero with Better BibTeX does.

const BIB = `@article{smith2020, author = {Smith, Jane and Lee, Wei}, title = {Deep repair}, journal = {Nature}, year = {2020}, volume = {5}, pages = {10--20}}
@book{doe2019, author = {Doe, John}, title = {A Book}, publisher = {Press}, year = {2019}}`

const DECK = [
  '---', 'marp: true', '---', '',
  '# Findings', '', 'Repair works [@smith2020, p. 12].', '',
  '---', '',
  '# Next', '', 'Also see [@doe2019] and [@nope].', ''
].join('\n')

let zotero: http.Server | undefined
let answerWith: 'up' | 'down' = 'up'

test.describe('markDX citations', () => {
  test.describe.configure({ mode: 'serial' })
  test.setTimeout(90_000)
  let app: ElectronApplication
  let page: Page

  test.beforeAll(async() => {
    const server = http.createServer((req, res) => {
      const route = (req.url ?? '').split('?')[0]
      if (answerWith === 'down') {
        req.socket.destroy()
      } else if (route === '/better-bibtex/cayw') res.end('[@doe2019]')
      else if (route === '/better-bibtex/export/library') res.end(BIB)
      else {
        res.statusCode = 404
        res.end()
      }
    })
    zotero = server
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    process.env.MARKDX_ZOTERO_BASE = `http://127.0.0.1:${(server.address() as { port: number }).port}`
    ;({ app, page } = await launchWithMarkdown(DECK))
  })

  test.afterAll(async() => {
    if (app) await app.close()
    zotero?.close()
    delete process.env.MARKDX_ZOTERO_BASE
  })

  const slide = () => page.frameLocator('iframe.deck-canvas-frame')
  const status = () => page.locator('.citation-status')
  const mode = (name: string) => page.getByRole('radiogroup', { name: 'View mode' }).getByRole('radio', { name, exact: true })

  const runPaletteCommand = async(title: string): Promise<void> => {
    await sendIpcToRenderer(app, 'mt::show-command-palette')
    const search = page.locator('.search-wrapper input.search, input.search').first()
    await expect(search).toBeVisible()
    await search.fill(title)
    await page.locator('.command-palette li, ul.commands li').filter({ hasText: title }).first().click()
  }

  test('a deck shows each citation as the style writes it, with the References after the last slide', async() => {
    await expect(mode('Deck')).toBeChecked({ timeout: 20_000 })
    await expect(slide().locator('p')).toContainText('Repair works (Smith & Lee, 2020, p. 12).', { timeout: 20_000 })
    await expect(page.getByRole('button', { name: /Go to slide 3: References/ })).toBeVisible()
    // The file itself is untouched.
    await expect(page.locator('.editor-component')).toContainText('[@smith2020, p. 12]')
  })

  test('a key the library lacks stays as typed, and the person is told', async() => {
    await expect(status()).toContainText('Not in the reference library: nope.')
    await page.getByRole('button', { name: /Go to slide 2/ }).click()
    await expect(slide().locator('p')).toContainText('Also see (Doe, 2019) and [@nope].')
  })

  test('the References slide lists the cited works and cannot be typed on', async() => {
    await page.getByRole('button', { name: /Go to slide 3: References/ }).click()
    await expect(slide().getByRole('heading', { level: 1 })).toHaveText('References')
    await expect(slide().locator('li')).toHaveCount(2)
    await expect(slide().locator('li').first()).toContainText('Doe, J. (2019). A Book. Press.')
    await expect(slide().locator('[data-src]')).toHaveCount(0)
    await expect(slide().getByRole('button')).toHaveCount(0)
  })

  test('in Doc mode the citation is a styled token and the picker puts a new one at the caret', async() => {
    await mode('Doc').check()
    await expect(page.locator('.mu-inline-citation').first()).toContainText('@smith2020')
    await placeCaretInEditor(page)
    await runPaletteCommand('Citation: Insert from Zotero')
    await expect(status()).toContainText('Inserted [@doe2019].')
    await expect(page.locator('.mu-inline-citation')).toHaveCount(4)
  })

  test('an HTML export has the citations written out and a References list', async() => {
    const target = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'markdx-cite-')), 'out.html')
    await app.evaluate(({ dialog }, file) => {
      ;(dialog as unknown as { showSaveDialog: unknown }).showSaveDialog = async() => ({ canceled: false, filePath: file })
    }, target)
    await sendIpcToRenderer(app, 'mt::show-export-dialog', 'styledHtml')
    await page.locator('.print-settings-dialog .button-primary').last().click()
    await expect.poll(() => fs.existsSync(target), { timeout: 15_000 }).toBe(true)
    const html = fs.readFileSync(target, 'utf8')
    expect(html).toContain('Smith &amp; Lee, 2020, p. 12')
    expect(html).toContain('<h2')
    expect(html).toMatch(/References/)
    expect(html).toContain('Deep repair')
    expect(html).not.toContain('[@smith2020')
    fs.rmSync(path.dirname(target), { recursive: true, force: true })
  })

  test('with Zotero gone, the check says what to do', async() => {
    answerWith = 'down'
    await runPaletteCommand('Citation: Check the reference library')
    await expect(status()).toContainText('Zotero did not answer. Open Zotero with the Better BibTeX plugin')
  })
})
