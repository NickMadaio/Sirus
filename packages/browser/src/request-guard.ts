const PASSIVE_SCHEMES: ReadonlySet<string> = new Set(['data:', 'blob:', 'about:'])
const READ_METHODS: ReadonlySet<string> = new Set(['GET', 'HEAD', 'OPTIONS'])
const VERDICT_TTL_MS = 30_000

export interface PausedRequest {
  readonly url: string
  readonly method: string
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
  /** True while a form submission the user approved is under way. */
  allowPost(allowed: boolean): void
  /** What was refused since the last call. */
  takeBlocks(): readonly string[]
}

const bare = (host: string): string => host.toLowerCase().replace(/^\[|\]$/g, '')

/**
 * Every request the page makes passes through here before it leaves: other schemes, hosts on
 * the private network, and form submissions nobody approved are refused. Redirects come back
 * through it too, so a public page cannot bounce the browser onto the local network.
 */
export function createRequestGuard(options: RequestGuardOptions): RequestGuard {
  let allowed: ReadonlySet<string> = new Set()
  let postAllowed = false
  let blocks: readonly string[] = []
  let verdicts: ReadonlyMap<string, { readonly reason: string | undefined; readonly at: number }> =
    new Map()

  const refuse = (reason: string): GuardVerdict => {
    if (!blocks.includes(reason)) blocks = [...blocks, reason]
    return { action: 'fail', reason }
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
      if (
        request.resourceType === 'Document' &&
        !READ_METHODS.has(request.method.toUpperCase()) &&
        !postAllowed
      ) {
        return refuse(
          `A form submission to ${url.host} was blocked because you did not approve it.`,
        )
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
    allowPost(value) {
      postAllowed = value
    },
    takeBlocks() {
      const taken = blocks
      blocks = []
      return taken
    },
  }
}
