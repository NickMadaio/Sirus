import {
  type ChatStats,
  type DoneReason,
  type IdGen,
  type ProviderChunk,
  SirusError,
} from '@sirus/contracts'
import { parseJsonBody } from './http.js'
import { OpenAIStreamEvent, type OpenAIStreamEventData } from './openai-wire.js'
import {
  type PartialToolCalls,
  accumulateToolCalls,
  completeToolCalls,
} from './openai-tool-calls.js'

function toDoneReason(reason: string | undefined, sawToolCalls: boolean): DoneReason {
  if (reason === 'length') return 'length'
  if (reason === 'tool_calls' || (sawToolCalls && (reason === 'stop' || reason === undefined)))
    return 'tool_calls'
  return reason === 'stop' || reason === undefined ? 'stop' : 'other'
}

function errorMessage(error: NonNullable<OpenAIStreamEventData['error']>): string {
  return typeof error === 'string' ? error : (error.message ?? 'The runtime reported an error')
}

/** The `data:` payload of one SSE line, or undefined for comments, blanks and other fields. */
export function sseData(line: string): string | undefined {
  if (!line.startsWith('data:')) return undefined
  return line.slice(5).trim()
}

interface StreamState {
  readonly calls: PartialToolCalls
  readonly finishReason: string | undefined
  readonly promptTokens: number
  readonly evalTokens: number
  readonly evalMs: number | undefined
  readonly promptMs: number | undefined
}

const INITIAL: StreamState = {
  calls: new Map(),
  finishReason: undefined,
  promptTokens: 0,
  evalTokens: 0,
  evalMs: undefined,
  promptMs: undefined,
}

function textChunks(event: OpenAIStreamEventData): readonly ProviderChunk[] {
  const delta = event.choices?.[0]?.delta
  const thinking = delta?.reasoning_content ?? delta?.reasoning
  return [
    ...(thinking ? [{ type: 'thinking', delta: thinking } as const] : []),
    ...(delta?.content ? [{ type: 'content', delta: delta.content } as const] : []),
  ]
}

function nextState(state: StreamState, event: OpenAIStreamEventData): StreamState {
  const choice = event.choices?.[0]
  return {
    calls: accumulateToolCalls(state.calls, choice?.delta?.tool_calls ?? []),
    finishReason: choice?.finish_reason ?? state.finishReason,
    promptTokens: event.usage?.prompt_tokens ?? state.promptTokens,
    evalTokens: event.usage?.completion_tokens ?? state.evalTokens,
    evalMs: event.timings?.predicted_ms ?? state.evalMs,
    promptMs: event.timings?.prompt_ms ?? state.promptMs,
  }
}

function toStats(state: StreamState, sawToolCalls: boolean, elapsedMs: number): ChatStats {
  return {
    loadDurationMs: 0,
    promptTokens: state.promptTokens,
    evalTokens: state.evalTokens,
    totalDurationMs: elapsedMs,
    doneReason: toDoneReason(state.finishReason, sawToolCalls),
    ...(state.evalMs === undefined ? {} : { evalDurationMs: state.evalMs }),
    ...(state.promptMs === undefined ? {} : { promptEvalDurationMs: state.promptMs }),
  }
}

/**
 * Turn SSE lines into provider chunks. Tool-call fragments are held back and
 * emitted once, complete, just before `done`; a call whose arguments are not
 * valid JSON throws `invalid_tool_call` carrying the raw text.
 */
export async function* openaiChunks(
  lines: AsyncIterable<string>,
  ids: IdGen,
): AsyncGenerator<ProviderChunk> {
  const startedAt = performance.now()
  let state = INITIAL
  let finished = false
  for await (const line of lines) {
    const data = sseData(line)
    if (data === undefined || data === '') continue
    if (data === '[DONE]') {
      finished = true
      break
    }
    const event = parseJsonBody(data, OpenAIStreamEvent, 'the runtime stream')
    if (event.error !== undefined) throw new SirusError('internal', errorMessage(event.error))
    yield* textChunks(event)
    state = nextState(state, event)
  }
  if (!finished && state.finishReason === undefined) {
    throw new SirusError('provider_unreachable', 'The runtime stream ended before it finished', {
      retryable: true,
    })
  }
  const calls = completeToolCalls(state.calls, ids)
  if (calls.length > 0) yield { type: 'toolCalls', calls }
  yield { type: 'done', stats: toStats(state, calls.length > 0, performance.now() - startedAt) }
}
