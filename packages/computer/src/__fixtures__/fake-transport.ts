import type { HelperTransport } from '../helper-client.js'

export interface FakeTransport extends HelperTransport {
  readonly sent: string[]
  /** Pretend the helper wrote this line. */
  emit(line: string): void
  /** Pretend the helper process ended. */
  end(reason?: Error): void
  closed: boolean
}

/** An in-memory helper channel. Never starts a process. */
export function createFakeTransport(options: { failSend?: boolean } = {}): FakeTransport {
  const lineHandlers: ((line: string) => void)[] = []
  const closeHandlers: ((reason?: Error) => void)[] = []
  const transport: FakeTransport = {
    sent: [],
    closed: false,
    send(line) {
      if (options.failSend === true) throw new Error('pipe broken')
      transport.sent.push(line)
    },
    onLine: (handler) => void lineHandlers.push(handler),
    onClose: (handler) => void closeHandlers.push(handler),
    close() {
      transport.closed = true
    },
    emit(line) {
      for (const handler of lineHandlers) handler(line)
    },
    end(reason) {
      for (const handler of closeHandlers) handler(reason)
    },
  }
  return transport
}

/** Reply to the n-th request sent so far (1-based) with a result or an error. */
export function reply(
  transport: FakeTransport,
  index: number,
  body: { result: unknown } | { error: { code: string; message: string } },
): void {
  const line = transport.sent[index - 1]
  if (line === undefined) throw new Error(`no request ${String(index)} was sent`)
  const { id } = JSON.parse(line) as { id: number }
  transport.emit(JSON.stringify({ id, ...body }))
}
