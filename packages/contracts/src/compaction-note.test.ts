import { describe, expect, it } from 'vitest'
import { compactionNote } from './compaction-note.js'

const base = {
  turnId: 't',
  seq: 1,
  ts: '2026-12-09T10:00:00.000Z',
  type: 'context.compacted' as const,
  numCtx: 4096,
  tokensBefore: 2868,
  tokensAfter: 817,
}

describe('compactionNote', () => {
  it('names the summarized turns and the sizes', () => {
    expect(compactionNote({ ...base, condensedToolOutputs: 0, turnsFrom: 1, turnsTo: 54 })).toBe(
      'Context compacted: turns 1–54 summarized (2868 → 817 of 4096 tokens).',
    )
  })

  it('mentions condensed tool output, alone or with a summary', () => {
    expect(compactionNote({ ...base, condensedToolOutputs: 3 })).toBe(
      'Context compacted: 3 old tool outputs condensed (2868 → 817 of 4096 tokens).',
    )
    const both = compactionNote({ ...base, condensedToolOutputs: 2, turnsFrom: 1, turnsTo: 9 })
    expect(both).toContain('turns 1–9 summarized, 2 old tool outputs condensed')
  })
})
