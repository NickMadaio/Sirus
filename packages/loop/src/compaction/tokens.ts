import type { ChatMessage } from '@sirus/contracts'

/** Estimates the tokens in a text. Injected, so a real tokenizer can replace the default. */
export type TokenEstimator = (text: string) => number

/** The most recent prompt size the runtime reported (`prompt_eval_count`) and what it covered. */
export interface LastPrompt {
  /** Tokens the runtime counted: the system prompt, tool schemas and `messageCount` messages. */
  readonly tokens: number
  /** How many of the conversation's (non-system) messages that prompt held, oldest first. */
  readonly messageCount: number
}

/** Role markers and separators the chat template adds around each message. */
const MESSAGE_OVERHEAD_TOKENS = 4

/** Roughly `charsPerToken` characters to a token: good enough to decide when to compact. */
export function charsPerTokenEstimator(charsPerToken = 4): TokenEstimator {
  if (!(charsPerToken > 0)) throw new RangeError('charsPerToken must be positive')
  return (text) => Math.ceil(text.length / charsPerToken)
}

export function messageTokens(message: ChatMessage, estimate: TokenEstimator): number {
  const calls = message.role === 'assistant' ? JSON.stringify(message.toolCalls ?? []) : ''
  const thinking = message.role === 'assistant' ? (message.thinking ?? '') : ''
  return estimate(message.content) + estimate(calls) + estimate(thinking) + MESSAGE_OVERHEAD_TOKENS
}

export function messagesTokens(messages: readonly ChatMessage[], estimate: TokenEstimator): number {
  return messages.reduce((sum, message) => sum + messageTokens(message, estimate), 0)
}

export interface ContextSize {
  /** The conversation messages the next request will carry, without the system prompt. */
  readonly messages: readonly ChatMessage[]
  /** The system prompt, skill text and tool schemas, in tokens. */
  readonly pinnedTokens: number
  readonly estimate: TokenEstimator
  readonly lastPrompt?: LastPrompt | undefined
}

/**
 * Tokens the next request will use. With a count from the last reply, that count stands for the
 * messages it covered (and the pinned part), and only the newer messages are estimated. The
 * runtime may count less than it was sent (a cached prefix is not evaluated again), so the
 * larger of the report and the estimate is used: it can only make compaction earlier.
 */
export function contextTokens(size: ContextSize): number {
  const { messages, pinnedTokens, estimate, lastPrompt } = size
  const guess = pinnedTokens + messagesTokens(messages, estimate)
  if (lastPrompt === undefined || lastPrompt.messageCount > messages.length) return guess
  const covered = messages.slice(0, lastPrompt.messageCount)
  const known = Math.max(lastPrompt.tokens, pinnedTokens + messagesTokens(covered, estimate))
  return known + messagesTokens(messages.slice(lastPrompt.messageCount), estimate)
}
