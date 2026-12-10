import type { DecisionBackend } from '@sirus/decision'
import type { LoadVia } from './model-loader.js'

/** A decision model answers one thing, and a call that does so is also what loads it. */
const WARM_QUESTIONS = {
  ready: { type: 'noul', instructions: 'Is this a request to get ready?' },
} as const

/**
 * Loads a decision model by asking it one small question. A decision model has no generate route
 * (Ollama refuses an empty generate for it), so this is the only call that brings it into memory.
 * The backend is the long-timeout one: a cold load takes far longer than a routing call may.
 */
export function decisionLoadVia(backend: DecisionBackend): LoadVia {
  return async (load, signal) => {
    await backend.decide(
      {
        model: load.model,
        state: 'Getting ready to route requests.',
        questions: WARM_QUESTIONS,
        keep_alive: load.keepAliveSeconds,
      },
      signal,
    )
  }
}
