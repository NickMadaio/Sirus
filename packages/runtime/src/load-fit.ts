import type { LoadedModel } from '@sirus/contracts'
import {
  checkFit,
  estimateKvBytesPerToken,
  estimateLoadBytes,
  gpuBudgetBytes,
  type FitResult,
} from '@sirus/provider'

/**
 * The smallest context SIRUS will shrink a load to so that it fits. A turn's system prompt and
 * tool list alone take several thousand tokens, so below 16K an agent turn runs out of room.
 */
export const MIN_LOAD_NUM_CTX = 16384

export interface LoadFitInput {
  readonly sizeBytes: number
  readonly numCtx: number
  readonly resident: readonly LoadedModel[]
  readonly totalMemBytes: number
  readonly availableBytes: number
  /** The model's real KV cost per token (`ModelDetails.kvBytesPerToken`); a size-scaled guess if not. */
  readonly kvBytesPerToken?: number | undefined
}

/** The KV cost per token to size a load with: the model's own figure, else a size-scaled one. */
export const kvPerToken = (sizeBytes: number, kvBytesPerToken: number | undefined): number =>
  kvBytesPerToken ?? estimateKvBytesPerToken(sizeBytes)

/** What a load takes, weights plus KV for `numCtx` plus overhead. */
export const loadBytes = (input: Pick<LoadFitInput, 'sizeBytes' | 'numCtx' | 'kvBytesPerToken'>) =>
  estimateLoadBytes(
    input.sizeBytes,
    input.numCtx,
    kvPerToken(input.sizeBytes, input.kvBytesPerToken),
  )

/**
 * The memory a load would take and whether it fits right now. Pure. This is the one fit check:
 * the loader, the turn's load guard, the model list and the CLI all go through it.
 */
export function loadFit(input: LoadFitInput): FitResult {
  return checkFit({
    neededBytes: loadBytes(input),
    budgetBytes: gpuBudgetBytes(input.totalMemBytes),
    loadedVramBytes: input.resident.reduce((sum, entry) => sum + entry.vramBytes, 0),
    availableBytes: input.availableBytes,
  })
}

export interface ShrunkFit {
  readonly numCtx: number
  readonly fit: FitResult
}

/**
 * The context to load a model at when the user did not choose one: the wanted context if it
 * fits, else the largest halving of it (down to `MIN_LOAD_NUM_CTX`) that does. When none fits
 * the answer is the wanted context and its refusal, so the numbers shown are the usual ones.
 */
export function fitContext(input: LoadFitInput): ShrunkFit {
  const wanted = loadFit(input)
  if (wanted.fits) return { numCtx: input.numCtx, fit: wanted }
  for (let ctx = Math.floor(input.numCtx / 2); ctx >= MIN_LOAD_NUM_CTX; ctx = Math.floor(ctx / 2)) {
    const fit = loadFit({ ...input, numCtx: ctx })
    if (fit.fits) return { numCtx: ctx, fit }
  }
  return { numCtx: input.numCtx, fit: wanted }
}
