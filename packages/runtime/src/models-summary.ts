import {
  TIER_DEFAULTS,
  type LoadedModel,
  type ModelProfile,
  type ModelProvider,
} from '@sirus/contracts'
import {
  discoverModels,
  type Ownership,
  isStale,
  profileKey,
  type DiscoveredModel,
  type ProfileStore,
} from '@sirus/models'
import { fitContext } from './load-fit.js'

export interface ProfileSummary {
  readonly callMode: string
  readonly tier: string
  readonly toolBudget: number
  readonly stale: boolean
}

/** One installed model, with what is loaded and what the probe learned. */
export interface ModelSummary {
  readonly name: string
  readonly sizeBytes: number
  readonly family: string | null
  readonly parameterSize: string | null
  readonly quantization: string | null
  readonly capabilities: readonly string[]
  readonly usableForChat: boolean
  readonly loaded: { readonly contextLength: number; readonly memoryBytes: number } | null
  /** SIRUS itself loaded this model (so it may offer to unload it). False for every other model. */
  readonly ownedBySirus: boolean
  readonly profile: ProfileSummary | null
  /** What loading it would take and whether that fits now; null when it is loaded or unknown. */
  readonly loadFit?: { readonly needsBytes: number; readonly fits: boolean } | null
}

/** The memory picture a summary needs to say whether each unloaded model would fit. */
export interface FitContext {
  readonly totalMemBytes: number
  readonly availableBytes: number
}

export interface ModelsReport {
  readonly models: readonly ModelSummary[]
  /** Models whose details could not be read. They never hide the others. */
  readonly errors: readonly { readonly name: string; readonly message: string }[]
}

function summarize(profile: ModelProfile | undefined, digest: string): ProfileSummary | null {
  if (profile === undefined) return null
  return {
    callMode: profile.callMode,
    tier: profile.tier,
    toolBudget: profile.toolBudget,
    stale: isStale(profile, digest),
  }
}

function capabilityNames(model: DiscoveredModel): readonly string[] {
  const caps = model.details.capabilities
  return (['tools', 'vision', 'thinking', 'embedding'] as const).filter((name) => caps[name])
}

function toSummary(
  model: DiscoveredModel,
  loaded: readonly LoadedModel[],
  profile: ModelProfile | undefined,
  owned: ReadonlySet<string>,
  fit: FitContext | undefined,
): ModelSummary {
  const { info } = model
  const hit = loaded.find((entry) => entry.name === info.name)
  return {
    name: info.name,
    sizeBytes: info.sizeBytes,
    family: info.family ?? model.details.families[0] ?? null,
    parameterSize: info.parameterSize ?? null,
    quantization: info.quantization ?? null,
    capabilities: capabilityNames(model),
    usableForChat: model.usableForChat,
    loaded:
      hit === undefined ? null : { contextLength: hit.contextLength, memoryBytes: hit.sizeBytes },
    ownedBySirus: hit !== undefined && owned.has(info.name),
    profile: summarize(profile, info.digest),
    loadFit:
      hit !== undefined || fit === undefined
        ? null
        : fitFor(info.sizeBytes, profile, loaded, fit, model.details.kvBytesPerToken),
  }
}

function fitFor(
  sizeBytes: number,
  profile: ModelProfile | undefined,
  resident: readonly LoadedModel[],
  context: FitContext,
  kvBytesPerToken: number | undefined,
): { readonly needsBytes: number; readonly fits: boolean } {
  const numCtx = TIER_DEFAULTS[profile?.tier ?? 'small'].numCtx
  // The same context choice the loader makes, so the list and a load agree.
  const { fit } = fitContext({ sizeBytes, numCtx, resident, kvBytesPerToken, ...context })
  return { needsBytes: fit.neededBytes, fits: fit.fits }
}

/** What is installed, what is loaded (Ollama only), and what each profile says. */
export async function summarizeModels(
  provider: ModelProvider,
  profiles: ProfileStore,
  ownership?: Ownership,
  nowMs: number = Date.now(),
  fit?: FitContext,
): Promise<ModelsReport> {
  const [discovery, loaded] = await Promise.all([discoverModels(provider), provider.loadedModels()])
  const resident = provider.kind === 'ollama' ? loaded : []
  ownership?.observe(resident, nowMs)
  // Offered for unload only where the runtime can do it.
  const owned =
    provider.unloadModel === undefined
      ? new Set<string>()
      : (ownership?.ownedNames() ?? new Set<string>())
  const models = await Promise.all(
    discovery.models.map(async (model) => {
      const key = profileKey({
        digest: model.info.digest,
        runtimeId: provider.id,
        model: model.info.name,
      })
      const profile = await profiles.read(key).catch(() => undefined)
      return toSummary(model, resident, profile, owned, fit)
    }),
  )
  return {
    models,
    errors: discovery.errors.map((error) => ({ name: error.name, message: error.message })),
  }
}
