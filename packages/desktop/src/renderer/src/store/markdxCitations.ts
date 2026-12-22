import { ref, shallowRef } from 'vue'
import { defineStore } from 'pinia'
import bus from '@/bus'
import { findCitations } from 'common/markdx/citations/pandoc'
import { citationSettings } from 'common/markdx/citations/settings'
import type { CslItem, LibrarySource, TierAttempt, ZoteroErrorCode } from '@shared/types/markdxZotero'

/** A message for the screen and for screen readers, as a locale key to translate. */
export interface Say {
  key: string
  params?: Record<string, string | number>
  problem?: boolean
}

/**
 * The reference library the open document cites from, and what the last
 * citation action said. The library is loaded only for a document that has
 * citations, so a plain document never reaches out to Zotero.
 */
export const useCitationsStore = defineStore('markdxCitations', () => {
  const ipc = () => window.electron.ipcRenderer

  const items = shallowRef<readonly CslItem[]>([])
  const source = ref<LibrarySource | null>(null)
  // Bumped whenever `items` is replaced, so a deck can draw itself again.
  const version = ref(0)
  const said = ref<Say | null>(null)

  let loadedFor = ''
  let loading = ''

  const say = (message: Say): void => {
    // Same text twice in a row must still be announced: clear first.
    said.value = null
    queueMicrotask(() => {
      said.value = message
    })
  }

  const problemOf = (code: ZoteroErrorCode): Say => ({ key: `markdx.citations.problem.${code}`, problem: true })

  const describeAttempts = (attempts: TierAttempt[]): string =>
    attempts.map((attempt) => `${attempt.tier}: ${attempt.target} (${attempt.outcome})`).join('; ')

  /**
   * Loads the library for `markdown` unless it already has. `force` is for the
   * "reload" and "check" commands: it asks again and says what it found.
   */
  async function ensureLoaded(markdown: string, docPath: string, force = false): Promise<void> {
    if (!findCitations(markdown).length) return
    const { bibliography } = citationSettings(markdown)
    // A library of named files depends on where the document is; Zotero's does not.
    const key = JSON.stringify(bibliography.length ? [docPath, bibliography] : [])
    if (!force && key === loadedFor) return
    if (loading === key) return
    loading = key
    const result = await ipc().invoke('mt::markdx-zotero-library', { docPath: docPath || undefined, bibliography })
    loading = ''
    loadedFor = key
    if (result.status === 'ok') {
      items.value = result.items
      source.value = result.source
      if (force) say({ key: 'markdx.citations.loaded', params: { count: result.items.length, source: result.source } })
    } else {
      items.value = []
      source.value = null
      say({ ...problemOf(result.code), params: { tried: describeAttempts(result.attempts) } })
    }
    version.value++
  }

  /** Opens Zotero's picker and puts what was chosen, `[@key]`, at the cursor. */
  async function pick(): Promise<void> {
    // The palette (and then Zotero's picker) takes focus. The caret has to be
    // back in the document, where it was, for the citation to land there.
    bus.emit('editor-focus')
    const result = await ipc().invoke('mt::markdx-zotero-pick')
    bus.emit('editor-focus')
    if (result.status === 'error') {
      say(result.code === 'canceled' ? { key: 'markdx.citations.canceled' } : problemOf(result.code))
      return
    }
    const inserted = await new Promise<boolean>((resolve) => bus.emit('markdx:insert-text', { text: result.text, done: resolve }))
    say(inserted ? { key: 'markdx.citations.inserted', params: { text: result.text } } : { key: 'markdx.citations.noCaret', problem: true })
  }

  /** Asks again for the open document's library and says where it came from, or what failed. */
  async function check(markdown: string, docPath: string): Promise<void> {
    if (!findCitations(markdown).length) {
      // Nothing cites, so nothing would load: check the connection itself.
      const { bibliography } = citationSettings(markdown)
      const result = await ipc().invoke('mt::markdx-zotero-library', { docPath: docPath || undefined, bibliography })
      say(
        result.status === 'ok'
          ? { key: 'markdx.citations.loaded', params: { count: result.items.length, source: result.source } }
          : { ...problemOf(result.code), params: { tried: describeAttempts(result.attempts) } }
      )
      return
    }
    await ensureLoaded(markdown, docPath, true)
  }

  return { items, source, version, said, say, ensureLoaded, pick, check }
})
