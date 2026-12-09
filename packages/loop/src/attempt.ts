import { toSirusError, type ChatStats, type TurnEventPayload } from '@sirus/contracts'
import { withMessages, withStats, type LoopState, type TurnContext } from './context.js'
import type { ModelReply, ParsedReply } from './modes/index.js'
import { streamReply } from './reply.js'
import { filterFor } from './stream-filter.js'
import { thinkFor } from './think.js'

export interface Attempt {
  readonly state: LoopState
  readonly reply: ModelReply
  readonly parsed: ParsedReply
}

/** Appended after a retryable provider failure, so the retry does not repeat what broke the parser. */
export const RETRY_NUDGE =
  'Your last reply could not be processed. Reply again; do not use XML tags.'

/** The fewest milliseconds between two `answer.delta` events: about twenty a second. */
export const DELTA_INTERVAL_MS = 50

type AttemptGen = AsyncGenerator<TurnEventPayload, Attempt>

/** One model request, its trace, and its parse; the reply's visible text is yielded as it arrives. */
export async function* requestAttempt(ctx: TurnContext, state: LoopState): AttemptGen {
  const think = thinkFor(ctx.options.callMode, ctx.deps.profile)
  const request = ctx.strategy.buildRequest({
    model: ctx.input.model.name,
    messages: state.messages,
    tools: ctx.specs,
    numCtx: ctx.options.numCtx,
    ...(ctx.options.keepAlive === undefined ? {} : { keepAlive: ctx.options.keepAlive }),
    ...(ctx.deps.profile.sampling.temperature === undefined
      ? {}
      : { temperature: ctx.deps.profile.sampling.temperature }),
    ...(think === undefined ? {} : { think }),
  })
  ctx.trace('model.request', {
    mode: ctx.options.callMode,
    messages: request.messages.length,
    tools: ctx.specs.length,
  })
  const reply = yield* streamReply(
    ctx.deps.provider.chat(request, ctx.deps.signal),
    ctx.deps.signal,
    {
      filter: filterFor(ctx.strategy.stream),
      now: () => ctx.deps.clock.now(),
      minIntervalMs: DELTA_INTERVAL_MS,
    },
  )
  const parsed = ctx.strategy.parseReply(
    reply,
    ctx.specs.map((spec) => spec.name),
  )
  ctx.trace('model.response', {
    content: reply.content,
    toolCalls: reply.toolCalls.length,
    kind: parsed.kind,
    ...(reply.stats === undefined ? {} : { doneReason: reply.stats.doneReason }),
  })
  const stats = {
    promptTokens: reply.stats?.promptTokens ?? 0,
    evalTokens: reply.stats?.evalTokens ?? 0,
  }
  return { state: withStats(state, stats), reply, parsed }
}

/** What a request came to, and whether it took the one retry. */
export interface Requested {
  readonly attempt: Attempt
  readonly retried: boolean
}

/**
 * Like `requestAttempt`, but a retryable provider failure (for example Ollama's
 * HTTP 500 `EOF` on a `<tool_call>` tag) is retried once with a short nudge, when
 * `canRetry`. The retry is counted in the stats (as a repair) and written to the trace.
 */
export async function* requestWithRetry(
  ctx: TurnContext,
  state: LoopState,
  canRetry: boolean,
): AsyncGenerator<TurnEventPayload, Requested> {
  try {
    return { attempt: yield* requestAttempt(ctx, state), retried: false }
  } catch (error) {
    const failure = toSirusError(error)
    if (!canRetry || !failure.retryable || ctx.deps.signal.aborted) throw error
    ctx.trace('repair', {
      kind: 'provider-retry',
      code: failure.code,
      message: failure.message,
      ...(failure.details === undefined ? {} : { details: failure.details }),
    })
    const nudged = withStats(withMessages(state, [{ role: 'user', content: RETRY_NUDGE }]), {
      repairs: 1,
    })
    return { attempt: yield* requestAttempt(ctx, nudged), retried: true }
  }
}

/** The reply ran into the end of the context window (or the token cap), so it is cut off. */
export function isTruncated(stats: ChatStats | undefined, numCtx: number): boolean {
  if (stats === undefined) return false
  return stats.doneReason === 'length' || stats.promptTokens + stats.evalTokens >= numCtx
}
