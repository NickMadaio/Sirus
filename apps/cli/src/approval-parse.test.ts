import type { ApprovalRequest } from '@sirus/contracts'
import { describe, expect, it } from 'vitest'
import { denyAll, parseApproval } from './approval-parse.js'

const request: ApprovalRequest = {
  id: 'approval_1',
  title: 'Allow 3 actions?',
  summary: '',
  items: [
    { id: 'a', label: 'one', risk: 'low' },
    { id: 'b', label: 'two', risk: 'medium' },
    { id: 'c', label: 'three', risk: 'high' },
  ],
}

function approved(text: string): readonly string[] | 'unclear' {
  const parsed = parseApproval(request, text)
  if (parsed.kind === 'unclear') return 'unclear'
  return parsed.verdict.itemVerdicts.filter((i) => i.approved).map((i) => i.itemId)
}

describe('parseApproval', () => {
  it.each(['y', 'Yes', 'yes all', 'ok', 'sure, go ahead', 'approve all', 'all'])(
    'reads %j as approve all',
    (text) => {
      expect(approved(text)).toEqual(['a', 'b', 'c'])
      const parsed = parseApproval(request, text)
      expect(parsed.kind === 'verdict' && parsed.verdict.decision).toBe('approve_all')
    },
  )

  it.each(['n', 'No', 'nope', 'none', 'deny all', 'no thanks'])('reads %j as deny all', (text) => {
    const parsed = parseApproval(request, text)
    expect(parsed.kind === 'verdict' && parsed.verdict.decision).toBe('deny_all')
  })

  it.each([
    ['only 1 and 3', ['a', 'c']],
    ['no, only 2', ['b']],
    ['1, 3', ['a', 'c']],
    ['yes 2', ['b']],
    ['only the first and third', ['a', 'c']],
    ['all but 2', ['a', 'c']],
    ['not 3', ['a', 'b']],
    ['no 1', ['b', 'c']],
    ['everything except two', ['a', 'c']],
    ['1 2 3', ['a', 'b', 'c']],
  ])('reads %j', (text, expected) => {
    expect(approved(text)).toEqual(expected)
  })

  it('marks a partial answer with the user words as the note', () => {
    const parsed = parseApproval(request, ' only 1 and 3 ')
    expect(parsed).toMatchObject({
      kind: 'verdict',
      verdict: { decision: 'partial', note: 'only 1 and 3', scope: 'once', source: 'user' },
    })
  })

  it.each(['', 'maybe', 'hmm let me think', 'no, only these two', 'only those'])(
    'does not guess at %j',
    (text) => {
      expect(parseApproval(request, text).kind).toBe('unclear')
    },
  )

  it('rejects item numbers outside the card', () => {
    const parsed = parseApproval(request, 'only 5')
    expect(parsed.kind === 'unclear' && parsed.hint).toContain('1 to 3')
  })

  it('turns an everything-listed answer into approve_all and an excluded-everything into deny_all', () => {
    const all = parseApproval(request, 'all but 9')
    expect(all.kind).toBe('unclear')
    const none = parseApproval(request, 'all except 1, 2, 3')
    expect(none.kind === 'verdict' && none.verdict.decision).toBe('deny_all')
  })
})

describe('parseApproval with negation (3-item card)', () => {
  const A = ['a']
  const B = ['b']
  const C = ['c']
  it.each<[string, readonly string[] | 'unclear']>([
    ["don't approve 1", 'unclear'],
    ['dont approve 1', 'unclear'],
    ['do not approve 1', 'unclear'],
    ['reject 2', 'unclear'],
    ['stop 2', 'unclear'],
    ['cancel 3', 'unclear'],
    ['nope 1', 'unclear'],
    ['never run 2', 'unclear'],
    ['deny 1 and 3', 'unclear'],
    ['refuse 2', 'unclear'],
    ["don't do 3", 'unclear'],
    ["can't approve 2", 'unclear'],
    ['nah 2', 'unclear'],
    ['reject all but 2', 'unclear'],
    ["don't approve all but 2", 'unclear'],
    ['maybe 2', 'unclear'],
    ['2 or 3 I guess', 'unclear'],
    ['approve 1 never mind', 'unclear'],
    ['only 1', A],
    ['just 2', B],
    ['approve 3', C],
    ['yes 1', A],
    ['ok 3', C],
    ['ok, 1 and 3', ['a', 'c']],
    ['1 and 3', ['a', 'c']],
    ['1, 2', ['a', 'b']],
    ['all but 2', ['a', 'c']],
    ['everything except 3', ['a', 'b']],
    ['all except two', ['a', 'c']],
    ['not 2', ['a', 'c']],
    ['no 3', ['a', 'b']],
    ['skip 2', ['a', 'c']],
    ['without 1', ['b', 'c']],
    ['exclude 2', ['a', 'c']],
    ['yes but not 3', ['a', 'b']],
    ['approve everything but 1', ['b', 'c']],
    ['no, only 2', B],
    ['nope, only 3', C],
    ['only 2, not 3', 'unclear'],
  ])('reads %j', (text, expected) => {
    expect(approved(text)).toEqual(expected)
  })

  it('never approves anything when it is unclear', () => {
    for (const text of [
      "don't approve 1",
      'reject 2',
      'stop 2',
      'cancel 3',
      'nope 1',
      'never run 2',
    ]) {
      expect(parseApproval(request, text).kind).toBe('unclear')
    }
  })
})

describe('denyAll', () => {
  it('approves nothing and carries a note', () => {
    const verdict = denyAll(request)
    expect(verdict.decision).toBe('deny_all')
    expect(verdict.itemVerdicts.every((i) => !i.approved)).toBe(true)
    expect(verdict.note).toMatch(/nothing was approved/)
  })
})
