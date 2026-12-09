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

  it('marks the line that says the diff was cut, and keeps its whole text', () => {
    const parsed = parseDiff('--- a/P.md\n+++ b/P.md\n+new\n… 40 more lines not shown')
    expect(parsed.lines.at(-1)).toEqual({ kind: 'cut', text: '… 40 more lines not shown' })
  })
})
