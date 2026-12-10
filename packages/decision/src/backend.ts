import type { DecisionRequest, DecisionResponse } from './schemas.js'

/** Why a decision call failed, in words a settings page can show. */
export class DecisionError extends Error {
  constructor(
    message: string,
    readonly kind:
      | 'unreachable'
      | 'timeout'
      | 'cancelled'
      | 'not_found'
      /** The runtime has no decision route: it is older than 0.35. */
      | 'unsupported'
      | 'rejected'
      | 'invalid',
  ) {
    super(message)
    this.name = 'DecisionError'
  }
}

/**
 * Anything that answers the decision contract: a local runtime today, a hosted service with a key
 * later. The request is already validated; the response must be too.
 */
export interface DecisionBackend {
  readonly id: string
  decide(request: DecisionRequest, signal?: AbortSignal): Promise<DecisionResponse>
}
