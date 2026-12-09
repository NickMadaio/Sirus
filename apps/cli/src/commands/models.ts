import type { LoadedModel, ModelProfile } from '@sirus/contracts'
import {
  createProfileStore,
  discoverModels,
  isStale,
  profileKey,
  type DiscoveredModel,
  type ProfileKeyInput,
} from '@sirus/models'
import { formatBytes } from '../format-bytes.js'
import { formatTable } from '../table.js'
import { explainRuntimeError, type CommandContext } from './context.js'

export interface ModelsOptions {
  readonly json?: boolean | undefined
}

interface ProfileSummary {
  readonly callMode: string
  readonly tier: string
  readonly toolBudget: number
  readonly stale: boolean
}

interface ModelRow {
  readonly name: string
  readonly sizeBytes: number
  readonly family: string | null
  readonly parameterSize: string | null
  readonly quantization: string | null
  readonly capabilities: readonly string[]
  readonly usableForChat: boolean
  readonly loaded: { readonly contextLength: number } | null
  readonly profile: ProfileSummary | null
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

function toRow(
  model: DiscoveredModel,
  loaded: readonly LoadedModel[],
  profile: ModelProfile | undefined,
): ModelRow {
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
    loaded: hit === undefined ? null : { contextLength: hit.contextLength },
    profile: summarize(profile, info.digest),
  }
}

function profileText(profile: ProfileSummary | null): string {
  if (profile === null) return '-'
  const stale = profile.stale ? ' (stale)' : ''
  return `${profile.callMode}, ${profile.tier}, budget ${String(profile.toolBudget)}${stale}`
}

function renderTable(rows: readonly ModelRow[]): string {
  return formatTable(
    ['NAME', 'SIZE', 'FAMILY', 'CAPABILITIES', 'LOADED', 'PROFILE'],
    rows.map((row) => [
      row.name,
      formatBytes(row.sizeBytes),
      [row.family ?? '-', row.parameterSize ?? ''].join(' ').trim(),
      row.capabilities.join(',') || '-',
      row.loaded === null ? '-' : `yes, ctx ${String(row.loaded.contextLength)}`,
      profileText(row.profile),
    ]),
  )
}

async function readProfile(
  store: ReturnType<typeof createProfileStore>,
  ref: ProfileKeyInput,
): Promise<ModelProfile | undefined> {
  try {
    return await store.read(profileKey(ref))
  } catch {
    return undefined
  }
}

/** `sirus models`: what is installed, what is loaded, and what the probe learned. */
export async function modelsCommand(ctx: CommandContext, options: ModelsOptions): Promise<void> {
  const store = createProfileStore(ctx.dirs.profiles)
  try {
    const [discovery, loaded] = await Promise.all([
      discoverModels(ctx.provider),
      ctx.provider.loadedModels(),
    ])
    const resident = ctx.runtime.kind === 'ollama' ? loaded : []
    const rows = await Promise.all(
      discovery.models.map(async (model) =>
        toRow(
          model,
          resident,
          await readProfile(store, {
            digest: model.info.digest,
            runtimeId: ctx.provider.id,
            model: model.info.name,
          }),
        ),
      ),
    )
    if (options.json === true) {
      ctx.io.stdout(`${JSON.stringify({ models: rows, errors: discovery.errors }, null, 2)}\n`)
      return
    }
    ctx.io.stdout(rows.length === 0 ? 'No models installed.\n' : `${renderTable(rows)}\n`)
    for (const error of discovery.errors) {
      ctx.io.stderr(`warning: could not read ${error.name}: ${error.message}\n`)
    }
  } catch (error) {
    explainRuntimeError(error, ctx.runtime)
  }
}
