import type { LoadedModel } from '@sirus/contracts'

const GIB = 1024 ** 3
const KIB = 1024

/** Working memory a load needs beyond weights and KV cache (a conservative "+ 2 GB"). */
export const LOAD_OVERHEAD_BYTES = 2 * GIB

/**
 * Rough KV-cache cost of one context token, in bytes. Real cost depends on the
 * model's layers, KV heads and cache type; 128 KiB/token is deliberately on
 * the high side for the 3-32B models SIRUS targets, so the check errs towards
 * "does not fit" rather than a swap-to-disk surprise. Pass `kvBytesPerToken`
 * when the model's real figure is known.
 */
export const DEFAULT_KV_BYTES_PER_TOKEN = 128 * KIB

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
