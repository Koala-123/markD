// Finds Pandoc citations (`[@smith2020]`, `[see @a, p. 3; -@b]`) in Markdown.
// Pure and synchronous: Muya's lexer, the deck renderer and the tests share it.

export interface CiteItem {
  key: string
  /** Text before the key inside the brackets ("see"). */
  prefix: string
  /** Text after the key ("p. 33", "and following"). */
  suffix: string
  /** `-@key`: the author is left out of the in-text form. */
  suppressAuthor: boolean
}

export interface CiteCluster {
  /** Offsets in the text searched; `end` is exclusive. */
  start: number
  end: number
  raw: string
  items: CiteItem[]
}

// A key starts with a letter, digit or underscore and may contain internal
// punctuation, but cannot end on it ("@smith." is the key "smith" and a full stop).
const KEY = '[\\p{L}\\p{N}_](?:[\\p{L}\\p{N}_:.#$%&\\-+?<>~/]*[\\p{L}\\p{N}_])?'
const ITEM = new RegExp(`(^|[^\\p{L}\\p{N}_])(-?)@(${KEY})`, 'u')

// One line only: a cluster that wraps over lines is left as text (see PROGRESS).
const CLUSTER = /\[([^[\]\n]*@[^[\]\n]*)\]/g

const parseItem = (part: string): CiteItem | undefined => {
  const match = ITEM.exec(part)
  if (!match) return undefined
  const before = part.slice(0, match.index + match[1].length).trim()
  const after = part.slice(match.index + match[0].length).replace(/^\s*,/, '').trim()
  return { key: match[3], prefix: before, suffix: after, suppressAuthor: match[2] === '-' }
}

export const parseCluster = (inner: string): CiteItem[] | undefined => {
  const items: CiteItem[] = []
  for (const part of inner.split(';')) {
    const item = parseItem(part)
    // One part without a key means this is not a citation, e.g. an e-mail in brackets.
    if (!item) return undefined
    items.push(item)
  }
  return items
}

// Character ranges where `[@x]` is code or metadata, not a citation.
const codeRanges = (text: string): Array<[number, number]> => {
  const ranges: Array<[number, number]> = []
  const front = /^\uFEFF?---[ \t]*\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/.exec(text)
  if (front) ranges.push([0, front[0].length])
  let offset = 0
  let fence: { marker: string; start: number } | undefined
  for (const line of text.split('\n')) {
    const mark = /^ {0,3}(`{3,}|~{3,})/.exec(line)
    if (!fence && mark) fence = { marker: mark[1], start: offset }
    else if (fence && mark && mark[1][0] === fence.marker[0] && mark[1].length >= fence.marker.length) {
      ranges.push([fence.start, offset + line.length])
      fence = undefined
    } else if (!fence) {
      // Inline code, per line: a run of backticks closes on a run of the same length.
      const code = /(`+)(?!`)[\s\S]*?[^`]\1(?!`)/g
      for (let hit = code.exec(line); hit; hit = code.exec(line)) {
        ranges.push([offset + hit.index, offset + hit.index + hit[0].length])
      }
    }
    offset += line.length + 1
  }
  if (fence) ranges.push([fence.start, text.length])
  return ranges
}

/** Every citation cluster in `text`, in order, outside code and front matter. */
export const findCitations = (text: string): CiteCluster[] => {
  if (!text.includes('@')) return []
  const skip = codeRanges(text)
  const found: CiteCluster[] = []
  CLUSTER.lastIndex = 0
  for (let hit = CLUSTER.exec(text); hit; hit = CLUSTER.exec(text)) {
    const start = hit.index
    const end = start + hit[0].length
    if (skip.some(([from, to]) => start >= from && start < to)) continue
    // `![@x](…)`, `[@x](url)`, `[@x][ref]`, `[@x]: url` and `\[@x]` are not citations.
    if (text[start - 1] === '!' || text[start - 1] === '\\') continue
    if (/^[([:]/.test(text.slice(end, end + 1))) continue
    const items = parseCluster(hit[1])
    if (items) found.push({ start, end, raw: hit[0], items })
  }
  return found
}
