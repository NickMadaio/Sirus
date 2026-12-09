import { isIP } from 'node:net'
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

/** The shape of `dns.promises.lookup(host, { all: true })`; tests pass a fake. */
export type LookupAll = (
  hostname: string,
  options: { readonly all: true },
) => Promise<readonly { readonly address: string; readonly family: number }[]>

const PRIVATE_SUFFIXES = ['.localhost', '.local', '.internal', '.localdomain', '.home.arpa']

function v4Octets(text: string): readonly number[] | undefined {
  const parts = text.split('.')
  if (parts.length !== 4) return undefined
  const octets = parts.map(Number)
  return octets.every((n) => Number.isInteger(n) && n >= 0 && n <= 255) ? octets : undefined
}

function isPrivateV4(octets: readonly number[]): boolean {
  const [a = 0, b = 0, c = 0] = octets
  return (
    a === 0 || // "this network", 0.0.0.0
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) || // carrier-grade NAT
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0 && c === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224 // multicast, reserved and the broadcast address
  )
}

/** Eight 16-bit groups of an IPv6 address, or undefined. Handles `::` and a dotted IPv4 tail. */
function v6Groups(text: string): readonly number[] | undefined {
  let rest = text
  const tail = /(\d+\.\d+\.\d+\.\d+)$/.exec(rest)?.[1]
  if (tail !== undefined) {
    const o = v4Octets(tail)
    if (o === undefined) return undefined
    const hex = (hi: number, lo: number): string => ((hi << 8) | lo).toString(16)
    rest = `${rest.slice(0, -tail.length)}${hex(o[0] ?? 0, o[1] ?? 0)}:${hex(o[2] ?? 0, o[3] ?? 0)}`
  }
  const halves = rest.split('::')
  if (halves.length > 2) return undefined
  const parse = (part: string): number[] =>
    part === '' ? [] : part.split(':').map((g) => Number.parseInt(g, 16))
  const head = parse(halves[0] ?? '')
  const back = halves.length === 2 ? parse(halves[1] ?? '') : []
  const fill = halves.length === 2 ? 8 - head.length - back.length : 0
  const groups = [...head, ...new Array<number>(Math.max(fill, 0)).fill(0), ...back]
  return groups.length === 8 && groups.every((g) => Number.isInteger(g) && g >= 0 && g <= 0xffff)
    ? groups
    : undefined
}

const v4FromGroups = (hi: number, lo: number): readonly number[] => [
  hi >> 8,
  hi & 0xff,
  lo >> 8,
  lo & 0xff,
]

function isPrivateV6(groups: readonly number[]): boolean {
  const [g0 = 0, g1 = 0, g2 = 0, g3 = 0, g4 = 0, g5 = 0, g6 = 0, g7 = 0] = groups
  const zeroPrefix = (count: number): boolean => groups.slice(0, count).every((g) => g === 0)
  if (zeroPrefix(5) && g5 === 0xffff) return isPrivateV4(v4FromGroups(g6, g7)) // ::ffff:a.b.c.d
  if (zeroPrefix(6)) return g6 === 0 && g7 <= 1 ? true : isPrivateV4(v4FromGroups(g6, g7)) // ::, ::1, ::a.b.c.d
  if (g0 === 0x64 && g1 === 0xff9b && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) {
    return isPrivateV4(v4FromGroups(g6, g7)) // NAT64
  }
  if (g0 === 0x2002) return isPrivateV4(v4FromGroups(g1, g2)) // 6to4
  return (
    (g0 & 0xfe00) === 0xfc00 || // fc00::/7
    (g0 & 0xffc0) === 0xfe80 || // fe80::/10
    (g0 & 0xffc0) === 0xfec0 || // site-local
    (g0 & 0xff00) === 0xff00 // multicast
  )
}

/** True when `address` is an IP literal in a loopback, private, link-local, CGNAT, multicast or reserved range. */
export function isPrivateAddress(address: string): boolean {
  const bare = address.replace(/^\[|\]$/g, '').split('%')[0] ?? ''
  const kind = isIP(bare)
  if (kind === 4) {
    const octets = v4Octets(bare)
    return octets === undefined || isPrivateV4(octets)
  }
  if (kind === 6) {
    const groups = v6Groups(bare.toLowerCase())
    return groups === undefined || isPrivateV6(groups)
  }
  return false
}

function bareHost(hostname: string): string {
  return hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.+$/, '')
}

/** True for loopback, link-local and private-network hosts, which a web tool should not reach by default. Names are judged by spelling only; `checkHost` also resolves them. */
export function isPrivateHost(hostname: string): boolean {
  const host = bareHost(hostname)
  if (host === 'localhost' || host === 'local' || host === 'internal') return true
  if (PRIVATE_SUFFIXES.some((suffix) => host.endsWith(suffix))) return true
  return isPrivateAddress(host)
}

const PRIVATE_REASON = 'local and private-network addresses are not read by this tool'

/**
 * Why a host must not be fetched, or undefined when it may be. Literals and private names are
 * judged by spelling; any other name is resolved and refused if ANY answer is private. A failed
 * lookup is left to the connection (the pinned fetch resolves again and fails closed).
 */
export async function checkHost(hostname: string, lookup: LookupAll): Promise<string | undefined> {
  if (isPrivateHost(hostname)) return PRIVATE_REASON
  const host = bareHost(hostname)
  if (isIP(host) !== 0) return undefined
  try {
    const answers = await lookup(host, { all: true })
    return answers.some((a) => isPrivateAddress(a.address))
      ? `${host} resolves to a private-network address, which this tool does not read`
      : undefined
  } catch {
    return undefined
  }
}
