import {
  SirusError,
  type ChatRequest,
  type ChatStats,
  type ModelProvider,
  type ProviderChunk,
  type ToolCall,
} from '@sirus/contracts'

const STATS: ChatStats = {
  loadDurationMs: 0,
  promptTokens: 10,
  evalTokens: 5,
  totalDurationMs: 1,
  doneReason: 'stop',
}

const done: ProviderChunk = { type: 'done', stats: STATS }

/** A canned reply: plain chunks, or a stream that hangs until the turn is cancelled. */
export type ScriptedReply =
  readonly ProviderChunk[] | { readonly hang: true } | { readonly fail: SirusError }

/** A text reply whose `done` line carries these stats (for example `doneReason: 'length'`). */
export const sayWith = (text: string, stats: Partial<ChatStats>): ScriptedReply => [
  { type: 'content', delta: text },
  { type: 'done', stats: { ...STATS, ...stats } },
]

/** A native tool call whose `done` line carries these stats. */
export const callNativeWith = (
  id: string,
  name: string,
  args: Record<string, unknown>,
  stats: Partial<ChatStats>,
): ScriptedReply => [
  { type: 'toolCalls', calls: [{ id, name, arguments: args } satisfies ToolCall] },
  { type: 'done', stats: { ...STATS, ...stats } },
]

/** A text reply. */
export const say = (text: string): ScriptedReply => [{ type: 'content', delta: text }, done]

/** A native tool-call reply. */
export const callNative = (
  id: string,
  name: string,
  args: Record<string, unknown>,
): ScriptedReply => [
  { type: 'toolCalls', calls: [{ id, name, arguments: args } satisfies ToolCall] },
  done,
]

export interface ScriptedProvider extends ModelProvider {
  /** Every request seen, in order. */
  requests(): readonly ChatRequest[]
  /** True once a hanging stream was closed by the loop. */
  readonly closed: () => boolean
}

function waitForAbort(signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) resolve()
    else
      signal.addEventListener(
        'abort',
        () => {
          resolve()
        },
        { once: true },
      )
  })
}

/** A provider that answers each request with the next scripted reply; running out is an error. */
export function createScriptedProvider(script: readonly ScriptedReply[]): ScriptedProvider {
  let seen: readonly ChatRequest[] = []
  let isClosed = false
  async function* chat(request: ChatRequest, signal: AbortSignal): AsyncGenerator<ProviderChunk> {
    const reply = script[seen.length]
    seen = [...seen, request]
    if (reply === undefined) throw new SirusError('internal', 'script ran out of replies')
    if ('fail' in reply) throw reply.fail
    if ('hang' in reply) {
      try {
        yield { type: 'content', delta: 'partial' }
        await waitForAbort(signal)
        throw new SirusError('cancelled', 'Cancelled')
      } finally {
        isClosed = true
      }
    }
    yield* reply
  }
  return {
    id: 'fake',
    kind: 'ollama',
    chat,
    requests: () => seen,
    closed: () => isClosed,
    listModels: () => Promise.resolve([]),
    loadedModels: () => Promise.resolve([]),
    showModel: () => Promise.reject(new SirusError('unsupported', 'not scripted')),
  }
}
