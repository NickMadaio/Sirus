import type { ApprovalRequest, Question } from '@sirus/contracts'
import { describe, expect, it } from 'vitest'
import { createTerminalAsk } from './terminal-ask.js'
import { scriptedLines } from './testing/fakes.js'

const request: ApprovalRequest = {
  id: 'approval_1',
  title: 'Allow?',
  summary: '',
  items: [
    { id: 'a', label: 'one', risk: 'low' },
    { id: 'b', label: 'two', risk: 'low' },
  ],
}

const question: Question = {
  id: 'q1',
  prompt: 'Which?',
  choices: [
    { id: 'x', label: 'Alpha' },
    { id: 'y', label: 'Beta' },
  ],
  freeText: true,
}

function setup(lines: readonly string[]) {
  const written: string[] = []
  const ask = createTerminalAsk({
    write: (text) => written.push(text),
    lines: scriptedLines(lines),
    color: false,
  })
  return { ask, written: () => written.join('') }
}

const signal = new AbortController().signal

describe('createTerminalAsk', () => {
  it('turns "y" into an approve-all verdict from the user', async () => {
    const { ask } = setup(['y'])
    const response = await ask({ kind: 'approval', request }, signal)
    expect(response).toMatchObject({
      kind: 'verdict',
      verdict: { requestId: 'approval_1', decision: 'approve_all', source: 'user' },
    })
  })

  it('asks again after an unclear answer, with a hint', async () => {
    const { ask, written } = setup(['hmm', 'only 2'])
    const response = await ask({ kind: 'approval', request }, signal)
    expect(response).toMatchObject({ verdict: { decision: 'partial' } })
    expect(written()).toContain('Answer y, n')
  })

  it('approves nothing after three unclear answers or at end of input', async () => {
    const unclear = await setup(['?', '??', '???']).ask({ kind: 'approval', request }, signal)
    expect(unclear).toMatchObject({ verdict: { decision: 'deny_all' } })
    const ended = await setup([]).ask({ kind: 'approval', request }, signal)
    expect(ended).toMatchObject({ verdict: { decision: 'deny_all' } })
  })

  it('answers a question by number, by label, by free text, or by letting the model pick', async () => {
    const ask = (line: string) => setup([line]).ask({ kind: 'question', question }, signal)
    expect(await ask('2')).toMatchObject({ answer: { choiceId: 'y', source: 'user' } })
    expect(await ask('alpha')).toMatchObject({ answer: { choiceId: 'x' } })
    expect(await ask('something else')).toMatchObject({ answer: { text: 'something else' } })
    expect(await ask('')).toMatchObject({ answer: { pickedForMe: true } })
    const choicesOnly: Question = { id: 'q2', prompt: 'Pick', choices: question.choices ?? [] }
    const response = await setup(['whatever']).ask(
      { kind: 'question', question: choicesOnly },
      signal,
    )
    expect(response).toMatchObject({ answer: { pickedForMe: true } })
  })

  it('assumes an answer when input ends', async () => {
    const response = await setup([]).ask({ kind: 'question', question }, signal)
    expect(response).toMatchObject({ answer: { source: 'assumed' } })
  })

  it('rejects at once when already cancelled', async () => {
    const { ask } = setup(['y'])
    await expect(ask({ kind: 'approval', request }, AbortSignal.abort())).rejects.toMatchObject({
      code: 'cancelled',
    })
  })
})
