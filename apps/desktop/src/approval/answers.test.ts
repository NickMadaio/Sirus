import { describe, expect, it } from 'vitest'
import {
  approvalText,
  approveAll,
  approveSome,
  denyAll,
  questionChoice,
  questionPickForMe,
  questionText,
} from './answers.js'

describe('answer bodies', () => {
  it('builds approve and deny bodies', () => {
    expect(approveAll('a')).toEqual({ askId: 'a', kind: 'approval', decision: 'approve_all' })
    expect(denyAll('a')).toEqual({ askId: 'a', kind: 'approval', decision: 'deny_all' })
  })

  it('narrows a selection to partial, all or none', () => {
    const all = ['i1', 'i2', 'i3']
    expect(approveSome('a', all, ['i3', 'i1'])).toEqual({
      askId: 'a',
      kind: 'approval',
      decision: 'partial',
      itemIds: ['i1', 'i3'],
    })
    expect(approveSome('a', all, all)).toEqual(approveAll('a'))
    expect(approveSome('a', all, [])).toEqual(denyAll('a'))
    expect(approveSome('a', all, ['gone'])).toEqual(denyAll('a'))
  })

  it('sends a free-text approval reply as {kind, text}', () => {
    expect(approvalText('a', '  no, only these two ')).toEqual({
      askId: 'a',
      kind: 'approval',
      text: 'no, only these two',
    })
    expect(approvalText('a', '   ')).toBeNull()
  })

  it('builds question bodies', () => {
    expect(questionChoice('q', 'md')).toEqual({ askId: 'q', kind: 'question', choice: 'md' })
    expect(questionText('q', ' hi ')).toEqual({ askId: 'q', kind: 'question', text: 'hi' })
    expect(questionText('q', '')).toBeNull()
    expect(questionPickForMe('q', 'md')).toEqual(questionChoice('q', 'md'))
    expect(questionPickForMe('q', undefined)).toEqual({
      askId: 'q',
      kind: 'question',
      text: 'Just pick for me',
    })
  })
})
