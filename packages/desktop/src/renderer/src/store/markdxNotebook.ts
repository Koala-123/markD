import { computed, ref, watch } from 'vue'
import { defineStore } from 'pinia'
import { useEditorStore } from './editor'
import type {
  NotebookErrorCode,
  NotebookHit,
  NotebookOp,
  NotebookPage,
  NotebookSection,
  NotebookTree
} from '@shared/types/markdxNotebook'

const REMEMBERED_ROOT = 'markdx.notebook.root'

/** A message for the screen and for screen readers, as a locale key to translate. */
export interface Say {
  key: string
  params?: Record<string, string | number>
  /** True for a failure, so it can be shown and spoken as one. */
  problem?: boolean
}

const SEARCH_DELAY_MS = 200

/**
 * The notebook the user is working in: its sections and pages, which section is
 * showing, and what the last action said. Files are the truth; every change
 * goes through the main process and the tree it sends back replaces this one.
 */
export const useNotebookStore = defineStore('markdxNotebook', () => {
  const editor = useEditorStore()
  const ipc = () => window.electron.ipcRenderer

  const root = ref(localStorage.getItem(REMEMBERED_ROOT) ?? '')
  const tree = ref<NotebookTree | null>(null)
  const chosenSection = ref<string | null>(null)
  const said = ref<Say | null>(null)
  // Bumped when a new section is made, so the tab bar can ask for its name.
  const renameRequest = ref(0)

  const query = ref('')
  const hits = ref<NotebookHit[]>([])
  const searched = ref(false)

  const section = computed<NotebookSection | null>(() => {
    const sections = tree.value?.sections ?? []
    return sections.find((s) => s.name === chosenSection.value) ?? sections[0] ?? null
  })

  const currentPath = computed(() => editor.currentFile?.pathname ?? '')
  const currentPage = computed<NotebookPage | null>(
    () => section.value?.pages.find((page) => page.path === currentPath.value) ?? null
  )

  const say = (key: string, params?: Say['params'], problem = false): void => {
    // A new object each time, so repeating a message is announced again.
    said.value = { key, params, problem }
  }

  const problem = (code: NotebookErrorCode): void => say(`markdx.notebook.problem.${code}`, undefined, true)

  const remember = (next: string): void => {
    root.value = next
    if (next) localStorage.setItem(REMEMBERED_ROOT, next)
    else localStorage.removeItem(REMEMBERED_ROOT)
  }

  const show = (next: NotebookTree): void => {
    tree.value = next
    if (chosenSection.value !== null && !next.sections.some((s) => s.name === chosenSection.value)) {
      chosenSection.value = null
    }
  }

  const refresh = async(): Promise<void> => {
    if (!root.value) {
      tree.value = null
      return
    }
    const result = await ipc().invoke('mt::markdx-nb-read', root.value)
    if (result.status === 'ok') show(result.tree)
    else {
      // The folder was moved or is no longer a notebook.
      tree.value = null
      remember('')
    }
  }

  const select = (name: string): void => {
    chosenSection.value = name
    clearSearch()
  }

  const open = (path: string): void => ipc().send('mt::open-file', path, {})

  // Keeps the notebook in step with the file in the editor: a page of some
  // notebook brings that notebook up, on that page's section.
  const follow = async(): Promise<void> => {
    const file = currentPath.value
    if (!file) return
    const found = await ipc().invoke('mt::markdx-nb-find', file)
    if (!found) return
    if (found !== root.value) remember(found)
    await refresh()
    const owner = tree.value?.sections.find((s) => s.pages.some((page) => page.path === file))
    if (owner) chosenSection.value = owner.name
  }

  watch(currentPath, () => {
    follow()
  }, { immediate: true })
  if (root.value) refresh()

  const run = async(op: NotebookOp): Promise<{ path?: string } | null> => {
    if (!root.value) {
      say('markdx.notebook.problem.none', undefined, true)
      return null
    }
    const result = await ipc().invoke('mt::markdx-nb-op', root.value, op)
    if (result.status === 'error') {
      problem(result.code)
      return null
    }
    show(result.tree)
    return { path: result.path }
  }

  const norm = (path: string): string => path.replace(/\\/g, '/')

  // Open tabs follow a renamed file or folder, the way MarkText's own sidebar
  // rename does: the tab keeps its text and history and points at the new path.
  const followRename = (from: string, to: string): void => {
    const base = norm(from)
    for (const tab of [...editor.tabs]) {
      const path = norm(tab.pathname ?? '')
      if (path === base || path.startsWith(`${base}/`)) {
        editor.RENAME_IF_NEEDED({ src: tab.pathname, dest: to + tab.pathname.slice(from.length) })
      }
    }
  }

  const folderOf = (name: string): string => {
    const sep = root.value.includes('\\') ? '\\' : '/'
    return `${root.value}${sep}${name}`
  }

  const start = async(kind: 'create' | 'open'): Promise<void> => {
    const result = await ipc().invoke('mt::markdx-nb-start', kind)
    if (result.status === 'canceled') return
    if (result.status === 'error') return problem(result.code)
    remember(result.root)
    chosenSection.value = null
    await refresh()
    say('markdx.notebook.opened', { name: tree.value?.name ?? '' })
    const first = tree.value?.sections.find((s) => s.pages.length)?.pages[0]
    if (first) open(first.path)
  }

  const addPage = async(): Promise<void> => {
    const target = section.value
    if (!target) return say('markdx.notebook.problem.none', undefined, true)
    const done = await run({ kind: 'add-page', section: target.name })
    if (!done?.path) return
    chosenSection.value = target.name
    say('markdx.notebook.pageAdded')
    open(done.path)
  }

  const addSection = async(): Promise<void> => {
    const taken = new Set((tree.value?.sections ?? []).map((s) => s.name.toLowerCase()))
    let name = 'New section'
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = `New section ${n}`
    if (!(await run({ kind: 'add-section', name }))) return
    chosenSection.value = name
    say('markdx.notebook.sectionAdded')
    renameRequest.value++
  }

  const renameSection = async(name: string): Promise<boolean> => {
    const from = section.value
    if (!from?.name) return false
    if (!(await run({ kind: 'rename', section: from.name, name }))) return false
    followRename(folderOf(from.name), folderOf(name.trim()))
    chosenSection.value = name.trim()
    say('markdx.notebook.renamed', { name: name.trim() })
    return true
  }

  const renamePage = async(page: NotebookPage, name: string): Promise<boolean> => {
    const from = section.value
    if (!from) return false
    const done = await run({ kind: 'rename', section: from.name, page: page.file, name })
    if (!done) return false
    if (done.path) followRename(page.path, done.path)
    say('markdx.notebook.renamed', { name: name.trim() })
    return true
  }

  const removeSection = async(): Promise<boolean> => {
    const from = section.value
    if (!from?.name) return false
    if (!(await run({ kind: 'remove', section: from.name }))) return false
    chosenSection.value = null
    say('markdx.notebook.removed', { name: from.name })
    return true
  }

  const removePage = async(page: NotebookPage): Promise<boolean> => {
    const from = section.value
    if (!from) return false
    const at = from.pages.findIndex((entry) => entry.path === page.path)
    const neighbour = from.pages[at + 1] ?? from.pages[at - 1]
    if (!(await run({ kind: 'remove', section: from.name, page: page.file }))) return false
    say('markdx.notebook.removed', { name: page.title })
    // The deleted page's tab stays open, as MarkText does for any file that
    // disappears; moving on to a neighbour keeps the user in the notebook.
    if (neighbour) open(neighbour.path)
    return true
  }

  const moveSection = async(by: -1 | 1): Promise<void> => {
    const from = section.value
    if (from?.name && (await run({ kind: 'move', section: from.name, by }))) {
      say('markdx.notebook.moved', { name: from.name })
    }
  }

  const movePage = async(page: NotebookPage, by: -1 | 1): Promise<void> => {
    const from = section.value
    if (from && (await run({ kind: 'move', section: from.name, page: page.file, by }))) {
      say('markdx.notebook.moved', { name: page.title })
    }
  }

  let searchTimer: ReturnType<typeof setTimeout> | undefined
  let searchSerial = 0
  const clearSearch = (): void => {
    clearTimeout(searchTimer)
    searchSerial++
    query.value = ''
    hits.value = []
    searched.value = false
  }
  const search = (text: string): void => {
    query.value = text
    clearTimeout(searchTimer)
    if (!text.trim() || !root.value) {
      clearSearch()
      return
    }
    const serial = ++searchSerial
    searchTimer = setTimeout(async() => {
      const found = await ipc().invoke('mt::markdx-nb-search', root.value, text)
      // A newer search, or a cleared box, has the final say.
      if (serial !== searchSerial) return
      hits.value = found
      searched.value = true
      say('markdx.notebook.found', { count: found.length })
    }, SEARCH_DELAY_MS)
  }

  return {
    root,
    tree,
    section,
    currentPage,
    said,
    renameRequest,
    query,
    hits,
    searched,
    select,
    open,
    refresh,
    start,
    addPage,
    addSection,
    renameSection,
    renamePage,
    removeSection,
    removePage,
    moveSection,
    movePage,
    search,
    clearSearch
  }
})
