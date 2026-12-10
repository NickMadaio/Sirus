import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { STREAM_PATH } from '@sirus/app-api'
import type { ProjectWithCount, SirusCore } from '@sirus/runtime'
import type { SecretStore } from '@sirus/platform'
import type { SetupService } from '@sirus/setup'
import type { BrainService } from './brain-service.js'
import type { BrowserService } from './browser-service.js'
import type { SearchToolsService } from './search-tools-service.js'
import { HttpError, toHttpError } from './errors.js'
import { toApiProject, toApiSession } from './mappers.js'
import { createHandlers, type Handler } from './handlers.js'
import { freeModelDiskBytes } from './disk-space.js'
import { createOrchestratorService, type OrchestratorService } from './orchestrator-service.js'
import { createPullService, type PullService } from './pull-service.js'
import { parseJson, readBody, requireJsonBody, sendError, sendJson } from './http.js'
import { compileRoutes, resolveRoute, type RouteMatch } from './router.js'
import {
  checkOrigin,
  corsHeaders,
  generateToken,
  hostIsLoopback,
  isLoopbackHost,
  readToken,
  tokensMatch,
  type OriginVerdict,
} from './security.js'
import type { SettingsStore } from './settings-store.js'
import { HEARTBEAT_MS, openSse, type SseConnection } from './sse.js'

export interface Logger {
  error(message: string): void
}

export interface AppServerOptions {
  readonly core: SirusCore
  readonly settingsStore: SettingsStore
  readonly setup: SetupService
  readonly brain: BrainService
  readonly browser: BrowserService
  readonly searchTools: SearchToolsService
  /** The model download; made from the core when not given. */
  readonly pull?: PullService
  /** Replace the orchestrator's decision-model status (tests). */
  readonly orchestrator?: OrchestratorService
  /** How the orchestrator service reaches the runtime (the version check, the sample call). */
  readonly runtimeFetch?: (url: string, init?: RequestInit) => Promise<Response>
  readonly secrets: SecretStore
  readonly version: string
  /** Origins that may call the API besides callers that send none. */
  readonly allowedOrigins: readonly string[]
  /** Use this token instead of a random one (tests). */
  readonly token?: string
  readonly logger?: Logger
  readonly heartbeatMs?: number
}

export interface ListeningServer {
  readonly port: number
  readonly token: string
}

export interface AppServer {
  listen(port?: number, host?: string): Promise<ListeningServer>
  close(): Promise<void>
}

interface Context {
  readonly request: IncomingMessage
  readonly response: ServerResponse
  readonly url: URL
  readonly cors: Record<string, string>
}

const noLogger: Logger = { error: () => undefined }

/** Tell a stream about a project change, with how many of its chats wait on the user. */
async function announceProject(
  core: SirusCore,
  project: ProjectWithCount,
  connection: SseConnection,
): Promise<void> {
  try {
    connection.project(toApiProject(project, await core.sessions.list(project.id)))
  } catch {
    // A failed lookup skips this frame; the app reads the list again on its next change.
  }
}

/** Project frames of one stream go out in the order the changes happened, however slow a lookup. */
function projectFrames(): (send: () => void | Promise<void>) => void {
  let tail: Promise<void> = Promise.resolve()
  return (send) => {
    tail = tail.then(send, send).catch(() => undefined)
  }
}

export function createAppServer(options: AppServerOptions): AppServer {
  const token = options.token ?? generateToken()
  const logger = options.logger ?? noLogger
  const origins: ReadonlySet<string> = new Set(options.allowedOrigins)
  const routes = compileRoutes()
  const pull =
    options.pull ??
    createPullService(options.core, Date.now, { freeDiskBytes: () => freeModelDiskBytes() })
  const orchestrator =
    options.orchestrator ??
    createOrchestratorService({
      core: options.core,
      settingsStore: options.settingsStore,
      ...(options.runtimeFetch === undefined ? {} : { fetch: options.runtimeFetch }),
    })
  const handlers = createHandlers({ ...options, pull, orchestrator })
  let streams: ReadonlySet<SseConnection> = new Set()
  let http: Server | undefined

  function authorize(ctx: Context): void {
    const isStream = ctx.url.pathname === STREAM_PATH
    if (!tokensMatch(token, readToken(ctx.request, ctx.url, isStream))) {
      throw new HttpError(401, 'unauthorized', 'A valid bearer token is required.')
    }
  }

  async function runRoute(ctx: Context, match: RouteMatch): Promise<void> {
    const { route, name } = match.compiled
    const query = route.query?.parse(Object.fromEntries(ctx.url.searchParams)) ?? {}
    requireJsonBody(ctx.request)
    const raw = await readBody(ctx.request)
    const body = route.body?.parse(parseJson(raw))
    const handler: Handler = handlers[name]
    const result = await handler({ params: match.params, query, body })
    sendJson(ctx.response, 200, result, ctx.cors)
  }

  function openStream(ctx: Context): void {
    const connection = openSse(ctx.response, ctx.cors, options.heartbeatMs ?? HEARTBEAT_MS, () => {
      streams = new Set([...streams].filter((entry) => entry !== connection))
      unsubscribe()
      unsubscribeBrowser()
      unsubscribeSearchTools()
      unsubscribePull()
    })
    const unsubscribeBrowser = options.browser.subscribe((info) => {
      connection.browser(info)
    })
    const unsubscribeSearchTools = options.searchTools.subscribe((info) => {
      connection.searchTools(info)
    })
    const unsubscribePull = pull.subscribe((info) => {
      connection.pull(info)
    })
    const inOrder = projectFrames()
    const unsubscribe = options.core.subscribe((event) => {
      if (event.type === 'turn') {
        connection.turn({ sessionId: event.sessionId, event: event.event })
      } else if (event.type === 'session.removed') {
        connection.sessionRemoved(event.sessionId)
      } else if (event.type === 'project') {
        inOrder(() => announceProject(options.core, event.project, connection))
      } else if (event.type === 'project.removed') {
        inOrder(() => {
          connection.projectRemoved(event.projectId)
        })
      } else {
        connection.session(toApiSession(event.session))
      }
    })
    streams = new Set([...streams, connection])
  }

  function dispatch(ctx: Context, resolution: ReturnType<typeof resolveRoute>): Promise<void> {
    if (resolution.kind === 'not_found') throw new HttpError(404, 'not_found', 'No such route.')
    if (resolution.kind === 'method_not_allowed') {
      throw new HttpError(405, 'method_not_allowed', 'That method is not allowed here.')
    }
    return runRoute(ctx, resolution.match)
  }

  async function handle(ctx: Context): Promise<void> {
    authorize(ctx)
    const method = ctx.request.method ?? 'GET'
    if (method === 'GET' && ctx.url.pathname === STREAM_PATH) {
      openStream(ctx)
      return
    }
    await dispatch(ctx, resolveRoute(routes, method, ctx.url.pathname))
  }

  function gate(request: IncomingMessage): { verdict: OriginVerdict; url: URL } {
    if (!hostIsLoopback(request)) {
      throw new HttpError(403, 'forbidden_host', 'Only loopback hosts are served.')
    }
    const verdict = checkOrigin(request, origins)
    if (verdict === 'forbidden') {
      throw new HttpError(403, 'forbidden_origin', 'This origin may not use the SIRUS core.')
    }
    return { verdict, url: new URL(request.url ?? '/', 'http://127.0.0.1') }
  }

  async function onRequest(request: IncomingMessage, response: ServerResponse): Promise<void> {
    let cors: Record<string, string> = {}
    try {
      const { verdict, url } = gate(request)
      cors = corsHeaders(request, verdict)
      if (request.method === 'OPTIONS') {
        response.writeHead(204, cors)
        response.end()
        return
      }
      await handle({ request, response, url, cors })
    } catch (error) {
      const failure = toHttpError(error)
      if (failure.status >= 500) logger.error(`${request.method ?? '?'} failed: ${String(error)}`)
      if (response.headersSent) response.destroy()
      else sendError(response, failure, cors)
    }
  }

  return {
    async listen(port = 0, host = '127.0.0.1') {
      if (!isLoopbackHost(host)) {
        throw new Error(`Refusing to listen on "${host}": the SIRUS core only binds to loopback.`)
      }
      const server = createServer((request, response) => void onRequest(request, response))
      http = server
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject)
        server.listen(port, host, resolve)
      })
      return { port: (server.address() as AddressInfo).port, token }
    },
    async close() {
      pull.close()
      for (const connection of streams) connection.end()
      const server = http
      http = undefined
      if (server === undefined) return
      await new Promise<void>((resolve) => {
        server.close(() => {
          resolve()
        })
        server.closeAllConnections()
      })
    },
  }
}
