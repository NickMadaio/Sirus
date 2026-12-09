import {
  ModelDetailsSchema,
  toSirusError,
  type ModelDetails,
  type ModelInfo,
  type ModelProvider,
} from '@sirus/contracts'

export interface DiscoveredModel {
  readonly info: ModelInfo
  readonly details: ModelDetails
  /** False for embedding-only models: listed, but never offered for chat. */
  readonly usableForChat: boolean
}

export interface DiscoveryError {
  readonly name: string
  readonly code: string
  readonly message: string
}

export interface Discovery {
  readonly models: readonly DiscoveredModel[]
  readonly errors: readonly DiscoveryError[]
}

type Outcome =
  | { readonly ok: true; readonly model: DiscoveredModel }
  | { readonly ok: false; readonly error: DiscoveryError }

/**
 * How many models are read at once. The runtime may be shared with another app (ORION), so
 * listing models never sends it a burst of one request per installed model.
 */
const MAX_IN_FLIGHT = 4

/** `run` over `items` with at most `limit` running at once; results keep the input order. */
async function mapLimited<T, R>(
  items: readonly T[],
  limit: number,
  run: (item: T) => Promise<R>,
): Promise<readonly R[]> {
  const results: R[] = new Array<R>(items.length)
  let next = 0
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const at = next
      next += 1
      results[at] = await run(items[at] as T)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return results
}

async function inspect(
  provider: ModelProvider,
  info: ModelInfo,
  signal: AbortSignal | undefined,
): Promise<Outcome> {
  try {
    const details = ModelDetailsSchema.parse(await provider.showModel(info.name, signal))
    return { ok: true, model: { info, details, usableForChat: !details.capabilities.embedding } }
  } catch (cause) {
    if (signal?.aborted) throw toSirusError(cause)
    const failure = toSirusError(cause, 'validation')
    return { ok: false, error: { name: info.name, code: failure.code, message: failure.message } }
  }
}

/**
 * List the runtime's models and read each one's details. A model whose
 * metadata is odd (an `hf.co` import, say) becomes an error entry; it never
 * stops the others. Embedding-only models are listed but flagged not usable
 * for chat. A failure of the list call itself is thrown. At most four models are read at
 * once.
 */
export async function discoverModels(
  provider: ModelProvider,
  signal?: AbortSignal,
): Promise<Discovery> {
  const listed = await provider.listModels(signal)
  const outcomes = await mapLimited(listed, MAX_IN_FLIGHT, (info) =>
    inspect(provider, info, signal),
  )
  return {
    models: outcomes.flatMap((o) => (o.ok ? [o.model] : [])),
    errors: outcomes.flatMap((o) => (o.ok ? [] : [o.error])),
  }
}
