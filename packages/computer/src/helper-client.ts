import { SirusError, type SirusErrorCode } from '@sirus/contracts'
import {
  HELPER_METHODS,
  MAX_HELPER_LINE_BYTES,
  HelperResponseSchema,
  type HelperMethod,
  type HelperParams,
  type HelperResult,
} from './helper-protocol.js'

/** A duplex line channel to the helper. Real use spawns a process; tests pass a fake. */
export interface HelperTransport {
  /** Write one line (no trailing newline). */
  send(line: string): void
  /** Register the handler for each line the helper writes. */
  onLine(handler: (line: string) => void): void
  /** Register the handler for the channel ending (exit, crash, spawn failure). */
  onClose(handler: (reason?: Error) => void): void
  close(): void
}

export type HelperErrorKind = 'timeout' | 'closed' | 'protocol' | 'remote' | 'aborted'

const CODE_BY_KIND: Readonly<Record<HelperErrorKind, SirusErrorCode>> = {
  timeout: 'timeout',
  aborted: 'cancelled',
  closed: 'tool_failed',
  protocol: 'validation',
  remote: 'tool_failed',
}

/** Helper codes that mean "the OS has not granted this", reported as a policy block. */
const PERMISSION_CODES: ReadonlySet<string> = new Set([
  'ax_not_trusted',
  'screen_not_trusted',
  'screen_recording_denied',
])

/** A failed helper call. `helperCode` is the helper's own code for `remote` errors. */
export class HelperError extends SirusError {
  readonly kind: HelperErrorKind
  readonly helperCode: string | undefined
  readonly method: string

  constructor(kind: HelperErrorKind, method: string, message: string, helperCode?: string) {
    const code: SirusErrorCode =
      helperCode !== undefined && PERMISSION_CODES.has(helperCode)
        ? 'policy_denied'
        : helperCode === 'unknown_method'
          ? 'unsupported'
          : helperCode === 'bad_params' ||
              helperCode === 'stale_node' ||
              helperCode === 'app_changed'
            ? 'validation'
            : CODE_BY_KIND[kind]
    super(code, `Helper ${method}: ${message}`, { details: { kind, helperCode, method } })
    this.name = 'HelperError'
    this.kind = kind
    this.helperCode = helperCode
    this.method = method
  }
}

export interface CallOptions {
  readonly timeoutMs?: number
  /** Aborting rejects the pending call. */
  readonly signal?: AbortSignal
}

export interface HelperClient {
  call<M extends HelperMethod>(
    method: M,
    params: HelperParams<M>,
    options?: CallOptions,
  ): Promise<HelperResult<M>>
  readonly closed: boolean
  close(): void
}

export interface HelperClientOptions {
  readonly transport: HelperTransport
  /** Default per-request timeout. */
  readonly timeoutMs?: number
}

interface Pending {
  readonly method: HelperMethod
  readonly resolve: (value: unknown) => void
  readonly reject: (error: HelperError) => void
  readonly timer: ReturnType<typeof setTimeout>
  /** Detach the abort listener. */
  readonly cleanup: () => void
}

const DEFAULT_TIMEOUT_MS = 10_000

function parseLine(line: string): ReturnType<typeof HelperResponseSchema.safeParse> | undefined {
  try {
    return HelperResponseSchema.safeParse(JSON.parse(line))
  } catch {
    return undefined
  }
}

export function createHelperClient(options: HelperClientOptions): HelperClient {
  const { transport } = options
  const defaultTimeout = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const pending = new Map<number, Pending>()
  let nextId = 1
  let closed = false
  let closeReason: string | undefined

  function settle(id: number): Pending | undefined {
    const entry = pending.get(id)
    if (entry === undefined) return undefined
    pending.delete(id)
    clearTimeout(entry.timer)
    entry.cleanup()
    return entry
  }

  function failAll(kind: HelperErrorKind, message: string): void {
    for (const id of [...pending.keys()]) {
      const entry = settle(id)
      entry?.reject(new HelperError(kind, entry.method, message))
    }
  }

  function handleLine(line: string): void {
    if (line.length > MAX_HELPER_LINE_BYTES) {
      closed = true
      closeReason = 'the helper sent a reply that is too large'
      failAll('protocol', closeReason)
      transport.close()
      return
    }
    const parsed = parseLine(line)
    if (parsed?.success !== true || typeof parsed.data.id !== 'number') return
    const entry = settle(parsed.data.id)
    if (entry === undefined) return
    const { error, result } = parsed.data
    if (error !== undefined) {
      entry.reject(new HelperError('remote', entry.method, error.message, error.code))
      return
    }
    const checked = HELPER_METHODS[entry.method].result.safeParse(result)
    if (checked.success) entry.resolve(checked.data)
    else
      entry.reject(
        new HelperError('protocol', entry.method, 'the reply did not match the protocol'),
      )
  }

  transport.onLine(handleLine)
  transport.onClose((reason) => {
    closed = true
    closeReason = reason?.message ?? 'the helper exited'
    failAll('closed', closeReason)
  })

  function call<M extends HelperMethod>(
    method: M,
    params: HelperParams<M>,
    callOptions: CallOptions = {},
  ): Promise<HelperResult<M>> {
    if (closed) {
      return Promise.reject(
        new HelperError('closed', method, closeReason ?? 'the helper is closed'),
      )
    }
    const checked = HELPER_METHODS[method].params.safeParse(params)
    if (!checked.success) {
      return Promise.reject(new HelperError('protocol', method, 'invalid params', 'bad_params'))
    }
    const id = nextId
    nextId += 1
    const { signal } = callOptions
    if (signal?.aborted === true) {
      return Promise.reject(new HelperError('aborted', method, 'the call was cancelled'))
    }
    const timeoutMs = callOptions.timeoutMs ?? defaultTimeout
    return new Promise<HelperResult<M>>((resolve, reject) => {
      const timer = setTimeout(() => {
        const entry = settle(id)
        entry?.reject(new HelperError('timeout', method, `no reply within ${String(timeoutMs)} ms`))
      }, timeoutMs)
      // A pending call must not keep the process alive on its own.
      timer.unref()
      const onAbort = (): void => {
        settle(id)?.reject(new HelperError('aborted', method, 'the call was cancelled'))
      }
      signal?.addEventListener('abort', onAbort, { once: true })
      const cleanup = (): void => signal?.removeEventListener('abort', onAbort)
      pending.set(id, {
        method,
        resolve: resolve as (v: unknown) => void,
        reject,
        timer,
        cleanup,
      })
      try {
        transport.send(JSON.stringify({ id, method, params: checked.data }))
      } catch (error) {
        const entry = settle(id)
        const detail = error instanceof Error ? error.message : String(error)
        entry?.reject(new HelperError('closed', method, `could not send: ${detail}`))
      }
    })
  }

  return {
    call,
    get closed() {
      return closed
    },
    close() {
      if (closed) return
      closed = true
      closeReason = 'the client was closed'
      failAll('closed', closeReason)
      transport.close()
    },
  }
}
