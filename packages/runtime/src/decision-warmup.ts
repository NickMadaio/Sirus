import { SirusError } from '@sirus/contracts'
import { WontFitError, type LoadVia, type ModelLoader } from './model-loader.js'

/** Where the decision model stands, as far as being ready to answer. */
export type WarmState =
  | { readonly kind: 'idle' }
  | { readonly kind: 'warming' }
  | { readonly kind: 'ready' }
  | { readonly kind: 'not_installed' }
  /** The runtime lists it as a hosted (cloud) model: it would read every request off this Mac. */
  | { readonly kind: 'remote'; readonly message: string }
  /** It would not fit in memory: the message says what is in the way. */
  | { readonly kind: 'wont_fit'; readonly message: string }
  | { readonly kind: 'failed'; readonly message: string }

export interface DecisionWarmup {
  state(): WarmState
  /**
   * Load the decision model in the background if it is not loaded or loading; the promise is
   * the load in flight, and a turn never waits on it. A refusal is remembered for a while
   * instead of being retried on every turn.
   */
  start(): Promise<WarmState>
  /** Forget a "ready" (the model may have been unloaded) so the next `start` checks again. */
  reset(): void
}

export interface WarmupDeps {
  readonly model: string
  /** The one loader: its fit check and ownership claim apply to this model like any other. */
  readonly loader: Pick<ModelLoader, 'load'>
  /** How the model is put in memory: a decision model has no generate route to load it by. */
  readonly via?: LoadVia
  /** Whether the model is installed here, absent, or only a hosted stand-in. */
  readonly presence: () => Promise<'here' | 'missing' | 'remote'>
  readonly now: () => number
  /** How long a refusal or failure stands before `start` tries again. */
  readonly retryMs?: number
}

const DEFAULT_RETRY_MS = 30_000

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : 'The decision model could not be loaded.'

/**
 * Warms the decision model through the model loader (the serialized fit check, then SIRUS's
 * ownership claim, so it is unloaded at quit). It is never given a signal: a cancelled turn
 * must not cancel a load that the next turn needs.
 */
export function createDecisionWarmup(deps: WarmupDeps): DecisionWarmup {
  const retryMs = deps.retryMs ?? DEFAULT_RETRY_MS
  let state: WarmState = { kind: 'idle' }
  let settledAt = 0
  let inflight: Promise<WarmState> | undefined

  const settle = (next: WarmState): WarmState => {
    state = next
    settledAt = deps.now()
    inflight = undefined
    return next
  }

  async function run(): Promise<WarmState> {
    try {
      const presence = await deps.presence()
      if (presence === 'missing') return settle({ kind: 'not_installed' })
      if (presence === 'remote') {
        const message = `${deps.model} runs in the cloud, not on this Mac. The orchestrator runs on your Mac only.`
        return settle({ kind: 'remote', message })
      }
      await deps.loader.load(
        deps.model,
        undefined,
        undefined,
        deps.via === undefined ? {} : { via: deps.via },
      )
      return settle({ kind: 'ready' })
    } catch (error) {
      if (error instanceof WontFitError) {
        return settle({ kind: 'wont_fit', message: error.message })
      }
      // Loading it twice at once is not a failure: the other load will leave it ready.
      const busy = error instanceof SirusError && error.details?.conflict === true
      return settle(busy ? { kind: 'warming' } : { kind: 'failed', message: messageOf(error) })
    }
  }

  const stale = (): boolean =>
    state.kind !== 'ready' && state.kind !== 'idle' && deps.now() - settledAt >= retryMs

  return {
    state: () => state,
    start() {
      if (inflight !== undefined) return inflight
      if (state.kind === 'ready' || (state.kind !== 'idle' && !stale())) {
        return Promise.resolve(state)
      }
      state = { kind: 'warming' }
      inflight = run()
      return inflight
    },
    reset() {
      if (state.kind === 'ready') state = { kind: 'idle' }
    },
  }
}
