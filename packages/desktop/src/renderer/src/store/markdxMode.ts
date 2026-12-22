import { computed, ref, watch, watchEffect } from 'vue'
import { defineStore } from 'pinia'
import bus from '../bus'
import { useEditorStore } from './editor'
import { detectMode, isMode, type Mode } from '@/markdx/mode'

/**
 * Which view (Doc, Deck, Notebook) the current tab is shown in. Lives outside
 * the editor store on purpose: a mode is view state, and nothing here may
 * touch a tab's text, cursor or history.
 */
export const useModeStore = defineStore('markdxMode', () => {
  const editor = useEditorStore()

  // The user's manual choice per tab id. Memory only: a file that is reopened
  // goes back to what its own content asks for.
  const overrides = ref<Record<string, Mode>>({})

  // Tabs whose file lies inside a notebook folder, by tab id. A page of a
  // notebook is a notebook page whatever its text says.
  const inNotebook = ref<Record<string, boolean>>({})

  watch(
    () => [editor.currentFile?.id, editor.currentFile?.pathname] as const,
    async([id, pathname]) => {
      if (!id || !pathname || id in inNotebook.value) return
      const root = await window.electron.ipcRenderer.invoke('mt::markdx-nb-find', pathname)
      inNotebook.value[id] = !!root
    },
    { immediate: true }
  )

  const detected = computed<Mode>(() => {
    const file = editor.currentFile
    if (!file) return 'doc'
    const asked = detectMode(file.pathname, file.markdown)
    return asked === 'doc' && inNotebook.value[file.id] ? 'notebook' : asked
  })

  const mode = computed<Mode>(() => {
    const id = editor.currentFile?.id
    return (id && overrides.value[id]) || detected.value
  })

  // Bumped on every explicit switch, so a listener can tell "switched to the
  // mode it was already in" from "nothing happened" (screen-reader feedback).
  const switchCount = ref(0)

  const setMode = (next: Mode): void => {
    const id = editor.currentFile?.id
    if (!id) return
    // Choosing what the file asks for anyway means "back to automatic".
    if (next === detected.value) delete overrides.value[id]
    else overrides.value[id] = next
    switchCount.value++
  }

  // The command palette talks to the app over the bus, like every other
  // view command.
  bus.on('markdx:set-mode', (next: unknown) => {
    if (isMode(next)) setMode(next)
  })

  // One attribute for styles and later phases to hang mode-specific views on.
  watchEffect(() => {
    document.body.dataset.markdxMode = mode.value
  })

  return { mode, detected, switchCount, setMode }
})
