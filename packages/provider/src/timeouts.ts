/** Time limits for one provider call, in milliseconds. */
export interface Timeouts {
  /**
   * Metadata calls (list, loaded, show): the whole request must finish within
   * this. Chat is different: Ollama may hold the response headers back while a
   * model loads, so chat waits for its first byte under `firstTokenMs` instead.
   * A refused connection still fails at once as `provider_unreachable`.
   */
  readonly connectMs: number
  /** Chat: from sending the request to the first byte. Generous, because cold loads are slow. */
  readonly firstTokenMs: number
  /** Chat: the longest gap allowed between two chunks once streaming has started. */
  readonly idleMs: number
}

export const DEFAULT_TIMEOUTS: Timeouts = Object.freeze({
  connectMs: 10_000,
  firstTokenMs: 300_000,
  idleMs: 60_000,
})

export function resolveTimeouts(overrides: Partial<Timeouts> = {}): Timeouts {
  return Object.freeze({ ...DEFAULT_TIMEOUTS, ...overrides })
}
