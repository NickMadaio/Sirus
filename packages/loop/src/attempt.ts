import { toSirusError, type ChatStats } from '@sirus/contracts'
import { withMessages, withStats, type LoopState, type TurnContext } from './context.js'
import type { ModelReply, ParsedReply } from './modes/index.js'
import { collectReply } from './reply.js'
import { thinkFor } from './think.js'

export interface Attempt {
  readonly state: LoopState
  readonly reply: ModelReply
  readonly parsed: ParsedReply
}

/** Appended after a retryable provider failure, so the retry does not repeat what broke the parser. */
export const RETRY_NUDGE =
  'Your last reply could not be processed. Reply again; do not use XML tags.'

/** One model request, its trace, and its parse. */
export async function requestAttempt(ctx: TurnContext, state: LoopState): Promise<Attempt> {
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
  const reply = await collectReply(
    ctx.deps.provider.chat(request, ctx.deps.signal),
    ctx.deps.signal,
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

/**
 * Like `requestAttempt`, but a retryable provider failure (for example Ollama's
 * HTTP 500 `EOF` on a `<tool_call>` tag) is retried once with a short nudge, when
 * `canRetry`. The retry is counted in the stats (as a repair) and written to the trace.
 */
export async function requestWithRetry(
  ctx: TurnContext,
  state: LoopState,
  canRetry: boolean,
): Promise<{ readonly attempt: Attempt; readonly retried: boolean }> {
  try {
    return { attempt: await requestAttempt(ctx, state), retried: false }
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
    return { attempt: await requestAttempt(ctx, nudged), retried: true }
  }
}

/** The reply ran into the end of the context window (or the token cap), so it is cut off. */
export function isTruncated(stats: ChatStats | undefined, numCtx: number): boolean {
  if (stats === undefined) return false
  return stats.doneReason === 'length' || stats.promptTokens + stats.evalTokens >= numCtx
}
