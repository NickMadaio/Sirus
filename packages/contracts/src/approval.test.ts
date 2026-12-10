import { describe, expect, it } from 'vitest'
import {
  ApprovalRequestSchema,
  ApprovalVerdictSchema,
  resolveApproval,
  withoutDiffs,
  MAX_DIFF_CHARS,
  type ApprovalRequest,
  type ApprovalVerdict,
} from './approval.js'
import { isSirusError } from './errors.js'

const request: ApprovalRequest = {
  id: 'appr_1',
  title: 'Delete 3 files in Downloads?',
  summary: 'Permission requested',
  items: [
    { id: 'i1', label: 'report-old.pdf', risk: 'medium' },
    { id: 'i2', label: 'scan (1).png', detail: '2.1 MB', risk: 'medium' },
    { id: 'i3', label: 'notes.txt', risk: 'high' },
  ],
  options: ['once', 'chat', 'always'],
}

function verdict(patch: Partial<ApprovalVerdict>): ApprovalVerdict {
  return {
    requestId: 'appr_1',
    decision: 'approve_all',
    itemVerdicts: [],
    source: 'user',
    ...patch,
  }
}

function codeOf(run: () => unknown): string | undefined {
  try {
    run()
  } catch (error) {
    return isSirusError(error) ? error.code : 'not-sirus'
  }
  return undefined
}

describe('ApprovalRequestSchema', () => {
  it('accepts a card with items and scope options', () => {
    expect(ApprovalRequestSchema.parse(request)).toEqual(request)
  })

  it.each([
    ['no items', { items: [] }],
    ['duplicate item ids', { items: [request.items[0], request.items[0]] }],
    ['unknown risk', { items: [{ id: 'i1', label: 'x', risk: 'extreme' }] }],
    ['empty options', { options: [] }],
    ['unknown scope', { options: ['forever'] }],
  ])('rejects %s', (_label, patch) => {
    expect(ApprovalRequestSchema.safeParse({ ...request, ...patch }).success).toBe(false)
  })
})

describe('ApprovalVerdictSchema', () => {
  it.each([
    verdict({}),
    verdict({ decision: 'deny_all', note: 'not now' }),
    verdict({
      decision: 'partial',
      scope: 'once',
      itemVerdicts: [
        { itemId: 'i1', approved: true },
        { itemId: 'i3', approved: false },
      ],
    }),
  ])('accepts a $decision verdict', (value) => {
    expect(ApprovalVerdictSchema.parse(value)).toEqual(value)
  })

  it.each([
    ['a non-user source', { source: 'page' }],
    ['approve_all with a denial', { itemVerdicts: [{ itemId: 'i1', approved: false }] }],
    [
      'deny_all with an approval',
      { decision: 'deny_all', itemVerdicts: [{ itemId: 'i1', approved: true }] },
    ],
    [
      'partial with no approval',
      { decision: 'partial', itemVerdicts: [{ itemId: 'i1', approved: false }] },
    ],
    [
      'duplicate item verdicts',
      {
        decision: 'partial',
        itemVerdicts: [
          { itemId: 'i1', approved: true },
          { itemId: 'i1', approved: false },
        ],
      },
    ],
  ])('rejects %s', (_label, patch) => {
    expect(ApprovalVerdictSchema.safeParse({ ...verdict({}), ...patch }).success).toBe(false)
  })
})

describe('resolveApproval', () => {
  it('approves every item for approve_all', () => {
    expect(resolveApproval(request, verdict({}))).toEqual(['i1', 'i2', 'i3'])
  })

  it('approves nothing for deny_all', () => {
    expect(resolveApproval(request, verdict({ decision: 'deny_all' }))).toEqual([])
  })

  it('treats items a partial verdict leaves out as denied', () => {
    const partial = verdict({
      decision: 'partial',
      itemVerdicts: [
        { itemId: 'i3', approved: true },
        { itemId: 'i1', approved: false },
      ],
    })
    expect(resolveApproval(request, partial)).toEqual(['i3'])
  })

  it('rejects a verdict for another request', () => {
    expect(codeOf(() => resolveApproval(request, verdict({ requestId: 'appr_2' })))).toBe(
      'validation',
    )
  })

  it('rejects verdicts for unknown items', () => {
    const stray = verdict({ decision: 'partial', itemVerdicts: [{ itemId: 'i9', approved: true }] })
    expect(codeOf(() => resolveApproval(request, stray))).toBe('validation')
  })

  it('re-validates the verdict so untyped input cannot approve', () => {
    const forged = { ...verdict({}), source: 'tool' } as unknown as ApprovalVerdict
    expect(codeOf(() => resolveApproval(request, forged))).toBe('validation')
  })
})

describe('diffs on a card', () => {
  const withDiff: ApprovalRequest = {
    ...request,
    items: [{ id: 'i1', label: 'note', risk: 'medium', diff: '--- a/n\n+++ b/n\n+hi' }],
  }

  it('allows a diff as long as the longest note update', () => {
    expect(MAX_DIFF_CHARS).toBeGreaterThanOrEqual(100_000)
    const long = { ...withDiff.items[0], diff: 'x'.repeat(MAX_DIFF_CHARS) }
    expect(ApprovalRequestSchema.safeParse({ ...withDiff, items: [long] }).success).toBe(true)
    const tooLong = { ...withDiff.items[0], diff: 'x'.repeat(MAX_DIFF_CHARS + 1) }
    expect(ApprovalRequestSchema.safeParse({ ...withDiff, items: [tooLong] }).success).toBe(false)
  })

  it('drops the diffs for storage and leaves the rest alone', () => {
    const saved = withoutDiffs(withDiff)
    expect(saved.items[0]).toEqual({ id: 'i1', label: 'note', risk: 'medium' })
    expect(withDiff.items[0]?.diff).toBeDefined()
    expect(withoutDiffs(request)).toBe(request)
  })
})
