import { stripThinkTags } from '../strip.js'
import { baseRequest, textAssistantMessage, userToolMessage } from './shared.js'
import type { CallModeStrategy } from './types.js'

/** No tools at all: the model just answers. */
export const chatOnlyMode: CallModeStrategy = {
  mode: 'chatOnly',
  stream: 'plain',
  systemPrompt: () => 'You are a helpful assistant. Answer directly and honestly.',
  buildRequest: (state) => baseRequest(state),
  parseReply(reply) {
    const content = stripThinkTags(reply.content)
    if (content === '') return { kind: 'invalid', reason: 'the reply was empty', repairs: [] }
    return { kind: 'final', answer: content, repairs: [] }
  },
  assistantMessage: (reply) => textAssistantMessage(reply.content),
  toolMessage: userToolMessage,
}
