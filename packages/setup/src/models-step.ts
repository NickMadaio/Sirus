import type { Settings, SetupModel, SetupModels } from '@sirus/app-api'
import { decisionModelFor } from '@sirus/decision'
import { createProfileStore } from '@sirus/models'
import { dataDirs, summarizeModels, type ModelsReport } from '@sirus/runtime'
import { createRuntimeProvider } from './provider.js'
import { OLLAMA_INSTALL, starterSetFor } from './starter-set.js'
import { detectRuntimes } from './runtime-detect.js'
import type { ProbeJobs } from './probe-jobs.js'
import type { SetupDeps } from './types.js'

const NO_MODELS: ModelsReport = { models: [], errors: [] }

function toSetupModel(model: ModelsReport['models'][number], jobs: ProbeJobs): SetupModel {
  const job = jobs.view(model.name)
  const probed = model.profile !== null && !model.profile.stale
  const profile =
    model.profile === null
      ? {}
      : {
          profile: {
            callMode: model.profile.callMode,
            tier: model.profile.tier,
            toolBudget: model.profile.toolBudget,
          },
        }
  const state = job?.state ?? (probed ? 'probed' : 'idle')
  return {
    name: model.name,
    sizeBytes: model.sizeBytes,
    loaded: model.loaded !== null,
    embedding: model.capabilities.includes('embedding'),
    probe: state,
    ...(job?.message === undefined ? {} : { probeMessage: job.message }),
    ...profile,
  }
}

/** The installed models for the saved runtime. A runtime that is down has none. */
export async function installedModels(deps: SetupDeps, settings: Settings): Promise<ModelsReport> {
  const provider = createRuntimeProvider(deps, settings.runtime)
  const profiles = createProfileStore(dataDirs(deps.dataDir).profiles)
  try {
    return await summarizeModels(provider, profiles)
  } catch {
    return NO_MODELS
  }
}

/** The models step: runtimes found, models installed, probe state, and what to do if none. */
export async function buildSetupModels(
  deps: SetupDeps,
  settings: Settings,
  jobs: ProbeJobs,
): Promise<SetupModels> {
  const [runtimes, report] = await Promise.all([
    detectRuntimes(deps.fetch, settings, deps.env),
    installedModels(deps, settings),
  ])
  const anyReachable = runtimes.some((runtime) => runtime.reachable)
  const models = report.models.map((model) => toSetupModel(model, jobs))
  const decision = decisionModelFor(settings.decisionModel)
  return {
    runtimes: [...runtimes],
    models,
    ...(anyReachable && settings.runtime.kind === 'ollama'
      ? {
          orchestrator: {
            ...decision,
            installed: report.models.some((model) => model.name === decision.name),
          },
        }
      : {}),
    ...(anyReachable ? {} : { install: { ...OLLAMA_INSTALL, steps: [...OLLAMA_INSTALL.steps] } }),
    ...(anyReachable
      ? {
          starterSet: starterSetFor(
            deps.totalMemBytes,
            models.map((model) => model.name),
            {
              platform: deps.platform,
              arch: deps.arch,
              ollamaVersion: runtimes.find(
                (runtime) => runtime.kind === 'ollama' && runtime.selected,
              )?.version,
            },
          ),
        }
      : {}),
    probing: jobs.running(),
  }
}
