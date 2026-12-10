import type { LoadedModel } from '@sirus/contracts'

const GIB = 1024 ** 3
const KIB = 1024

/** Working memory a load needs beyond weights and KV cache (Docs/05 §1: "+ 2 GB"). */
export const LOAD_OVERHEAD_BYTES = 2 * GIB

/**
 * Rough KV-cache cost of one context token, in bytes. Real cost depends on the
 * model's layers, KV heads and cache type; 128 KiB/token is deliberately on
 * the high side for the 3-32B models SIRUS targets, so the check errs towards
 * "does not fit" rather than a swap-to-disk surprise. Only a blanket default now:
 * SIRUS sizes a load with the model's own figure, else `estimateKvBytesPerToken`.
 */
export const DEFAULT_KV_BYTES_PER_TOKEN = 128 * KIB

const MIN_KV_BYTES_PER_TOKEN = 48 * KIB
const MAX_KV_BYTES_PER_TOKEN = 320 * KIB
const KV_BASE_BYTES = 48 * KIB
const KV_BYTES_PER_WEIGHT_GIB = 24 * KIB

/**
 * KV cost per token when the model's architecture is unknown: it grows with the weights (more
 * layers and wider heads), from a small model's ~50 KiB to a large one's ~320 KiB. Conservative
 * against real figures (a 3B is ~110 KiB, an 8B ~130 KiB, a 70B ~320 KiB). Prefer the real
 * number from `/api/show` (`ModelDetails.kvBytesPerToken`) when it is known.
 */
export function estimateKvBytesPerToken(sizeBytes: number): number {
  const scaled = KV_BASE_BYTES + (sizeBytes / GIB) * KV_BYTES_PER_WEIGHT_GIB
  return Math.round(Math.min(MAX_KV_BYTES_PER_TOKEN, Math.max(MIN_KV_BYTES_PER_TOKEN, scaled)))
}

export interface MemoryCheckInput {
  readonly model: string
  /** Weights size, from `ModelInfo.sizeBytes`. */
  readonly sizeBytes: number
  readonly numCtx: number
  /** Everything resident right now, from `loadedModels()`. */
  readonly loaded: readonly LoadedModel[]
  readonly systemTotalBytes: number
  /** The GPU-usable limit when known (macOS `iogpu.wired_limit_mb`, a GPU's VRAM). */
  readonly wiredLimitBytes?: number
  readonly kvBytesPerToken?: number
}

export interface MemoryCheck {
  /** True when the load fits in free memory without unloading anything. */
  readonly ok: boolean
  readonly neededBytes: number
  readonly freeBytes: number
  /** Models that would have to go for this load to fit. The caller decides; this never evicts. */
  readonly wouldEvict: readonly LoadedModel[]
}

/**
 * The GPU budget: the known limit, else a share of system memory. macOS gives
 * the GPU about two thirds of RAM up to 36 GB and three quarters above that.
 */
export function gpuBudgetBytes(systemTotalBytes: number, wiredLimitBytes?: number): number {
  if (wiredLimitBytes !== undefined && wiredLimitBytes > 0) return wiredLimitBytes
  return Math.floor(systemTotalBytes * (systemTotalBytes > 36 * GIB ? 0.75 : 2 / 3))
}

/** Estimated bytes to load: weights + KV cache (numCtx x bytes per token) + fixed overhead. */
export function estimateLoadBytes(
  sizeBytes: number,
  numCtx: number,
  kvBytesPerToken: number,
): number {
  return sizeBytes + numCtx * kvBytesPerToken + LOAD_OVERHEAD_BYTES
}

function pickEvictions(others: readonly LoadedModel[], shortfall: number): readonly LoadedModel[] {
  const bySize = [...others].sort((a, b) => b.sizeBytes - a.sizeBytes)
  const picked: LoadedModel[] = []
  let freed = 0
  for (const model of bySize) {
    if (freed >= shortfall) break
    picked.push(model)
    freed += model.sizeBytes
  }
  return picked
}

/**
 * Pure memory check before a load. A model already resident with at least
 * `numCtx` needs nothing. A resident model at a smaller context is being
 * reloaded, so its current memory counts as free. Never unloads anything.
 */
export function checkMemoryForLoad(input: MemoryCheckInput): MemoryCheck {
  const budget = gpuBudgetBytes(input.systemTotalBytes, input.wiredLimitBytes)
  const self = input.loaded.find((entry) => entry.name === input.model)
  const others = input.loaded.filter((entry) => entry.name !== input.model)
  const freeBytes = Math.max(0, budget - others.reduce((sum, entry) => sum + entry.sizeBytes, 0))
  if (self !== undefined && self.contextLength >= input.numCtx) {
    return { ok: true, neededBytes: 0, freeBytes, wouldEvict: [] }
  }
  const neededBytes = estimateLoadBytes(
    input.sizeBytes,
    input.numCtx,
    input.kvBytesPerToken ?? DEFAULT_KV_BYTES_PER_TOKEN,
  )
  if (neededBytes <= freeBytes) return { ok: true, neededBytes, freeBytes, wouldEvict: [] }
  return {
    ok: false,
    neededBytes,
    freeBytes,
    wouldEvict: pickEvictions(others, neededBytes - freeBytes),
  }
}

/** Memory the machine keeps for the system and other apps after a load (1.5 GiB). */
export const AVAILABLE_MARGIN_BYTES = 1.5 * GIB

export interface FitInput {
  /** What the load needs: weights, KV cache and overhead (see `estimateLoadBytes`). */
  readonly neededBytes: number
  /** The GPU-usable memory (see `gpuBudgetBytes`). */
  readonly budgetBytes: number
  /** Memory the loaded models already hold in the GPU budget. */
  readonly loadedVramBytes: number
  /** Memory the operating system could give a new process right now. */
  readonly availableBytes: number
}

export interface FitResult {
  readonly fits: boolean
  readonly neededBytes: number
  /** The room a load has: the smaller of what is left of the budget and the free RAM less margin. */
  readonly roomBytes: number
  /** What is left of the GPU budget after the loaded models. */
  readonly budgetLeftBytes: number
  /** Free RAM less the safety margin. */
  readonly ramLeftBytes: number
}

/**
 * Whether a load fits: it must fit inside the GPU budget that the loaded models have not taken,
 * and inside the RAM that is free less a margin. Pure; nothing is loaded or unloaded here.
 */
export function checkFit(input: FitInput): FitResult {
  const budgetLeftBytes = Math.max(0, input.budgetBytes - input.loadedVramBytes)
  const ramLeftBytes = Math.max(0, input.availableBytes - AVAILABLE_MARGIN_BYTES)
  const roomBytes = Math.min(budgetLeftBytes, ramLeftBytes)
  return {
    fits: input.neededBytes <= roomBytes,
    neededBytes: input.neededBytes,
    roomBytes,
    budgetLeftBytes,
    ramLeftBytes,
  }
}
