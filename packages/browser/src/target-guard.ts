import type { CdpClient } from './cdp-client.js'
import { AuthRequiredSchema, RequestPausedSchema, type RequestPaused } from './cdp-schemas.js'
import type { ProxyCredentials } from './proxy.js'
import type { PausedRequest, RequestGuard } from './request-guard.js'

/** Which proxy a target's requests go through, and how to answer its 407. */
export interface ProxyAuth {
  readonly port: number
  readonly credentials: ProxyCredentials
}

export interface TargetGuardOptions {
  readonly client: CdpClient
  readonly sessionId: string
  readonly guard: RequestGuard
  readonly proxy: ProxyAuth
  /**
   * What only a page knows about a request: whether it is from the top frame, and whether it is a
   * form submission. Without it (iframes, workers) nothing is from the top frame.
   */
  readonly classify?: (
    request: RequestPaused,
  ) => Omit<PausedRequest, 'url' | 'method' | 'resourceType'>
}

/**
 * Hold every request of one target (a page, an iframe, a worker) until the request guard has
 * judged it, and answer the proxy's request for credentials (and only the proxy's: a site asking
 * for a password is refused). Returns a function that stops listening.
 */
export async function guardTarget(options: TargetGuardOptions): Promise<() => void> {
  const { client, sessionId, guard, proxy } = options
  const sess = { sessionId }
  const proxyHost = `127.0.0.1:${String(proxy.port)}`
  /** The challenge comes from this target's own proxy (Chrome names it with or without a scheme). */
  const fromOurProxy = (source: string | undefined, origin: string): boolean =>
    source === 'Proxy' &&
    (origin === proxyHost || origin.replace(/\/$/, '') === `http://${proxyHost}`)

  async function answer(request: RequestPaused): Promise<void> {
    const extra = options.classify?.(request) ?? { topFrame: false }
    const verdict = await guard.decide({
      url: request.request.url,
      method: request.request.method,
      resourceType: request.resourceType,
      ...extra,
    })
    const reply =
      verdict.action === 'continue'
        ? client.send('Fetch.continueRequest', { requestId: request.requestId }, sess)
        : client.send(
            'Fetch.failRequest',
            { requestId: request.requestId, errorReason: 'BlockedByClient' },
            sess,
          )
    await reply.catch(() => undefined)
  }

  const stops = [
    client.on('Fetch.requestPaused', (params, from) => {
      if (from !== sessionId) return
      const parsed = RequestPausedSchema.safeParse(params)
      if (parsed.success) void answer(parsed.data)
    }),
    client.on('Fetch.authRequired', (params, from) => {
      if (from !== sessionId) return
      const parsed = AuthRequiredSchema.safeParse(params)
      if (!parsed.success) return
      const { source, origin } = parsed.data.authChallenge
      const ours = fromOurProxy(source, origin)
      const authChallengeResponse = ours
        ? { response: 'ProvideCredentials', ...proxy.credentials }
        : { response: 'CancelAuth' }
      void client
        .send(
          'Fetch.continueWithAuth',
          { requestId: parsed.data.requestId, authChallengeResponse },
          sess,
        )
        .catch(() => undefined)
    }),
  ]
  const stop = (): void => {
    for (const each of stops) each()
  }
  try {
    await client.send(
      'Fetch.enable',
      { patterns: [{ urlPattern: '*' }], handleAuthRequests: true },
      sess,
    )
  } catch (error) {
    stop()
    throw error
  }
  return stop
}
