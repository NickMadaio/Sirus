import type { ChatMessage } from '@sirus/contracts'
import { layoutHistory } from './layout.js'

export interface CondenseOptions {
  /** The session's breadcrumb nonce. */
  readonly nonce: string | undefined
  /** The last turn the history holds. */
  readonly lastTurn: number
  /** Tool output in this many of the newest turns is left whole. */
  readonly keepRecentTurns: number
  /** Output shorter than this is not worth a stub. */
  readonly minChars: number
}

export interface Condensed {
  readonly history: readonly ChatMessage[]
  readonly count: number
}

const STUB = /^\[tool output condensed: \d+ lines; ask to re-run\]$/

function lineCount(text: string): number {
  return text.split('\n').length
}

function stubFor(message: ChatMessage, minChars: number): ChatMessage | undefined {
  if (message.role !== 'tool') return undefined
  if (message.content.length < minChars || STUB.test(message.content)) return undefined
  const lines = lineCount(message.content)
  return { ...message, content: `[tool output condensed: ${String(lines)} lines; ask to re-run]` }
}

/**
 * Replace the output of old tool calls with a one-line stub. The call and its result stay
 * paired (same id and name); only the text the model would have to re-read is dropped, and a
 * re-run gets it back. Newer turns, user text and answers are left as they are.
 */
export function condenseToolOutputs(
  history: readonly ChatMessage[],
  options: CondenseOptions,
): Condensed {
  const cutoff = options.lastTurn - options.keepRecentTurns
  let count = 0
  const next = layoutHistory(history, options.lastTurn, options.nonce).flatMap((group) => {
    if (group.kind !== 'turn' || group.number > cutoff) return group.messages
    return group.messages.map((message) => {
      const stub = stubFor(message, options.minChars)
      if (stub === undefined) return message
      count += 1
      return stub
    })
  })
  return { history: next, count }
}
