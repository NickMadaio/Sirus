import type { Settings } from './schemas.js'
import type { EventSourceLike } from './stream.js'

export const NOW = '2026-12-09T10:00:00.000Z'

export const session = {
  id: 's1',
  title: 'A chat',
  projectId: 'p1',
  updatedAt: NOW,
  state: 'idle',
} as const

export const startedEvent = {
  turnId: 't1',
  seq: 0,
  ts: NOW,
  type: 'turn.started',
  mode: 'chat',
  model: { provider: 'local', name: 'm' },
  text: 'hello',
} as const

export const settings: Settings = {
  runtime: { kind: 'ollama', baseUrl: 'http://127.0.0.1:11434' },
  orchestrator: false,
  search: { ddgs: true },
  shortcut: 'Control+Option+Space',
  workspaceRoots: [],
}

export interface FetchCall {
  readonly url: string
  readonly init: RequestInit
}

/** A fetch that records calls and answers with the given JSON. */
export function fakeFetch(
  status: number,
  body: unknown,
): { fetch: typeof fetch; calls: FetchCall[] } {
  const calls: FetchCall[] = []
  const impl = (url: string | URL | Request, init?: RequestInit): Promise<Response> => {
    calls.push({
      url: typeof url === 'string' ? url : url instanceof URL ? url.href : url.url,
      init: init ?? {},
    })
    return Promise.resolve(
      new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }),
    )
  }
  return { fetch: impl, calls }
}

export class FakeEventSource implements EventSourceLike {
  static instances: FakeEventSource[] = []
  readonly url: string
  closed = false
  onopen: ((event: unknown) => void) | null = null
  onerror: ((event: unknown) => void) | null = null
  private readonly listeners = new Map<string, ((event: { data: string }) => void)[]>()

  constructor(url: string) {
    this.url = url
    FakeEventSource.instances.push(this)
  }

  addEventListener(type: string, listener: (event: { data: string }) => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener])
  }

  close(): void {
    this.closed = true
  }

  emit(type: string, data: string): void {
    for (const listener of this.listeners.get(type) ?? []) listener({ data })
  }
}
