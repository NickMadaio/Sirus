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

  it('does not claim the turn is working again when it was cancelled', async () => {
    const controller = new AbortController()
    const { heard, wrapped } = setup(() => {
      controller.abort()
      return Promise.reject(new Error('cancelled'))
    })
    await expect(wrapped(APPROVAL, controller.signal)).rejects.toThrow('cancelled')
    expect(heard.map((e) => e.type)).toEqual(['approval.request', 'turn.state'])
  })

  it('drops events when nothing is listening', () => {
    expect(() => {
      createSideChannel().emit({ type: 'turn.state', state: 'working' })
    }).not.toThrow()
  })
})
