import type { LoadedModel, ModelInfo } from '@sirus/contracts'
import { estimateColdLoadMs } from './load-estimate.js'

/** Provisional: a cold load expected to take at least this long is worth asking about first. */
export const ASK_BEFORE_COLD_LOAD_MS = 15_000

/** The result of the memory check (`weights + KV(context) + 2 GB` against the GPU budget). */
export interface MemoryCheck {
  /** Total memory the runtime may use for models, in bytes. */
  readonly budgetBytes: number
  /** What loading the target needs: weights plus KV cache plus headroom, in bytes. */
  readonly neededBytes: number
  /** Most models the runtime keeps loaded at once, if it limits them. */
  readonly maxLoadedModels?: number
  /** Measured load speed on this machine, if known. */
  readonly loadMsPerGB?: number
}

export interface LoadTarget {
  readonly name: string
  /** The context the caller wants to run at. */
  readonly numCtx: number
}

export interface PlanLoadInput {
  readonly target: LoadTarget
  /** What the runtime holds right now. */
  readonly loaded: readonly LoadedModel[]
  /** The installed models, to find the target's size. */
  readonly roster: readonly ModelInfo[]
  readonly memoryCheck: MemoryCheck
  /** Names of the loaded models SIRUS itself loaded: the only ones it may evict. */
  readonly ownedBy: ReadonlySet<string>
}

export type LoadAction = 'use_loaded' | 'load' | 'ask_user' | 'refuse'

export type LoadReason =
  | 'already_loaded'
  | 'loaded_other_context'
  | 'not_installed'
  | 'too_big'
  | 'blocked_by_foreign'
  | 'free_slot'
  | 'evicts_owned'
  | 'large_cold_load'

export interface LoadPlan {
  readonly action: LoadAction
  readonly reason: LoadReason
  readonly message: string
  /** The context to send: the loaded one when reusing a model another app loaded. */
  readonly numCtx: number
  /** Models this plan would unload. Only ever models SIRUS loaded. */
  readonly wouldEvict: readonly string[]
  readonly estimateMs?: number
}

function plan(
  partial: Omit<LoadPlan, 'wouldEvict'> & { wouldEvict?: readonly string[] },
): LoadPlan {
  return { ...partial, wouldEvict: partial.wouldEvict ?? [] }
}

function planLoaded(input: PlanLoadInput, hit: LoadedModel): LoadPlan | undefined {
  const { target, ownedBy } = input
  if (hit.contextLength === target.numCtx) {
    return plan({
      action: 'use_loaded',
      reason: 'already_loaded',
      message: `${target.name} is loaded`,
      numCtx: target.numCtx,
    })
  }
  if (ownedBy.has(hit.name)) return undefined
  return plan({
    action: 'use_loaded',
    reason: 'loaded_other_context',
    message: `${target.name} is loaded by another app at ${hit.contextLength} tokens; reusing it as is to avoid a reload`,
    numCtx: hit.contextLength,
  })
}

/** The fewest owned models, largest first, whose removal frees enough room and a slot. */
function chooseEvictions(input: PlanLoadInput): readonly string[] | undefined {
  const { loaded, ownedBy, memoryCheck, target } = input
  const resident = loaded.filter((m) => m.name !== target.name)
  const owned = resident
    .filter((m) => ownedBy.has(m.name))
    .sort((a, b) => b.sizeBytes - a.sizeBytes)
  const fits = (kept: readonly LoadedModel[]): boolean => {
    const used = kept.reduce((sum, m) => sum + m.sizeBytes, 0)
    const slotFree =
      memoryCheck.maxLoadedModels === undefined || kept.length < memoryCheck.maxLoadedModels
    return memoryCheck.budgetBytes - used >= memoryCheck.neededBytes && slotFree
  }
  const evict: string[] = []
  let kept = resident
  if (fits(kept)) return evict
  for (const model of owned) {
    evict.push(model.name)
    kept = kept.filter((m) => m.name !== model.name)
    if (fits(kept)) return evict
  }
  return undefined
}

/**
 * Decide what to do before loading `target`. Pure. The rules:
 * - Already loaded: use it (as loaded by another app, at that app's context).
 * - Never plan to evict a model SIRUS did not load. If making room would need
 *   that, refuse and say what blocks it.
 * - A cold load expected to take {@link ASK_BEFORE_COLD_LOAD_MS} or longer asks
 *   the user first, naming the estimate and anything that would be unloaded.
 */
export function planLoad(input: PlanLoadInput): LoadPlan {
  const { target, loaded, roster, memoryCheck } = input
  const hit = loaded.find((m) => m.name === target.name)
  const reuse = hit && planLoaded(input, hit)
  if (reuse) return reuse
  const installed = roster.find((m) => m.name === target.name)
  if (!installed) {
    return plan({
      action: 'refuse',
      reason: 'not_installed',
      message: `${target.name} is not installed`,
      numCtx: target.numCtx,
    })
  }
  if (memoryCheck.neededBytes > memoryCheck.budgetBytes) {
    return plan({
      action: 'refuse',
      reason: 'too_big',
      message: `${target.name} needs more memory than the runtime may use`,
      numCtx: target.numCtx,
    })
  }
  const wouldEvict = chooseEvictions(input)
  if (!wouldEvict) {
    const foreign = loaded
      .filter((m) => !input.ownedBy.has(m.name) && m.name !== target.name)
      .map((m) => m.name)
    return plan({
      action: 'refuse',
      reason: 'blocked_by_foreign',
      message: `No room without unloading models SIRUS did not load: ${foreign.join(', ') || 'none named'}`,
      numCtx: target.numCtx,
    })
  }
  const estimateMs = estimateColdLoadMs(installed.sizeBytes, memoryCheck.loadMsPerGB)
  const large = estimateMs >= ASK_BEFORE_COLD_LOAD_MS
  return plan({
    action: large ? 'ask_user' : 'load',
    reason: large ? 'large_cold_load' : wouldEvict.length > 0 ? 'evicts_owned' : 'free_slot',
    message: `Loading ${target.name} takes about ${Math.round(estimateMs / 1000)} s`,
    numCtx: target.numCtx,
    wouldEvict,
    estimateMs,
  })
}
