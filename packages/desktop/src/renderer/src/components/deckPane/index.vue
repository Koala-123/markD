<template>
  <section
    class="deck-pane"
    :aria-label="t('markdx.deck.label')"
  >
    <div class="deck-canvas">
      <iframe
        ref="canvasRef"
        :key="canvasKey"
        class="deck-canvas-frame"
        sandbox="allow-scripts"
        :title="t('markdx.deck.slideOf', { current: currentIndex + 1, total: slides.length })"
        :srcdoc="canvasFrame"
      />
    </div>
    <fieldset class="deck-inspector">
      <legend>{{ t('markdx.deck.inspector.label') }}</legend>
      <label>
        {{ t('markdx.deck.inspector.theme') }}
        <select
          :value="theme"
          @change="changeDirective('theme', ($event.target as HTMLSelectElement).value)"
        >
          <option
            v-for="name in themeChoices"
            :key="name"
            :value="name"
          >{{ name }}</option>
        </select>
      </label>
      <label>
        {{ t('markdx.deck.inspector.size') }}
        <select
          :value="size"
          @change="changeDirective('size', ($event.target as HTMLSelectElement).value || undefined)"
        >
          <option value="">16:9</option>
          <option value="4:3">4:3</option>
        </select>
      </label>
      <label class="deck-inspector-check">
        <input
          type="checkbox"
          :checked="paginate"
          @change="changeDirective('paginate', ($event.target as HTMLInputElement).checked ? 'true' : undefined)"
        >
        {{ t('markdx.deck.inspector.paginate') }}
      </label>
      <button
        type="button"
        @click="openThemesFolder"
      >
        {{ t('markdx.deck.themesOpen') }}
      </button>
      <button
        type="button"
        @click="loadThemes"
      >
        {{ t('markdx.deck.themesReload') }}
      </button>
      <p
        v-if="themeProblems"
        class="deck-theme-problems"
      >
        {{ themeProblems }}
      </p>
    </fieldset>
    <div
      class="deck-actions"
      role="group"
      :aria-label="t('markdx.deck.actions')"
    >
      <button
        type="button"
        @mousedown.prevent
        @click="present"
      >
        {{ t('markdx.deck.present') }}
      </button>
      <span class="deck-actions-label">{{ t('markdx.deck.exportLabel') }}</span>
      <button
        v-for="kind in DECK_EXPORT_KINDS"
        :key="kind"
        type="button"
        :aria-label="t(`markdx.commands.deck.export.${kind}`)"
        @mousedown.prevent
        @click="exportAs(kind)"
      >
        {{ kind.toUpperCase() }}
      </button>
    </div>
    <p
      v-if="currentNotes"
      class="deck-notes"
    >
      <span class="deck-notes-label">{{ t('markdx.deck.notes') }}</span>
      {{ currentNotes }}
    </p>
    <ol
      class="deck-filmstrip"
      :aria-label="t('markdx.deck.filmstrip')"
    >
      <li
        v-for="(slide, index) in slides"
        :key="index"
      >
        <button
          type="button"
          class="deck-thumb"
          :class="{ 'is-current': index === currentIndex }"
          :aria-current="index === currentIndex ? 'true' : undefined"
          :aria-label="t('markdx.deck.goTo', { number: index + 1, title: slide.title || t('markdx.deck.untitled') })"
          @mousedown.prevent
          @click="jumpToSlide(index)"
        >
          <iframe
            class="deck-thumb-frame"
            sandbox=""
            tabindex="-1"
            aria-hidden="true"
            :srcdoc="slide.frame"
          />
          <span
            class="deck-thumb-number"
            aria-hidden="true"
          >{{ index + 1 }}</span>
        </button>
      </li>
    </ol>
    <span
      class="deck-status"
      role="status"
    >{{ announcement }}</span>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useEditorStore } from '@/store/editor'
import bus from '@/bus'
import { deckThemeNames, renderDeck, setUserThemes, stripSourceMarks, type RenderedDeck } from '@/markdx/deck/render'
import { readDirective, setDirective } from '@/markdx/deck/directives'
import { buildSlideFrame, describeSlide } from '@/markdx/deck/frame'
import { appendBlock, blockText, spliceBlock } from '@/markdx/deck/blockEdit'
import { citeDeck } from '@/markdx/citations/deck'
import { useCitationsStore } from '@/store/markdxCitations'
import { caretSlideIndex, moveCaretToSlide } from '@/markdx/deck/caret'
import { DECK_EXPORT_KINDS } from '@/commands/markdx'
import type { DeckExportKind, DeckPayload } from '@shared/types/markdxDeck'

const { t } = useI18n()
const editorStore = useEditorStore()
const citations = useCitationsStore()

// Re-render shortly after typing stops. One render is ~16 ms for 40 slides,
// but the frames are rebuilt after it, so a burst of keys is coalesced.
const RENDER_DELAY_MS = 60

// The text `rendered` was made from: a slide's line numbers only mean
// something against that text.
let renderedMarkdown = editorStore.currentFile?.markdown ?? ''
// What was last said about the citations in this document, so an unchanged
// problem is not announced again on every keystroke.
let citationNote = ''
// Citations become their in-text form and the References slides follow the
// last slide. `markdown` stays the file's own text: block edits use its lines.
const draw = (markdown: string): RenderedDeck => {
  const cited = citeDeck(markdown, citations.items, t('markdx.deck.references'))
  const notes: Array<{ key: string; params?: Record<string, string> }> = []
  if (citations.items.length && cited.missing.length) {
    notes.push({ key: 'markdx.citations.missing', params: { keys: cited.missing.join(', ') } })
  }
  if (cited.unknownStyle) notes.push({ key: 'markdx.citations.unknownStyle', params: { style: cited.unknownStyle } })
  const note = JSON.stringify(notes)
  if (note !== citationNote) {
    citationNote = note
    if (notes.length) citations.say({ ...notes[0], problem: true })
  }
  return renderDeck(cited.markdown, cited.generatedFromLine)
}
const rendered = shallowRef<RenderedDeck>(draw(renderedMarkdown))
const renderNow = (markdown: string): void => {
  renderedMarkdown = markdown
  rendered.value = draw(markdown)
}
const loadCitations = (markdown: string): Promise<void> =>
  citations.ensureLoaded(markdown, editorStore.currentFile?.pathname ?? '')
watch(() => citations.version, () => {
  if (!editing) renderNow(editorStore.currentFile?.markdown ?? '')
})
onMounted(() => loadCitations(editorStore.currentFile?.markdown ?? ''))
let renderTimer: ReturnType<typeof setTimeout> | undefined
watch(
  () => editorStore.currentFile?.markdown,
  (markdown) => {
    // While a block is being typed on, the slide in front of the user stays
    // as it is; it is drawn again when they leave the block.
    if (editing) return
    clearTimeout(renderTimer)
    renderTimer = setTimeout(() => renderNow(markdown ?? ''), RENDER_DELAY_MS)
    loadCitations(markdown ?? '')
  }
)

const baseDirectory = computed(() => {
  const pathname = editorStore.currentFile?.pathname
  return pathname ? pathname.replace(/[\\/][^\\/]*$/, '') : ''
})

const slides = computed(() =>
  rendered.value.slides.map((svg) => ({
    title: describeSlide(svg),
    // Same string for an unchanged slide, so Vue leaves that iframe alone.
    frame: buildSlideFrame(rendered.value, svg, baseDirectory.value)
  }))
)

// The inspector shows what is in the file, and edits the file: front matter is
// the only place these settings live.
const currentMarkdown = computed(() => editorStore.currentFile?.markdown ?? '')
const theme = computed(() => readDirective(currentMarkdown.value, 'theme') ?? 'default')
const size = computed(() => readDirective(currentMarkdown.value, 'size') ?? '')
const paginate = computed(() => readDirective(currentMarkdown.value, 'paginate') === 'true')
// A theme named in the file but not built in (a typo, or a user theme) stays
// selectable, so the select never shows a value the file does not have.
const availableThemes = ref<string[]>(deckThemeNames())
const themeChoices = computed(() =>
  availableThemes.value.includes(theme.value) ? availableThemes.value : [...availableThemes.value, theme.value]
)
const themeProblems = ref('')

// The user's own themes live in a folder the app owns; they are read again
// when the pane opens and on request, not watched.
const loadThemes = async (): Promise<void> => {
  const loaded = await window.electron.ipcRenderer.invoke('mt::markdx-list-themes')
  const problems = [
    ...loaded.skipped.map(({ file, reason }) => `${file} (${reason})`),
    ...setUserThemes(loaded.themes).map(({ file, message }) => `${file} (${message})`)
  ]
  availableThemes.value = deckThemeNames()
  themeProblems.value = problems.length ? t('markdx.deck.themesProblems', { list: problems.join('; ') }) : ''
  if (!editing) {
    clearTimeout(renderTimer)
    renderNow(currentMarkdown.value)
  }
  if (themeProblems.value) await say(themeProblems.value)
  else if (loaded.themes.length) await say(t('markdx.deck.themesLoaded', { count: loaded.themes.length }))
}
const openThemesFolder = (): void => {
  window.electron.ipcRenderer.invoke('mt::markdx-open-themes-folder')
}

const changeDirective = (key: string, value: string | undefined): void => {
  let next = currentMarkdown.value
  if (readDirective(next, 'marp') !== 'true') next = setDirective(next, 'marp', 'true')
  bus.emit('markdx:replace-markdown', setDirective(next, key, value))
  announcement.value = ''
  nextTick(() => {
    announcement.value = t('markdx.deck.inspector.changed', { name: key, value: value ?? t('markdx.deck.inspector.unset') })
  })
}

const deckPayload = (): DeckPayload => ({
  title: (editorStore.currentFile?.filename ?? 'deck').replace(/\.(md|markdown|mdown|mkd|txt)$/i, ''),
  css: rendered.value.css + rendered.value.fonts,
  slides: rendered.value.slides.map(stripSourceMarks),
  titles: slides.value.map((slide) => slide.title),
  notes: rendered.value.notes.map((lines) => lines.join('\n\n')),
  baseDirectory: baseDirectory.value
})

const say = async (message: string): Promise<void> => {
  announcement.value = ''
  await nextTick()
  announcement.value = message
}

const exportAs = async (kind: DeckExportKind): Promise<void> => {
  // Render now, so an export never uses a preview that is 60 ms behind.
  clearTimeout(renderTimer)
  renderNow(currentMarkdown.value)
  const result = await window.electron.ipcRenderer.invoke('mt::markdx-export-deck', kind, deckPayload())
  if (result.status === 'saved') await say(t('markdx.deck.exported', { path: result.path }))
  else if (result.status === 'canceled') await say(t('markdx.deck.exportCanceled'))
  else await say(t('markdx.deck.exportFailed', { message: result.message }))
}

const present = async (): Promise<void> => {
  clearTimeout(renderTimer)
  renderNow(currentMarkdown.value)
  await window.electron.ipcRenderer.invoke('mt::markdx-open-presenter', deckPayload(), currentIndex.value)
}

const onExportCommand = (kind: unknown): void => {
  if ((DECK_EXPORT_KINDS as readonly unknown[]).includes(kind)) exportAs(kind as DeckExportKind)
}
onMounted(() => {
  bus.on('markdx:export-deck', onExportCommand)
  bus.on('markdx:present', present)
  bus.on('markdx:open-themes-folder', openThemesFolder)
  bus.on('markdx:reload-themes', loadThemes)
  loadThemes()
})
onBeforeUnmount(() => {
  bus.off('markdx:export-deck', onExportCommand)
  bus.off('markdx:present', present)
  bus.off('markdx:open-themes-folder', openThemesFolder)
  bus.off('markdx:reload-themes', loadThemes)
})

const currentIndex = ref(0)
const currentNotes = computed(() => (rendered.value.notes[currentIndex.value] ?? []).join(' '))

// The big slide is the one that can be typed on; thumbnails stay script-free.
const canvasFrame = computed(() => {
  const svg = rendered.value.slides[currentIndex.value]
  return svg
    ? buildSlideFrame(rendered.value, svg, baseDirectory.value, {
      block: t('markdx.deck.editableBlock'),
      editing: t('markdx.deck.editingBlock'),
      empty: t('markdx.deck.emptySlide')
    })
    : ''
})

// Typing on the slide. The frame reports what it is doing; this pane owns the
// Markdown. While a block is open, `markdown` is the whole document as the
// edits have left it, so a keystroke never depends on the editor having caught up.
const canvasRef = ref<HTMLIFrameElement | null>(null)
// A new key makes a new frame, because a frame that shows a block's raw text
// must be thrown away even if the Markdown ended up unchanged.
const canvasKey = ref(0)
const EDIT_FLUSH_MS = 300
let editing: { start: number; end: number; markdown: string } | undefined
let flushTimer: ReturnType<typeof setTimeout> | undefined
let focusStartWhenReady: number | undefined
// Set while a block added to an empty slide waits to be opened for typing.
let openWhenReady = false
let addedStart: number | undefined

const toCanvas = (message: object): void => canvasRef.value?.contentWindow?.postMessage(message, '*')
const isLine = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0

const flushEdit = (): void => {
  clearTimeout(flushTimer)
  if (editing) bus.emit('markdx:replace-markdown', editing.markdown)
}

const onCanvasMessage = (event: MessageEvent): void => {
  if (!canvasRef.value || event.source !== canvasRef.value.contentWindow) return
  const message = (event.data ?? {}) as { type?: unknown; start?: unknown; end?: unknown; text?: unknown; refocus?: unknown }
  if (message.type === 'begin') {
    const adding = editing !== undefined && addedStart === message.start
    if (
      !adding &&
      (editing || !isLine(message.start) || !isLine(message.end) || currentMarkdown.value !== renderedMarkdown)
    ) {
      toCanvas({ type: 'refuse' })
      return
    }
    if (!editing) editing = { start: message.start as number, end: message.end as number, markdown: renderedMarkdown }
    addedStart = undefined
    toCanvas({ type: 'raw', text: blockText(editing.markdown, editing.start, editing.end), select: adding })
    say(t('markdx.deck.editingStarted'))
  } else if (message.type === 'add') {
    // An empty slide has no block to click, so make one and open it for typing.
    if (editing || currentMarkdown.value !== renderedMarkdown) return
    const slideEnd = rendered.value.slideStartLines[currentIndex.value + 1] ?? renderedMarkdown.split('\n').length
    const added = appendBlock(renderedMarkdown, slideEnd)
    editing = { start: added.start, end: added.end, markdown: added.markdown }
    addedStart = added.start
    focusStartWhenReady = added.start
    openWhenReady = true
    canvasKey.value++
    renderNow(added.markdown)
  } else if (message.type === 'ready') {
    // The script is running (a frame's `load` event also fires for the empty
    // page it starts as, so it cannot be used for this). A frame from another
    // origin may not take focus by itself, so hand it over first.
    if (focusStartWhenReady !== undefined) canvasRef.value?.focus()
  } else if (message.type === 'focused') {
    // Only now will the frame let one of its elements take focus.
    if (focusStartWhenReady === undefined) return
    toCanvas({ type: 'focus', start: focusStartWhenReady, edit: openWhenReady })
    focusStartWhenReady = undefined
    openWhenReady = false
  } else if (message.type === 'edit' && editing && typeof message.text === 'string') {
    const next = spliceBlock(editing.markdown, editing.start, editing.end, message.text)
    editing = { ...editing, ...next }
    clearTimeout(flushTimer)
    flushTimer = setTimeout(flushEdit, EDIT_FLUSH_MS)
  } else if (message.type === 'end' && editing) {
    flushEdit()
    const { markdown, start } = editing
    editing = undefined
    addedStart = undefined
    if (message.refocus === true) focusStartWhenReady = start
    canvasKey.value++
    renderNow(markdown)
    say(t('markdx.deck.editingDone'))
  }
}

onMounted(() => window.addEventListener('message', onCanvasMessage))
onBeforeUnmount(() => window.removeEventListener('message', onCanvasMessage))

const announcement = ref('')
const announce = async (index: number): Promise<void> => {
  announcement.value = ''
  await nextTick()
  const title = slides.value[index]?.title
  announcement.value = t('markdx.deck.slideOf', { current: index + 1, total: slides.value.length }) +
    (title ? `: ${title}` : '')
}

const followCaret = (): void => {
  // The editor's caret jumps when the document is replaced under a typing user.
  if (editing) return
  const index = Math.min(caretSlideIndex(), Math.max(0, slides.value.length - 1))
  if (index === currentIndex.value) return
  currentIndex.value = index
}
onMounted(() => document.addEventListener('selectionchange', followCaret))
onBeforeUnmount(() => {
  document.removeEventListener('selectionchange', followCaret)
  clearTimeout(renderTimer)
  flushEdit()
})

// Announce when the slide changes, whether the caret or a click moved it.
watch(currentIndex, announce)

const jumpToSlide = (index: number): void => {
  currentIndex.value = index
  moveCaretToSlide(index)
}
</script>

<style scoped>
.deck-pane {
  flex: 0 0 46%;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 12px;
  overflow-y: auto;
  border-left: 1px solid var(--editorColor10);
  background: var(--editorBgColor);
  color: var(--editorColor);
}
.deck-canvas {
  aspect-ratio: 16 / 9;
  width: 100%;
  border-radius: 6px;
  overflow: hidden;
  box-shadow: 0 0 0 1px var(--editorColor20);
  background: #fff;
}
.deck-canvas-frame {
  display: block;
  width: 100%;
  height: 100%;
  border: 0;
}
.deck-inspector {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 16px;
  margin: 0;
  padding: 6px 10px 10px;
  border: 1px solid var(--editorColor20);
  border-radius: 6px;
  font-size: 13px;
}
.deck-inspector label {
  display: flex;
  align-items: center;
  gap: 6px;
}
.deck-inspector select {
  color: var(--editorColor);
  background: var(--editorBgColor);
  border: 1px solid var(--editorColor40);
  border-radius: 4px;
  padding: 2px 4px;
  font: inherit;
}
.deck-inspector button {
  font: inherit;
  color: var(--editorColor);
  background: transparent;
  border: 1px solid var(--editorColor40);
  border-radius: 4px;
  padding: 2px 8px;
  cursor: pointer;
}
.deck-inspector button:focus-visible,
.deck-inspector select:focus-visible,
.deck-inspector input:focus-visible {
  outline: 2px solid var(--editorColor);
  outline-offset: 2px;
}
.deck-theme-problems {
  flex-basis: 100%;
  margin: 0;
}
.deck-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  font-size: 13px;
}
.deck-actions button {
  font: inherit;
  color: var(--editorBgColor);
  background: var(--editorColor);
  border: 0;
  border-radius: 4px;
  padding: 3px 10px;
  cursor: pointer;
}
.deck-actions button:focus-visible {
  outline: 2px solid var(--editorColor);
  outline-offset: 2px;
  box-shadow: 0 0 0 2px var(--editorBgColor);
}
.deck-actions-label {
  margin-left: 8px;
}
.deck-notes {
  margin: 0;
  font-size: 13px;
  line-height: 1.5;
}
.deck-notes-label {
  font-weight: 600;
  margin-right: 6px;
}
.deck-filmstrip {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
  gap: 8px;
}
.deck-thumb {
  position: relative;
  display: block;
  width: 100%;
  aspect-ratio: 16 / 9;
  padding: 0;
  border: 0;
  border-radius: 4px;
  overflow: hidden;
  background: #fff;
  box-shadow: 0 0 0 1px var(--editorColor20);
  cursor: pointer;
}
.deck-thumb.is-current {
  box-shadow: 0 0 0 3px var(--editorColor);
}
.deck-thumb:focus-visible {
  outline: 2px solid var(--editorColor);
  outline-offset: 3px;
  box-shadow: 0 0 0 2px var(--editorBgColor);
}
.deck-thumb-frame {
  display: block;
  width: 100%;
  height: 100%;
  border: 0;
  pointer-events: none;
}
.deck-thumb-number {
  position: absolute;
  left: 4px;
  bottom: 4px;
  padding: 0 5px;
  border-radius: 3px;
  background: #14141f;
  color: #f6f1e7;
  font-size: 11px;
  line-height: 16px;
}
.deck-status {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
@media (forced-colors: active) {
  .deck-thumb.is-current {
    outline: 3px solid Highlight;
  }
}
</style>

<style>
/* In Deck mode each `---` is a slide boundary: numbered, and wide enough to
   see where one slide ends. Keyed on the body flag so Doc mode is untouched. */
body[data-markdx-mode='deck'] .editor-component {
  counter-reset: markdx-slide 1;
}
body[data-markdx-mode='deck'] .editor-component .mu-thematic-break {
  counter-increment: markdx-slide;
  position: relative;
  margin: 48px 0 24px;
  border-top: 2px dashed var(--editorColor);
}
body[data-markdx-mode='deck'] .editor-component .mu-thematic-break::before {
  content: 'Slide ' counter(markdx-slide);
  position: absolute;
  top: -12px;
  right: 0;
  padding: 0 8px;
  background: #ff5a36;
  color: #14141f;
  font-size: 11px;
  line-height: 20px;
  border-radius: 3px;
}
</style>
