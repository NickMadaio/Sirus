import type { CdpTransport } from './cdp-client.js'

export type FakeHandler = (
  params: Record<string, unknown>,
  sessionId: string | undefined,
) => unknown

export interface SentCommand {
  readonly id: number
  readonly method: string
  readonly params: Record<string, unknown>
  readonly sessionId?: string
}

export interface FakeBrowser {
  readonly transport: CdpTransport
  readonly sent: SentCommand[]
  /** Answer `method` with the handler's value, or throw an `Error` to send a protocol error. */
  handle(method: string, handler: FakeHandler | object): void
  /** Push an event to the client. */
  emit(method: string, params?: unknown, sessionId?: string): void
  /** Replies for `method` are never sent (timeouts). */
  silence(method: string): void
  /** Send raw text to the client. */
  raw(text: string): void
  closeFromBrowser(): void
  readonly closed: () => boolean
}

/** A scripted stand-in for the browser's end of the pipe. */
export function createFakeBrowser(): FakeBrowser {
  let messageListener: ((text: string) => void) | undefined
  let closeListener: (() => void) | undefined
  let closed = false
  const handlers = new Map<string, FakeHandler | object>()
  const silent = new Set<string>()
  const sent: SentCommand[] = []

  const reply = (id: number, body: Record<string, unknown>, sessionId?: string): void => {
    messageListener?.(
      JSON.stringify({ id, ...body, ...(sessionId === undefined ? {} : { sessionId }) }),
    )
  }

  const transport: CdpTransport = {
    send(text) {
      const command = JSON.parse(text) as SentCommand
      sent.push(command)
      if (silent.has(command.method)) return
      const handler = handlers.get(command.method)
      void Promise.resolve()
        .then(() =>
          typeof handler === 'function'
            ? (handler as FakeHandler)(command.params, command.sessionId)
            : handler,
        )
        .then(
          (value) => {
            reply(command.id, { result: value ?? {} }, command.sessionId)
          },
          (error: unknown) => {
            const message = error instanceof Error ? error.message : String(error)
            reply(command.id, { error: { code: -32000, message } }, command.sessionId)
          },
        )
    },
    onMessage(listener) {
      messageListener = listener
    },
    onClose(listener) {
      closeListener = listener
    },
    close() {
      closed = true
    },
  }

  return {
    transport,
    sent,
    handle: (method, handler) => {
      handlers.set(method, handler)
    },
    emit: (method, params, sessionId) => {
      messageListener?.(
        JSON.stringify({ method, params, ...(sessionId === undefined ? {} : { sessionId }) }),
      )
    },
    silence: (method) => {
      silent.add(method)
    },
    raw: (text) => {
      messageListener?.(text)
    },
    closeFromBrowser: () => {
      closeListener?.()
    },
    closed: () => closed,
  }
}

/** A tree node in the shape `Accessibility.getFullAXTree` sends, for tests. */
export function axNode(
  nodeId: string,
  role: string,
  name: string,
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  return { nodeId, role: { value: role }, name: { value: name }, ...extra }
}

/**
 * Make the fake answer the way a browser does for contexts and pages: each new context gets an
 * id, and each new page is announced (auto-attached, paused) before `createTarget` answers.
 */
export function scriptTargets(fake: FakeBrowser): {
  readonly created: string[]
  readonly contexts: string[]
} {
  const created: string[] = []
  const contexts: string[] = []
  fake.handle('Browser.getVersion', { userAgent: 'Mozilla/5.0 HeadlessChrome/131.0.0.0' })
  fake.handle('Target.createBrowserContext', () => {
    const browserContextId = `ctx-${String(contexts.length + 1)}`
    contexts.push(browserContextId)
    return { browserContextId }
  })
  fake.handle('Target.createTarget', (params) => {
    const targetId = `t${String(created.length + 1)}`
    created.push(targetId)
    fake.emit('Target.attachedToTarget', {
      sessionId: `session-for-${targetId}`,
      targetInfo: { targetId, type: 'page', browserContextId: params.browserContextId },
      waitingForDebugger: true,
    })
    return { targetId }
  })
  return { created, contexts }
}

/** A proxy that listens nowhere, for tests that do not reach the network. */
export function fakeProxy(port = 4100) {
  let closed = 0
  let allowed: readonly string[] = []
  return {
    port,
    credentials: { username: 'sirus', password: 'test' },
    allowHosts(hosts: readonly string[]) {
      allowed = hosts
    },
    takeRefusals: () => [] as readonly string[],
    close() {
      closed += 1
      return Promise.resolve()
    },
    allowed: () => allowed,
    closed: () => closed,
  }
}
