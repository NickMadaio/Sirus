import {
  SirusError,
  type LoadedModel,
  type ModelInfo,
  type ModelProvider,
} from '@sirus/contracts'
import { keepAliveFor, type Ownership, type ProfileStore } from '@sirus/models'
import {
  DEFAULT_KV_BYTES_PER_TOKEN,
  checkFit,
  estimateLoadBytes,
  gpuBudgetBytes,
  type FitResult,
} from '@sirus/provider'
import { formatBytes } from './format-bytes.js'
import { readResident } from './memory-status.js'
import type { RosterCache } from './roster-cache.js'
import { planTarget, type TargetInput } from './target.js'

/** A load refused because it would not fit in memory. Nothing was loaded or unloaded. */
export class WontFitError extends SirusError {
  readonly neededBytes: number
  readonly roomBytes: number
  /** Models SIRUS loaded that it could unload to make room. Never another app's. */
  readonly unloadable: readonly string[]
  constructor(message: string, neededBytes: number, roomBytes: number, unloadable: string[]) {
    super('memory_insufficient', message, {
      details: { reason: 'wont_fit', neededBytes, roomBytes, unloadable },
    })
    this.name = 'WontFitError'
    this.neededBytes = neededBytes
    this.roomBytes = roomBytes
    this.unloadable = unloadable
  }
}

export interface LoadFitInput {
  readonly sizeBytes: number
  readonly numCtx: number
  readonly resident: readonly LoadedModel[]
  readonly totalMemBytes: number
  readonly availableBytes: number
}

/** The memory a load would take and whether it fits right now. Pure. */
export function loadFit(input: LoadFitInput): FitResult {
  const needed = estimateLoadBytes(input.sizeBytes, input.numCtx, DEFAULT_KV_BYTES_PER_TOKEN)
  return checkFit({
    neededBytes: needed,
    budgetBytes: gpuBudgetBytes(input.totalMemBytes),
    loadedVramBytes: input.resident.reduce((sum, entry) => sum + entry.vramBytes, 0),
    availableBytes: input.availableBytes,
  })
}

export interface ModelLoaderDeps {
  readonly provider: ModelProvider
  readonly ownership: Ownership
  readonly roster: RosterCache
  readonly profiles: ProfileStore
  readonly totalMemBytes: number
  readonly availableMemBytes: () => Promise<number>
  readonly now: () => number
  readonly keepAliveSeconds: number
}

/** What loading a model would take, and whether the machine has the room. */
export interface LoadAssessment {
  readonly info: ModelInfo
  readonly numCtx: number
  readonly alreadyLoaded: boolean
  readonly neededBytes: number
  readonly fit: FitResult
  /** SIRUS-loaded models whose unloading would make it fit; empty when none would. */
  readonly unloadable: readonly string[]
}

export interface LoadResult {
  readonly model: string
  readonly numCtx: number
  readonly status: 'loaded' | 'already_loaded'
}

export interface ModelLoader {
  assess(model: string, numCtx?: number): Promise<LoadAssessment>
  /** Load a model that fits and make it SIRUS's. A loaded model is left exactly as it is. */
  load(model: string, numCtx?: number, signal?: AbortSignal): Promise<LoadResult>
}

/** Owned models, biggest first, taken until the load would fit without them (else none). */
function unloadableFor(
  needed: number,
  inputs: { budget: number; loaded: readonly LoadedModel[]; available: number },
  owned: ReadonlySet<string>,
): readonly string[] {
  const mine = inputs.loaded
    .filter((model) => owned.has(model.name))
    .sort((a, b) => b.sizeBytes - a.sizeBytes)
  const picked: string[] = []
  let freedVram = 0
  let freedRam = 0
  for (const model of mine) {
    picked.push(model.name)
    freedVram += model.vramBytes
    freedRam += model.sizeBytes
    const loadedVram = inputs.loaded.reduce((sum, entry) => sum + entry.vramBytes, 0) - freedVram
    const fits = checkFit({
      neededBytes: needed,
      budgetBytes: inputs.budget,
      loadedVramBytes: loadedVram,
      availableBytes: inputs.available + freedRam,
    }).fits
    if (fits) return picked
  }
  return []
}

function wontFitMessage(info: ModelInfo, needed: number, room: number, unload: readonly string[]) {
  const head = `${info.name} needs about ${formatBytes(needed)}, but only ${formatBytes(room)} is free.`
  const tail =
    unload.length > 0
      ? ` SIRUS loaded ${unload.join(', ')}, so you can unload it and try again.`
      : ' Close something or choose a smaller model; SIRUS will not unload another app\'s model.'
  return head + tail
}

/** The refusal for a load that does not fit, with the numbers and what SIRUS could unload. */
export function wontFitError(found: LoadAssessment): WontFitError {
  const { info, neededBytes, fit, unloadable } = found
  const message = wontFitMessage(info, neededBytes, fit.roomBytes, unloadable)
  return new WontFitError(message, neededBytes, fit.roomBytes, [...unloadable])
}

export function createModelLoader(deps: ModelLoaderDeps): ModelLoader {
  const { provider, ownership } = deps
  let loading: ReadonlySet<string> = new Set()

  const targetInput = (model: string, numCtx: number | undefined): TargetInput => ({
    provider,
    profiles: deps.profiles,
    defaultModel: undefined,
    allowLoad: true,
    keepAliveSeconds: deps.keepAliveSeconds,
    nowMs: deps.now(),
    totalMemBytes: deps.totalMemBytes,
    model,
    numCtx,
    ownership,
    roster: deps.roster,
  })

  async function assess(model: string, numCtx?: number): Promise<LoadAssessment> {
    const [resident, available, roster] = await Promise.all([
      readResident(provider, ownership, deps.now()),
      deps.availableMemBytes(),
      deps.roster.list(),
    ])
    const plan = await planTarget(targetInput(model, numCtx), model, roster, resident)
    const fit = loadFit({
      sizeBytes: plan.info.sizeBytes,
      numCtx: plan.numCtx,
      resident,
      totalMemBytes: deps.totalMemBytes,
      availableBytes: available,
    })
    const needed = fit.neededBytes
    const budget = gpuBudgetBytes(deps.totalMemBytes)
    const unloadable = fit.fits
      ? []
      : unloadableFor(needed, { budget, loaded: resident, available }, ownership.ownedNames())
    return {
      info: plan.info,
      numCtx: plan.numCtx,
      alreadyLoaded: plan.hit !== undefined,
      neededBytes: needed,
      fit,
      unloadable,
    }
  }

  async function doLoad(model: string, numCtx: number | undefined, signal?: AbortSignal) {
    if (provider.kind !== 'ollama' || provider.loadModel === undefined) {
      throw new SirusError('unsupported', 'This runtime loads models by itself when they are used.')
    }
    const found = await assess(model, numCtx)
    if (found.alreadyLoaded) {
      return { model, numCtx: found.numCtx, status: 'already_loaded' } as const
    }
    if (!found.fit.fits) {
      throw wontFitError(found)
    }
    ownership.recordLoad(model, found.numCtx, deps.now())
    const resident = await provider.loadedModels(signal)
    const keepAliveSeconds = keepAliveFor({
      loaded: resident,
      model,
      now: deps.now(),
      configuredSeconds: deps.keepAliveSeconds,
    })
    await provider.loadModel({ model, numCtx: found.numCtx, keepAliveSeconds }, signal)
    return { model, numCtx: found.numCtx, status: 'loaded' } as const
  }

  return {
    assess,
    async load(model, numCtx, signal) {
      if (loading.has(model)) {
        throw new SirusError('validation', `${model} is already being loaded.`, {
          details: { conflict: true },
        })
      }
      loading = new Set([...loading, model])
      try {
        return await doLoad(model, numCtx, signal)
      } finally {
        loading = new Set([...loading].filter((entry) => entry !== model))
      }
    },
  }
}
