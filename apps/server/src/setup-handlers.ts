import type {
  SETUP_ROUTES,
  SetupAccountsBody,
  SetupBrainBody,
  SetupProbeBody,
  SetupSearchBody,
  UseRuntimeBody,
} from '@sirus/app-api'
import type { SetupService } from '@sirus/setup'
import type { Handler, RouteInput } from './handlers.js'

type SetupRouteName = keyof typeof SETUP_ROUTES

/** The first-run setup routes, over the same service `sirus setup` uses. */
export function createSetupHandlers(setup: SetupService): Record<SetupRouteName, Handler> {
  // The server has already parsed bodies and queries with each route's schema.
  const bodyOf = (input: RouteInput) => input.body
  return {
    setupStatus: () => setup.status(),
    setupCompleteStep: (input) => setup.completeStep(input.params.step ?? ''),
    setupFinish: () => setup.finish(),
    setupModels: () => setup.models(),
    setupRuntime: (input) => setup.useRuntime((bodyOf(input) as UseRuntimeBody).runtime),
    setupProbe: (input) => setup.probe(bodyOf(input) as SetupProbeBody),
    setupBrain: (input) => setup.brain((input.query as { scan?: string }).scan === '1'),
    setupBrainApply: (input) => setup.applyBrain(bodyOf(input) as SetupBrainBody),
    setupSearch: (input) => setup.search((input.query as { url?: string }).url),
    setupSearchApply: (input) => setup.applySearch(bodyOf(input) as SetupSearchBody),
    setupAccounts: () => setup.accounts(),
    setupAccountsApply: (input) => setup.applyAccounts(bodyOf(input) as SetupAccountsBody),
    setupPermissions: () => setup.permissions(),
    setupPermissionsCheck: () => setup.checkPermissions(),
  }
}
