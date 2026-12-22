import { BrowserWindow } from 'electron'
import { randomBytes } from 'crypto'
import fs from 'fs/promises'
import os from 'os'
import path from 'path'
import type { DeckPayload } from '../../../shared/types/markdxDeck'
import { buildPresenterDocument } from './presenterDocument'

const presenters = new Map<number, BrowserWindow>()
const AUDIENCE_FRAME = 'markdx-audience'

// Keys pressed in the audience window move the presenter's slide, so the
// speaker can use whichever window has focus. The strings are fixed: nothing
// from the page is ever run.
const KEY_MOVES: Record<string, string> = {
  ArrowRight: 'go(index + 1)',
  PageDown: 'go(index + 1)',
  ' ': 'go(index + 1)',
  ArrowLeft: 'go(index - 1)',
  PageUp: 'go(index - 1)',
  Home: 'go(0)',
  End: 'go(deck.slides.length - 1)'
}

const watchAudience = (presenter: BrowserWindow, audience: BrowserWindow): void => {
  audience.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  audience.webContents.on('will-navigate', (event) => event.preventDefault())
  audience.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || input.alt || input.control || input.meta) return
    if (input.key === 'f' || input.key === 'F') {
      audience.setFullScreen(!audience.isFullScreen())
      event.preventDefault()
    } else if (input.key in KEY_MOVES && !presenter.isDestroyed()) {
      presenter.webContents.executeJavaScript(KEY_MOVES[input.key]).catch(() => undefined)
      event.preventDefault()
    }
  })
  presenter.once('closed', () => {
    if (!audience.isDestroyed()) audience.close()
  })
}

/**
 * Opens the presenter window: current slide, next slide, notes and a timer.
 * One window per editor window; asking again moves the existing one.
 *
 * The presenter page can open one audience window (`window.open` by name),
 * which it fills with the current slide. The page has no preload, so those
 * two windows are connected by the page's own script, not by IPC.
 */
export const openPresenter = async(
  parent: BrowserWindow | null,
  deck: DeckPayload,
  startIndex: number
): Promise<void> => {
  const key = parent?.id ?? 0
  presenters.get(key)?.destroy()

  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'markdx-presenter-'))
  const file = path.join(folder, 'presenter.html')
  await fs.writeFile(file, buildPresenterDocument(deck, startIndex, randomBytes(16).toString('base64')), 'utf8')

  const win = new BrowserWindow({
    width: 1180,
    height: 740,
    title: `${deck.title} — presenter`,
    // Not a child: it has to stay open on another display.
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false }
  })
  presenters.set(key, win)
  win.on('closed', () => {
    if (presenters.get(key) === win) presenters.delete(key)
    fs.rm(folder, { recursive: true, force: true }).catch(() => undefined)
  })
  // The one window a presenter may open is its audience view.
  win.webContents.setWindowOpenHandler(({ frameName, url }) =>
    frameName === AUDIENCE_FRAME && (url === '' || url === 'about:blank')
      ? {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 960,
          height: 540,
          backgroundColor: '#000000',
          autoHideMenuBar: true,
          webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false }
        }
      }
      : { action: 'deny' }
  )
  win.webContents.on('did-create-window', (audience) => watchAudience(win, audience))
  win.webContents.on('will-navigate', (event) => event.preventDefault())
  await win.loadFile(file)
}
