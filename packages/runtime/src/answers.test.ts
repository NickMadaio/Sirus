import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { call, collect, createTestCore, say, waitFor } from './testing/harness.js'
import { defineTool, toolOk } from '@sirus/contracts'
import { z } from 'zod'

const MODEL_READING = JSON.stringify({ decision: 'partial', itemIds: ['d1#0'] })

describe('a reading by the model needs a yes first', () => {
  async function waiting() {
    const t = await createTestCore({
      script: [
        call('d1', 'delete_paths', { paths: ['a.txt', 'b.txt'] }),
        say(MODEL_READING),
        say('done'),
      ],
    })
    await writeFile(join(t.workspace, 'a.txt'), 'a')
    await writeFile(join(t.workspace, 'b.txt'), 'b')
    const s = await t.core.sessions.create()
    const turn = await t.core.startTurn(s.id, { text: 'delete', skill: 'code' })
    await waitFor(() => t.core.pendingAsk(turn.turnId) !== undefined)
    const ask = t.core.pendingAsk(turn.turnId)
    const askId = ask?.kind === 'approval' ? ask.request.id : ''
    return { t, turn, askId }
  }

  it('acts only after the user confirms the reading', async () => {
    const { t, turn, askId } = await waiting()
    const first = await t.core.answer(turn.turnId, {
      kind: 'approval',
      askId,
      text: 'use your judgement here',
    })
    if (first.accepted || first.reason !== 'confirm') throw new Error('expected a confirmation')
    expect(first.confirmation.question.prompt).toContain('Approve: a.txt.')
    expect(t.core.pendingAsk(turn.turnId)?.kind).toBe('approval')
    const declined = await t.core.answer(turn.turnId, {
      kind: 'question',
      askId: first.confirmation.askId,
      choice: 'no',
    })
    expect(declined).toMatchObject({ accepted: false, reason: 'declined' })
    expect(t.core.pendingAsk(turn.turnId)?.kind).toBe('approval')
    await t.core.answer(turn.turnId, { kind: 'approval', askId, decision: 'deny_all' })
    await collect(turn.events)
  })
})

describe('questions', () => {
  it('answers a question a tool-free turn asks', async () => {
    const asking = defineTool({
      name: 'noop',
      description: 'noop',
      inputSchema: z.object({}),
      tier: 'auto',
      sideEffects: 'none',
      run: () => Promise.resolve(toolOk('ok')),
    })
    const t = await createTestCore({ script: [say('hi')], deps: { tools: [asking] } })
    const s = await t.core.sessions.create()
    const turn = await t.core.startTurn(s.id, {
      text: 'hi',
      ask: (request) =>
        Promise.resolve({
          kind: 'answer',
          answer: {
            questionId: request.kind === 'question' ? request.question.id : 'x',
            source: 'assumed',
          },
        }),
    })
    await collect(turn.events)
    await expect(t.core.answer(turn.turnId, { kind: 'question', askId: 'q' })).rejects.toThrow(
      'not waiting',
    )
  })
})
