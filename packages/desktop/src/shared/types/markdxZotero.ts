// Types shared by the main process, the preload bridge and the renderer for
// the citation library (Phase 4).

export interface CslName {
  family?: string
  given?: string
  literal?: string
  'non-dropping-particle'?: string
  'dropping-particle'?: string
  suffix?: string
}

/** A reference in CSL-JSON, the format citeproc reads. Unknown fields pass through. */
export interface CslItem {
  id: string
  type: string
  title?: string
  author?: CslName[]
  editor?: CslName[]
  issued?: { 'date-parts'?: number[][]; raw?: string; literal?: string }
  [field: string]: unknown
}

/** Where a library came from, best first. */
export type LibrarySource = 'better-bibtex' | 'zotero' | 'file'

export type ZoteroErrorCode =
  | 'unavailable' // nothing is listening, or Better BibTeX is not installed
  | 'disabled' // Zotero answered 403: "Allow other applications" is off
  | 'canceled' // the picker was closed without choosing
  | 'bad-response' // an answer that is not what that endpoint sends
  | 'no-library' // no tier produced a library
  | 'too-big'
  | 'io'

/** What each tier did, so a failure can say which step to fix. */
export interface TierAttempt {
  tier: LibrarySource
  /** Where it looked: a URL, or a file name. */
  target: string
  outcome: 'ok' | ZoteroErrorCode
}

export interface LibraryRequest {
  /** The open document; relative `bibliography` names resolve beside it. */
  docPath?: string
  /** `bibliography:` from the front matter. When present, only these files are read. */
  bibliography?: string[]
}

export type LibraryResult =
  | { status: 'ok'; source: LibrarySource; items: CslItem[]; attempts: TierAttempt[] }
  | { status: 'error'; code: ZoteroErrorCode; attempts: TierAttempt[] }

export type PickResult = { status: 'ok'; text: string } | { status: 'error'; code: ZoteroErrorCode }
