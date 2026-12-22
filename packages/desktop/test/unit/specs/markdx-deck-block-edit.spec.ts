import { describe, expect, it } from 'vitest'
import { appendBlock, blockText, spliceBlock } from '@/markdx/deck/blockEdit'
import { renderDeck, stripSourceMarks } from '@/markdx/deck/render'

const DECK = ['---', 'marp: true', '---', '', '# Hi', '', 'a *b*', 'c', '', '- x', '- y', '', '---', '', '> q', '', '```js', 'z', '```', ''].join('\n')

describe('slide blocks and their source lines', () => {
  it('marks each top-level block with the lines it came from', () => {
    const { slides } = renderDeck(DECK)
    expect(slides[0]).toContain('<h1 id="hi" data-src="4,5">')
    expect(slides[0]).toContain('<p data-src="6,8">')
    expect(slides[0]).toContain('<ul data-src="9,11">')
    expect(slides[1]).toContain('<blockquote data-src="14,15">')
    expect(slides[1]).toMatch(/<code[^>]* data-src="16,19"/)
    // The front matter is not a block of any slide.
    expect(slides[0]).not.toContain('data-src="0,')
  })

  it('does not mark the paragraph inside a list item or quote', () => {
    const { slides } = renderDeck(DECK)
    expect(slides[0].match(/data-src=/g)).toHaveLength(3)
    expect(slides[1].match(/data-src=/g)).toHaveLength(2)
  })

  it('strips the marks for anything that leaves the editor', () => {
    const { slides } = renderDeck(DECK)
    expect(stripSourceMarks(slides[0])).not.toContain('data-src')
    expect(stripSourceMarks(slides[0])).toContain('<h1 id="hi">')
  })

  it('reads and replaces a block by its lines, and reports the new end', () => {
    expect(blockText(DECK, 6, 8)).toBe('a *b*\nc')
    const next = spliceBlock(DECK, 6, 8, 'one\ntwo\nthree')
    expect(next.end).toBe(9)
    expect(blockText(next.markdown, 6, next.end)).toBe('one\ntwo\nthree')
    // Lines after the block are untouched, and a second edit uses the new end.
    expect(next.markdown.split('\n')[9]).toBe('')
    expect(next.markdown.split('\n')[10]).toBe('- x')
    const again = spliceBlock(next.markdown, 6, next.end, 'one')
    expect(again.markdown).toBe(spliceBlock(DECK, 6, 8, 'one').markdown)
  })

  it('leaves an emptied block as one blank line, not a hole', () => {
    const next = spliceBlock(DECK, 4, 5, '')
    expect(next.end).toBe(5)
    expect(next.markdown.split('\n').length).toBe(DECK.split('\n').length)
  })

  it('adds a paragraph to an empty slide with a blank line on each side', () => {
    const doc = ['---', 'marp: true', '---', '', '# One', '', '---', '', '---', '', '# Three', ''].join('\n')
    // The second slide is empty: it starts on line 6 and the next `---` is line 8.
    const added = appendBlock(doc, 8)
    expect(added.markdown.split('\n').slice(6, 12)).toEqual(['---', '', 'Text', '', '---', ''])
    expect(blockText(added.markdown, added.start, added.end)).toBe('Text')
    // The new line is a paragraph, not the text of a heading above `---`.
    expect(renderDeck(added.markdown).slides[1]).toContain('<p data-src=')
  })

  it('adds to the last slide, and to a deck that has only front matter', () => {
    const last = appendBlock(['---', 'marp: true', '---', '', '# One', '', '---', ''].join('\n'), 8)
    expect(last.markdown).toBe(['---', 'marp: true', '---', '', '# One', '', '---', '', 'Text', ''].join('\n'))
    const only = appendBlock('---\nmarp: true\n---\n', 4)
    expect(only.markdown).toBe('---\nmarp: true\n---\n\nText\n')
    expect(renderDeck(only.markdown).slides[0]).toContain('Text')
  })
})
