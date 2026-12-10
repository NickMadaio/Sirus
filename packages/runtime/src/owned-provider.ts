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
  const loadModel = (request: LoadRequest, signal?: AbortSignal): Promise<void> =>
    trackedLoad({ provider, ownership, now }, request, signal, inner)
  return { ...provider, chat, loadModel }
}

/**
 * Run `load` as a request SIRUS makes: told to the registry before and after, with a fresh look
 * at what is loaded, so the model counts as SIRUS's once it lands. Any way of loading goes
 * through here, the runtime's own or a decision model's.
 */
export async function trackedLoad(
  context: {
    readonly provider: Pick<ModelProvider, 'loadedModels'>
    readonly ownership: Ownership
    readonly now: () => number
  },
  request: LoadRequest,
  signal: AbortSignal | undefined,
  load: (request: LoadRequest, signal?: AbortSignal) => Promise<void>,
): Promise<void> {
  const { provider, ownership, now } = context
  const { model } = request
  const lookSignal = signal ?? new AbortController().signal
  const look = () => provider.loadedModels(lookSignal).catch(() => undefined)
  const before = ownership.phaseOf(model) === 'planned' ? await look() : undefined
  ownership.requestSent(model, before, now(), request.keepAliveSeconds)
  try {
    await load(request, signal)
    if (ownership.phaseOf(model) === 'sent') {
      ownership.requestStreaming(model, await look(), now())
    }
  } finally {
    ownership.requestEnded(model, now())
  }
}
