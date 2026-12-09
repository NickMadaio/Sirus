import type { LoadedModel } from '@sirus/contracts'

/** How long SIRUS asks the runtime to keep a model it loaded itself: 30 minutes. */
export const DEFAULT_KEEP_ALIVE_SECONDS = 1800

/** Added to another app's remaining lifetime, so a request never lands just before its expiry. */
const MARGIN_SECONDS = 60
/** An expiry further away than this means "keep loaded forever". */
const FOREVER_AFTER_MS = 365 * 86_400_000

export interface KeepAliveInput {
  /** Everything resident in the runtime, read just before the request. */
  readonly loaded: readonly LoadedModel[]
  readonly model: string
  /** The current time, in epoch milliseconds. */
  readonly now: number
  /** What SIRUS wants for a model it loads itself; -1 means forever. */
  readonly configuredSeconds: number
}

/**
 * The `keep_alive` for a request, in seconds (-1 forever). Ollama resets a
 * model's unload timer to the request's value, so any request could cut short
 * a model another app loaded. This never shortens a loaded model's lifetime:
 * it takes the larger of what is left (rounded up, plus a margin) and the
 * configured value. Never 0: unloading is a separate, explicit action.
 */
export function keepAliveFor(input: KeepAliveInput): number {
  const configured =
    input.configuredSeconds === -1 || input.configuredSeconds > 0
      ? input.configuredSeconds
      : DEFAULT_KEEP_ALIVE_SECONDS
  if (configured === -1) return -1
  const hit = input.loaded.find((model) => model.name === input.model)
  if (hit === undefined) return configured
  const expiresMs = Date.parse(hit.expiresAt)
  if (Number.isNaN(expiresMs)) return configured
  const remainingMs = expiresMs - input.now
  if (remainingMs > FOREVER_AFTER_MS) return -1
  const remaining = Math.ceil(remainingMs / 1000) + MARGIN_SECONDS
  return Math.max(remaining, configured)
}
