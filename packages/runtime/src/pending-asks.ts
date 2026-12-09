import {
  SirusError,
  parseContract,
  type Ask,
  type AskRequest,
  type AskResponse,
  type ModelProvider,
} from '@sirus/contracts'
import { parseVerdictText } from '@sirus/policy'
import {
  AnswerPayloadSchema,
  confirmationFor,
  verdictFromDecision,
  type AnswerResult,
  type Confirmation,
} from './answers.js'

/** The model that reads free-text approvals when the word rules cannot. */
export interface VerdictReader {
  readonly provider: ModelProvider
  readonly model: string
  readonly numCtx: number
}

interface Pending {
  readonly request: AskRequest
  readonly resolve: (response: AskResponse) => void
  /** A model reading waiting for the user to say yes. */
  readonly confirming?: { readonly id: string; readonly response: AskResponse }
}

export interface PendingAsks {
  /** The `Ask` for one turn: parks the question until `answer` is called. */
  askFor(turnId: string): Ask
  /** What the turn is waiting on, if anything. */
  pending(turnId: string): AskRequest | undefined
  answer(turnId: string, rawPayload: unknown, reader?: VerdictReader): Promise<AnswerResult>
}

const askIdOf = (request: AskRequest): string =>
  request.kind === 'approval' ? request.request.id : request.question.id

function cancelled(): SirusError {
  return new SirusError('cancelled', 'Cancelled')
}

/** Cards and questions that wait for a surface to answer, keyed by turn. */
export function createPendingAsks(): PendingAsks {
  let waiting: ReadonlyMap<string, Pending> = new Map()
  const set = (turnId: string, pending: Pending | undefined): void => {
    const next = new Map(waiting)
    if (pending === undefined) next.delete(turnId)
    else next.set(turnId, pending)
    waiting = next
  }

  function resolveAndClear(turnId: string, pending: Pending, response: AskResponse): AnswerResult {
    set(turnId, undefined)
    pending.resolve(response)
    return { accepted: true }
  }

  async function answerApproval(
    turnId: string,
    pending: Pending,
    payload: Extract<ReturnType<typeof AnswerPayloadSchema.parse>, { kind: 'approval' }>,
    reader: VerdictReader | undefined,
  ): Promise<AnswerResult> {
    if (pending.request.kind !== 'approval') {
      throw new SirusError('validation', 'The turn is waiting on a question, not an approval.')
    }
    const { request } = pending.request
    if (payload.decision !== undefined) {
      const verdict = verdictFromDecision(request, payload)
      return resolveAndClear(turnId, pending, { kind: 'verdict', verdict })
    }
    const parsed = await parseVerdictText({
      text: payload.text ?? '',
      request,
      ...(reader === undefined
        ? {}
        : { provider: reader.provider, model: reader.model, numCtx: reader.numCtx }),
    })
    if (parsed.status === 'unclear') {
      return {
        accepted: false,
        reason: 'unclear',
        message: 'I could not tell what you want approved. Name the items, or say yes or no.',
      }
    }
    const response: AskResponse = { kind: 'verdict', verdict: parsed.verdict }
    if (parsed.source === 'rules') return resolveAndClear(turnId, pending, response)
    const confirmation = confirmationFor(request, parsed.verdict)
    set(turnId, { ...pending, confirming: { id: confirmation.askId, response } })
    return { accepted: false, reason: 'confirm', confirmation }
  }

  function answerConfirmation(turnId: string, pending: Pending, choice: string | undefined) {
    const confirming = pending.confirming
    if (confirming === undefined) throw new SirusError('validation', 'Nothing to confirm.')
    if (choice === 'yes') return resolveAndClear(turnId, pending, confirming.response)
    set(turnId, { request: pending.request, resolve: pending.resolve })
    return {
      accepted: false,
      reason: 'declined',
      message: 'Nothing was approved. Answer the card again.',
    } as const
  }

  function answerQuestion(
    turnId: string,
    pending: Pending,
    payload: Extract<ReturnType<typeof AnswerPayloadSchema.parse>, { kind: 'question' }>,
  ): AnswerResult {
    if (pending.request.kind !== 'question') {
      throw new SirusError('validation', 'The turn is waiting on an approval, not a question.')
    }
    const answer = {
      questionId: pending.request.question.id,
      ...(payload.choice === undefined ? {} : { choiceId: payload.choice }),
      ...(payload.text === undefined ? {} : { text: payload.text }),
      ...(payload.pickedForMe === true ? { pickedForMe: true } : {}),
      source: 'user' as const,
    }
    return resolveAndClear(turnId, pending, { kind: 'answer', answer })
  }

  return {
    askFor: (turnId) => (request, signal) =>
      new Promise<AskResponse>((resolve, reject) => {
        if (signal.aborted) {
          reject(cancelled())
          return
        }
        if (waiting.has(turnId)) {
          // One card at a time: a second ask must not displace the one the user is looking at.
          reject(new SirusError('validation', 'The turn is already waiting on another card.'))
          return
        }
        const mine: Pending = { request, resolve }
        set(turnId, mine)
        signal.addEventListener(
          'abort',
          () => {
            // Only clear the slot if it is still this ask's (an answer may have moved on).
            if (waiting.get(turnId)?.request === request) set(turnId, undefined)
            reject(cancelled())
          },
          { once: true },
        )
      }),
    pending: (turnId) => waiting.get(turnId)?.request,
    async answer(turnId, rawPayload, reader) {
      const payload = parseContract(AnswerPayloadSchema, rawPayload, 'answer')
      const pending = waiting.get(turnId)
      if (pending === undefined) {
        throw new SirusError('validation', 'That turn is not waiting for an answer.')
      }
      if (pending.confirming?.id === payload.askId && payload.kind === 'question') {
        return answerConfirmation(turnId, pending, payload.choice)
      }
      if (payload.askId !== askIdOf(pending.request)) {
        throw new SirusError('validation', `The turn is not waiting on "${payload.askId}".`)
      }
      if (payload.kind === 'approval') return answerApproval(turnId, pending, payload, reader)
      return answerQuestion(turnId, pending, payload)
    },
  }
}

export type { Confirmation }
