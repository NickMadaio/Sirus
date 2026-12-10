import {
  SirusError,
  TIER_DEFAULTS,
  type LoadedModel,
  type ModelDetails,
  type ModelInfo,
  type ModelProfile,
  type ModelProvider,
} from '@sirus/contracts'
import { keepAliveFor, type Ownership, type ProfileStore } from '@sirus/models'
import { createDefaultProfile } from './default-profile.js'
import { checkLoadSafety, type LoadRefusalReason } from './load-guard.js'
import type { RosterCache } from './roster-cache.js'
import { NoModelChosenError } from './starter-model.js'

/** A load the guard refused. `overridable` means `allowColdLoad` would have let it through. */
export class LoadRefusedError extends SirusError {
  readonly reason: LoadRefusalReason
  readonly overridable: boolean
  /** The model that was refused, when known. */
  readonly model: string | undefined
  constructor(message: string, reason: LoadRefusalReason, overridable: boolean, model?: string) {
    super(overridable ? 'policy_denied' : 'memory_insufficient', message, {
      details: { reason, overridable },
    })
    this.name = 'LoadRefusedError'
    this.reason = reason
    this.overridable = overridable
    this.model = model
  }
}

export interface TargetInput {
  readonly provider: ModelProvider
  readonly profiles: ProfileStore
  readonly defaultModel: string | undefined
  readonly allowLoad: boolean
  readonly keepAliveSeconds: number
  readonly nowMs: number
  readonly totalMemBytes: number
  /** The model the turn asked for, if any. */
  readonly model: string | undefined
  readonly numCtx: number | undefined
  /** Which loaded models SIRUS itself loaded. Told about every look and every cold load. */
  readonly ownership?: Ownership
  /** What is installed, kept for a short while; without it the runtime is asked every turn. */
  readonly roster?: RosterCache
  /** Free memory now; when given, a load is also checked against it, as the loader does. */
  readonly availableMemBytes?: () => Promise<number>
}

const installed = (input: TargetInput): Promise<readonly ModelInfo[]> =>
  input.roster === undefined ? input.provider.listModels() : input.roster.list()

const detailsOf = (input: TargetInput, name: string) =>
  input.roster === undefined ? input.provider.showModel(name) : input.roster.show(name)

/** Everything decided before a turn starts: which model, how much context, what to tell the user. */
export interface TurnTarget {
  readonly info: ModelInfo
  readonly numCtx: number
  readonly profile: ModelProfile
  /** True when the profile came from a probe; false for the cautious default. */
  readonly measured: boolean
  /** The model is not loaded: running the turn on it loads it. */
  readonly coldLoad: boolean
  /** Seconds to keep the model loaded; undefined for runtimes that have no such setting. */
  readonly keepAlive: number | undefined
  /** The context the model was trained for: the most it can ever use. Undefined when unknown. */
  readonly maxContext?: number | undefined
  /** What the load guard wants the user told ("Loading ... at ... tokens."). */
  readonly notice: string | undefined
}

function describeInstalled(roster: readonly ModelInfo[]): string {
  const names = roster.map((model) => model.name).join(', ')
  return names === '' ? '' : ` Installed: ${names}`
}

/** A turn's model: the one named, else the configured default, else the first loaded chat model. */
async function chooseName(input: TargetInput, loaded: readonly LoadedModel[]): Promise<string> {
  const name = input.model ?? input.defaultModel ?? (await firstChatModel(input, loaded))
  if (name === undefined) {
    throw new NoModelChosenError()
  }
  return name
}

async function firstChatModel(
  input: TargetInput,
  loaded: readonly LoadedModel[],
): Promise<string | undefined> {
  for (const model of loaded) {
    const details = await detailsOf(input, model.name).catch(() => undefined)
    if (details?.capabilities.embedding !== true) return model.name
  }
  return undefined
}

function pickNumCtx(
  input: TargetInput,
  hit: LoadedModel | undefined,
  profile: ModelProfile,
  maxContext: number | undefined,
) {
  const wanted =
    input.numCtx ??
    hit?.contextLength ??
    Math.min(profile.recommendedNumCtx, TIER_DEFAULTS[profile.tier].numCtx)
  // The runtime clamps a request to what the model was trained for: say so now, not after the
  // prompt fails to fit.
  return maxContext === undefined ? wanted : Math.min(wanted, maxContext)
}

async function profileFor(
  input: TargetInput,
  info: ModelInfo,
  details: ModelDetails | undefined,
): Promise<{ readonly profile: ModelProfile; readonly measured: boolean }> {
  const { provider } = input
  const stored = await input.profiles.readFresh({
    digest: info.digest,
    runtimeId: provider.id,
    model: info.name,
  })
  if (stored !== undefined) return { profile: stored, measured: true }
  const thinkingCapable = details?.capabilities.thinking ?? false
  const profile = createDefaultProfile({
    info,
    runtimeId: provider.id,
    runtimeKind: provider.kind,
    probedAtMs: input.nowMs,
    thinkingCapable,
  })
  return { profile, measured: false }
}

export interface TargetPlan {
  readonly info: ModelInfo
  readonly hit: LoadedModel | undefined
  readonly profile: ModelProfile
  readonly measured: boolean
  readonly numCtx: number
  /** The context the model was trained for; undefined when the runtime did not say. */
  readonly maxContext: number | undefined
  /** The model's KV cost per context token, when the runtime reports its architecture. */
  readonly kvBytesPerToken: number | undefined
  /** The installed list the model was found in (a fresh one when the kept list lacked it). */
  readonly roster: readonly ModelInfo[]
}

/** The model named, with its profile and the context a turn would run it at. Loads nothing. */
export async function planTarget(
  input: TargetInput,
  name: string,
  roster: readonly ModelInfo[],
  loaded: readonly LoadedModel[],
): Promise<TargetPlan> {
  const known = roster.find((model) => model.name === name)
  // A model pulled in the last moments is not in a kept list: look again before saying it is missing.
  const looked = known === undefined ? await input.roster?.refresh() : undefined
  const info = known ?? looked?.find((model) => model.name === name)
  if (info === undefined) {
    throw new SirusError(
      'model_not_found',
      `Model "${name}" is not installed.${describeInstalled(looked ?? roster)}`,
    )
  }
  const hit = loaded.find((model) => model.name === info.name)
  const details = await detailsOf(input, info.name).catch(() => undefined)
  const { profile, measured } = await profileFor(input, info, details)
  const found = looked ?? roster
  return {
    info,
    hit,
    profile,
    measured,
    numCtx: pickNumCtx(input, hit, profile, details?.maxContext),
    maxContext: details?.maxContext,
    kvBytesPerToken: details?.kvBytesPerToken,
    roster: found,
  }
}

/**
 * Pick the model and the context for a turn and run the load guard. A model that is not loaded,
 * or would reload at another context, is refused unless loading is allowed; a load that would
 * need another app's model unloaded is always refused.
 */
export async function resolveTarget(
  input: TargetInput,
  options: { readonly deferRecord?: boolean } = {},
): Promise<TurnTarget> {
  const { provider } = input
  const [listed, residentAll] = await Promise.all([installed(input), provider.loadedModels()])
  const loaded = provider.kind === 'ollama' ? residentAll : []
  const name = await chooseName(input, residentAll)
  const plan = await planTarget(input, name, listed, loaded)
  const { info, hit, profile, measured, numCtx, maxContext } = plan
  let notice: string | undefined
  if (provider.kind === 'ollama') {
    input.ownership?.observe(loaded, input.nowMs)
    const availableBytes = await input.availableMemBytes?.()
    const safety = checkLoadSafety({
      info,
      numCtx,
      loaded,
      roster: plan.roster,
      totalMemBytes: input.totalMemBytes,
      allowLoad: input.allowLoad,
      kvBytesPerToken: plan.kvBytesPerToken,
      ...(availableBytes === undefined ? {} : { availableBytes }),
      ...(input.ownership === undefined ? {} : { ownedBy: input.ownership.ownedNames() }),
    })
    if (!safety.proceed) {
      throw new LoadRefusedError(safety.refusal, safety.reason, safety.overridable, info.name)
    }
    notice = safety.notice
  }
  const keepAlive =
    provider.kind === 'ollama'
      ? keepAliveFor({
          loaded,
          model: info.name,
          now: input.nowMs,
          configuredSeconds: input.keepAliveSeconds,
        })
      : undefined
  const coldLoad = provider.kind === 'ollama' && hit === undefined
  const target = { info, numCtx, maxContext, profile, measured, coldLoad, keepAlive, notice }
  if (options.deferRecord !== true) commitTarget(input, target)
  return target
}

/**
 * Nothing held the model a moment ago and SIRUS is about to ask for it: a load to confirm, not
 * yet owned. Called once the turn is certain to run on this target, so a plan that is dropped
 * never leaves a load that will not happen on the books.
 */
export function commitTarget(input: TargetInput, target: TurnTarget): void {
  if (target.coldLoad) input.ownership?.recordLoad(target.info.name, target.numCtx, input.nowMs)
}
