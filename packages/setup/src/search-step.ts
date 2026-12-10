import type { Settings, SetupSearch, SetupSearchBody } from '@sirus/app-api'
import { SirusError } from '@sirus/contracts'
import { SEARXNG_PROBE_URLS, detectSearxng } from '@sirus/web'
import type { FetchLike } from '@sirus/provider'
import { lookup as dnsLookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import type { LookupAll } from '@sirus/web'

export const KEYS_NOTE =
  'Brave, Tavily and Exa keys are read from SIRUS_BRAVE_API_KEY, SIRUS_TAVILY_API_KEY or SIRUS_EXA_API_KEY in your environment. ' +
  'They are never written to a file. Storage in your computer’s keychain is coming.'

export const FALLBACK_NOTE =
  'With no search key, no SearXNG and no local search tools, SIRUS sends your search words to Tavily, a cloud service, ' +
  'for its free keyless search, then falls back to Wikipedia. You can turn that off in Settings. ' +
  'Optional local search tools (about 100 MB, installed from Settings) add a DuckDuckGo search that runs on this computer and is tried before Tavily.'

/** An http(s) URL with no spaces, or a validation error. */
export function checkSearchUrl(input: string): string {
  const text = input.trim()
  try {
    const url = new URL(text)
    if (url.protocol === 'http:' || url.protocol === 'https:') return text.replace(/\/+$/, '')
  } catch {
    // fall through to the error below
  }
  throw new SirusError('validation', 'The SearXNG address must start with http:// or https://.')
}

const BLOCKED_NAMES = new Set([
  'metadata',
  'metadata.google.internal',
  'metadata.azure.internal',
  'instance-data',
  'instance-data.ec2.internal',
])

const BLOCKED_MESSAGE =
  'That address is not allowed: it points at a cloud metadata or link-local address, not a SearXNG.'

/** The dotted IPv4 inside an IPv4-mapped IPv6 address (`::ffff:a9fe:a9fe` or `::ffff:1.2.3.4`). */
function mappedV4(host: string): string | undefined {
  const dotted = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(host)
  if (dotted !== null) return dotted[1]
  const hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(host)
  if (hex === null) return undefined
  const high = parseInt(hex[1] ?? '0', 16)
  const low = parseInt(hex[2] ?? '0', 16)
  return `${String(high >> 8)}.${String(high & 255)}.${String(low >> 8)}.${String(low & 255)}`
}

/** Link-local and cloud-metadata addresses. Loopback and home-network addresses are fine. */
function isBlockedAddress(raw: string): boolean {
  const host = raw.replace(/^\[|\]$/g, '').toLowerCase()
  const v4 = mappedV4(host) ?? (isIP(host) === 4 ? host : undefined)
  if (v4 !== undefined) {
    return v4.startsWith('169.254.') || v4 === '100.100.100.200' || v4 === '192.0.0.192'
  }
  if (isIP(host) === 6) {
    return /^fe[89ab]/.test(host) || host === 'fd00:ec2::254'
  }
  return BLOCKED_NAMES.has(host)
}

/**
 * Refuse an address that would send SIRUS to a cloud metadata service or a link-local address,
 * by its text or by what its name resolves to. Loopback and LAN addresses stay allowed.
 */
export async function assertSearchHostAllowed(
  input: string,
  lookup: LookupAll = (host, options) => dnsLookup(host, options),
): Promise<void> {
  const { hostname } = new URL(checkSearchUrl(input))
  if (isBlockedAddress(hostname)) throw new SirusError('validation', BLOCKED_MESSAGE)
  if (isIP(hostname.replace(/^\[|\]$/g, '')) !== 0) return
  let addresses: readonly { readonly address: string }[]
  try {
    addresses = await lookup(hostname, { all: true })
  } catch {
    return
  }
  if (addresses.some((entry) => isBlockedAddress(entry.address))) {
    throw new SirusError('validation', BLOCKED_MESSAGE)
  }
}

interface SearchDeps {
  readonly fetch: FetchLike
  readonly lookup?: LookupAll
  /** True once SIRUS's own search tools are installed. Nothing on PATH counts. */
  readonly localToolsReady?: () => boolean
}

/** Look for a SearXNG (a given address, or the usual local ports) and see if the local search tools are installed. */
export async function checkSearch(
  deps: SearchDeps,
  settings: Settings,
  url?: string,
): Promise<SetupSearch> {
  const wanted = url === undefined || url.trim() === '' ? undefined : checkSearchUrl(url)
  if (wanted !== undefined) await assertSearchHostAllowed(wanted, deps.lookup)
  const tried = wanted === undefined ? [...SEARXNG_PROBE_URLS] : [wanted]
  const foundUrl = await firstAnswering(deps, tried)
  const found = foundUrl !== undefined
  return {
    searxng: { found, ...(foundUrl === undefined ? {} : { url: foundUrl }), tried },
    fallback: {
      enabled: settings.search.ddgs,
      ready: deps.localToolsReady?.() ?? false,
      note: FALLBACK_NOTE,
    },
    keys: { supported: false, note: KEYS_NOTE },
    current: {
      ...(settings.search.searxngUrl === undefined
        ? {}
        : { searxngUrl: settings.search.searxngUrl }),
      ddgs: settings.search.ddgs,
    },
  }
}

/** The first tried address that answers like a SearXNG, in order. */
async function firstAnswering(
  deps: SearchDeps,
  tried: readonly string[],
): Promise<string | undefined> {
  const noRedirect: FetchLike = (target, init) =>
    deps.fetch(target, { ...init, redirect: 'manual' })
  for (const address of tried) {
    if ((await detectSearxng({ fetch: noRedirect, url: address })) !== undefined) return address
  }
  return undefined
}

/** The settings after the user's search choice. A blank address clears it. */
export function withSearchChoice(settings: Settings, body: SetupSearchBody): Settings {
  const raw = body.searxngUrl?.trim() ?? ''
  const searxngUrl = raw === '' ? undefined : checkSearchUrl(raw)
  const kept = Object.fromEntries(
    Object.entries(settings.search).filter(([key]) => key !== 'searxngUrl'),
  ) as Settings['search']
  return {
    ...settings,
    search: { ...kept, ...(searxngUrl === undefined ? {} : { searxngUrl }), ddgs: body.ddgs },
  }
}
