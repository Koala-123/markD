# markDX progress

Read this first after any context reset. Then read `FORK_DELTA.md` (what is
protected) and `BASELINE.md` (what "green" means here).

## Where things stand

| Phase | Status | Branch |
|---|---|---|
| Step 0: audit | **done** | `markdx/step-0-audit` |
| Phase 0: rebrand | **done**, pushed | `brand/markdx` |
| Phase 1: modes shell | **done**, pushed | `markdx/phase-1-modes` |
| Phase 2: Marp decks | **done except the items in "Phase 2 not finished"**, pushed | `markdx/phase-2-marp` |
| Phase 3: notebooks (note-taking) | **done except the items in "Phase 3 not finished"** | `markdx/phase-3-notebooks` |
| Phase 4: Zotero | **done except the items in "Phase 4 not finished"; never run against a live Zotero** | `markdx/phase-4-zotero` |
| Phase 5: brand, UI, marketing | not started | `markdx/phase-5-brand` |

## Standing requirements added by the owner

**R1. Screen-reader accessible (2026-11-16).** Beyond the keyboard and contrast
pass the brief already asked for:

- Every new markDX control ships with a semantic role, an accessible name, full
  keyboard operation, a visible focus indicator, and a live-region announcement
  when it changes something the user cannot see (mode switched, cell finished,
  slide changed, citation inserted).
- New e2e tests assert on roles and names, not only on CSS classes.
- Phase 5 audits the chrome that already exists (title bar, tabs, sidebar, format
  toolbar, dialogs) with VoiceOver and an automated checker, and fixes what it
  finds. The format toolbar is protected (`FORK_DELTA.md`, D): its buttons are
  glyphs with only a `title`, so the fix there is additive `aria-label`s.
- Not promised: the Muya editing surface itself is one large `contenteditable`.
  Its screen-reader behaviour will be measured in Phase 5 and reported honestly
  rather than assumed to be fixable in one pass.

**R2. No pull requests (2026-11-17).** "Don't put PRs, just push them. This is my
fork of the repo, not the official marktext." Each phase branch is pushed to the
`fork` remote and that is all. This replaces "one PR per phase" in the brief. PR #1
(Phase 0) was opened before this; the owner asked for it to be removed, so it was
closed on 2026-11-17 (GitHub does not allow deleting a pull request).

**R3. "This is not marktext anymore" (2026-11-17).** The owner asked for the README
and everything that calls the product MarkText to say markDX. Done with
`scripts/markdx-rebrand.ts` (prose rule) and a rewritten README. The capitalised
name is kept only where it states a fact about upstream: the `LICENSE` copyright,
changelogs, third-party licences, `docs/markdx/`, the README credit line, and a few
comments and website lines about MarkText's history, each marked
`keep-upstream-name`. Lowercase identifiers and upstream URLs are unchanged.

## Done

- **Step 0.** Remotes, branches and history audited; the five fork commits read in
  full; `FORK_DELTA.md` and `BASELINE.md` written.
- **Phase 0.** The app launches as markDX.
  - `brand/markdx-icon.svg` and `scripts/markdx-icons.ts`: all app icons regenerated
    (PNG 16 to 1024, `.ico`, `.icns`).
  - `scripts/markdx-rebrand.ts`: dry run by default, `--apply` to write, second run
    is a no-op. 186 replacements in 25 files; comments and identifiers left alone.
  - `MARKDX_*` variables mirror onto `MARKTEXT_*`; the new name wins.
  - One-time copy of settings from the MarkText user-data folder. Preferences this
    build's schema rejects are dropped, so a profile from a newer MarkText cannot
    stop the app from starting.
  - An independent review found no blockers and three issues worth fixing, all
    fixed: the startup failure above, `.deb`/`.rpm` packages still named
    `marktext`, and symlinked settings being copied as links.
  - Protected files touched: `static/locales/en.json` (13 values, word swap only;
    the fork's own keys untouched) and `packages/desktop/package.json` (description,
    plus one added `productName` line).

## Phase 1 known limits (from review, not fixed)

- Tab does not reach the switch from the editor (Muya keeps Tab for indenting).
  The keyboard route is the palette: "Mode: Doc / Deck / Notebook".
- With the native title bar on Windows or Linux there is no visible switch, only
  the palette. A View-menu entry would fix it.
- Narrow windows (under about 700 px) can squeeze the file name out of the title
  bar; on macOS a four-digit word count may sit under the switch. Not measured.
- Detection reads front matter line by line, not as YAML: first duplicate key
  wins, multi-line quoted values can be misread.

## Phase 2 (Marp decks): what exists

"WYSIWYG slide deck" (owner, 2026-11-17) is met this way: in Deck mode the Muya
editor stays on the left and edits the slides' Markdown as before; on the right
the exact slides, drawn by marp-core, update as you type. The caret picks the
slide, a thumbnail moves the caret, and each `---` is a numbered slide boundary
in the editor. **Typing directly on the drawn slide** (owner, 2026-12-22): click
a block, or focus it and press Enter, and it turns into its own Markdown to edit
in place; Escape or leaving the block draws it again. Each block carries
`data-src="start,end"` (source lines, from a markdown-it core rule in
`render.ts`), and `blockEdit.ts` splices the text back into the document. Edits
reach the editor 300 ms after a pause, as one undo step per burst. Not built:
clicking empty space to add a block (an empty slide cannot be typed on), and
live thumbnails while a block is open.

- Engine `markdx/deck/render.ts`: marp-core 4.4.0 pinned, raw HTML escaped, no
  script, remote `@import`s stripped (gaia imports web fonts; markDX makes no
  request just from opening a deck, and embeds those fonts instead, see below).
- Preview `components/deckPane`: current slide, filmstrip, notes, each slide in an
  `<iframe>` with its own CSP: thumbnails have `sandbox=""` (no script, opaque
  origin); the big slide is the one that can be typed on (see D18).
- Themes: default, gaia, uncover from marp-core; **Paper** and **Ink** are
  original markDX themes (`markdx/deck/themes.ts`, system fonts only).
- **Your own themes** (owner, 2026-12-22): `.css` files in
  `<app data>/markdx-themes/` (command "Deck: Open my themes folder" creates and
  shows it). Each needs `/* @theme name */`. They are read when the pane opens
  and on "Reload themes", not watched; a file that cannot be used (no name, a
  built-in's name, over 256 KB) is listed in the pane and announced. Remote
  `@import`s in them are stripped like the built-ins'.
- **gaia fonts**: Lato 400/900 and Roboto Mono 400/700, latin subset, from
  `@fontsource/*` (SIL OFL 1.1, allowed by the owner, D22), embedded as data URIs
  by `markdx/deck/fonts.ts`. Used by the big slide and all exports; thumbnails
  use the system fallback (embedding them 40 times would cost megabytes).
- **Typing on an empty slide**: click it (or focus it and press Enter) and a
  `Text` paragraph is added, selected, ready to be typed over.
- **Audience window**: the presenter's "Open audience window" button opens a
  second window with just the slide, kept in step by the presenter page's own
  script (D23). F toggles its full screen; arrow keys, Page Up/Down, Home, End
  in it move the presenter. Closing the presenter closes it.
- Directive inspector: theme, size (16:9, 4:3), page numbers. Edits front matter
  through `replaceContent`, so each change is one undo step (e2e checks undo).
- Presenter window: current slide, next slide, notes, timer, keys, full screen.
  Its only script has a CSP nonce; deck data is a JSON block.
- Export (main process, `mt::markdx-export-deck`): HTML, PDF (one page per
  slide, tagged), PNG per slide, PPTX (each slide a picture with the slide title
  as alt text; the zip is written by hand, so no new dependency).
- Commands: "Deck: Open presenter view" and four "Deck: Export ..." in the palette.
- Accessibility (R1): region and list roles with names, buttons with names
  ("Go to slide 2: Title"), `aria-current`, live regions for slide changes,
  settings changes and export results, visible focus, forced-colors rules; the
  presenter has a timer role, live status and labelled regions. e2e queries by
  role and name.

### Measured (this machine, macOS, Electron 42; one run each, not a benchmark suite)

- Engine alone, 40 slides, warm: about 6 to 16 ms (unit test asserts under 150 ms).
- Keystroke to updated slide on a 40-slide deck, in the real app: 116 ms
  (`markdx-deck-timing.spec.ts`, includes the 60 ms debounce). Target was 150 ms.
- Visual diff against Marp CLI (opt-in e2e, `MARKDX_MARP_CLI=$(which marp)`),
  share of pixels differing by more than 32/255 in any channel, 3 slides per theme:

  | Theme | Slide 1 | Slide 2 | Slide 3 |
  |---|---|---|---|
  | default | 0.346% | 0.120% | 0.298% |
  | gaia | 2.021% | 1.179% | 0.194% |
  | uncover | 0.421% | 0.105% | 0.523% |
  | paper | 0.322% | 0.088% | 0.173% |
  | ink | 1.224% | 0.547% | 0.290% |

  The test allows 2% (8% for gaia and uncover). These numbers were measured
  **before** the gaia fonts were bundled. gaia's 2.02% on slide 1 is probably the
  font difference, but that is an inference: Marp CLI's browser would not start
  when this was tried again, so it was not re-measured. ink's 1.2% was not
  investigated. (An earlier note said uncover also imports web fonts; it does
  not, it uses system fonts.)

### Phase 2 not finished

- **User themes** are not watched (reload on demand), have no preview of what
  a theme looks like before choosing it, and one fixed folder; no setting to
  point elsewhere.
- **Typing on the slide shows the block as raw Markdown**, not as styled text; a
  click on another block while one is open only closes the first; thumbnails
  and titles update when the block is left; not run with a screen reader (roles and names are
  tested, speech is not).
- **Audience window**: tested with two windows on one display only, not on a
  second monitor; it shows the slide only (no timer, no notes by design); keys
  pressed in it reach the presenter through the main process (tested with an
  injected key, not a physical one). The gaia fonts cover latin text only.
- gaia's Marp CLI comparison needs a re-run (see above).
- Exported PPTX was opened with python-pptx and unzip, **not with PowerPoint,
  Keynote or LibreOffice**. Slides are pictures; text is not editable there.
- HTML export is a scrolling page, no slide-by-slide keyboard navigation.
- Relative image paths in the preview (`<base href="file://...">` in a sandboxed
  frame) are built but **not tested**.
- Only macOS was run. Windows and Linux paths (hidden windows, file URLs with
  drive letters) are untested.
- The presenter was not tried on a second display. English strings only for the
  new text (other locales fall back to English).
- Muya's own selection and `.mu-thematic-break` structure are relied on for the
  caret and slide boundaries; a Muya change to that class name breaks both.

## Phase 3 (notebooks): what exists

**What Notebook means.** A notebook for taking notes: a collection of sections
and pages. (The brief's Phase 3 described runnable cells. I built that first,
you said you meant note-taking, and the runnable work was removed in commit
`3cea5c6a`. It is still in git history on this branch, in `dcd82b36` to
`7650f936`, if it is ever wanted back as a separate feature.)

- **On disk.** A notebook is a folder with `.markdx/notebook.json`. Its
  subfolders are **sections**; the `.md` / `.markdown` files in a section are
  **pages**. Markdown files lying directly in the notebook folder show as a
  "Notes" tab. The manifest only remembers order; names and text are the files,
  so a notebook opens in any editor. A folder of notes you already have can be
  adopted as it is ("Create a notebook in a folder" keeps every file).
- **Screen.** Section tabs along the top, a list of the section's pages on the
  left, the normal editor on the right. A file inside a notebook folder opens in
  Notebook mode by itself.
- **Doing things.** New section, new page, rename, move (left/right, up/down),
  delete (to the system trash, after asking), and search across titles and text
  of the whole notebook. Same actions are in the command palette
  (`Notebook: New page`, `New section`, `Create a notebook in a folder`, `Open a
  notebook folder`).
- **Safety.** Every path is built inside the notebook folder; names with `/ \ :
  * ? " < > |`, a leading dot, a trailing dot, Windows reserved names or over 100
  characters are refused. Nothing is overwritten (`wx` writes, "already exists"
  errors). Deleting goes to the trash. Renaming a page that is open repoints its
  tab, the way MarkText's own sidebar rename does, so saving after a rename
  writes the new file (tested).
- **Screen readers.** Section tabs are a real tab list (arrow keys, Home, End,
  roving focus); the page list is a labelled list with `aria-current="page"`
  on the open page; actions are labelled toolbars; delete asks in an
  `alertdialog` that starts on Cancel; rename opens a labelled field that takes
  focus; every result is spoken through a live region. Selection and the open
  page are shown by weight and a bar, not by colour alone. Roles and names are
  tested; speech is not.

### Phase 3 tested

Unit (15): names, adopting a folder, finding a notebook from any file inside it,
unique names, no overwrite, rename keeping order, case-only rename, move, trash
(not delete), paths that try to leave the notebook, a damaged manifest, a section
called `__proto__`, search. This found one real bug (a move was lost because the
order was re-read from the old file). End to end, in Electron (10): a file in a
notebook opens in Notebook mode on its own section; arrow keys between tabs; a
page opens; new page; rename the open page, then type and save and check the
text landed in the renamed file; a bad name changes nothing; new section then
rename; order of sections and pages and the manifest; search; delete with
confirmation and the trash call; create a notebook from a plain folder without
touching its files.

### Phase 3 not finished

- The page title is its **file name**. The first `# heading` in the file is not
  kept in step with it.
- Two levels only: notebook, sections, pages. Sub-folders inside a section are
  not shown (their files are untouched).
- The list is read when you act and when you open a page. Files added or
  changed **outside the app** appear after the next action or page open; there
  is no folder watcher.
- Deleting the page you are on leaves its tab open (MarkText's usual behaviour
  for a file that disappears) and opens a neighbouring page.
- Notebook mode on a tab is decided once per tab: a notebook created later over
  a folder whose files are already open does not switch those tabs.
- No drag and drop (move buttons instead, for keyboard and screen-reader use).
- English strings only; other languages fall back to English.
- Only macOS was run. The delete test replaces the system trash call (to keep
  the test's folder tidy); the real trash was not exercised in a test.
- Not looked at in a light theme or at narrow window widths.

## Phase 4 (Zotero citations): what exists

- **Syntax.** Pandoc citations: `[@key]`, `[see @a, p. 33; -@b]`. One line only. Not
  inside code, front matter, links (`[@k](url)`, `[@k][ref]`, `[@k]: url`), images, or
  after a backslash. `[me@example.com]` is not a citation.
- **Muya.** A `citation` inline token (`packages/muya/src/inlineRenderer`, rule,
  lexer, renderer, CSS). It keeps the text as typed and styles it as a chip; the
  brackets show while the caret is in it. New `Muya.insertText()` puts text at the caret.
  Pure additions, no existing Muya line changed.
- **Three tiers for the library** (`src/main/markdx/zotero/zotero.ts`), best first:
  1. Better BibTeX: the picker (`/better-bibtex/cayw?format=pandoc&brackets=1`) and its
     export of the whole library (`/better-bibtex/export/library?/1/library.<ext>`,
     tries `bibtex`, `bib`, `json`).
  2. Zotero 7 local API (`/api/users/0/items?format=csljson`, paged by 100).
  3. A `.bib`, `.bibtex`, `.biblatex` or CSL-JSON file named by `bibliography:` in the
     front matter (one, a `[list]` or a `- list`). **A document that names a
     bibliography uses only those files**, as Pandoc does, so its output does not depend
     on what Zotero holds today.
  Only 127.0.0.1 is contacted, with GET only. Each failure says which tier and URL.
- **No Web API tier, so no key and no `keytar` use.** The brief lists three tiers; none
  uses the Zotero Web API. If one is added, its key goes in `keytar`.
- **Formatting.** citeproc-js 2.5.0 (renderer). Built-in styles `apa` (default), `ieee`,
  `chicago-author-date`, English locale; chosen with `csl:` or `citation-style:` in the
  front matter. `p. 33`, `pp.`, `ch.`, `sec.`, `fig.` become locators.
- **BibTeX → CSL-JSON** is a small reader of its own (`src/common/markdx/citations/bibtex.ts`):
  strings, `#`, months, braces, common accents, `and` author lists, particles. A WASM parser
  would have added 8.5 MB.
- **Deck.** Citations in a deck are drawn as the style writes them and the cited works are
  added as References slides after the last slide (split so they fit). The file is not
  changed. The References slides have no source marks, no "add text" button, and a click on
  their thumbnail does not move the caret. While you type on a slide, the block shows the
  raw `[@key]`.
- **Exports.** HTML, PDF, print and print preview write each citation out and list the
  cited works under a "References" heading: one the author already wrote ("References" or
  "Bibliography") gets the list, otherwise a heading is added at the end. The open
  document keeps `[@key]`.
- **Commands (palette):** `Citation: Insert from Zotero` (opens the picker, inserts
  `[@key]` at the caret) and `Citation: Check the reference library` (says which tier
  worked and how many references, or what to fix and what was tried).
- **Messages** appear in a status line (`role="status"`, bottom right, 15 s) and are
  spoken as a live region.
- **Fork URLs (Q4).** Help menu, crash-report issue link, both `package.json` `repository`
  and `homepage` fields (which feed the updater's `app-update.yml`) now point at
  `github.com/Koala-123/markD`. The Twitter and sponsor items were removed.

### Phase 4 tested

- Unit: 31 specs in `markdx-citations.spec.ts` (parsing and its exclusions, BibTeX and
  CSL-JSON, citeproc output for APA, IEEE and Chicago, markup safety, and all three
  tiers against a real local HTTP server and real temp files) plus 5 Muya lexer specs.
  Full desktop suite 890 passed (60 files); full Muya suite 1449 passed (213 files).
- e2e, 6 specs (`markdx-citations.spec.ts`): an HTML export has the citation written out
  and a References list; the deck shows `(Smith & Lee, 2020, p. 12)`
  and a References slide; an unknown key stays as typed and is announced; the References
  slide cannot be typed on; in Doc mode the chip renders and the picker inserts at the
  caret; with the server gone the check says what to do. Run with 21 other e2e (mode switch,
  type-on-slide, export-pdf): 21 of 21 pass, which includes the 4 `export-pdf` specs that
  were stale at baseline (Q5, selector fixed).
- **Not tested: a real Zotero.** None was running on the test machine. Every Zotero
  answer in the tests is a stand-in server written from the documented URLs. The Better
  BibTeX library URL and file extension in particular are written from memory of its docs
  and are tried in three spellings for that reason. Run `Citation: Check the reference
  library` with Zotero open: it prints the URLs it tried.
- Not tested: screen-reader speech, Windows and Linux, a light theme.

### Phase 4 not finished

- **Doc mode** shows `[@key]` as a chip with the source text, not as the style writes it
  (Muya would need the library and a re-draw when it arrives). Decks and HTML, PDF and
  print output are formatted. Word (`.docx`) export goes through Pandoc and is not formatted.
- The References heading is found by pattern, so one inside a code fence would be taken for it.
- Narrative citations (`@key` with no brackets) and a citation split over two lines are
  not recognised.
- `csl:` takes the three built-in ids, not a path to your own `.csl` file.
- Only English locale. APA, IEEE and Chicago author-date only.
- A style that uses footnotes (note styles) is drawn as in-text.
- The library is loaded when a deck with citations is opened or edited and when the
  check command runs; there is no watcher and no automatic refresh when Zotero changes.
  Reload by running the check command.
- Pandoc `suffix` text that is not a recognised locator is passed through as text.
- The CSL style and locale files are CC BY-SA 3.0 data (owner agreed, 2026-12-22); see
  `src/renderer/src/markdx/citations/csl/NOTICE.md`. citeproc-js is `CPAL-1.0 OR
  AGPL-1.0`; markDX elects CPAL-1.0 (owner agreed). The CPAL attribution notice has not
  yet been added to the About dialog: **owner to check what CPAL requires for a desktop
  app before a public release.**
- `MARKDX_ZOTERO_BASE` (loopback only) exists so tests can stand in for Zotero.

## Next

Phase 5 (brand, UI, marketing, NAME_CHECK.md). Before it, the owner should run
`Citation: Check the reference library` against a real Zotero (see Phase 4 tested).

## Decisions

| # | Decision | Why |
|---|---|---|
| D1 | `origin` is treated as upstream; no `upstream` remote added. | `origin` already points at `marktext/marktext`. |
| D2 | Push only to the `fork` remote. Every `gh` command passes `--repo Koala-123/markD`. No pull requests (R2). | `origin` is upstream. A bare `gh pr create` could open a pull request against MarkText itself. |
| D3 | Fork delta is measured against `origin/develop` at `e52106fd`. | `master` is frozen at v0.19.0. |
| D4 | markDX branches are cut from `fix/math-recognition-and-export-compat`, stacked one on the next. | `fork/develop` contains none of the fork's five commits, so cutting from it would drop protected work. Stacking keeps each branch to one phase. |
| D5 | pnpm 10.33.4 is run from a temporary folder; installs use `--frozen-lockfile`. | pnpm is not on `PATH`; the lockfile was hand-edited and must not be re-resolved. |
| D6 | Unit tests are compared with `NODE_OPTIONS=--no-experimental-webstorage`. | Node 26 breaks one protected spec for reasons unrelated to the code. See `BASELINE.md`. |
| D7 | Work proceeds on the current base (upstream as of `e52106fd`). No upstream merge. | A merge would rewrite protected files. That is the owner's call: see Q1. |
| D8 | The app name is set with `"productName": "markDX"` in `packages/desktop/package.json`. | Electron prefers it over `name`, in dev and packaged builds alike, so the package can stay `marktext` (an identifier) while the user-data folder becomes `markDX`. |
| D9 | The product name is decided in one place: `scripts/markdx-rebrand.ts`. | A later rename is two constants and a re-run. It also lets the rename be replayed on a new base if Q1 is answered "sync first". |
| D10 | The settings migration copies `preferences.json`, `keybindings.json`, `recently-used-documents.json` and `themes/` only. | `dataCenter.json` stores absolute paths into the old folder; copying it would make markDX save pasted images into MarkText's folder. Caches are not safe to copy. |
| D11 | The rename also covers the `description` values in `src/main/preferences/schema.json`, although the brief lists only `.ts`, `.vue` and `index.html`. | They are the fallback text shown by the preferences search box, so they are user-visible. |
| D12 | Repository, help, sponsor and documentation URLs were left pointing at MarkText. | The brief says not to rename repository URLs. The consequences are in Q4. |
| D13 | The migration code under `src/main/markdx/` is excluded from the rename script. | It names the old app on purpose. |
| D14 | The migration runs after the command line is parsed, and only when no `--user-data-dir` is in effect. | Dev mode and portable mode pick their profile inside `cli()`, not on the command line. One source of truth. |
| D15 | Migrated preferences are checked key by key against a scratch electron-store that uses the real schema; rejected keys are dropped. | Upstream's newer schema allows values this build rejects, and one rejected value makes electron-store throw at startup. Using the real loader as the judge needs no new dependency. |
| D16 | The migration makes exactly one attempt (the marker is written before copying) and copies symlinks as real files. | A retry would run against a profile the app has since filled with defaults. A recreated symlink would leave both apps writing one file. |
| D17 | `deb.packageName` and `rpm.packageName` are set to `markdx` in `electron-builder.yml`. | fpm names packages after `package.json` `name`, which stays `marktext`; a markDX package would otherwise replace an installed MarkText. |
| D18 | Deck thumbnails are `<iframe sandbox="">` with no flags. The big slide is `sandbox="allow-scripts"` and runs one fixed script, admitted by SHA-256 in both the frame's CSP and the app's (`index.html`), because a `srcdoc` frame inherits the app CSP. | Typing on the slide needs code inside the frame, and the frame cannot be reached from outside. The script is fixed text that only uses `postMessage`; a deck cannot add markup (raw HTML is escaped), so it cannot add a script. A unit test fails if the script and the two hashes drift apart. |
| D19 | Directive edits go through `muya.replaceContent` via a `markdx:replace-markdown` bus event (8 lines added to `editor.vue`). | The only existing path that records one undo step for a text change. |
| D20 | One hidden window serves a whole export. | A window per slide made capture fail with `UnknownVizError` after a few exports in one session (seen in testing). |
| D21 | PNG-decoding for the visual diff happens in the page (canvas), not with `nativeImage`. | `nativeImage` decoding took the app down on one slide. |
| D22 | SIL OFL 1.1 is an allowed licence, for bundled fonts (owner, 2026-12-22). | gaia's Lato and Roboto Mono are OFL. It lets an app embed fonts; the licence check's list and `THIRD-PARTY-LICENSES.txt` were updated. |
| D23 | The audience window is opened by the presenter page (`window.open` by name) and filled by that page's script; the main process only allows that one window and forwards its keys with fixed strings. | A preload for the presenter would mean a second preload entry in the build config. The cost: the two windows only work together while the presenter page is alive, which is the only time they are wanted. |
| D24 | "Notebook" means a note-taking notebook of sections and pages, stored as a folder of Markdown files. The runnable-cell notebook (Pyodide, Jupyter, .ipynb) was removed. | Owner, 2026-12-22. Files stay readable anywhere; no database; no lock-in. The MPL-2.0 allowance for Pyodide was removed again with it (OFL-1.1 for fonts stays). |
| D25 | A file inside a notebook folder opens in Notebook mode; changing mode by hand still wins. | A page opened from the list must keep the notebook around it, and "mode" is per tab. |
| D26 | Pages are renamed on disk first, then open tabs are repointed with the editor store's `RENAME_IF_NEEDED`. | It is the same path MarkText's sidebar rename takes, so history, text and later saves follow the file. |
| D27 | A document that names `bibliography:` reads only those files; with none named, live Zotero is used. | Pandoc behaviour: output must not depend on what the library holds today. |
| D28 | citeproc-js is used under CPAL-1.0 and the CSL styles are bundled unmodified under CC BY-SA 3.0 (owner, 2026-12-22). | The brief names citeproc-js; neither licence was on the allowed list. |
| D29 | BibTeX is read by a small parser in the repo, not a library. | The maintained parser is WASM at 8.5 MB. |
| D30 | Q3: the real `appId` is decided at release. Q4: links and updater point at the fork. Q5: the stale `export-pdf` selector was fixed. | Owner, 2026-12-22. |

## Open questions for the owner

**Q1. Sync with upstream before the Muya-heavy phases?** *Answered 2026-12-22: stay on this base, no sync.*
Upstream `develop` is 430 commits ahead (0.24.0-dev) and has restructured Muya's
inline renderer: `rules.ts`, `lexer.ts` and `renderer/inlineMath.ts`, which carry the
fork's math fixes, no longer exist there. A trial merge reports 20 conflicts.

- *Option A, stay on this base.* Nothing protected is touched. But Phase 3 (cell
  block) and Phase 4 (citation inline token) would be written against a Muya
  structure upstream has already replaced, so a later sync means re-doing them.
- *Option B, sync first (recommended before Phase 3).* One dedicated branch that
  merges `origin/develop` and re-applies the math fixes to the new structure, with
  the fork's own tests as the acceptance check. It touches protected files, so it
  needs the owner's go-ahead and review.

Phases 0 to 2 are mostly new files and a scripted rename, so they carry over to
either base. **Phases 3 and 4 wait for this answer.**

**Q2. Unit tests on Node 26.** One protected spec fails only because of Node 26.
Options: run tests on Node 22 or 24 as CI does, or add
`NODE_OPTIONS=--no-experimental-webstorage` to the `test:unit` script. Not changed
without a decision; recommended: the script flag, a one-line edit to
`packages/desktop/package.json`.

**Q3. Real `appId`. ANSWERED: decide at release.** Placeholder stays until then.

**Q3 (original text).** Phase 0 uses the placeholder `com.markdx.app` (in
`electron-builder.yml`, the Windows AppUserModelID and the Linux appdata id). The
owner needs to choose the real one before any signed or published build.

**Q4. ANSWERED: point at the fork (`github.com/Koala-123/markD`).** Done: Help menu
links, `GITHUB_REPO_URL` (crash-report issues) and both `package.json` `repository`/`homepage`
fields, which also feed the updater's `app-update.yml`. The Twitter and sponsor items were
removed because the fork has neither. `marktext.me/docs` links are unchanged (the editing
docs are still upstream's). The updater cache folder name and Linux appdata file are not changed.

**Q4 (original text).** Left alone because the brief
says not to rename repository URLs, but three of them now mislead:

- "Support markDX" in the Help menu opens MarkText's sponsor page.
- "Report issue", "Discussions" and the documentation links send markDX users to
  MarkText's maintainers.
- The crash dialog's Report button opens a new issue on MarkText's tracker.
- "Check for Updates" uses `electron-updater`. If a build is ever published with
  the upstream `repository` field, markDX could offer MarkText releases as its own
  updates. Its download cache folder is also still named `marktext-updater`.
- The Linux appdata file keeps MarkText's homepage, bug tracker, screenshots and
  release history.

Recommended: point Help and issue links at the fork, and hide "Check for Updates"
until markDX has its own release feed. Needs the owner's URLs.

**Q5. ANSWERED: fix the selector. Done** (`.button-primary` is now `.last()`; not re-run
yet, see Phase 4 test pass).

**Q5 (original text).**  `test/e2e/export-pdf.spec.ts` fails 4
tests at baseline. Its selector `.print-settings-dialog .button-primary` now
matches two buttons, Preview and Export, since the fork added Preview. The test is
plainly stale rather than the feature broken. Not edited. Recommended one-line fix:
select the Export button by its text or as the last `.button-primary`.

## Things to remember

- **CI on the fork runs only on pull requests** (`lint`, `test`, `e2e`, licence
  validation, and packaging builds for Linux, macOS and Windows). With no PRs (R2)
  nothing runs automatically, so every check is run locally. The one CI run that
  exists, on PR #1, showed: lint, unit tests (Node 22.21.1, 51 files) and licence
  validation pass, and all five packaging builds succeed. That is the only
  evidence that the Windows and Linux packaging changes build.

- The fork is public. Anything pushed is visible.
- `CLAUDE.md` is stale in places (website stack, marked version). Trust the code.
- Never run `pnpm format`, `eslint --fix` or any formatter across the repo.
- Launching the app creates `~/Library/Application Support/markDX`. Electron does
  that itself before any app code runs, even with `--user-data-dir`. Test launches
  use a temporary profile, and the migration is tested against a fake home folder
  (`CFFIXED_USER_HOME`), never the real one.
- Linux and Windows packaging changes (desktop entry, NSIS script, `.ico`,
  `.deb`/`.rpm` names) have not been run on those systems. The macOS bundle has:
  `electron-builder --mac --dir` produces `markDX.app` and it launches.
- After pulling a branch that changes locale files, run `pnpm minify-locales`.
  Dev builds read the git-ignored `*.min.json`, so stale ones still say MarkText
  in the application menu.
- Running e2e and then lint fails lint on `packages/desktop/test-results/.last-run.json`:
  the root ESLint config ignores `test-results/` only at the repo root. Delete the
  folder before linting. (`eslint.config.js` is protected; not changed.)
