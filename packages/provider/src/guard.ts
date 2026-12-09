import { SirusError, isSirusError, toSirusError } from '@sirus/contracts'

/**
 * Owns one call's abort state: the caller's signal and the timeout timer both
 * abort the same internal signal, and `fail` turns whatever was thrown into the
 * right SirusError (`timeout`, `cancelled`, `provider_unreachable`, ...).
 */
export interface Guard {
  /** Pass this to `fetch`. */
  readonly signal: AbortSignal
  /** (Re)start the timer for a phase; it aborts the call when it fires. */
  arm(ms: number, phase: string): void
  /** Stop the timer without aborting: nothing is being waited on. */
  disarm(): void
  /** Settle with `promise`, or reject as soon as the call is aborted. */
  race<T>(promise: Promise<T>): Promise<T>
  fail(error: unknown): SirusError
  dispose(): void
}

const NETWORK_CODES: ReadonlySet<string> = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ENOTFOUND',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'EAI_AGAIN',
  'UND_ERR_SOCKET',
  'UND_ERR_CONNECT_TIMEOUT',
])

function networkCode(error: unknown, depth = 0): string | undefined {
  if (typeof error !== 'object' || error === null || depth > 4) return undefined
  const { code, cause } = error as { code?: unknown; cause?: unknown }
  if (typeof code === 'string' && NETWORK_CODES.has(code)) return code
  return networkCode(cause, depth + 1)
}

/** Map a thrown fetch failure: network-level errors mean the runtime is unreachable. */
export function mapNetworkError(error: unknown): SirusError {
  if (isSirusError(error)) return error
  const code = networkCode(error)
  const looksLikeFetchFailure = error instanceof TypeError && /fetch failed/i.test(error.message)
  if (code !== undefined || looksLikeFetchFailure) {
    return new SirusError(
      'provider_unreachable',
      `Could not reach the model runtime${code === undefined ? '' : ` (${code})`}`,
      {
        cause: error,
      },
    )
  }
  return toSirusError(error)
}

interface TimeoutState {
  readonly phase: string
  readonly ms: number
}

export function createGuard(external?: AbortSignal): Guard {
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  let timedOut: TimeoutState | undefined
  const aborted = new Promise<never>((_, reject) => {
    controller.signal.addEventListener('abort', () => {
      reject(new DOMException('Aborted', 'AbortError'))
    })
  })
  aborted.catch(() => undefined)

  const abortFromExternal = (): void => {
    controller.abort()
  }
  if (external?.aborted === true) controller.abort()
  external?.addEventListener('abort', abortFromExternal, { once: true })

  const clear = (): void => {
    if (timer !== undefined) clearTimeout(timer)
    timer = undefined
  }
  return {
    signal: controller.signal,
    arm(ms, phase) {
      clear()
      timer = setTimeout(() => {
        timedOut = { phase, ms }
        controller.abort()
      }, ms)
    },
    disarm: clear,
    race: (promise) => Promise.race([promise, aborted]),
    fail(error) {
      if (timedOut !== undefined) {
        const { phase, ms } = timedOut
        return new SirusError('timeout', `Timed out waiting for ${phase} after ${String(ms)} ms`, {
          cause: error,
          details: { phase, ms },
        })
      }
      if (external?.aborted === true)
        return new SirusError('cancelled', 'Cancelled', { cause: error })
      return mapNetworkError(error)
    },
    dispose() {
      clear()
      external?.removeEventListener('abort', abortFromExternal)
    },
  }
}
