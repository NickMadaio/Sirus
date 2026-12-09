import type { ChatMessage } from '@sirus/contracts'
import { renderMessage } from './transcript.js'
import type { TokenEstimator } from './tokens.js'

/** Turns messages into a summary of at most `maxTokens`. The runtime calls the router model. */
export type Summarize = (
  messages: readonly ChatMessage[],
  options: { readonly maxTokens: number },
) => Promise<string>

export interface ChunkOptions {
  /** The most tokens of conversation handed to the summarizer in one call. */
  readonly chunkTokens: number
  readonly maxTokens: number
  readonly estimate: TokenEstimator
}

/** Consecutive runs of messages whose rendered size fits `chunkTokens` (a big one gets its own). */
export function chunkMessages(
  messages: readonly ChatMessage[],
  chunkTokens: number,
  estimate: TokenEstimator,
): readonly (readonly ChatMessage[])[] {
  const chunks: ChatMessage[][] = []
  let used = 0
  for (const message of messages) {
    const size = estimate(renderMessage(message))
    const open = chunks[chunks.length - 1]
    if (open === undefined || used + size > chunkTokens) {
      chunks.push([message])
      used = size
    } else {
      open.push(message)
      used += size
    }
  }
  return chunks
}

/**
 * Summarize a long stretch of chat. It goes through in chunks the summarizer can hold; each
 * call after the first starts with the summary so far, so the last call's answer covers all.
 */
export async function summarizeInChunks(
  messages: readonly ChatMessage[],
  summarize: Summarize,
  options: ChunkOptions,
): Promise<string> {
  let summary = ''
  for (const chunk of chunkMessages(messages, options.chunkTokens, options.estimate)) {
    const carried: readonly ChatMessage[] =
      summary === ''
        ? []
        : [{ role: 'user', content: `[Summary of the conversation so far]\n${summary}` }]
    summary = (await summarize([...carried, ...chunk], { maxTokens: options.maxTokens })).trim()
  }
  return summary
}
