import type { LoadedModel } from '@sirus/contracts'
import {
  DEFAULT_KV_BYTES_PER_TOKEN,
  checkFit,
  estimateLoadBytes,
  gpuBudgetBytes,
  type FitResult,
} from '@sirus/provider'

export interface LoadFitInput {
  readonly sizeBytes: number
  readonly numCtx: number
  readonly resident: readonly LoadedModel[]
  readonly totalMemBytes: number
  readonly availableBytes: number
}

/**
 * The memory a load would take and whether it fits right now. Pure. This is the one fit check:
 * the loader, the turn's load guard, the model list and the CLI all go through it.
 */
export function loadFit(input: LoadFitInput): FitResult {
  const needed = estimateLoadBytes(input.sizeBytes, input.numCtx, DEFAULT_KV_BYTES_PER_TOKEN)
  return checkFit({
    neededBytes: needed,
    budgetBytes: gpuBudgetBytes(input.totalMemBytes),
    loadedVramBytes: input.resident.reduce((sum, entry) => sum + entry.vramBytes, 0),
    availableBytes: input.availableBytes,
  })
}
