import { expect, test } from '@playwright/test'
import type { ElectronApplication, Page } from 'playwright'
import { launchWithMarkdown, sendIpcToRenderer } from './helpers'

// Typing on the drawn slide edits the file: a click opens the block as its
// Markdown, every keystroke reaches the editor, and leaving the block draws
// the slide again.

const DECK = ['---', 'marp: true', '---', '', '# First slide', '', 'intro text', '', '---', '', '# Second', ''].join('\n')

test.describe('markDX typing on the slide', () => {
  test.describe.configure({ mode: 'serial' })
  let app: ElectronApplication
  let page: Page

  test.beforeAll(async() => {
    ;({ app, page } = await launchWithMarkdown(DECK))
  })

  test.afterAll(async() => {
    if (app) await app.close()
  })

  const slide = () => page.frameLocator('iframe.deck-canvas-frame')

  test('a click opens a block as Markdown, and typing reaches the editor', async() => {
    await expect(page.getByRole('region', { name: 'Slides' })).toBeVisible()
    await slide().locator('p[data-src]').click()
    const box = slide().getByRole('textbox', { name: 'Editing as Markdown. Press Escape to finish.' })
    await expect(box).toHaveText('intro text')
    await page.keyboard.type(' and more', { delay: 30 })
    await expect(page.locator('.editor-component')).toContainText('intro text and more')
    await expect(page.getByRole('status').filter({ hasText: 'Editing as Markdown' })).toBeAttached()
  })

  test('Escape draws the slide again and keeps focus on the block', async() => {
    await page.keyboard.press('Escape')
    const block = slide().locator('p[data-src]')
    await expect(block).toHaveText('intro text and more')
    await expect(block).not.toHaveAttribute('contenteditable', /.*/)
    await expect(slide().locator('[data-src]:focus')).toHaveCount(1)
    await expect(page.getByRole('status').filter({ hasText: 'Slide text updated' })).toBeAttached()
  })

  test('a heading keeps its # while editing and is a heading afterwards', async() => {
    await slide().locator('h1[data-src]').click()
    await expect(slide().getByRole('textbox')).toHaveText('# First slide')
    await page.keyboard.type('!', { delay: 30 })
    await page.keyboard.press('Escape')
    await expect(slide().getByRole('heading', { level: 1 })).toHaveText('First slide!')
    await expect(page.getByRole('button', { name: /Go to slide 1: First slide!/ })).toBeVisible()
  })

  test('undo takes back what was typed on the slide', async() => {
    await sendIpcToRenderer(app, 'mt::editor-edit-action', 'undo')
    await expect(page.locator('.editor-component')).not.toContainText('First slide!')
    await expect(slide().getByRole('heading', { level: 1 })).toHaveText('First slide')
  })
})
