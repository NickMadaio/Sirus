import { describe, expect, it } from 'vitest'
import { parseDiff } from './diff-lines.js'

describe('parseDiff', () => {
  it('reads the title and tags each line', () => {
    const parsed = parseDiff('--- a/P.md\n+++ b/P.md\n ## Status\n-old\n+new\n...\n tail')
    expect(parsed.title).toBe('P.md')
    expect(parsed.lines).toEqual([
      { kind: 'ctx', text: '## Status' },
      { kind: 'del', text: 'old' },
      { kind: 'add', text: 'new' },
      { kind: 'gap', text: '' },
      { kind: 'ctx', text: 'tail' },
    ])
  })

  it('copes with text that has no header', () => {
    expect(parseDiff('+x')).toEqual({ title: '', lines: [{ kind: 'add', text: 'x' }] })
  })
})
