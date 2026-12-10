/** A helper client that answers from memory and never starts a process. Tests only. */
import type { HelperClient } from '@sirus/computer'

export interface FakeHelper extends HelperClient {
  /** The methods called, in order. */
  readonly methods: () => readonly string[]
  /** Pretend the helper process died. */
  crash(): void
  /** Whether `close` was called. */
  readonly closeCalls: () => number
}

const FRONT = { name: 'Mail', bundleId: 'com.apple.mail', pid: 4242 }

const node = (n: number) => ({
  role: 'AXButton',
  frame: [10 * n, 10, 40, 20] as [number, number, number, number],
  depth: 1,
  n,
  title: `Button ${String(n)}`,
})

const ANSWERS: Readonly<Record<string, unknown>> = {
  frontmost: FRONT,
  window_title: { app: FRONT.name, title: 'Inbox' },
  permissions: { accessibility: true, screenRecording: true },
  snapshot: {
    pid: FRONT.pid,
    nodes: [1, 2, 3, 4].map(node),
    nodeCount: 4,
    actionable: 4,
    visited: 4,
    truncated: false,
    elapsedMs: 1,
  },
}

export interface FakeHelperOptions {
  /** Answers that replace the built-in ones, by method. */
  readonly answers?: Readonly<Record<string, unknown>>
  /** A method that fails with this error instead of answering. */
  readonly failures?: Readonly<Record<string, Error>>
}

export function createFakeHelper(options: FakeHelperOptions = {}): FakeHelper {
  let methods: readonly string[] = []
  let closed = false
  let closes = 0
  return {
    call(method) {
      methods = [...methods, method]
      if (closed) return Promise.reject(new Error('the fake helper is closed'))
      const failure = options.failures?.[method]
      if (failure !== undefined) return Promise.reject(failure)
      return Promise.resolve((options.answers?.[method] ?? ANSWERS[method]) as never)
    },
    get closed() {
      return closed
    },
    close() {
      closes += 1
      closed = true
    },
    crash() {
      closed = true
    },
    methods: () => methods,
    closeCalls: () => closes,
  }
}
