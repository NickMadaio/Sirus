import { SetupStepSchema, type SetupStep, type Settings } from '@sirus/app-api'
import type {
  PermissionsCheck,
  RuntimeChoice,
  SetupAccounts,
  SetupAccountsBody,
  SetupBrainBody,
  SetupBrainDone,
  SetupBrainFind,
  SetupModels,
  SetupPermissions,
  SetupProbeBody,
  SetupProbeResult,
  SetupSearch,
  SetupSearchBody,
  SetupStatus,
} from '@sirus/app-api'
import { SirusError, toIsoTimestamp } from '@sirus/contracts'
import { accountsFor, withSocialX } from './accounts-step.js'
import { applySetupBrain, findSetupBrain } from './brain-step.js'
import { buildSetupModels } from './models-step.js'
import { checkPermissions, describePermissions } from './permissions-step.js'
import { startSetupProbes } from './probe-action.js'
import { createProbeJobs } from './probe-jobs.js'
import { runtimeAddresses, runtimeSettingsFor } from './runtime-detect.js'
import { assertSearchHostAllowed, checkSearch, withSearchChoice } from './search-step.js'
import { statusOf, withSetupFinished, withStepCompleted } from './setup-state.js'
import type { SetupDeps } from './types.js'

/** Every setup action, in one place. The HTTP routes and `sirus setup` both call these. */
export interface SetupService {
  status(): Promise<SetupStatus>
  completeStep(step: string): Promise<SetupStatus>
  finish(): Promise<SetupStatus>
  models(): Promise<SetupModels>
  useRuntime(choice: RuntimeChoice): Promise<SetupModels>
  probe(body: SetupProbeBody): Promise<SetupProbeResult>
  /** Resolves when no probe is queued or running (the CLI waits on it). */
  whenProbesDone(): Promise<void>
  brain(scan: boolean): Promise<SetupBrainFind>
  applyBrain(body: SetupBrainBody): Promise<SetupBrainDone>
  search(url?: string): Promise<SetupSearch>
  applySearch(body: SetupSearchBody): Promise<SetupSearch>
  accounts(): Promise<SetupAccounts>
  applyAccounts(body: SetupAccountsBody): Promise<SetupAccounts>
  permissions(): Promise<SetupPermissions>
  checkPermissions(): Promise<PermissionsCheck>
}

function parseStep(step: string): SetupStep {
  const parsed = SetupStepSchema.safeParse(step)
  if (!parsed.success) throw new SirusError('validation', `"${step}" is not a setup step.`)
  return parsed.data
}

export function createSetupService(deps: SetupDeps): SetupService {
  const jobs = createProbeJobs()
  const load = (): Promise<Settings> => deps.settings.load()
  const save = (next: Settings): Promise<Settings> => deps.settings.save(next)
  /** Read, change and save with no other save in between. */
  const exclusive = <T>(work: () => Promise<T>): Promise<T> =>
    deps.settings.exclusive === undefined ? work() : deps.settings.exclusive(work)
  const models = async (): Promise<SetupModels> => buildSetupModels(deps, await load(), jobs)

  return {
    status: async () => statusOf(await load()),
    completeStep: (step) =>
      exclusive(async () => statusOf(await save(withStepCompleted(await load(), parseStep(step))))),
    finish: () =>
      exclusive(async () =>
        statusOf(await save(withSetupFinished(await load(), toIsoTimestamp(deps.clock.now())))),
      ),
    models,
    useRuntime: async (choice) => {
      await exclusive(async () => {
        const settings = await load()
        const baseUrl = runtimeAddresses(settings, deps.env)[choice]
        await save({ ...settings, runtime: runtimeSettingsFor(choice, baseUrl) })
      })
      return models()
    },
    probe: async (body) => startSetupProbes(deps, await load(), jobs, body),
    whenProbesDone: () => jobs.whenIdle(),
    brain: async (scan) => findSetupBrain(deps, await load(), scan),
    applyBrain: (body) =>
      exclusive(async () => {
        const { done, settings } = await applySetupBrain(deps, await load(), body)
        await save(settings)
        return done
      }),
    search: async (url) => checkSearch(deps, await load(), url),
    applySearch: async (body) => {
      const saved = await exclusive(async () => {
        const next = withSearchChoice(await load(), body)
        if (next.search.searxngUrl !== undefined) {
          await assertSearchHostAllowed(next.search.searxngUrl, deps.lookup)
        }
        return save(next)
      })
      return checkSearch(deps, saved)
    },
    accounts: async () => accountsFor(await load()),
    applyAccounts: (body) =>
      exclusive(async () => accountsFor(await save(withSocialX(await load(), body.socialX)))),
    permissions: async () => describePermissions(deps, await load()),
    checkPermissions: async () => checkPermissions(deps, await load()),
  }
}
