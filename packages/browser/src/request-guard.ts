import type { SendScope } from './element-info.js'

const PASSIVE_SCHEMES: ReadonlySet<string> = new Set(['data:', 'blob:', 'about:'])
const READ_METHODS: ReadonlySet<string> = new Set(['GET', 'HEAD', 'OPTIONS'])
const VERDICT_TTL_MS = 30_000

export interface PausedRequest {
  readonly url: string
  readonly method: string
  readonly resourceType: string | undefined
  /** True for a request from the page's own top frame (not an iframe or a worker). */
  readonly topFrame: boolean
  /** True when the page navigates because a form was submitted. */
  readonly formSubmission?: boolean | undefined
  /** Where the page was when the request started. */
  readonly fromUrl?: string | undefined
}

/** A request that would have sent data, and was refused. */
export interface BlockedSend {
  readonly method: string
  readonly host: string
  readonly resourceType: string | undefined
}

export type GuardVerdict =
  { readonly action: 'continue' } | { readonly action: 'fail'; readonly reason: string }

export interface RequestGuardOptions {
  /** Why a host must not be reached (private network and so on), or undefined. */
  readonly vetHost: (hostname: string) => Promise<string | undefined>
  readonly now: () => number
}

export interface RequestGuard {
  decide(request: PausedRequest): Promise<GuardVerdict>
  /** Hosts that may be private for this page (an address the user typed). */
  allowHosts(hosts: readonly string[]): void
  /**
   * What the user approved for the action under way: ONE request with this method to this host,
   * from the top frame. Undefined ends it (when the action has settled).
   */
  approve(scope: SendScope | undefined): void
  /** What was refused since the last call (other than sends), as sentences. */
  takeBlocks(): readonly string[]
  /** The sending requests refused since the last call. */
  takeBlockedSends(): readonly BlockedSend[]
  /** The last sending request refused, for the approval card of a retry. */
  lastBlockedSend(): BlockedSend | undefined
  forgetBlockedSend(): void
}

const bare = (host: string): string => host.toLowerCase().replace(/^\[|\]$/g, '')

/** Origin and path, without query or fragment: a form sent back to the same page is not a send. */
function samePath(a: URL, from: string | undefined): boolean {
  try {
    const b = new URL(from ?? '')
    return a.origin === b.origin && a.pathname === b.pathname
  } catch {
    return false
  }
}

const isSend = (request: PausedRequest, url: URL): boolean =>
  !READ_METHODS.has(request.method.toUpperCase()) ||
  (request.formSubmission === true && !samePath(url, request.fromUrl))

/**
 * Every request a page makes passes through here before it leaves: other schemes, hosts on the
 * private network, and anything that sends data (any method but GET, HEAD and OPTIONS, from any
 * frame or worker, and GET form submissions) unless the user approved exactly that method and
 * host for the action under way. Redirects come back through it too.
 */
export function createRequestGuard(options: RequestGuardOptions): RequestGuard {
  let allowed: ReadonlySet<string> = new Set()
  let scope: { readonly method: string; readonly host: string; readonly used: boolean } | undefined
  let blocks: readonly string[] = []
  let sends: readonly BlockedSend[] = []
  let lastSend: BlockedSend | undefined
  let verdicts: ReadonlyMap<string, { readonly reason: string | undefined; readonly at: number }> =
    new Map()

  const refuse = (reason: string): GuardVerdict => {
    if (!blocks.includes(reason)) blocks = [...blocks, reason]
    return { action: 'fail', reason }
  }

  const consume = (request: PausedRequest, host: string): boolean => {
    const method = request.method.toUpperCase()
    if (scope === undefined || scope.used || !request.topFrame) return false
    if (scope.method !== method || scope.host !== host) return false
    scope = { ...scope, used: true }
    return true
  }

  const refuseSend = (request: PausedRequest, url: URL): GuardVerdict => {
    const blocked = {
      method: request.method.toUpperCase(),
      host: bare(url.hostname),
      resourceType: request.resourceType,
    }
    sends = [...sends, blocked]
    lastSend = blocked
    // Not added to `blocks`: the page words refused sends itself (see `sendNotes`).
    return {
      action: 'fail',
      reason:
        request.formSubmission === true
          ? `A form on the page tried to send what is in it to ${url.host}, and it was blocked: nothing is sent without the user's approval.`
          : `The page tried to send data (${blocked.method} to ${url.host}), and it was blocked: nothing is sent without the user's approval.`,
    }
  }

  async function hostReason(hostname: string): Promise<string | undefined> {
    const host = bare(hostname)
    const known = verdicts.get(host)
    if (known !== undefined && options.now() - known.at < VERDICT_TTL_MS) return known.reason
    const reason = await options.vetHost(host)
    verdicts = new Map(verdicts).set(host, { reason, at: options.now() })
    return reason
  }

  return {
    async decide(request) {
      let url: URL
      try {
        url = new URL(request.url)
      } catch {
        return refuse('The page used an address SIRUS could not read.')
      }
      if (PASSIVE_SCHEMES.has(url.protocol)) return { action: 'continue' }
      if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        return refuse(`Addresses starting with ${url.protocol} are not opened.`)
      }
      if (isSend(request, url) && !consume(request, bare(url.hostname))) {
        return refuseSend(request, url)
      }
      if (allowed.has(bare(url.hostname))) return { action: 'continue' }
      const reason = await hostReason(url.hostname)
      return reason === undefined
        ? { action: 'continue' }
        : refuse(`${url.host} was not opened: ${reason}.`)
    },
    allowHosts(hosts) {
      allowed = new Set(hosts.map(bare))
    },
    approve(next) {
      scope =
        next === undefined
          ? undefined
          : { method: next.method.toUpperCase(), host: bare(next.host), used: false }
    },
    takeBlocks() {
      const taken = blocks
      blocks = []
      return taken
    },
    takeBlockedSends() {
      const taken = sends
      sends = []
      return taken
    },
    lastBlockedSend: () => lastSend,
    forgetBlockedSend() {
      lastSend = undefined
    },
  }
}
