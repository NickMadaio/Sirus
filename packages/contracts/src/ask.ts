import { z } from 'zod'
import {
  ApprovalRequestSchema,
  ApprovalVerdictSchema,
  resolveApproval,
  type ApprovalRequest,
  type ApprovalVerdict,
} from './approval.js'
import { SirusError } from './errors.js'
import { parseContract } from './parse.js'
import type { Contract } from './primitives.js'
import {
  AnswerSchema,
  QuestionSchema,
  validateAnswer,
  type Answer,
  type Question,
} from './question.js'

/** What the loop asks a surface (CLI, app, ORION) to put in front of the user. */
export const AskRequestSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('question'), question: QuestionSchema }),
  z.strictObject({ kind: z.literal('approval'), request: ApprovalRequestSchema }),
])

export type AskRequest = Contract<typeof AskRequestSchema>

export const AskResponseSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('answer'), answer: AnswerSchema }),
  z.strictObject({ kind: z.literal('verdict'), verdict: ApprovalVerdictSchema }),
])

export type AskResponse = Contract<typeof AskResponseSchema>

/**
 * Blocks until the user answers. Rejects with `cancelled` if `signal` aborts.
 * Implementations come from the surface; the loop validates what comes back.
 */
export type Ask = (request: AskRequest, signal: AbortSignal) => Promise<AskResponse>

async function askChecked(ask: Ask, request: AskRequest, signal: AbortSignal) {
  const response = await ask(request, signal)
  return parseContract(AskResponseSchema, response, 'ask response')
}

/** Ask a question and return an answer that is checked against it. */
export async function askQuestion(
  ask: Ask,
  question: Question,
  signal: AbortSignal,
): Promise<Answer> {
  const response = await askChecked(ask, { kind: 'question', question }, signal)
  if (response.kind !== 'answer') {
    throw new SirusError('validation', `Expected an answer to ${question.id}, got a verdict`)
  }
  return validateAnswer(question, response.answer)
}

export interface ApprovalOutcome {
  readonly verdict: ApprovalVerdict
  /** Approved item ids in request order; everything else is denied. */
  readonly approvedItemIds: readonly string[]
}

/** Ask for permission and return the checked verdict plus the approved items. */
export async function askApproval(
  ask: Ask,
  request: ApprovalRequest,
  signal: AbortSignal,
): Promise<ApprovalOutcome> {
  const response = await askChecked(ask, { kind: 'approval', request }, signal)
  if (response.kind !== 'verdict') {
    throw new SirusError('validation', `Expected a verdict for ${request.id}, got an answer`)
  }
  return { verdict: response.verdict, approvedItemIds: resolveApproval(request, response.verdict) }
}
