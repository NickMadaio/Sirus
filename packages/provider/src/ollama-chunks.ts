import {
  type ChatStats,
  type DoneReason,
  type IdGen,
  type ProviderChunk,
  SirusError,
} from '@sirus/contracts'
import { normalizeToolCall } from './ids.js'
import { mapOllamaMessage } from './ollama-errors.js'
import { OllamaChatLine, type OllamaChatLineData } from './ollama-wire.js'
import { parseJsonBody } from './http.js'

const NS_PER_MS = 1_000_000

const toMs = (ns: number | undefined): number => (ns === undefined ? 0 : ns / NS_PER_MS)

function toDoneReason(reason: string | undefined, sawToolCalls: boolean): DoneReason {
  if (reason === 'length' || reason === 'load' || reason === 'unload') return reason
  if (reason === 'stop' || reason === undefined) return sawToolCalls ? 'tool_calls' : 'stop'
  return 'other'
}

function toStats(line: OllamaChatLineData, sawToolCalls: boolean): ChatStats {
  return {
    loadDurationMs: toMs(line.load_duration),
    promptTokens: line.prompt_eval_count ?? 0,
    evalTokens: line.eval_count ?? 0,
    totalDurationMs: toMs(line.total_duration),
    doneReason: toDoneReason(line.done_reason, sawToolCalls),
    ...(line.eval_duration === undefined ? {} : { evalDurationMs: toMs(line.eval_duration) }),
    ...(line.prompt_eval_duration === undefined
      ? {}
      : { promptEvalDurationMs: toMs(line.prompt_eval_duration) }),
  }
}

function deltaChunks(line: OllamaChatLineData, ids: IdGen): readonly ProviderChunk[] {
  const message = line.message
  if (message === undefined) return []
  const calls = (message.tool_calls ?? []).map((call) =>
    normalizeToolCall(
      { id: call.id, name: call.function.name, arguments: call.function.arguments ?? {} },
      ids,
    ),
  )
  return [
    ...(message.thinking ? [{ type: 'thinking', delta: message.thinking } as const] : []),
    ...(message.content ? [{ type: 'content', delta: message.content } as const] : []),
    ...(calls.length > 0 ? [{ type: 'toolCalls', calls } as const] : []),
  ]
}

/**
 * Turn Ollama's NDJSON lines into provider chunks. Blank lines are skipped, an
 * `{"error": ...}` line throws a mapped SirusError, and a stream that ends
 * before its `done` line is a `provider_unreachable` failure (the runtime died).
 */
export async function* ollamaChunks(
  lines: AsyncIterable<string>,
  ids: IdGen,
): AsyncGenerator<ProviderChunk> {
  let sawToolCalls = false
  for await (const text of lines) {
    if (text.trim() === '') continue
    const line = parseJsonBody(text, OllamaChatLine, 'Ollama stream')
    if (line.error !== undefined) throw mapOllamaMessage(line.error)
    for (const chunk of deltaChunks(line, ids)) {
      if (chunk.type === 'toolCalls') sawToolCalls = true
      yield chunk
    }
    if (line.done === true) {
      yield { type: 'done', stats: toStats(line, sawToolCalls) }
      return
    }
  }
  throw new SirusError('provider_unreachable', 'The Ollama stream ended before it finished', {
    retryable: true,
  })
}
