import {
  type ChatRequest,
  type IdGen,
  type ModelProvider,
  type ProviderChunk,
  SirusError,
  randomIdGen,
} from '@sirus/contracts'
import { type FetchLike, type HttpCall, mapHttpStatus, requestJson, streamLines } from './http.js'
import { FAR_FUTURE, UNKNOWN_CONTEXT } from './constants.js'
import { openaiChunks } from './openai-chunks.js'
import { buildOpenAIBody } from './openai-request.js'
import { OpenAIModels } from './openai-wire.js'
import { type Timeouts, resolveTimeouts } from './timeouts.js'

export interface OpenAICompatibleOptions {
  /** The server root without `/v1`, for example `http://127.0.0.1:8080`. */
  readonly baseUrl: string
  readonly apiKey?: string
  /** Defaults to `openai-compatible`. */
  readonly id?: string
  readonly kind?: 'openai-compatible'
  readonly fetch?: FetchLike
  readonly timeouts?: Partial<Timeouts>
  readonly ids?: IdGen
}

/** Placeholder digest: OpenAI-style servers report no content digest. */
const NO_DIGEST = 'unknown'

/**
 * Adapter for llama-server, LM Studio or any custom OpenAI-compatible URL.
 *
 * Limits, by design:
 * - The context size is fixed by the server at launch, so `numCtx` is ignored.
 * - `/v1/models` lists what the server offers, not what is resident, so
 *   `loadedModels` returns that same list with sizes unknown (0).
 * - `showModel` knows only the name; capabilities are all false because the
 *   runtime reports none (the probe decides what a model can do).
 */
export function createOpenAICompatibleProvider(options: OpenAICompatibleOptions): ModelProvider {
  const base = options.baseUrl.replace(/\/+$/, '')
  const doFetch: FetchLike = options.fetch ?? ((url, init) => fetch(url, init))
  const timeouts = resolveTimeouts(options.timeouts)
  const ids = options.ids ?? randomIdGen
  const headers = {
    'content-type': 'application/json',
    ...(options.apiKey === undefined ? {} : { authorization: `Bearer ${options.apiKey}` }),
  }
  const call = (path: string, init: RequestInit, signal: AbortSignal | undefined): HttpCall => ({
    fetch: doFetch,
    url: `${base}${path}`,
    init: { ...init, headers },
    signal,
    timeouts,
    mapStatus: mapHttpStatus,
  })
  const list = async (signal: AbortSignal | undefined): Promise<readonly string[]> =>
    (await requestJson(call('/v1/models', { method: 'GET' }, signal), OpenAIModels)).data.map(
      (model) => model.id,
    )

  return {
    id: options.id ?? 'openai-compatible',
    kind: 'openai-compatible',
    chat(request: ChatRequest, signal: AbortSignal): AsyncIterable<ProviderChunk> {
      const init = { method: 'POST', body: JSON.stringify(buildOpenAIBody(request)) }
      return openaiChunks(streamLines(call('/v1/chat/completions', init, signal)), ids)
    },
    async listModels(signal) {
      return (await list(signal)).map((name) => ({ name, digest: NO_DIGEST, sizeBytes: 0 }))
    },
    async loadedModels(signal) {
      return (await list(signal)).map((name) => ({
        name,
        digest: NO_DIGEST,
        sizeBytes: 0,
        vramBytes: 0,
        contextLength: UNKNOWN_CONTEXT,
        expiresAt: FAR_FUTURE,
      }))
    },
    async showModel(name, signal) {
      if (!(await list(signal)).includes(name)) {
        throw new SirusError('model_not_found', `The server does not list a model named ${name}`)
      }
      return {
        name,
        families: [],
        parameterSize: '',
        quantization: '',
        capabilities: { tools: false, vision: false, thinking: false, embedding: false },
        maxContext: UNKNOWN_CONTEXT,
      }
    },
  }
}
