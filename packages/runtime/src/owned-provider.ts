import type { ChatRequest, LoadRequest, ModelProvider, ProviderChunk } from '@sirus/contracts'
import type { Ownership } from '@sirus/models'

/**
 * The provider, with SIRUS's own requests reported to the ownership registry: that a request is
 * about to go out (after a fresh look at what is loaded), that its reply began, and that it
 * ended. This is what lets a model count as SIRUS's only when SIRUS's request really loaded it.
 */
export function trackOwnership(
  provider: ModelProvider,
  ownership: Ownership,
  now: () => number,
): ModelProvider {
  if (provider.kind !== 'ollama') return provider
  const look = (signal: AbortSignal) => provider.loadedModels(signal).catch(() => undefined)
  async function* chat(request: ChatRequest, signal: AbortSignal): AsyncGenerator<ProviderChunk> {
    const { model } = request
    const planned = ownership.phaseOf(model) === 'planned'
    const before = planned ? await look(signal) : undefined
    ownership.requestSent(model, before, now(), request.keepAlive)
    let started = false
    try {
      for await (const part of provider.chat(request, signal)) {
        if (!started) {
          started = true
          if (ownership.phaseOf(model) === 'sent') {
            ownership.requestStreaming(model, await look(signal), now())
          }
        }
        yield part
      }
    } finally {
      ownership.requestEnded(model, now())
    }
  }
  const inner = provider.loadModel?.bind(provider)
  if (inner === undefined) return { ...provider, chat }
  /** An explicit load is a request like any other: it makes the model SIRUS's when it lands. */
  async function loadModel(request: LoadRequest, signal?: AbortSignal): Promise<void> {
    const { model } = request
    const lookSignal = signal ?? new AbortController().signal
    const before = ownership.phaseOf(model) === 'planned' ? await look(lookSignal) : undefined
    ownership.requestSent(model, before, now(), request.keepAliveSeconds)
    try {
      await inner?.(request, signal)
      if (ownership.phaseOf(model) === 'sent') {
        ownership.requestStreaming(model, await look(lookSignal), now())
      }
    } finally {
      ownership.requestEnded(model, now())
    }
  }
  return { ...provider, chat, loadModel }
}
