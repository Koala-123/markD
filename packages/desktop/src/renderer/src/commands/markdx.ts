// markDX entries for the command palette. Kept in their own file so the
// upstream command list in ./index.ts only needs one line to include them.
import bus from '../bus'
import { MODES } from '@/markdx/mode'
import type { CommandDescriptor } from './index'

const modeCommandId = (mode: string): string => `markdx.mode-${mode}`

const modeCommands: CommandDescriptor[] = MODES.map((mode) => ({
  id: modeCommandId(mode),
  execute: async() => {
    bus.emit('markdx:set-mode', mode)
    // The palette took focus; give it back, as the other view commands do.
    setTimeout(() => bus.emit('editor-focus'), 10)
  }
}))

// Deck actions are answered by the deck pane, which only exists in Deck mode.
export const DECK_EXPORT_KINDS = ['html', 'pdf', 'png', 'pptx'] as const
const deckActions = [
  { id: 'markdx.deck-present', event: 'markdx:present', arg: undefined, key: 'present' },
  { id: 'markdx.deck-open-themes', event: 'markdx:open-themes-folder', arg: undefined, key: 'themes.open' },
  { id: 'markdx.deck-reload-themes', event: 'markdx:reload-themes', arg: undefined, key: 'themes.reload' },
  ...DECK_EXPORT_KINDS.map((kind) => ({
    id: `markdx.deck-export-${kind}`,
    event: 'markdx:export-deck',
    arg: kind,
    key: `export.${kind}`
  }))
]
const deckCommands: CommandDescriptor[] = deckActions.map(({ id, event, arg }) => ({
  id,
  execute: async() => {
    bus.emit(event, arg)
  }
}))

// Notebook commands show the notebook first, so their result and any message
// are on screen. The store does the work; the view only reflects it. It is
// loaded on use: the store reaches the editor store, which imports the command
// list, so a top-level import here would be a cycle.
const NOTEBOOK_ACTIONS = ['new-page', 'new-section', 'create', 'open'] as const
const notebookCommands: CommandDescriptor[] = NOTEBOOK_ACTIONS.map((action) => ({
  id: `markdx.notebook-${action}`,
  execute: async() => {
    bus.emit('markdx:set-mode', 'notebook')
    const { useNotebookStore } = await import('@/store/markdxNotebook')
    const notebook = useNotebookStore()
    if (action === 'new-page') await notebook.addPage()
    else if (action === 'new-section') await notebook.addSection()
    else await notebook.start(action)
  }
}))

// Citation commands load their store on use, for the same cycle reason.
const CITATION_ACTIONS = ['pick', 'check'] as const
const citationCommands: CommandDescriptor[] = CITATION_ACTIONS.map((action) => ({
  id: `markdx.citation-${action}`,
  execute: async() => {
    const { useCitationsStore } = await import('@/store/markdxCitations')
    const { useEditorStore } = await import('@/store/editor')
    const citations = useCitationsStore()
    if (action === 'pick') {
      await citations.pick()
      setTimeout(() => bus.emit('editor-focus'), 10)
    } else {
      const file = useEditorStore().currentFile
      await citations.check(file?.markdown ?? '', file?.pathname ?? '')
    }
  }
}))

export const markdxCommands: CommandDescriptor[] = [...modeCommands, ...deckCommands, ...notebookCommands, ...citationCommands]

/** Command id → locale key, merged into the palette's description lookup. */
export const MARKDX_COMMAND_KEYS: Record<string, string> = Object.fromEntries([
  ...MODES.map((mode) => [modeCommandId(mode), `markdx.commands.mode.${mode}`]),
  ...deckActions.map(({ id, key }) => [id, `markdx.commands.deck.${key}`]),
  ...NOTEBOOK_ACTIONS.map((action) => [`markdx.notebook-${action}`, `markdx.commands.notebook.${action}`]),
  ...CITATION_ACTIONS.map((action) => [`markdx.citation-${action}`, `markdx.commands.citation.${action}`])
])
