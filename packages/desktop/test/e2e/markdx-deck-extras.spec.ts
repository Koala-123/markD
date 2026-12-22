import { expect, test } from '@playwright/test'
import type { ElectronApplication, Page } from 'playwright'
import fs from 'fs'
import path from 'path'
import { launchWithMarkdown } from './helpers'

// Phase 2 extras: typing on an empty slide, the user's own themes, bundled
// gaia fonts, and the audience window.

const deckWith = (...slides: string[]): string =>
  ['---', 'marp: true', '---', '', slides.join('\n\n---\n\n'), ''].join('\n')

test.describe('markDX deck extras', () => {
  test.describe.configure({ mode: 'serial' })
  let app: ElectronApplication
  let page: Page

  test.beforeAll(async() => {
    ;({ app, page } = await launchWithMarkdown(deckWith('# One', '', '# Three')))
  })

  test.afterAll(async() => {
    if (app) await app.close()
  })

  const slide = () => page.frameLocator('iframe.deck-canvas-frame')
  const canvasDoc = async() => (await page.locator('iframe.deck-canvas-frame').getAttribute('srcdoc')) ?? ''

  test('an empty slide can be typed on', async() => {
    await page.getByRole('button', { name: /Go to slide 2/ }).click()
    await slide().getByRole('button', { name: 'Empty slide. Press Enter to add text.' }).click()
    const box = slide().getByRole('textbox')
    await expect(box).toHaveText('Text')
    await page.keyboard.type('Hello there', { delay: 20 })
    await page.keyboard.press('Escape')
    await expect(slide().locator('p[data-src]')).toHaveText('Hello there')
    await expect(page.locator('.editor-component')).toContainText('Hello there')
    await expect(page.getByRole('button', { name: /Go to slide 2: Hello there/ })).toBeVisible()
  })

  test('gaia draws with bundled fonts and asks no server for them', async() => {
    await page.getByLabel('Theme').selectOption('gaia')
    await expect.poll(canvasDoc).toContain('data-theme="gaia"')
    const doc = await canvasDoc()
    expect(doc).toContain("font-family:'Lato'")
    expect(doc).not.toContain('bunny.net')
  })

  test('themes from the themes folder show up, and bad files are reported', async() => {
    const userData = await app.evaluate(({ app: electronApp }) => electronApp.getPath('userData'))
    const folder = path.join(userData, 'markdx-themes')
    fs.mkdirSync(folder, { recursive: true })
    fs.writeFileSync(path.join(folder, 'mine.css'), "/* @theme mine */\n@import 'default';\nsection{color:#c00}\n")
    fs.writeFileSync(path.join(folder, 'bad.css'), 'section{color:red}\n')
    await page.getByRole('button', { name: 'Reload themes' }).click()
    await expect(page.getByLabel('Theme').locator('option[value="mine"]')).toHaveCount(1)
    await expect(page.locator('.deck-theme-problems').getByText(/bad\.css/)).toBeVisible()
    await page.getByLabel('Theme').selectOption('mine')
    await expect.poll(canvasDoc).toContain('data-theme="mine"')
    expect(await canvasDoc()).toContain('#c00')
  })

  test('the audience window shows the slide and follows the presenter', async() => {
    const presenterOpened = app.waitForEvent('window')
    await page.getByRole('button', { name: 'Present' }).click()
    const presenter = await presenterOpened
    await presenter.waitForLoadState()
    const audienceOpened = app.waitForEvent('window')
    await presenter.getByRole('button', { name: 'Open audience window' }).click()
    const audience = await audienceOpened
    // It starts where the presenter does: the slide that was open in the pane.
    await expect(audience.getByRole('status')).toHaveText(/Slide 2 of 3: Hello there/)
    await expect(audience.locator('#a-stage')).toContainText('Hello there')
    await presenter.keyboard.press('ArrowRight')
    await expect(audience.getByRole('status')).toHaveText(/Slide 3 of 3: Three/)
    // A key in the audience window moves the presenter too.
    await app.evaluate(({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows().find((w) => w.getTitle().endsWith('audience'))
      win?.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Left' })
    })
    await expect(presenter.getByRole('status')).toHaveText(/Slide 2 of 3: Hello there/)
    await expect(audience.getByRole('status')).toHaveText(/Slide 2 of 3: Hello there/)
    await presenter.close()
    await expect.poll(() => audience.isClosed()).toBe(true)
  })
})
