import {
  SirusError,
  type LoadRequest,
  type LoadedModel,
  type ModelInfo,
  type ModelProvider,
} from '@sirus/contracts'
import { keepAliveFor, type Ownership, type ProfileStore } from '@sirus/models'
import { checkFit, gpuBudgetBytes, type FitResult } from '@sirus/provider'
import { fitContext, loadFit } from './load-fit.js'
import { wontFitText, type SmallerChoice } from './wont-fit-copy.js'
import { readResident } from './memory-status.js'
import type { RosterCache } from './roster-cache.js'
import { trackedLoad } from './owned-provider.js'
import { planTarget, type TargetInput } from './target.js'

export { loadFit, fitContext, type LoadFitInput } from './load-fit.js'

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

const MAX_SMALLER_LOOKS = 6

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
  /** The context a loaded model is resident at; undefined when it is not loaded. */
  readonly loadedNumCtx: number | undefined
  readonly neededBytes: number
  readonly fit: FitResult
  /** SIRUS-loaded models whose unloading would make it fit; empty when none would. */
  readonly unloadable: readonly string[]
  /** Loaded models SIRUS did not load: another app's, which it never unloads. */
  readonly others: readonly string[]
  /** An installed model smaller than this one that would fit; only looked for when this one won't. */
  readonly smaller: SmallerChoice | undefined
  /** The context a turn would have used, when `numCtx` was lowered so the load fits. */
  readonly reducedFrom: number | undefined
}

export interface LoadResult {
  readonly model: string
  readonly numCtx: number
  readonly status: 'loaded' | 'already_loaded'
}

/**
 * How to put a model in memory when the runtime's own load (an empty generate) is not the way:
 * a decision model answers only the decision route, so it is loaded by a decision call. The fit
 * check and the ownership claim around it are the same.
 */
export type LoadVia = (load: LoadRequest, signal?: AbortSignal) => Promise<void>

export interface LoadOptions {
  readonly via?: LoadVia
}

export interface ModelLoader {
  assess(model: string, numCtx?: number): Promise<LoadAssessment>
  /** Load a model that fits and make it SIRUS's. A loaded model is left exactly as it is. */
  load(
    model: string,
    numCtx?: number,
    signal?: AbortSignal,
    options?: LoadOptions,
  ): Promise<LoadResult>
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

/** The refusal for a load that does not fit, with the numbers and what SIRUS could unload. */
export function wontFitError(found: LoadAssessment): WontFitError {
  const { info, neededBytes, fit, unloadable } = found
  const message = wontFitText({
    model: info.name,
    neededBytes,
    roomBytes: fit.roomBytes,
    others: found.others,
    unloadable,
    smaller: found.smaller,
  })
  return new WontFitError(message, neededBytes, fit.roomBytes, [...unloadable])
}

export function createModelLoader(deps: ModelLoaderDeps): ModelLoader {
  const { provider, ownership } = deps
  let loading: ReadonlySet<string> = new Set()
  // Every load runs behind this chain: assess, load and ownership claim are one step, so a second
  // load always sees what the first one took before it checks the fit.
  let queue: Promise<unknown> = Promise.resolve()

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

  /** The largest installed model smaller than `info` that would fit, for a refusal to suggest. */
  async function smallerThat(
    info: ModelInfo,
    context: {
      readonly numCtx: number
      readonly resident: readonly LoadedModel[]
      readonly available: number
      readonly roster: readonly ModelInfo[]
    },
  ): Promise<SmallerChoice | undefined> {
    const names = new Set(context.resident.map((entry) => entry.name))
    const candidates = context.roster
      .filter((entry) => entry.sizeBytes < info.sizeBytes && !names.has(entry.name))
      .sort((a, b) => b.sizeBytes - a.sizeBytes)
      .slice(0, MAX_SMALLER_LOOKS)
    for (const candidate of candidates) {
      const details = await deps.roster.show(candidate.name).catch(() => undefined)
      if (details?.capabilities.embedding === true) continue
      const { fit } = fitContext({
        sizeBytes: candidate.sizeBytes,
        numCtx: context.numCtx,
        resident: context.resident,
        totalMemBytes: deps.totalMemBytes,
        availableBytes: context.available,
        kvBytesPerToken: details?.kvBytesPerToken,
      })
      if (fit.fits) return { name: candidate.name, neededBytes: fit.neededBytes }
    }
    return undefined
  }

  async function assess(model: string, numCtx?: number): Promise<LoadAssessment> {
    const [resident, available, roster] = await Promise.all([
      readResident(provider, ownership, deps.now()),
      deps.availableMemBytes(),
      deps.roster.list(),
    ])
    const plan = await planTarget(targetInput(model, numCtx), model, roster, resident)
    const wanted = {
      sizeBytes: plan.info.sizeBytes,
      numCtx: plan.numCtx,
      resident,
      totalMemBytes: deps.totalMemBytes,
      availableBytes: available,
      kvBytesPerToken: plan.kvBytesPerToken,
    }
    // A context the caller chose is kept; one SIRUS chose shrinks until the load fits.
    const sized =
      numCtx === undefined && plan.hit === undefined
        ? fitContext(wanted)
        : { numCtx: plan.numCtx, fit: loadFit(wanted) }
    const fit = sized.fit
    const needed = fit.neededBytes
    const budget = gpuBudgetBytes(deps.totalMemBytes)
    const owned = ownership.ownedNames()
    const unloadable = fit.fits
      ? []
      : unloadableFor(needed, { budget, loaded: resident, available }, owned)
    const smaller = fit.fits
      ? undefined
      : await smallerThat(plan.info, {
          numCtx: plan.numCtx,
          resident,
          available,
          roster: plan.roster,
        })
    return {
      info: plan.info,
      numCtx: sized.numCtx,
      alreadyLoaded: plan.hit !== undefined,
      loadedNumCtx: plan.hit?.contextLength,
      neededBytes: needed,
      fit,
      unloadable,
      others: resident.map((entry) => entry.name).filter((name) => !owned.has(name)),
      smaller,
      reducedFrom: sized.numCtx < plan.numCtx ? plan.numCtx : undefined,
    }
  }

  async function doLoad(
    model: string,
    numCtx: number | undefined,
    signal: AbortSignal | undefined,
    options: LoadOptions,
  ) {
    if (provider.kind !== 'ollama' || provider.loadModel === undefined) {
      throw new SirusError('unsupported', 'This runtime loads models by itself when they are used.')
    }
    const found = await assess(model, numCtx)
    if (found.alreadyLoaded) {
      return {
        model,
        numCtx: found.loadedNumCtx ?? found.numCtx,
        status: 'already_loaded',
      } as const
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
    const request = { model, numCtx: found.numCtx, keepAliveSeconds }
    await (options.via === undefined
      ? provider.loadModel(request, signal)
      : trackedLoad({ provider, ownership, now: deps.now }, request, signal, options.via))
    return { model, numCtx: found.numCtx, status: 'loaded' } as const
  }

  return {
    assess,
    async load(model, numCtx, signal, options = {}) {
      if (loading.has(model)) {
        throw new SirusError('validation', `${model} is already being loaded.`, {
          details: { conflict: true },
        })
      }
      loading = new Set([...loading, model])
      const turn = queue.then(() => doLoad(model, numCtx, signal, options))
      queue = turn.catch(() => undefined)
      try {
        return await turn
      } finally {
        loading = new Set([...loading].filter((entry) => entry !== model))
      }
    },
  }
}
