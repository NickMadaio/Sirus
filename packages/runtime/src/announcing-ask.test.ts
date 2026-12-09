import { describe, expect, it } from 'vitest'
import type { Ask, AskRequest, TurnEventPayload } from '@sirus/contracts'
import { announcingAsk } from './announcing-ask.js'
import { createSideChannel } from './side-channel.js'

const APPROVAL: AskRequest = {
  kind: 'approval',
  request: {
    id: 'a1',
    title: "Allow SIRUS to use 'Mail'?",
    summary: 's',
    items: [{ id: 'read', label: 'Read', risk: 'low' }],
  },
}
const QUESTION: AskRequest = {
  kind: 'question',
  question: {
    id: 'q1',
    prompt: 'Which one?',
    choices: [{ id: 'a', label: 'A' }],
    defaultChoiceId: 'a',
  },
}

function setup(ask: Ask) {
  const channel = createSideChannel()
  const heard: TurnEventPayload[] = []
  channel.attach((payload) => heard.push(payload))
  return { heard, wrapped: announcingAsk(ask, channel) }
}

describe('announcing ask', () => {
  it('draws an approval card as events, then the verdict, then goes back to working', async () => {
    const { heard, wrapped } = setup(() =>
      Promise.resolve({
        kind: 'verdict',
        verdict: {
          requestId: 'a1',
          decision: 'approve_all',
          itemVerdicts: [{ itemId: 'read', approved: true }],
          source: 'user',
        },
      }),
    )
    await wrapped(APPROVAL, new AbortController().signal)
    expect(heard.map((e) => e.type)).toEqual([
      'approval.request',
      'turn.state',
      'approval.verdict',
      'turn.state',
    ])
    expect(heard[1]).toMatchObject({ state: 'waiting_approval' })
    expect(heard[3]).toMatchObject({ state: 'working' })
  })

  it('does the same for a question', async () => {
    const { heard, wrapped } = setup(() =>
      Promise.resolve({
        kind: 'answer',
        answer: { questionId: 'q1', source: 'user', choiceId: 'a' },
      }),
    )
    await wrapped(QUESTION, new AbortController().signal)
    expect(heard.map((e) => e.type)).toEqual([
      'question',
      'turn.state',
      'question.answered',
      'turn.state',
    ])
  })

  it('drops events when nothing is listening', () => {
    expect(() => {
      createSideChannel().emit({ type: 'turn.state', state: 'working' })
    }).not.toThrow()
  })
})

describe('announcing ask: safety', () => {
  const okVerdict = (ask: AskRequest) => ({
    kind: 'verdict' as const,
    verdict: {
      requestId: ask.kind === 'approval' ? ask.request.id : '',
      decision: 'approve_all' as const,
      itemVerdicts: [{ itemId: 'read', approved: true }],
      source: 'user' as const,
    },
  })

  it('gives every ask its own card id, and hands the caller its own id back', async () => {
    const shown: string[] = []
    const { wrapped } = setup((request) => {
      if (request.kind === 'approval') shown.push(request.request.id)
      return Promise.resolve(okVerdict(request))
    })
    const signal = new AbortController().signal
    const first = await wrapped(APPROVAL, signal)
    const second = await wrapped(APPROVAL, signal)
    expect(new Set(shown).size).toBe(2)
    expect(shown.every((id) => id.startsWith('a1~'))).toBe(true)
    expect(first).toMatchObject({ verdict: { requestId: 'a1' } })
    expect(second).toMatchObject({ verdict: { requestId: 'a1' } })
  })

  it('a stale answer to the first card does not fit the second', async () => {
    const seen: string[] = []
    const { wrapped } = setup((request) => {
      if (request.kind === 'approval') seen.push(request.request.id)
      return Promise.resolve(okVerdict(request))
    })
    const signal = new AbortController().signal
    await wrapped(APPROVAL, signal)
    await wrapped(APPROVAL, signal)
    expect(seen[0]).not.toBe(seen[1])
  })

  it('asks nothing and announces nothing once the turn is cancelled', async () => {
    const controller = new AbortController()
    controller.abort()
    let asked = 0
    const { heard, wrapped } = setup(() => {
      asked += 1
      return Promise.reject(new Error('unused'))
    })
    await expect(wrapped(APPROVAL, controller.signal)).rejects.toMatchObject({ code: 'cancelled' })
    expect(asked).toBe(0)
    expect(heard).toEqual([])
  })

  it('closes a card that ended unanswered with a denied verdict, then goes back to working', async () => {
    const controller = new AbortController()
    const { heard, wrapped } = setup(() => {
      controller.abort()
      return Promise.reject(new Error('cancelled'))
    })
    await expect(wrapped(APPROVAL, controller.signal)).rejects.toThrow()
    expect(heard.map((e) => e.type)).toEqual([
      'approval.request',
      'turn.state',
      'approval.verdict',
      'turn.state',
    ])
    expect(heard[2]).toMatchObject({ verdict: { decision: 'deny_all' } })
    expect(heard[3]).toMatchObject({ state: 'working' })
  })

  it('closes an unanswered question as assumed', async () => {
    const { heard, wrapped } = setup(() => Promise.reject(new Error('gone')))
    await expect(wrapped(QUESTION, new AbortController().signal)).rejects.toThrow()
    expect(heard[2]).toMatchObject({ type: 'question.answered', answer: { source: 'assumed' } })
  })

  it('never delivers after the channel is closed, and holds events until attached', () => {
    const channel = createSideChannel()
    const heard: string[] = []
    channel.emit({ type: 'progress.note', text: 'early' })
    channel.attach((e) => heard.push(e.type))
    expect(heard).toEqual(['progress.note'])
    channel.close()
    channel.emit({ type: 'progress.note', text: 'late' })
    channel.attach((e) => heard.push(e.type))
    channel.emit({ type: 'progress.note', text: 'later' })
    expect(heard).toEqual(['progress.note'])
  })
})
