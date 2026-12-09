import type { Settings, SetupProbeBody, SetupProbeResult } from '@sirus/app-api'
import {
  TIER_DEFAULTS,
  type LoadedModel,
  type ModelInfo,
  type ModelProvider,
} from '@sirus/contracts'
import {
  DEFAULT_KEEP_ALIVE_SECONDS,
  createProfileStore,
  deriveTier,
  keepAliveFor,
} from '@sirus/models'
import { checkLoadSafety, dataDirs } from '@sirus/runtime'
import { z } from 'zod'
import { getJson } from './http-probe.js'
import { installedModels } from './models-step.js'
import type { ProbeJobs } from './probe-jobs.js'
import { createRuntimeProvider } from './provider.js'
import type { SetupDeps } from './types.js'

const VersionSchema = z.object({ version: z.string().min(1) })

type Prepared =
  | { readonly proceed: true; readonly numCtx: number; readonly keepAlive: number }
  | { readonly proceed: false; readonly overridable: boolean; readonly message: string }

interface Context {
  readonly deps: SetupDeps
  readonly settings: Settings
  readonly provider: ModelProvider
  readonly roster: readonly ModelInfo[]
  readonly loaded: readonly LoadedModel[]
}

async function runtimeVersion(ctx: Context): Promise<string> {
  if (ctx.provider.kind !== 'ollama') return 'unknown'
  const body = await getJson(ctx.deps.fetch, `${ctx.settings.runtime.baseUrl}/api/version`)
  const parsed = VersionSchema.safeParse(body)
  return parsed.success ? parsed.data.version : 'unknown'
}

/**
 * Whether this model can be probed now, and at what context. A model that is not loaded needs
 * `allowLoad` (the user's yes), and a load that would push out another app's model is refused
 * whatever the user says: the same rules as `sirus probe`.
 */
async function prepare(ctx: Context, info: ModelInfo, allowLoad: boolean): Promise<Prepared> {
  const hit = ctx.loaded.find((model) => model.name === info.name)
  const details = await ctx.provider.showModel(info.name)
  const tierCtx = TIER_DEFAULTS[deriveTier(info)].numCtx
  const numCtx = hit?.contextLength ?? Math.min(tierCtx, details.maxContext)
  if (ctx.provider.kind === 'ollama') {
    const safety = checkLoadSafety({
      info,
      numCtx,
      loaded: ctx.loaded,
      roster: ctx.roster,
      totalMemBytes: ctx.deps.totalMemBytes,
      allowLoad,
    })
    if (!safety.proceed) {
      return { proceed: false, overridable: safety.overridable, message: safety.refusal }
    }
  }
  const keepAlive =
    ctx.provider.kind === 'ollama'
      ? keepAliveFor({
          loaded: ctx.loaded,
          model: info.name,
          now: ctx.deps.clock.now(),
          configuredSeconds: DEFAULT_KEEP_ALIVE_SECONDS,
        })
      : DEFAULT_KEEP_ALIVE_SECONDS
  return { proceed: true, numCtx, keepAlive }
}

function queueProbe(ctx: Context, jobs: ProbeJobs, info: ModelInfo, plan: Prepared): void {
  if (!plan.proceed) return
  const store = createProfileStore(dataDirs(ctx.deps.dataDir).profiles)
  jobs.enqueue(info.name, async (note) => {
    const profile = await ctx.deps.probe({
      provider: ctx.provider,
      model: info.name,
      numCtx: plan.numCtx,
      keepAlive: plan.keepAlive,
      clock: ctx.deps.clock,
      runtimeVersion: await runtimeVersion(ctx),
      onProgress: (event) => {
        if (event.type === 'start') note(`Running test ${event.testId}`)
      },
    })
    await store.write(profile)
  })
}

async function buildContext(deps: SetupDeps, settings: Settings): Promise<Context | undefined> {
  const provider = createRuntimeProvider(deps, settings.runtime)
  try {
    const roster = await provider.listModels()
    const loaded = provider.kind === 'ollama' ? await provider.loadedModels() : []
    return { deps, settings, provider, roster, loaded }
  } catch {
    return undefined
  }
}

const DOWN: SetupProbeResult = {
  status: 'refused',
  message: 'SIRUS could not reach the model runtime. Start it, then try again.',
  started: [],
}

/**
 * Whether the model is still in memory at the context the plan counted on. The runtime may have
 * unloaded or reloaded it since we looked, and a probe must never be the thing that loads it.
 */
async function stillLoadedAt(ctx: Context, name: string, numCtx: number): Promise<boolean> {
  if (ctx.provider.kind !== 'ollama') return true
  try {
    const now = await ctx.provider.loadedModels()
    return now.some((model) => model.name === name && model.contextLength === numCtx)
  } catch {
    return false
  }
}

/** Probe the models that are already loaded and not yet probed. Never loads another model. */
async function probeLoaded(ctx: Context, jobs: ProbeJobs): Promise<SetupProbeResult> {
  const report = await installedModels(ctx.deps, ctx.settings)
  const targets = report.models.filter(
    (model) =>
      model.loaded !== null &&
      !model.capabilities.includes('embedding') &&
      (model.profile === null || model.profile.stale) &&
      jobs.view(model.name)?.state !== 'running',
  )
  const started: string[] = []
  for (const target of targets) {
    const info = ctx.roster.find((entry) => entry.name === target.name)
    if (info === undefined) continue
    const plan = await prepare(ctx, info, false)
    if (!plan.proceed) continue
    if (!(await stillLoadedAt(ctx, info.name, plan.numCtx))) continue
    queueProbe(ctx, jobs, info, plan)
    started.push(info.name)
  }
  return started.length === 0
    ? { status: 'nothing_to_do', message: 'No loaded model needs probing.', started }
    : { status: 'started', message: `Probing ${started.join(', ')} in the background.`, started }
}

async function probeNamed(
  ctx: Context,
  jobs: ProbeJobs,
  name: string,
  allowLoad: boolean,
): Promise<SetupProbeResult> {
  const info = ctx.roster.find((entry) => entry.name === name)
  if (info === undefined) {
    return { status: 'refused', message: `"${name}" is not installed.`, started: [] }
  }
  if (jobs.view(name)?.state === 'running') {
    return { status: 'started', message: `${name} is already being probed.`, started: [name] }
  }
  const plan = await prepare(ctx, info, allowLoad)
  if (!plan.proceed) {
    return {
      status: plan.overridable ? 'needs_consent' : 'refused',
      message: plan.message,
      started: [],
    }
  }
  queueProbe(ctx, jobs, info, plan)
  return { status: 'started', message: `Probing ${name}.`, started: [name] }
}

/** Start probes. Without a model name, only loaded models are probed (nothing is loaded for it). */
export async function startSetupProbes(
  deps: SetupDeps,
  settings: Settings,
  jobs: ProbeJobs,
  body: SetupProbeBody,
): Promise<SetupProbeResult> {
  const ctx = await buildContext(deps, settings)
  if (ctx === undefined) return DOWN
  return body.model === undefined
    ? probeLoaded(ctx, jobs)
    : probeNamed(ctx, jobs, body.model, body.allowLoad === true)
}
