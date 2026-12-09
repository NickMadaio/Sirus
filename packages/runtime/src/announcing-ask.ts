import type { Ask, AskRequest, AskResponse } from '@sirus/contracts'
import type { SideChannel } from './side-channel.js'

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

/**
 * An `Ask` for a tool that asks the user itself (the computer tools). The loop draws the cards
 * of its own approvals; this draws the tool's, with the same events, so every surface shows
 * and answers them the same way.
 */
export function announcingAsk(ask: Ask, channel: SideChannel): Ask {
  return async (request, signal) => {
    announce(channel, request)
    try {
      const response = await ask(request, signal)
      report(channel, response)
      return response
    } finally {
      if (!signal.aborted) channel.emit({ type: 'turn.state', state: 'working' })
    }
  }
}
