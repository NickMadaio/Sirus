import type { OrchestratorInfo, OrchestratorTest, Settings } from '@sirus/app-api'
import {
  DECISION_MODEL_LARGE,
  DECISION_MODEL_SMALL,
  DECISION_TIMEOUT_MS,
  TOO_OLD_MESSAGE,
  createOllamaDecisionBackend,
  decisionModelFor,
  decisionSupport,
  type DecisionModelInfo,
} from '@sirus/decision'
import type { SirusCore, WarmState } from '@sirus/runtime'
import { sampleDecision } from '@sirus/runtime'
import type { SettingsStore } from './settings-store.js'

export interface OrchestratorService {
  info(signal?: AbortSignal): Promise<OrchestratorInfo>
  test(signal?: AbortSignal): Promise<OrchestratorTest>
}

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>

export interface OrchestratorServiceDeps {
  readonly core: Pick<SirusCore, 'models' | 'decisionStatus' | 'warmDecisionModel'>
  readonly settingsStore: Pick<SettingsStore, 'load'>
  /**
   * Reaches the runtime, for the version check and the sample decision. Without it the version
   * is not checked and the sample call uses the global fetch.
   */
  readonly fetch?: FetchLike
}

/** The whole Test click: a cold load of the decision model, then the sample call. */
export const TEST_BUDGET_MS = 90_000
/** The version check on the settings page is a glance, never a wait. */
const VERSION_CHECK_MS = 1500

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : 'The test did not work.'

async function isInstalled(core: OrchestratorServiceDeps['core'], model: string): Promise<boolean> {
  try {
    return (await core.models()).models.some((entry) => entry.name === model)
  } catch {
    return false
  }
}

/** The promise's value, or a cancelled marker when the signal fires first (the work goes on). */
function unlessAborted<T>(
  work: Promise<T>,
  signal: AbortSignal | undefined,
): Promise<T | 'aborted'> {
  if (signal === undefined) return work
  if (signal.aborted) return Promise.resolve('aborted')
  return new Promise((resolve, reject) => {
    const onAbort = (): void => {
      resolve('aborted')
    }
    signal.addEventListener('abort', onAbort, { once: true })
    work.then(
      (value) => {
        signal.removeEventListener('abort', onAbort)
        resolve(value)
      },
      (error: unknown) => {
        signal.removeEventListener('abort', onAbort)
        reject(error instanceof Error ? error : new Error(messageOf(error)))
      },
    )
  })
}

/** Why a warm-up that did not end ready stops the test, in words for the page; none when it did. */
function warmProblem(state: WarmState, model: string): string | undefined {
  switch (state.kind) {
    case 'not_installed':
      return `${model} is not installed yet. Get it first.`
    case 'wont_fit':
    case 'failed':
    case 'remote':
      return state.message
    default:
      return undefined
  }
}

/**
 * The orchestrator's decision model for the Models page and Setup: which one, whether it is
 * here, whether orchestrating is on (the user's switch, else on once the model is installed and
 * the runtime is new enough), and one sample decision. Nothing here downloads; that is the pull
 * route's click. The model runs on this Mac only: a cloud name is refused at every door.
 */
export function createOrchestratorService(deps: OrchestratorServiceDeps): OrchestratorService {
  const choose = (settings: Settings): DecisionModelInfo => decisionModelFor(settings.decisionModel)
  const support = async (baseUrl: string): Promise<'ok' | 'too_old' | 'unknown'> =>
    deps.fetch === undefined
      ? 'unknown'
      : decisionSupport(baseUrl, deps.fetch, AbortSignal.timeout(VERSION_CHECK_MS))
  return {
    async info() {
      const settings = await deps.settingsStore.load()
      const model = choose(settings)
      const supported = settings.runtime.kind === 'ollama'
      const state = deps.core.decisionStatus()
      const installed =
        supported && state.kind !== 'remote' && (await isInstalled(deps.core, model.name))
      const tooOld = installed && (await support(settings.runtime.baseUrl)) === 'too_old'
      const problem = state.kind === 'not_installed' ? undefined : warmProblem(state, model.name)
      const note = tooOld ? TOO_OLD_MESSAGE : problem
      return {
        enabled: supported && (settings.orchestrator ?? (installed && !tooOld)),
        supported,
        model: model.name,
        approxMb: model.approxMb,
        installed,
        choices: [DECISION_MODEL_SMALL, DECISION_MODEL_LARGE],
        ...(tooOld ? { needsNewerOllama: true } : {}),
        ...(note === undefined ? {} : { note }),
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
      if ((await support(settings.runtime.baseUrl)) === 'too_old') {
        return { ok: false, error: TOO_OLD_MESSAGE }
      }
      try {
        // The same path as a turn's warm-up: the fit check, then SIRUS's claim on the model.
        const warmed = await unlessAborted(deps.core.warmDecisionModel(), signal)
        if (warmed === 'aborted') return { ok: false, error: 'The test was cancelled.' }
        const problem = warmProblem(warmed, model)
        if (problem !== undefined) return { ok: false, error: problem }
        const backend = createOllamaDecisionBackend({
          baseUrl: settings.runtime.baseUrl,
          timeoutMs: DECISION_TIMEOUT_MS.test,
          ...(deps.fetch === undefined ? {} : { fetch: deps.fetch }),
        })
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
