import type { SearchResult } from './types.js'

const TRACKING_PARAMS = new Set(['gclid', 'fbclid', 'msclkid', 'mc_cid', 'mc_eid'])

/** True for http and https URLs with a host. */
export function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname !== ''
  } catch {
    return false
  }
}

/** Drop the fragment and tracking parameters (`utm_*` and a few click ids). Undefined when not an http URL. */
export function normalizeUrl(value: string): string | undefined {
  if (!isHttpUrl(value)) return undefined
  const url = new URL(value)
  url.hash = ''
  const doomed = [...url.searchParams.keys()].filter(
    (key) => key.toLowerCase().startsWith('utm_') || TRACKING_PARAMS.has(key.toLowerCase()),
  )
  for (const key of doomed) url.searchParams.delete(key)
  return url.toString()
}

/** Normalize every result's URL, drop results without a usable one, keep the first of each duplicate. */
export function dedupeResults(results: readonly SearchResult[]): readonly SearchResult[] {
  const seen = new Set<string>()
  const kept: SearchResult[] = []
  for (const result of results) {
    const url = normalizeUrl(result.url)
    if (url === undefined || seen.has(url)) continue
    seen.add(url)
    kept.push({ ...result, url })
  }
  return kept
}

const PRIVATE_V4 = [
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^169\.254\./,
  /^0\./,
]

/** True for loopback, link-local and private-network hosts, which a web tool should not reach by default. */
export function isPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (host === 'localhost' || host.endsWith('.localhost')) return true
  if (host.endsWith('.local') || host.endsWith('.internal')) return true
  if (PRIVATE_V4.some((pattern) => pattern.test(host))) return true
  return (
    host === '::1' || host === '::' || /^f[cd][0-9a-f]{2}:/.test(host) || host.startsWith('fe80:')
  )
}
