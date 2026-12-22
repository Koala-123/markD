import { createHash } from 'crypto'
import fs from 'fs'
import path from 'path'
import { describe, expect, it } from 'vitest'
import { EDIT_SCRIPT, EDIT_SCRIPT_SHA256, buildSlideFrame } from '@/markdx/deck/frame'

const css = { css: '' }

describe('the editable slide frame', () => {
  it('names the hash of its script, and the app CSP allows exactly that hash', () => {
    const hash = 'sha256-' + createHash('sha256').update(EDIT_SCRIPT).digest('base64')
    expect(EDIT_SCRIPT_SHA256).toBe(hash)
    const html = fs.readFileSync(path.resolve(__dirname, '../../../src/renderer/index.html'), 'utf8')
    expect(html).toContain(`script-src 'self' '${hash}';`)
  })

  it('has no script at all unless the slide is meant to be typed on', () => {
    expect(buildSlideFrame(css, '<svg></svg>', '')).not.toContain('<script')
    expect(buildSlideFrame(css, '<svg></svg>', '')).not.toContain('script-src')
  })

  it('carries one script, by hash, and escapes the labels', () => {
    const html = buildSlideFrame(css, '<svg></svg>', '', { block: 'a"><script>x</script>', editing: 'e', empty: 'm' })
    expect(html.match(/<script/g)).toHaveLength(1)
    expect(html).toContain(`script-src '${EDIT_SCRIPT_SHA256}'`)
    expect(html).toContain('data-block-label="a&quot;>&lt;script>')
  })
})
