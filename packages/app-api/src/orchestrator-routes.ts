import type { Route } from './routes.js'
import { OrchestratorInfoSchema, OrchestratorTestSchema } from './orchestrator-schemas.js'

export const ORCHESTRATOR_ROUTES = {
  /** The decision model: which one, whether it is installed, and whether orchestrating is on. */
  orchestrator: { method: 'GET', path: '/api/orchestrator', response: OrchestratorInfoSchema },
  /**
   * Run one sample decision. It may load the model (a few seconds the first time), so it only
   * runs on the user's click. A failure is an answer (`ok: false`), not an error.
   */
  orchestratorTest: {
    method: 'POST',
    path: '/api/orchestrator/test',
    response: OrchestratorTestSchema,
  },
} as const satisfies Record<string, Route>
