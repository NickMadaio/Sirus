import { MAX_DIFF_CHARS } from '@sirus/contracts'
import { describe, expect, it } from 'vitest'
import { capDiff } from './diff-cap.js'

describe('capDiff', () => {
  it('returns a diff that fits unchanged', () => {
    expect(capDiff('+a\n+b')).toBe('+a\n+b')
  })

  it('fits the longest update_note content with its lines marked', () => {
    const lines = Array.from({ length: 50_000 / 40 }, () => `+${'y'.repeat(38)}`).join('\n')
    expect(lines.length).toBeLessThan(MAX_DIFF_CHARS)
    expect(capDiff(lines)).toBe(lines)
  })

  it('cuts at a line and says how many lines are not shown', () => {
    const diff = Array.from({ length: 100 }, (_, i) => `+line ${String(i)}`).join('\n')
    const cut = capDiff(diff, 300)
    expect(cut.length).toBeLessThanOrEqual(300)
    expect(cut).toMatch(/\n… \d+ more lines not shown$/)
    const shown = cut.split('\n').length - 1
    expect(cut).toContain(`… ${String(100 - shown)} more lines not shown`)
  })

  it('uses the singular for one line', () => {
    const cut = capDiff(`${'x'.repeat(100)}\n${'y'.repeat(100)}`, 200)
    expect(cut).toContain('1 more line not shown')
  })

  it('still cuts a single endless line', () => {
    const cut = capDiff('x'.repeat(1000), 300)
    expect(cut.length).toBeLessThanOrEqual(300)
    expect(cut).toContain('not shown')
  })
})
