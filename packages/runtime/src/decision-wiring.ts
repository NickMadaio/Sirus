import {
  DECISION_TIMEOUT_MS,
  createOllamaDecisionBackend,
  type DecisionBackend,
} from '@sirus/decision'
import type { FetchLike } from '@sirus/provider'
import type { SirusCoreConfig } from './config.js'
import type { DecisionRoutingDeps } from './decision-routing.js'

/**
 * The decision model's routing settings, or nothing when none is configured or the runtime is
 * not Ollama (the only one that answers the decision contract today).
 */
export function decisionDeps(
  config: SirusCoreConfig,
  fetch: FetchLike | undefined,
): DecisionRoutingDeps | undefined {
  const { decision, runtime } = config
  if (decision === undefined || runtime.kind !== 'ollama') return undefined
  return {
    backend: createOllamaDecisionBackend({
      baseUrl: runtime.baseUrl,
      timeoutMs: decision.timeoutMs,
      ...(fetch === undefined ? {} : { fetch }),
    }),
    model: decision.model,
    timeoutMs: decision.timeoutMs,
    shuffle: decision.shuffle,
    // Kept as long as SIRUS's own models, so a later turn does not wait on a cold load.
    keepAlive: config.keepAliveSeconds,
  }
}

/** A backend that waits as long as a cold load takes, for warming the decision model. */
export function decisionWarmBackend(
  config: SirusCoreConfig,
  fetch: FetchLike | undefined,
): DecisionBackend | undefined {
  const { decision, runtime } = config
  if (decision === undefined || runtime.kind !== 'ollama') return undefined
  return createOllamaDecisionBackend({
    baseUrl: runtime.baseUrl,
    timeoutMs: DECISION_TIMEOUT_MS.warm,
    ...(fetch === undefined ? {} : { fetch }),
  })
}
