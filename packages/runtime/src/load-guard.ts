import type { LoadedModel, ModelInfo } from '@sirus/contracts'
import { gpuBudgetBytes } from '@sirus/provider'
import { planLoad, type LoadPlan } from '@sirus/models'
import { loadBytes, loadFit } from './load-fit.js'
import { formatBytes } from './format-bytes.js'
import { wontFitText } from './wont-fit-copy.js'

export interface LoadGuardInput {
  readonly info: ModelInfo
  readonly numCtx: number
  /** Everything resident in the runtime right now. */
  readonly loaded: readonly LoadedModel[]
  readonly roster: readonly ModelInfo[]
  readonly totalMemBytes: number
  /** The caller allows a cold load or a reload (the CLI's `--yes`, a server setting). */
  readonly allowLoad: boolean
  /** Measured load speed on this machine for this model, if known (from its profile). */
  readonly loadMsPerGB?: number
  /** Models SIRUS itself loaded (see `createOwnership`); none when not given. */
  readonly ownedBy?: ReadonlySet<string>
  /** Free memory right now; when known the load is also checked against it (see `loadFit`). */
  readonly availableBytes?: number
  /** The model's real KV cost per token, when the runtime reported its architecture. */
  readonly kvBytesPerToken?: number | undefined
}

/** Why a load was refused: it needs the caller's say-so, or it can never be allowed. */
export type LoadRefusalReason = 'cold_load' | 'context_reload' | 'not_allowed'

export type LoadGuardResult =
  | { readonly proceed: true; readonly notice: string | undefined }
  | {
      readonly proceed: false
      readonly refusal: string
      /** True when `allowLoad` would have let it through. */
      readonly overridable: boolean
      readonly reason: LoadRefusalReason
    }

function residentText(input: LoadGuardInput): string {
  if (input.loaded.length === 0) return 'Nothing else is loaded.'
  const names = input.loaded.map((model) => model.name).join(', ')
  return `There is room for it beside ${names}, which SIRUS leaves loaded.`
}

function coldLoadRefusal(input: LoadGuardInput, estimateMs: number | undefined): string {
  const seconds =
    estimateMs === undefined ? 'a while' : `about ${String(Math.round(estimateMs / 1000))} s`
  return [
    `${input.info.name} is not loaded.`,
    `Loading it at ${String(input.numCtx)} tokens would take ${seconds} and use ${formatBytes(
      loadBytes({ ...input, sizeBytes: input.info.sizeBytes }),
    )}.`,
    residentText(input),
    'It needs your OK to load: confirm it in the app, or run with --yes.',
  ].join(' ')
}

function reloadRefusal(input: LoadGuardInput, hit: LoadedModel): string {
  return [
    `${input.info.name} is loaded with a context of ${String(hit.contextLength)} tokens,`,
    `and ${String(input.numCtx)} was requested.`,
    'A different context reloads the model, which can interrupt another app using it.',
  ].join(' ')
}

/**
 * Making room would mean unloading models SIRUS loaded earlier. The runtime would choose what to
 * drop by itself, and it might pick another app's model, so SIRUS declines and says how to
 * free the room instead (quit SIRUS and choose "Unload", or unload the model from the app).
 */
function refuseEviction(input: LoadGuardInput, owned: readonly string[]): LoadGuardResult {
  const names = owned.join(', ')
  return {
    proceed: false,
    refusal: `There is no room for ${input.info.name} while ${names} is loaded. SIRUS loaded ${names} earlier, so you can unload it from SIRUS and try again; SIRUS will not unload it in the middle of a session.`,
    overridable: false,
    reason: 'not_allowed',
  }
}

/** What `planLoad` says about loading this model here. Another app's models are never evicted. */
export function planColdLoad(input: LoadGuardInput): LoadPlan {
  return planLoad({
    target: { name: input.info.name, numCtx: input.numCtx },
    loaded: input.loaded.filter((model) => model.name !== input.info.name),
    roster: input.roster,
    memoryCheck: {
      budgetBytes: gpuBudgetBytes(input.totalMemBytes),
      neededBytes: loadBytes({ ...input, sizeBytes: input.info.sizeBytes }),
      ...(input.loadMsPerGB === undefined ? {} : { loadMsPerGB: input.loadMsPerGB }),
    },
    ownedBy: input.ownedBy ?? new Set(),
  })
}

/** A refusal when the free memory cannot hold the load, by the loader's own fit check. */
function memoryRefusal(input: LoadGuardInput): LoadGuardResult | undefined {
  if (input.availableBytes === undefined) return undefined
  const fit = loadFit({
    sizeBytes: input.info.sizeBytes,
    numCtx: input.numCtx,
    // A model being reloaded frees its own memory first.
    resident: input.loaded.filter((model) => model.name !== input.info.name),
    totalMemBytes: input.totalMemBytes,
    availableBytes: input.availableBytes,
    kvBytesPerToken: input.kvBytesPerToken,
  })
  if (fit.fits) return undefined
  return {
    proceed: false,
    refusal: wontFitText({
      model: input.info.name,
      neededBytes: fit.neededBytes,
      roomBytes: fit.roomBytes,
      others: input.loaded
        .map((model) => model.name)
        .filter((name) => name !== input.info.name && input.ownedBy?.has(name) !== true),
      unloadable: [],
    }),
    overridable: false,
    reason: 'not_allowed',
  }
}

/**
 * The safety check before SIRUS touches a model on a shared runtime. A model
 * that is loaded at the requested context is used as is. A cold load, or a
 * context change that would reload it, needs `allowLoad`. Anything `planLoad`
 * refuses (not installed, too big, would need to unload someone else's model)
 * stays refused even with `allowLoad`.
 */
export function checkLoadSafety(input: LoadGuardInput): LoadGuardResult {
  const hit = input.loaded.find((model) => model.name === input.info.name)
  const sameContext = hit?.contextLength === input.numCtx
  if (sameContext) return { proceed: true, notice: undefined }
  // A model loaded at another context is unloaded and loaded again, so it is
  // checked like a cold load: its own memory is freed, everyone else's stays.
  const plan = planColdLoad(input)
  if (plan.action === 'refuse') {
    return {
      proceed: false,
      refusal: `${plan.message}.`,
      overridable: false,
      reason: 'not_allowed',
    }
  }
  if (plan.wouldEvict.length > 0) return refuseEviction(input, plan.wouldEvict)
  const tooBig = memoryRefusal(input)
  if (tooBig !== undefined) return tooBig
  if (hit !== undefined) {
    return input.allowLoad
      ? { proceed: true, notice: `Reloading ${input.info.name} at ${String(input.numCtx)} tokens.` }
      : {
          proceed: false,
          refusal: reloadRefusal(input, hit),
          overridable: true,
          reason: 'context_reload',
        }
  }
  return input.allowLoad
    ? { proceed: true, notice: `Loading ${input.info.name} at ${String(input.numCtx)} tokens.` }
    : {
        proceed: false,
        refusal: coldLoadRefusal(input, plan.estimateMs),
        overridable: true,
        reason: 'cold_load',
      }
}
