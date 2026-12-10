import type { LoadedModel, ModelProvider, SystemMemory } from '@sirus/contracts'
import type { Ownership } from '@sirus/models'
import { AVAILABLE_MARGIN_BYTES, gpuBudgetBytes } from '@sirus/provider'

export interface MemoryStatusInput {
  readonly provider: Pick<ModelProvider, 'kind' | 'loadedModels'>
  readonly ownership: Ownership
  readonly totalMemBytes: number
  readonly availableMemBytes: () => Promise<number>
  readonly nowMs: number
}

/** What the runtime holds, read fresh, and ownership told about it. Empty for other runtimes. */
export async function readResident(
  provider: MemoryStatusInput['provider'],
  ownership: Ownership,
  nowMs: number,
): Promise<readonly LoadedModel[]> {
  if (provider.kind !== 'ollama') return []
  const loaded = await provider.loadedModels()
  ownership.observe(loaded, nowMs)
  return loaded
}

const sum = (models: readonly { readonly sizeBytes: number }[]): number =>
  models.reduce((total, model) => total + model.sizeBytes, 0)

/**
 * The machine's memory now: total, available, the GPU budget, and each loaded model with who
 * loaded it. A model counts as SIRUS's only when ownership says so; every other model is another
 * app's.
 */
export async function memoryStatus(input: MemoryStatusInput): Promise<SystemMemory> {
  const [loaded, availableBytes] = await Promise.all([
    readResident(input.provider, input.ownership, input.nowMs),
    input.availableMemBytes(),
  ])
  const models = loaded.map((model) => ({
    name: model.name,
    sizeBytes: model.sizeBytes,
    vramBytes: model.vramBytes,
    contextLength: model.contextLength,
    expiresAt: model.expiresAt,
    owner: input.ownership.isOwned(model.name) ? ('sirus' as const) : ('other' as const),
  }))
  return {
    totalBytes: input.totalMemBytes,
    availableBytes: Math.max(0, Math.round(availableBytes)),
    gpuBudgetBytes: gpuBudgetBytes(input.totalMemBytes),
    marginBytes: AVAILABLE_MARGIN_BYTES,
    sirusBytes: sum(models.filter((model) => model.owner === 'sirus')),
    otherBytes: sum(models.filter((model) => model.owner === 'other')),
    loaded: models,
  }
}
