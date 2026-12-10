import type { BrowserInfo } from './browser-schemas.js'
import { BrowserInfoSchema } from './browser-schemas.js'
import { PullInfoSchema, type PullInfo } from './model-schemas.js'
import { SearchToolsInfoSchema, type SearchToolsInfo } from './search-tools-schemas.js'
import type { ProjectSummary, SessionSummary, TurnEnvelope } from './schemas.js'
import {
  ProjectChangedSchema,
  ProjectRemovedSchema,
  SessionRemovedSchema,
  SessionUpdateSchema,
  TurnEnvelopeSchema,
} from './schemas.js'
import { STREAM_PATH } from './routes.js'

/** The slice of the browser `EventSource` the client uses. */
export interface EventSourceLike {
  addEventListener(type: string, listener: (event: { readonly data: string }) => void): void
  close(): void
  onopen: ((event: unknown) => void) | null
  onerror: ((event: unknown) => void) | null
}

export type EventSourceCtor = new (url: string) => EventSourceLike

export type StreamStatus = 'connecting' | 'open' | 'reconnecting' | 'closed'

export interface StreamOptions {
  readonly baseUrl: string
  readonly token: string
  readonly EventSourceImpl: EventSourceCtor
  readonly onEvent: (envelope: TurnEnvelope) => void
  readonly onSession: (session: SessionSummary) => void
  readonly onStatus?: ((status: StreamStatus) => void) | undefined
  /** A chat was deleted (here or in another window). */
  readonly onSessionRemoved?: ((sessionId: string) => void) | undefined
  /** A project was made or renamed (here or in another window). */
  readonly onProjectChanged?: ((project: ProjectSummary) => void) | undefined
  /** A project was removed; its chats moved to General. */
  readonly onProjectRemoved?: ((projectId: string) => void) | undefined
  /** The browser download moved on (progress, ready, failed, removed). */
  readonly onBrowserStatus?: ((info: BrowserInfo) => void) | undefined
  /** The local search tools download moved on (progress, ready, failed, removed). */
  readonly onSearchToolsStatus?: ((info: SearchToolsInfo) => void) | undefined
  /** The model download moved on (progress, done, failed). */
  readonly onPullStatus?: ((info: PullInfo) => void) | undefined
  /** First retry delay; doubles up to `maxDelayMs`. */
  readonly baseDelayMs?: number
  readonly maxDelayMs?: number
}

function streamUrl(baseUrl: string, token: string): string {
  return `${baseUrl}${STREAM_PATH}?token=${encodeURIComponent(token)}`
}

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown
  } catch {
    return undefined
  }
}

/**
 * Open the live stream and keep it open: on an error the source is dropped and
 * a new one opened after an exponentially growing delay (reset once it opens).
 * Frames that fail validation are skipped, never thrown into the UI.
 * Returns `close`.
 */
export function openStream(options: StreamOptions): () => void {
  const base = options.baseDelayMs ?? 500
  const max = options.maxDelayMs ?? 15_000
  let source: EventSourceLike | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let failures = 0
  let closed = false

  const status = (next: StreamStatus): void => options.onStatus?.(next)

  const connect = (): void => {
    const current = new options.EventSourceImpl(streamUrl(options.baseUrl, options.token))
    source = current
    current.onopen = () => {
      failures = 0
      status('open')
    }
    current.onerror = () => {
      current.close()
      if (closed) return
      status('reconnecting')
      const delay = Math.min(max, base * 2 ** failures)
      failures += 1
      timer = setTimeout(connect, delay)
    }
    current.addEventListener('turn', (message) => {
      const parsed = TurnEnvelopeSchema.safeParse(parseJson(message.data))
      if (parsed.success) options.onEvent(parsed.data)
    })
    current.addEventListener('session', (message) => {
      const parsed = SessionUpdateSchema.safeParse(parseJson(message.data))
      if (parsed.success) options.onSession(parsed.data)
    })
    current.addEventListener('session-removed', (message) => {
      const parsed = SessionRemovedSchema.safeParse(parseJson(message.data))
      if (parsed.success) options.onSessionRemoved?.(parsed.data.sessionId)
    })
    current.addEventListener('project-changed', (message) => {
      const parsed = ProjectChangedSchema.safeParse(parseJson(message.data))
      if (parsed.success) options.onProjectChanged?.(parsed.data)
    })
    current.addEventListener('browser-status', (message) => {
      const parsed = BrowserInfoSchema.safeParse(parseJson(message.data))
      if (parsed.success) options.onBrowserStatus?.(parsed.data)
    })
    current.addEventListener('search-tools-status', (message) => {
      const parsed = SearchToolsInfoSchema.safeParse(parseJson(message.data))
      if (parsed.success) options.onSearchToolsStatus?.(parsed.data)
    })
    current.addEventListener('pull-status', (message) => {
      const parsed = PullInfoSchema.safeParse(parseJson(message.data))
      if (parsed.success) options.onPullStatus?.(parsed.data)
    })
    current.addEventListener('project-removed', (message) => {
      const parsed = ProjectRemovedSchema.safeParse(parseJson(message.data))
      if (parsed.success) options.onProjectRemoved?.(parsed.data.projectId)
    })
  }

  status('connecting')
  connect()

  return () => {
    closed = true
    if (timer !== undefined) clearTimeout(timer)
    source?.close()
    status('closed')
  }
}
