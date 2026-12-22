// markDX entries for the command palette. Kept in their own file so the
// upstream command list in ./index.ts only needs one line to include them.
import bus from '../bus'
import { MODES } from '@/markdx/mode'
import type { CommandDescriptor } from './index'
import { importIpynb } from '@/markdx/notebook/importIpynb'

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

// Notebook actions are answered by the notebook pane, which only exists in
// Notebook mode.
const NOTEBOOK_ACTIONS = ['run-all', 'interrupt', 'restart', 'clear', 'trust', 'untrust', 'export-ipynb'] as const
const notebookCommands: CommandDescriptor[] = NOTEBOOK_ACTIONS.map((action) => ({
  id: `markdx.notebook-${action}`,
  execute: async() => {
    bus.emit(`markdx:notebook-${action}`)
  }
}))

// Export needs the notebook's outputs, so the pane answers it; import starts
// from a file on disk and works from any mode.
const IMPORT_ID = 'markdx.notebook-import-ipynb'
const importCommand: CommandDescriptor = { id: IMPORT_ID, execute: async() => importIpynb() }

export const markdxCommands: CommandDescriptor[] = [...modeCommands, ...deckCommands, ...notebookCommands, importCommand]

/** Command id → locale key, merged into the palette's description lookup. */
export const MARKDX_COMMAND_KEYS: Record<string, string> = Object.fromEntries([
  ...MODES.map((mode) => [modeCommandId(mode), `markdx.commands.mode.${mode}`]),
  ...deckActions.map(({ id, key }) => [id, `markdx.commands.deck.${key}`]),
  ...NOTEBOOK_ACTIONS.map((action) => [`markdx.notebook-${action}`, `markdx.commands.notebook.${action}`]),
  [IMPORT_ID, 'markdx.commands.notebook.import-ipynb']
])
