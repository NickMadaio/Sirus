import { describe, expect, it } from 'vitest'
import type { ApprovalRequest } from './approval.js'
import { askApproval, askQuestion, type Ask } from './ask.js'
import { isSirusError } from './errors.js'
import type { Question } from './question.js'

const question: Question = { id: 'q_1', prompt: 'Which one?', choices: [{ id: 'c1', label: 'A' }] }
const request: ApprovalRequest = {
  id: 'appr_1',
  title: 'Run tests?',
  summary: 'Runs the test suite.',
  items: [{ id: 'i1', label: 'pnpm test', risk: 'low' }],
}
const signal = new AbortController().signal

const answering = (req: Parameters<Ask>[0]): ReturnType<Ask> =>
  Promise.resolve(
    req.kind === 'question'
      ? { kind: 'answer', answer: { questionId: req.question.id, choiceId: 'c1', source: 'user' } }
      : {
          kind: 'verdict',
          verdict: {
            requestId: req.request.id,
            decision: 'approve_all',
            itemVerdicts: [],
            source: 'user',
          },
        },
  )

async function codeOf(run: () => Promise<unknown>): Promise<string | undefined> {
  try {
    await run()
  } catch (error) {
    return isSirusError(error) ? error.code : 'not-sirus'
  }
  return undefined
}

describe('askQuestion', () => {
  it('returns the validated answer', async () => {
    await expect(askQuestion(answering, question, signal)).resolves.toEqual({
      questionId: 'q_1',
      choiceId: 'c1',
      source: 'user',
    })
  })

  it('rejects a verdict given for a question', async () => {
    const wrong: Ask = (req) =>
      answering(req.kind === 'question' ? { kind: 'approval', request } : req)
    expect(await codeOf(() => askQuestion(wrong, question, signal))).toBe('validation')
  })

  it('rejects a malformed response', async () => {
    const broken = (() => Promise.resolve({ kind: 'answer' })) as unknown as Ask
    expect(await codeOf(() => askQuestion(broken, question, signal))).toBe('validation')
  })
})

describe('askApproval', () => {
  it('returns the verdict and the approved item ids', async () => {
    const result = await askApproval(answering, request, signal)
    expect(result.approvedItemIds).toEqual(['i1'])
    expect(result.verdict.decision).toBe('approve_all')
  })

  it('rejects an answer given for an approval', async () => {
    const wrong: Ask = (req) =>
      answering(req.kind === 'approval' ? { kind: 'question', question } : req)
    expect(await codeOf(() => askApproval(wrong, request, signal))).toBe('validation')
  })
})
