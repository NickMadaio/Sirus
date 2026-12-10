import type { Route } from './routes.js'
import {
  LoadModelBodySchema,
  LoadModelResultSchema,
  PullInfoSchema,
  PullModelBodySchema,
  SystemMemorySchema,
} from './model-schemas.js'

/** Memory, explicit loading and downloading of models. Nothing here runs unless asked. */
export const MODEL_ROUTES = {
  /** Total and available memory, the GPU budget, and every loaded model with who loaded it. */
  systemMemory: { method: 'GET', path: '/api/system/memory', response: SystemMemorySchema },
  /**
   * Load an installed model now. 409 `wont_fit` (nothing loaded) when it would not fit in
   * memory; a model that is already loaded is left as it is.
   */
  loadModel: {
    method: 'POST',
    path: '/api/models/load',
    body: LoadModelBodySchema,
    response: LoadModelResultSchema,
  },
  /** Where the model download stands. */
  pullInfo: { method: 'GET', path: '/api/models/pull', response: PullInfoSchema },
  /**
   * Start a download. Returns at once; progress arrives as `pull-status` events. 409 while
   * another download runs. Only the user's explicit click calls this.
   */
  pullModel: {
    method: 'POST',
    path: '/api/models/pull',
    body: PullModelBodySchema,
    response: PullInfoSchema,
  },
  /** Stop the running download; answers where it stands then (`idle`). Safe when none runs. */
  cancelPull: { method: 'DELETE', path: '/api/models/pull', response: PullInfoSchema },
} as const satisfies Record<string, Route>
