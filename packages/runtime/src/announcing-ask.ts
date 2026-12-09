import {
  SirusError,
  type ApprovalVerdict,
  type Ask,
  type AskRequest,
  type AskResponse,
} from '@sirus/contracts'
import type { SideChannel } from './side-channel.js'

const MAX_BASE_ID = 100

/** The same request under an id that only this ask uses, so a stale answer cannot match it. */
function withNonce(request: AskRequest, nonce: number): AskRequest {
  const tag = (id: string): string => `${id.slice(0, MAX_BASE_ID)}~${String(nonce)}`
  return request.kind === 'approval'
    ? { kind: 'approval', request: { ...request.request, id: tag(request.request.id) } }
    : { kind: 'question', question: { ...request.question, id: tag(request.question.id) } }
}

/** Put the caller's own id back, so its checks against the request it made still hold. */
function restoreId(response: AskResponse, original: AskRequest): AskResponse {
  if (response.kind === 'verdict' && original.kind === 'approval') {
    return { kind: 'verdict', verdict: { ...response.verdict, requestId: original.request.id } }
  }
  if (response.kind === 'answer' && original.kind === 'question') {
    return { kind: 'answer', answer: { ...response.answer, questionId: original.question.id } }
  }
  return response
}

function announce(channel: SideChannel, request: AskRequest): void {
  if (request.kind === 'approval') {
    channel.emit({ type: 'approval.request', request: request.request })
    channel.emit({ type: 'turn.state', state: 'waiting_approval' })
  } else {
    channel.emit({ type: 'question', question: request.question })
    channel.emit({ type: 'turn.state', state: 'waiting_input' })
  }
}

function report(channel: SideChannel, response: AskResponse): void {
  if (response.kind === 'verdict')
    channel.emit({ type: 'approval.verdict', verdict: response.verdict })
  else channel.emit({ type: 'question.answered', answer: response.answer })
}

/** The closing event for a card nobody answered, so no surface keeps a dead card open. */
function dismiss(channel: SideChannel, request: AskRequest): void {
  if (request.kind === 'approval') {
    const verdict: ApprovalVerdict = {
      requestId: request.request.id,
      decision: 'deny_all',
      itemVerdicts: request.request.items.map((item) => ({ itemId: item.id, approved: false })),
      note: 'Dismissed: the turn ended before this card was answered.',
      source: 'user',
    }
    channel.emit({ type: 'approval.verdict', verdict })
  } else {
    channel.emit({
      type: 'question.answered',
      answer: { questionId: request.question.id, source: 'assumed' },
    })
  }
}

/**
 * An `Ask` for a tool that asks the user itself (the computer tools). The loop draws the cards
 * of its own approvals; this draws the tool's, with the same events, so every surface shows
 * and answers them the same way. A cancelled turn asks nothing; a card that ends unanswered is
 * closed with a denied verdict; the turn goes back to `working` whenever a card closes.
 */
export function announcingAsk(ask: Ask, channel: SideChannel): Ask {
  let counter = 0
  return async (request, signal) => {
    if (signal.aborted) throw new SirusError('cancelled', 'Cancelled')
    counter += 1
    const shown = withNonce(request, counter)
    announce(channel, shown)
    try {
      const response = await ask(shown, signal)
      report(channel, response)
      return restoreId(response, request)
    } catch (error) {
      dismiss(channel, shown)
      throw error
    } finally {
      channel.emit({ type: 'turn.state', state: 'working' })
    }
  }
}
