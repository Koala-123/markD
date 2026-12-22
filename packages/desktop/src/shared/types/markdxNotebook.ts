// A notebook is a folder with `.markdx/notebook.json` in it. Its subfolders are
// sections and the Markdown files in them are pages. The files are the truth:
// the manifest only remembers the order the user chose.

export interface NotebookPage {
  /** File name with its extension, as on disk. */
  file: string
  /** The file name without its extension. */
  title: string
  path: string
}

export interface NotebookSection {
  /** Folder name. Empty for Markdown files lying directly in the notebook folder. */
  name: string
  pages: NotebookPage[]
}

export interface NotebookTree {
  root: string
  /** The notebook folder's own name. */
  name: string
  sections: NotebookSection[]
}

export type NotebookOp =
  | { kind: 'add-section'; name: string }
  | { kind: 'add-page'; section: string; name?: string }
  | { kind: 'rename'; section: string; page?: string; name: string }
  | { kind: 'remove'; section: string; page?: string }
  | { kind: 'move'; section: string; page?: string; by: -1 | 1 }

export type NotebookErrorCode =
  | 'invalid-name'
  | 'exists'
  | 'missing'
  | 'not-notebook'
  | 'unsupported'
  | 'io'

export type NotebookResult =
  | { status: 'ok'; tree: NotebookTree; /** The page an operation made, if it made one. */ path?: string }
  | { status: 'error'; code: NotebookErrorCode }

export type NotebookStart =
  | { status: 'ok'; root: string }
  | { status: 'canceled' }
  | { status: 'error'; code: NotebookErrorCode }

export interface NotebookHit {
  section: string
  file: string
  path: string
  /** A short piece of the page around the first match; empty when only the title matched. */
  snippet: string
}
