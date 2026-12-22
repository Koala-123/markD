import { Marp } from '@marp-team/marp-core'
import { GAIA_FONT_CSS } from './fonts'
import { INK_THEME, PAPER_THEME } from './themes'

export interface RenderedDeck {
  /** One self-contained `<svg>` per slide. */
  slides: string[]
  /** Theme CSS for all slides. */
  css: string
  /**
   * Embedded fonts the theme needs. Kept apart from `css` because they are
   * large: the big slide and exports include them, forty thumbnails do not.
   */
  fonts: string
  /** Speaker notes, from `<!-- ... -->` comments, per slide. */
  notes: string[][]
  /**
   * Zero-based editor line where each slide starts. A slide after the first
   * starts on its `---` line.
   */
  slideStartLines: number[]
}

// markdown-it ships no types here; only the fields that are read are named.
interface MarkToken {
  type: string
  level: number
  nesting: number
  map: [number, number] | null
  attrSet: (name: string, value: string) => void
}

export interface ThemeProblem {
  file: string
  message: string
}

// Themes the user keeps in their own folder. Marp wants `/* @theme name */` in
// each; a file without it is reported, not guessed at.
let userThemeFiles: Array<{ file: string; css: string }> = []
let userThemeNames: string[] = []

// Raw HTML in a document is escaped, never rendered: a deck is content, and
// code inside it only runs after the trust gate (Phase 3). `script: false`
// leaves out Marp's browser polyfill, which would be a script in the frame.
const createMarp = (problems?: ThemeProblem[]): Marp => {
  const marp = new Marp({ html: false, script: false })
  marp.themeSet.add(PAPER_THEME)
  marp.themeSet.add(INK_THEME)
  userThemeNames = []
  for (const { file, css } of userThemeFiles) {
    try {
      // Replacing a built-in would change every deck that names it.
      const wanted = /@theme\s+([^\s*]+)/.exec(css)?.[1]
      if (wanted && (DECK_THEMES as readonly string[]).includes(wanted)) {
        throw new Error(`"${wanted}" is a built-in theme name`)
      }
      userThemeNames.push(marp.themeSet.add(css).name)
    } catch (error) {
      problems?.push({ file, message: (error as Error).message })
    }
  }
  // Marks each top-level block of a slide with the source lines it came from
  // (`data-src="start,end"`, zero-based, end exclusive), so a click on the
  // slide can find the Markdown to edit. Runs last, after Marpit has wrapped
  // the slides, so the levels below are final.
  marp.markdown.core.ruler.push('markdx_source', (state: { tokens: MarkToken[]; src: string }) => {
    const lines = state.src.split('\n')
    let blockLevel = -1
    for (const token of state.tokens) {
      if (token.type === 'marpit_slide_open') blockLevel = token.level + 1
      else if (token.level === blockLevel && token.map && token.nesting !== -1 && token.type !== 'front_matter') {
        // A list's range runs on over the blank lines after it.
        let end = token.map[1]
        while (end - 1 > token.map[0] && !lines[end - 1]?.trim()) end--
        token.attrSet('data-src', `${token.map[0]},${end}`)
      }
    }
  })
  return marp
}

// Marp's gaia theme @imports its web fonts from a CDN. markDX is local-first:
// a deck must not make a network request just by being opened, and a pending
// blocked import made hidden-window capture fail. The import is removed and
// the same fonts are embedded instead (see fonts.ts).
export const stripRemoteImports = (css: string): string =>
  css.replace(/@import\s+(?:url\(\s*)?["']?https?:[^;]*;/g, '')

let sharedMarp: Marp | undefined

export const DECK_THEMES = ['default', 'gaia', 'uncover', 'paper', 'ink'] as const

/** Built-in theme names followed by the user's own. */
export const deckThemeNames = (): string[] => [...DECK_THEMES, ...userThemeNames]

/** Replaces the user's themes. Returns the files that could not be used. */
export const setUserThemes = (files: Array<{ file: string; css: string }>): ThemeProblem[] => {
  userThemeFiles = files
  const problems: ThemeProblem[] = []
  sharedMarp = createMarp(problems)
  return problems
}

/**
 * Renders Markdown as slides. Pure and synchronous; ~16 ms for 40 slides.
 * Slides that start at `generatedFromLine` or later were added by the app (the
 * References), so they carry no source marks and cannot be typed on.
 */
export const renderDeck = (markdown: string, generatedFromLine?: number): RenderedDeck => {
  const marp = (sharedMarp ??= createMarp())
  const { html, css, comments } = marp.render(markdown, { htmlAsArray: true })
  // markdown-it ships no types here; only these two token fields are read.
  const tokens = marp.markdown.parse(markdown, {}) as Array<{ type: string; map: [number, number] | null }>
  const slideStartLines = tokens
    .filter((token) => token.type === 'marpit_slide_open')
    .map((token) => token.map?.[0] ?? 0)
  const fonts = /@import[^;]*fonts\.bunny\.net/.test(css) ? GAIA_FONT_CSS : ''
  const slides =
    generatedFromLine === undefined
      ? html
      : html.map((slide, index) =>
        slideStartLines[index] >= generatedFromLine
          ? slide.replace(/ data-src="\d+,\d+"/g, '').replace('<section', '<section data-generated="references"')
          : slide
      )
  return { slides, css: stripRemoteImports(css), fonts, notes: comments, slideStartLines }
}

/** Removes the source marks, for output that leaves the editor (export, presenter). */
export const stripSourceMarks = (html: string): string => html.replace(/ data-src="\d+,\d+"/g, '')

/** Index of the slide that contains the zero-based editor line. */
export const slideIndexAtLine = (slideStartLines: number[], line: number): number => {
  let found = 0
  slideStartLines.forEach((start, index) => {
    if (start <= line) found = index
  })
  return found
}
