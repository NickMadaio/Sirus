import type { z } from 'zod'
import { SirusError } from '@sirus/contracts'
import { parseCdpMessage } from './cdp-schemas.js'

/** One line each way to the browser. A pipe in production, a fake in tests. */
export interface CdpTransport {
  send(text: string): void
  onMessage(listener: (text: string) => void): void
  onClose(listener: () => void): void
  close(): void
}

export type CdpListener = (params: unknown, sessionId: string | undefined) => void

export interface CdpClient {
  /** Run one command; resolves with its result, rejects on a protocol error, a timeout or a closed connection. */
  send(
    method: string,
    params?: Readonly<Record<string, unknown>>,
    options?: {
      readonly sessionId?: string
      readonly timeoutMs?: number
      readonly signal?: AbortSignal
    },
  ): Promise<unknown>
  /** Run a command and check its result against `schema`. */
  sendParsed<S extends z.ZodType>(
    schema: S,
    method: string,
    params?: Readonly<Record<string, unknown>>,
    options?: {
      readonly sessionId?: string
      readonly timeoutMs?: number
      readonly signal?: AbortSignal
    },
  ): Promise<z.output<S>>
  /** Listen for an event by name; returns a function that stops listening. */
  on(method: string, listener: CdpListener): () => void
  readonly closed: boolean
  close(): void
}

export const DEFAULT_COMMAND_TIMEOUT_MS = 30_000

interface Pending {
  readonly method: string
  readonly resolve: (value: unknown) => void
  readonly reject: (error: Error) => void
  readonly timer: ReturnType<typeof setTimeout>
}

const failure = (message: string): SirusError => new SirusError('tool_failed', message)

export function createCdpClient(transport: CdpTransport): CdpClient {
  let nextId = 1
  let closed = false
  let pending: ReadonlyMap<number, Pending> = new Map()
  let listeners: ReadonlyMap<string, readonly CdpListener[]> = new Map()

  const settle = (id: number): Pending | undefined => {
    const entry = pending.get(id)
    if (entry === undefined) return undefined
    clearTimeout(entry.timer)
    pending = new Map([...pending].filter(([key]) => key !== id))
    return entry
  }

  const failAll = (message: string): void => {
    for (const id of [...pending.keys()]) settle(id)?.reject(failure(message))
  }

  transport.onMessage((text) => {
    const parsed = parseCdpMessage(text)
    if (parsed === undefined) return
    if (parsed.kind === 'event') {
      const { method, params, sessionId } = parsed.message
      for (const listener of listeners.get(method) ?? []) listener(params, sessionId)
      return
    }
    const { id, result, error } = parsed.message
    const entry = settle(id)
    if (entry === undefined) return
    if (error === undefined) entry.resolve(result ?? {})
    else entry.reject(failure(`The browser refused ${entry.method}: ${error.message}`))
  })
  transport.onClose(() => {
    closed = true
    failAll('The browser closed.')
  })

  const client: CdpClient = {
    send(method, params = {}, options = {}) {
      if (closed) return Promise.reject(failure('The browser is not running.'))
      if (options.signal?.aborted === true) return Promise.reject(failure('Cancelled.'))
      const id = nextId
      nextId += 1
      return new Promise<unknown>((resolve, reject) => {
        const timer = setTimeout(() => {
          settle(id)
          reject(failure(`The browser did not answer ${method} in time.`))
        }, options.timeoutMs ?? DEFAULT_COMMAND_TIMEOUT_MS)
        pending = new Map(pending).set(id, { method, resolve, reject, timer })
        options.signal?.addEventListener(
          'abort',
          () => {
            settle(id)?.reject(failure('Cancelled.'))
          },
          { once: true },
        )
        const message = {
          id,
          method,
          params,
          ...(options.sessionId === undefined ? {} : { sessionId: options.sessionId }),
        }
        transport.send(JSON.stringify(message))
      })
    },
    async sendParsed(schema, method, params, options) {
      const result = await client.send(method, params, options)
      const parsed = schema.safeParse(result)
      if (!parsed.success) throw failure(`The browser sent an unexpected reply to ${method}.`)
      return parsed.data
    },
    on(method, listener) {
      listeners = new Map(listeners).set(method, [...(listeners.get(method) ?? []), listener])
      return () => {
        listeners = new Map(listeners).set(
          method,
          (listeners.get(method) ?? []).filter((entry) => entry !== listener),
        )
      }
    },
    get closed() {
      return closed
    },
    close() {
      if (closed) return
      closed = true
      failAll('The browser closed.')
      transport.close()
    },
  }
  return client
}
