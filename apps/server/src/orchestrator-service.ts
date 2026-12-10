import type { OrchestratorInfo, OrchestratorTest, Settings } from '@sirus/app-api'
import {
  createOllamaDecisionBackend,
  decisionModelFor,
  type DecisionModelInfo,
} from '@sirus/decision'
import type { SirusCore } from '@sirus/runtime'
import { sampleDecision } from '@sirus/runtime'
import type { SettingsStore } from './settings-store.js'

export interface OrchestratorService {
  info(): Promise<OrchestratorInfo>
  test(signal?: AbortSignal): Promise<OrchestratorTest>
}

export interface OrchestratorServiceDeps {
  readonly core: Pick<SirusCore, 'models'>
  readonly settingsStore: Pick<SettingsStore, 'load'>
  readonly totalMemBytes: number
  readonly fetch?: (url: string, init?: RequestInit) => Promise<Response>
}

/** A cold load of the decision model can take a while; the Test button is a click, so it waits. */
const TEST_TIMEOUT_MS = 60_000

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : 'The test did not work.'

async function isInstalled(core: OrchestratorServiceDeps['core'], model: string): Promise<boolean> {
  try {
    return (await core.models()).models.some((entry) => entry.name === model)
  } catch {
    return false
  }
}

/**
 * The orchestrator's decision model for the Models page and Setup: which one, whether it is
 * here, whether orchestrating is on (the user's switch, else on once the model is installed),
 * and one sample decision. Nothing here downloads; that is the pull route's click.
 */
export function createOrchestratorService(deps: OrchestratorServiceDeps): OrchestratorService {
  const choose = (settings: Settings): DecisionModelInfo =>
    decisionModelFor(deps.totalMemBytes, settings.decisionModel)
  return {
    async info() {
      const settings = await deps.settingsStore.load()
      const model = choose(settings)
      const supported = settings.runtime.kind === 'ollama'
      const installed = supported && (await isInstalled(deps.core, model.name))
      return {
        enabled: supported && (settings.orchestrator ?? installed),
        supported,
        model: model.name,
        approxMb: model.approxMb,
        installed,
      }
    },
    async test(signal) {
      const settings = await deps.settingsStore.load()
      const model = choose(settings).name
      if (settings.runtime.kind !== 'ollama') {
        return { ok: false, error: 'The decision model needs Ollama as the runtime.' }
      }
      if (!(await isInstalled(deps.core, model))) {
        return { ok: false, error: `${model} is not installed yet. Get it first.` }
      }
      const backend = createOllamaDecisionBackend({
        baseUrl: settings.runtime.baseUrl,
        timeoutMs: TEST_TIMEOUT_MS,
        ...(deps.fetch === undefined ? {} : { fetch: deps.fetch }),
      })
      try {
        return {
          ok: true,
          ...(await sampleDecision({
            backend,
            model,
            ...(signal === undefined ? {} : { signal }),
          })),
        }
      } catch (error) {
        return { ok: false, error: messageOf(error) }
      }
    },
  }
}
