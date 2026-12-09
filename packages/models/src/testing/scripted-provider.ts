/** Test doubles: a provider that replays canned chunks. For tests only; never imported by product code. */
import {
  SirusError,
  type ChatRequest,
  type ChatStats,
  type LoadedModel,
  type ModelDetails,
  type ModelInfo,
  type ModelProvider,
  type ProviderChunk,
  type ToolCall,
} from '@sirus/contracts'

export type Reply = readonly ProviderChunk[] | SirusError
export type Script = (request: ChatRequest, index: number) => Reply

export const DIGEST = 'a1b2c3d4e5f60718293a4b5c6d7e8f90'

export function stats(patch: Partial<ChatStats> = {}): ChatStats {
  return {
    loadDurationMs: 0,
    promptTokens: 20,
    evalTokens: 10,
    totalDurationMs: 1000,
    doneReason: 'stop',
    evalDurationMs: 500,
    promptEvalDurationMs: 100,
    ...patch,
  }
}

export interface ReplyParts {
  readonly content?: string
  readonly thinking?: string
  readonly calls?: readonly (readonly [string, Record<string, unknown>])[]
  readonly stats?: Partial<ChatStats>
}

let callCounter = 0

/** A well-formed stream: thinking, content, tool calls, then exactly one `done`. */
export function reply(parts: ReplyParts = {}): readonly ProviderChunk[] {
  const calls: ToolCall[] = (parts.calls ?? []).map(([name, args]) => {
    callCounter += 1
    return { id: `call-${callCounter}`, name, arguments: args }
  })
  return [
    ...(parts.thinking ? [{ type: 'thinking', delta: parts.thinking } as const] : []),
    ...(parts.content ? [{ type: 'content', delta: parts.content } as const] : []),
    ...(calls.length > 0 ? [{ type: 'toolCalls', calls } as const] : []),
    { type: 'done', stats: stats(parts.stats) },
  ]
}

export function modelInfo(name: string, patch: Partial<ModelInfo> = {}): ModelInfo {
  return { name, digest: DIGEST, sizeBytes: 6_000_000_000, parameterSize: '9B', ...patch }
}

export function modelDetails(name: string, patch: Partial<ModelDetails> = {}): ModelDetails {
  return {
    name,
    families: ['example'],
    parameterSize: '9B',
    quantization: 'Q4_K_M',
    capabilities: { tools: true, vision: false, thinking: true, embedding: false },
    maxContext: 262144,
    ...patch,
  }
}

export interface ScriptedOptions {
  readonly script: Script
  readonly models?: readonly ModelInfo[]
  readonly details?: Readonly<Record<string, ModelDetails | Error>>
  readonly loaded?: readonly LoadedModel[]
  readonly listError?: Error
}

export interface ScriptedProvider extends ModelProvider {
  readonly requests: readonly ChatRequest[]
}

export function createScriptedProvider(options: ScriptedOptions): ScriptedProvider {
  const requests: ChatRequest[] = []
  const models = options.models ?? [modelInfo('example:9b')]
  return {
    id: 'scripted',
    kind: 'ollama',
    requests,
    chat(request, signal) {
      requests.push(request)
      const next = options.script(request, requests.length - 1)
      return (async function* () {
        await Promise.resolve()
        if (signal.aborted) throw new SirusError('cancelled', 'Cancelled')
        if (next instanceof SirusError) throw next
        yield* next
      })()
    },
    listModels() {
      return options.listError ? Promise.reject(options.listError) : Promise.resolve(models)
    },
    loadedModels: () => Promise.resolve(options.loaded ?? []),
    showModel(name) {
      const found = options.details?.[name] ?? modelDetails(name)
      return found instanceof Error ? Promise.reject(found) : Promise.resolve(found)
    },
  }
}
