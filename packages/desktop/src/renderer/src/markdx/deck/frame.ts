import type { RenderedDeck } from './render'

const escapeAttribute = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

export interface EditLabels {
  /** Spoken type of a block that can be edited, e.g. "editable block". */
  block: string
  /** Accessible name of a block while its Markdown is being edited. */
  editing: string
  /** Accessible name of a slide that has no text yet. */
  empty: string
}

// Runs inside the editable frame. It is fixed text, so its SHA-256 can be
// listed in the CSP of the app (a `srcdoc` frame inherits it) and of the frame.
// A unit test keeps `EDIT_SCRIPT_SHA256` and index.html in step with this text.
// It never reads the document's text as code: it only talks to the pane with
// postMessage. A click or Enter on a block asks
// the pane for that block's Markdown, shows it as plain text to type in, and
// reports every change until focus leaves or Escape is pressed.
export const EDIT_SCRIPT = `(() => {
  const L = document.querySelector('.marpit').dataset
  const emptySlide = document.querySelector('[data-src],[data-generated]') ? null : document.querySelector('section')
  const send = (message) => parent.postMessage(message, '*')
  const range = (el) => el.dataset.src.split(',').map(Number)
  let active = null
  document.querySelectorAll('[data-src]').forEach((el) => {
    el.tabIndex = 0
    el.setAttribute('aria-roledescription', L.blockLabel)
    el.setAttribute('aria-keyshortcuts', 'Enter')
  })
  if (emptySlide) {
    emptySlide.tabIndex = 0
    emptySlide.setAttribute('role', 'button')
    emptySlide.setAttribute('aria-label', L.emptyLabel)
  }
  const begin = (el) => {
    if (active) return
    active = el
    const [start, end] = range(el)
    send({ type: 'begin', start, end })
  }
  const finish = (refocus) => {
    if (!active) return
    const [start] = range(active)
    active = null
    send({ type: 'end', start, refocus })
  }
  addEventListener('click', (event) => {
    const el = event.target.closest && event.target.closest('[data-src]')
    if (el && el !== active) begin(el)
    else if (emptySlide && !active) send({ type: 'add' })
  })
  addEventListener('keydown', (event) => {
    if (active) {
      if (event.key === 'Escape') {
        event.preventDefault()
        const el = active
        finish(true)
        el.blur()
      }
    } else if (event.key === 'Enter' && event.target.dataset && event.target.dataset.src) {
      event.preventDefault()
      begin(event.target)
    } else if (event.key === 'Enter' && emptySlide && event.target === emptySlide) {
      event.preventDefault()
      send({ type: 'add' })
    }
  })
  addEventListener('focusout', () => finish(false))
  addEventListener('input', () => {
    if (active) send({ type: 'edit', text: active.textContent })
  })
  addEventListener('message', (event) => {
    if (event.source !== parent) return
    const message = event.data || {}
    if (message.type === 'raw' && active) {
      active.textContent = String(message.text)
      active.contentEditable = 'plaintext-only'
      active.setAttribute('role', 'textbox')
      active.setAttribute('aria-multiline', 'true')
      active.setAttribute('aria-label', L.editingLabel)
      active.focus()
      const caret = document.createRange()
      caret.selectNodeContents(active)
      if (!message.select) caret.collapse(false)
      const selection = getSelection()
      selection.removeAllRanges()
      selection.addRange(caret)
    } else if (message.type === 'refuse') {
      active = null
    } else if (message.type === 'focus') {
      const el = document.querySelector('[data-src^="' + Number(message.start) + ',"]')
      // A frame that has only just been created refuses focus until it has
      // been laid out, so try again for a few frames.
      let tries = 20
      const focusSoon = () => {
        if (!el) return
        el.focus()
        if (document.activeElement !== el && tries-- > 0) requestAnimationFrame(focusSoon)
        else if (message.edit) begin(el)
      }
      focusSoon()
    }
  })
  addEventListener('focus', () => send({ type: 'focused' }))
  send({ type: 'ready' })
})()`

/** `sha256-` + base64 of EDIT_SCRIPT, as CSP wants it. */
export const EDIT_SCRIPT_SHA256 = 'sha256-nIRlEY7KDUilooMbnxVXEncWhko5vNoGIIanTVtnmDM='

/**
 * The document one slide is shown in. A thumbnail runs inside `<iframe
 * sandbox>` with no flags: no scripts, an opaque origin, no forms. The slide is
 * still only markup, so nothing in a deck can run. The meta CSP repeats that,
 * and keeps images to what the renderer already allows.
 *
 * The big slide passes `edit` to be typed on. Its frame gets
 * `sandbox="allow-scripts"` and a CSP that admits only the one script
 * above, by hash, so a deck still cannot run anything of its own.
 *
 * `baseDirectory` makes `![](pic.png)` resolve next to the Markdown file.
 */
export const buildSlideFrame = (
  deck: Pick<RenderedDeck, 'css'> & { fonts?: string },
  slideSvg: string,
  baseDirectory: string,
  edit?: EditLabels
): string => {
  const base = baseDirectory
    ? `<base href="file://${escapeAttribute(encodeURI(baseDirectory.replace(/\\/g, '/')))}/">`
    : ''
  const scriptSource = edit ? ` script-src '${EDIT_SCRIPT_SHA256}';` : ''
  const editStyle = edit
    ? '[data-src]{cursor:text}[data-src]:focus{outline:3px solid #ff5a36;outline-offset:4px}[contenteditable]{white-space:pre-wrap;background:rgba(255,90,54,.14)}'
    : ''
  return (
    '<!doctype html><meta charset="utf-8">' +
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none';${scriptSource} style-src 'unsafe-inline'; img-src * data: file:; font-src data:">` +
    base +
    `<style>html,body{margin:0;overflow:hidden;background:transparent}div.marpit>svg{display:block;width:100%;height:auto}${editStyle}${deck.css}${edit ? (deck.fonts ?? '') : ''}</style>` +
    `<div class="marpit"${edit ? ` data-block-label="${escapeAttribute(edit.block)}" data-editing-label="${escapeAttribute(edit.editing)}" data-empty-label="${escapeAttribute(edit.empty)}"` : ''}>${slideSvg}</div>` +
    (edit ? `<script>${EDIT_SCRIPT}</script>` : '')
  )
}

/** A short spoken name for a slide: its first heading, else its first text. */
export const describeSlide = (slideSvg: string): string => {
  const heading = /<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/.exec(slideSvg)?.[1]
  const text = (heading ?? slideSvg.replace(/<style[\s\S]*?<\/style>/g, ''))
    .replace(/<[^>]+>/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()
  return text.slice(0, 80)
}
