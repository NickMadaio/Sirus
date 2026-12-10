import type { ServerResponse } from 'node:http'
import type {
  BrowserInfo,
  ProjectSummary,
  PullInfo,
  SearchToolsInfo,
  SessionSummary,
} from '@sirus/app-api'
import type { TurnEvent } from '@sirus/contracts'

/** What `event: turn` carries (the events are the core's own, so read-only). */
export interface TurnFrame {
  readonly sessionId: string
  readonly event: TurnEvent
}

export const HEARTBEAT_MS = 15_000
/** A client that falls this far behind is dropped; its EventSource reconnects. */
const MAX_QUEUED_FRAMES = 2_000
/** ...or this many bytes behind: a few huge frames can be worse than many small ones. */
export const MAX_QUEUED_BYTES = 8 * 1024 * 1024

export interface SseLimits {
  readonly maxFrames?: number
  readonly maxQueuedBytes?: number
}

export interface SseConnection {
  turn(envelope: TurnFrame): void
  session(session: SessionSummary): void
  sessionRemoved(sessionId: string): void
  project(project: ProjectSummary): void
  projectRemoved(projectId: string): void
  /** The browser download moved on. */
  browser(info: BrowserInfo): void
  /** The local search tools download moved on. */
  searchTools(info: SearchToolsInfo): void
  /** The model download moved on. */
  pull(info: PullInfo): void
  /** The server is shutting down: finish the response. */
  end(): void
}

export function turnFrame(envelope: TurnFrame): string {
  const { event } = envelope
  const id = `${envelope.sessionId}:${event.turnId}:${String(event.seq)}`
  return `event: turn\nid: ${id}\ndata: ${JSON.stringify(envelope)}\n\n`
}

export function sessionFrame(session: SessionSummary): string {
  return `event: session\ndata: ${JSON.stringify(session)}\n\n`
}

export function sessionRemovedFrame(sessionId: string): string {
  return `event: session-removed\ndata: ${JSON.stringify({ sessionId })}\n\n`
}

export function projectFrame(project: ProjectSummary): string {
  return `event: project-changed\ndata: ${JSON.stringify(project)}\n\n`
}

export function projectRemovedFrame(projectId: string): string {
  return `event: project-removed\ndata: ${JSON.stringify({ projectId })}\n\n`
}

export function browserFrame(info: BrowserInfo): string {
  return `event: browser-status\ndata: ${JSON.stringify(info)}\n\n`
}

export function pullFrame(info: PullInfo): string {
  return `event: pull-status\ndata: ${JSON.stringify(info)}\n\n`
}

export function searchToolsFrame(info: SearchToolsInfo): string {
  return `event: search-tools-status\ndata: ${JSON.stringify(info)}\n\n`
}

/**
 * Turn one HTTP response into an event stream. Writes respect backpressure: frames wait for
 * `drain` when the socket is full, and a client that never catches up is disconnected.
 * `onClose` runs once, however the stream ends.
 */
export function openSse(
  response: ServerResponse,
  headers: Readonly<Record<string, string>>,
  heartbeatMs: number,
  onClose: () => void,
  limits: SseLimits = {},
): SseConnection {
  const maxFrames = limits.maxFrames ?? MAX_QUEUED_FRAMES
  const maxBytes = limits.maxQueuedBytes ?? MAX_QUEUED_BYTES
  response.writeHead(200, {
    ...headers,
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-store, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  })
  let queue: readonly string[] = []
  let queuedBytes = 0
  let blocked = false
  let closed = false

  const finish = (): void => {
    if (closed) return
    closed = true
    clearInterval(timer)
    queue = []
    queuedBytes = 0
    onClose()
  }
  const flush = (): void => {
    while (!closed && !blocked && queue.length > 0) {
      const [next, ...rest] = queue
      queue = rest
      queuedBytes -= Buffer.byteLength(next ?? '')
      if (!response.write(next)) blocked = true
    }
  }
  const send = (frame: string): void => {
    if (closed) return
    const bytes = Buffer.byteLength(frame)
    if (queue.length >= maxFrames || queuedBytes + bytes > maxBytes) {
      response.destroy()
      finish()
      return
    }
    queue = [...queue, frame]
    queuedBytes += bytes
    flush()
  }
  const timer = setInterval(() => {
    send(': heartbeat\n\n')
  }, heartbeatMs)
  timer.unref()
  response.on('drain', () => {
    blocked = false
    flush()
  })
  response.on('close', finish)
  response.on('error', finish)
  send(': connected\n\n')

  return {
    turn: (envelope) => {
      send(turnFrame(envelope))
    },
    session: (session) => {
      send(sessionFrame(session))
    },
    sessionRemoved: (sessionId) => {
      send(sessionRemovedFrame(sessionId))
    },
    project: (project) => {
      send(projectFrame(project))
    },
    projectRemoved: (projectId) => {
      send(projectRemovedFrame(projectId))
    },
    browser: (info) => {
      send(browserFrame(info))
    },
    searchTools: (info) => {
      send(searchToolsFrame(info))
    },
    pull: (info) => {
      send(pullFrame(info))
    },
    end: () => {
      if (!closed) response.end()
      finish()
    },
  }
}
