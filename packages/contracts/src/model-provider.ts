import { z } from 'zod'
import type { ChatRequest } from './chat-request.js'
import type { LoadedModel, ModelDetails, ModelInfo } from './model-info.js'
import type { ProviderChunk } from './provider-chunk.js'

/** One step of a model download: what the runtime said, and how many bytes are in so far. */
export interface PullProgress {
  readonly status: string
  readonly completedBytes?: number
  readonly totalBytes?: number
}

/** What to load: the model, the context it is loaded at, and how long to keep it (-1 forever). */
export interface LoadRequest {
  readonly model: string
  readonly numCtx: number
  readonly keepAliveSeconds: number
}

export const PROVIDER_KINDS = ['ollama', 'openai-compatible', 'cloud'] as const

export const ProviderKindSchema = z.enum(PROVIDER_KINDS)

/** `cloud` means data leaves the machine: always visible and gated. */
export type ProviderKind = z.infer<typeof ProviderKindSchema>

/**
 * One model runtime. Every adapter (Ollama, llama-server, LM Studio, cloud
 * APIs) implements this, so nothing above it knows which runtime it talks to.
 *
 * Failures are thrown as `SirusError` with code `provider_unreachable`,
 * `model_not_found`, `memory_insufficient`, `timeout`, `cancelled` or
 * `context_overflow`. Aborting `signal` ends the stream with `cancelled`.
 */
export interface ModelProvider {
  /** Stable id, referenced by `ModelRef.provider` and profiles' `runtimeId`. */
  readonly id: string
  readonly kind: ProviderKind
  /** Stream one reply: deltas and tool calls, then exactly one `done` chunk. */
  chat(request: ChatRequest, signal: AbortSignal): AsyncIterable<ProviderChunk>
  listModels(signal?: AbortSignal): Promise<readonly ModelInfo[]>
  loadedModels(signal?: AbortSignal): Promise<readonly LoadedModel[]>
  showModel(name: string, signal?: AbortSignal): Promise<ModelDetails>
  /**
   * Free the memory of one loaded model now. Only runtimes that keep models resident implement
   * it (Ollama). Nothing in the runtime calls it on its own: unloading is an explicit action.
   */
  unloadModel?(name: string, signal?: AbortSignal): Promise<void>
  /**
   * Load one model into memory now, at the context given, with no prompt. Only runtimes that
   * keep models resident implement it (Ollama). The caller checks that it fits first.
   */
  loadModel?(request: LoadRequest, signal?: AbortSignal): Promise<void>
  /**
   * Download a model the runtime does not have, reporting progress as it goes. Only called on an
   * explicit user action. The stream ends when the model is ready; a failure is thrown.
   */
  pullModel?(name: string, signal?: AbortSignal): AsyncIterable<PullProgress>
}
