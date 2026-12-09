import { describe, expect, it } from 'vitest'
import { diffStats, unifiedDiff } from './diff.js'

describe('unifiedDiff', () => {
  it('is empty when nothing changed', () => {
    expect(unifiedDiff('f', 'a\nb\n', 'a\nb\n')).toBe('')
  })

  it('shows one hunk with context', () => {
    const diff = unifiedDiff('f.txt', 'a\nb\nc\nd\n', 'a\nB\nc\nd\n')
    expect(diff).toBe('--- a/f.txt\n+++ b/f.txt\n@@ -1,4 +1,4 @@\n a\n-b\n+B\n c\n d')
  })

  it('splits distant changes into separate hunks', () => {
    const before = Array.from({ length: 20 }, (_, i) => `line${i}`).join('\n')
    const after = before.replace('line1', 'ONE').replace('line18', 'EIGHTEEN')
    expect(unifiedDiff('f', before, after).match(/^@@/gm)).toHaveLength(2)
  })

  it('handles creation, deletion and counts', () => {
    expect(unifiedDiff('f', '', 'x\n')).toContain('+x')
    expect(unifiedDiff('f', 'x\n', '')).toContain('-x')
    expect(diffStats('a\nb\n', 'a\nc\nd\n')).toEqual({ added: 2, removed: 1 })
  })

  it('falls back to a whole replacement for huge middles', () => {
    const big = (tag: string): string =>
      Array.from({ length: 2500 }, (_, i) => `${tag}${i}`).join('\n')
    expect(diffStats(big('a'), big('b'))).toEqual({ added: 2500, removed: 2500 })
  })
})
