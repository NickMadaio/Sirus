import {
  type ChatRequest,
  type IdGen,
  type ModelProvider,
  type ProviderChunk,
  randomIdGen,
} from '@sirus/contracts'
import { z } from 'zod'
import { type FetchLike, type HttpCall, requestJson, streamLines } from './http.js'
import { mapOllamaStatus } from './ollama-errors.js'
import { toLoadedModels, toModelDetails, toModelInfos } from './ollama-models.js'
import { buildOllamaBody } from './ollama-request.js'
import { ollamaChunks } from './ollama-chunks.js'
import { OllamaPs, OllamaShow, OllamaTags } from './ollama-wire.js'
import { type Timeouts, resolveTimeouts } from './timeouts.js'

export interface OllamaProviderOptions {
  /** For example `http://127.0.0.1:11434`. */
  readonly baseUrl: string
  /** Defaults to `ollama`. */
  readonly id?: string
  /** Defaults to the global `fetch`. */
  readonly fetch?: FetchLike
  readonly timeouts?: Partial<Timeouts>
  /** Source of tool-call ids, since Ollama sends none. Defaults to random ids. */
  readonly ids?: IdGen
}

const JSON_HEADERS = { 'content-type': 'application/json' }

/** `/api/generate` answers an unload with a small object; nothing in it is needed. */
const OllamaUnloaded = z.looseObject({})

/**
 * The Ollama adapter. It always sends `options.num_ctx`, streams NDJSON from
 * `/api/chat`, and unloads a model only when `unloadModel` is called for it.
 */
export function createOllamaProvider(options: OllamaProviderOptions): ModelProvider {
  const base = options.baseUrl.replace(/\/+$/, '')
  const doFetch: FetchLike = options.fetch ?? ((url, init) => fetch(url, init))
  const timeouts = resolveTimeouts(options.timeouts)
  const ids = options.ids ?? randomIdGen

  const call = (path: string, init: RequestInit, signal: AbortSignal | undefined): HttpCall => ({
    fetch: doFetch,
    url: `${base}${path}`,
    init,
    signal,
    timeouts,
    mapStatus: mapOllamaStatus,
  })

  return {
    id: options.id ?? 'ollama',
    kind: 'ollama',
    chat(request: ChatRequest, signal: AbortSignal): AsyncIterable<ProviderChunk> {
      const init = {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify(buildOllamaBody(request)),
      }
      return ollamaChunks(streamLines(call('/api/chat', init, signal)), ids)
    },
    async listModels(signal) {
      return toModelInfos(
        await requestJson(call('/api/tags', { method: 'GET' }, signal), OllamaTags),
      )
    },
    async loadedModels(signal) {
      return toLoadedModels(await requestJson(call('/api/ps', { method: 'GET' }, signal), OllamaPs))
    },
    async showModel(name, signal) {
      const init = { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ model: name }) }
      return toModelDetails(name, await requestJson(call('/api/show', init, signal), OllamaShow))
    },
    async unloadModel(name, signal) {
      const init = {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify({ model: name, keep_alive: 0 }),
      }
      await requestJson(call('/api/generate', init, signal), OllamaUnloaded)
    },
  }
}
