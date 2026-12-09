import {
  SirusError,
  toSirusError,
  type ChatMessage,
  type ChatRequest,
  type ChatStats,
  type Clock,
  type ModelDetails,
  type ModelProvider,
  type ProviderChunk,
  type OutputFormat,
  type Think,
  type ToolCall,
  type ToolSpec,
} from '@sirus/contracts'

/** Everything one probe test needs to talk to the model under test. */
export interface ProbeContext {
  readonly provider: ModelProvider
  readonly model: string
  /** The context the probe was told to use. No test ever sends more. */
  readonly numCtx: number
  readonly keepAlive: number
  readonly clock: Clock
  readonly signal: AbortSignal
  readonly details: ModelDetails
}

export interface AskOptions {
  readonly messages: readonly ChatMessage[]
  readonly tools?: readonly ToolSpec[]
  readonly format?: OutputFormat
  readonly think?: Think
}

export interface ChatOutcome {
  readonly content: string
  readonly thinking: string
  readonly calls: readonly ToolCall[]
  readonly stats: ChatStats | undefined
  /** Set when the call failed in a way a test may treat as a plain fail. */
  readonly error: string | undefined
  /** The reply hit the output guard and was cut off. */
  readonly truncated: boolean
  /** Wall time on the injected clock, in milliseconds. */
  readonly elapsedMs: number
}

/** Every probe call asks the runtime to stop after this many generated tokens. */
export const MAX_REPLY_TOKENS = 6_000

/**
 * Backstop for runtimes that ignore the token cap: a runaway reply (e.g.
 * endless thinking) is still cut off after this many characters.
 */
export const MAX_REPLY_CHARS = 24_000

/** Failures that mean the whole probe cannot go on, not that one test failed. */
export const FATAL_CODES: ReadonlySet<string> = new Set([
  'cancelled',
  'provider_unreachable',
  'model_not_found',
  'memory_insufficient',
])

const PROBE_SEED = 7

/**
 * `think` goes only to models whose runtime lists the thinking capability (S1 section 5,
 * item 11): other models can reject the field. T8 still learns what the model does.
 */
function buildRequest(ctx: ProbeContext, options: AskOptions): ChatRequest {
  return {
    model: ctx.model,
    messages: options.messages,
    numCtx: ctx.numCtx,
    keepAlive: ctx.keepAlive,
    temperature: 0,
    seed: PROBE_SEED,
    maxTokens: MAX_REPLY_TOKENS,
    ...(options.tools ? { tools: options.tools } : {}),
    ...(options.format !== undefined ? { format: options.format } : {}),
    ...(options.think !== undefined && ctx.details.capabilities.thinking
      ? { think: options.think }
      : {}),
  }
}

interface Collected {
  content: string
  thinking: string
  calls: ToolCall[]
  stats: ChatStats | undefined
  truncated: boolean
}

async function collect(
  stream: AsyncIterable<ProviderChunk>,
  stop: AbortController,
): Promise<Collected> {
  const out: Collected = {
    content: '',
    thinking: '',
    calls: [],
    stats: undefined,
    truncated: false,
  }
  for await (const chunk of stream) {
    if (chunk.type === 'content') out.content += chunk.delta
    else if (chunk.type === 'thinking') out.thinking += chunk.delta
    else if (chunk.type === 'toolCalls') out.calls.push(...chunk.calls)
    else out.stats = chunk.stats
    if (out.content.length + out.thinking.length > MAX_REPLY_CHARS) {
      out.truncated = true
      stop.abort()
      break
    }
  }
  return out
}

const callerAborted = (ctx: ProbeContext): boolean => ctx.signal.aborted

/**
 * One model call, collected into a plain outcome. Per-call failures become
 * `error` so a test can fail cleanly; failures that doom the whole probe
 * (cancelled, unreachable, model gone, out of memory) are rethrown.
 */
export async function ask(ctx: ProbeContext, options: AskOptions): Promise<ChatOutcome> {
  if (ctx.signal.aborted) throw new SirusError('cancelled', 'Cancelled')
  const started = ctx.clock.now()
  const stop = new AbortController()
  const relay = (): void => {
    stop.abort()
  }
  ctx.signal.addEventListener('abort', relay, { once: true })
  const finish = (partial: Partial<Collected>, error?: string): ChatOutcome => ({
    content: partial.content ?? '',
    thinking: partial.thinking ?? '',
    calls: partial.calls ?? [],
    stats: partial.stats,
    truncated: partial.truncated ?? false,
    error,
    elapsedMs: Math.max(0, ctx.clock.now() - started),
  })
  try {
    const got = await collect(ctx.provider.chat(buildRequest(ctx, options), stop.signal), stop)
    return finish(got)
  } catch (cause) {
    const failure = toSirusError(cause)
    if (callerAborted(ctx) || FATAL_CODES.has(failure.code)) throw failure
    return finish({}, failure.message)
  } finally {
    ctx.signal.removeEventListener('abort', relay)
  }
}
