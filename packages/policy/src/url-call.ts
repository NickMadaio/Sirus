import type { ToolCall } from '@sirus/contracts'
import { confirmFinding, SAFE, type Finding } from './risk.js'

/** An address longer than this in its path or query is more likely a payload than a page. */
export const MAX_URL_PART_CHARS = 512
/** A run of base64 or hex-looking characters longer than this looks like encoded data. */
export const MAX_ENCODED_RUN = 200

const ENCODED_RUN = new RegExp(`[A-Za-z0-9+/=_-]{${String(MAX_ENCODED_RUN + 1)},}`)

function decodeOnce(text: string): string {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}

/**
 * Heuristics against smuggling data out in a fetched address: a path or query over 512
 * characters, or a run of more than 200 base64 or hex characters, asks first.
 *
 * KNOWN GAP: this is a heuristic, not a seal. Data can still leave in small pieces: in the
 * `web_search` query itself (the search engine sees it), in a hostname label, or spread over
 * many short requests. The provenance rule for `read_page` (see the runtime) and the "reads
 * outside your workspace" rule are what limit what a hijacked turn can read in the first place.
 */
export function classifyUrlCall(call: ToolCall, argName: string): Finding {
  const value = call.arguments[argName]
  if (typeof value !== 'string') return SAFE
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return confirmFinding('SIRUS could not read the address this call opens', { liftable: false })
  }
  const path = decodeOnce(url.pathname)
  const query = decodeOnce(url.search.replace(/^\?/, ''))
  const tooLong = path.length > MAX_URL_PART_CHARS || query.length > MAX_URL_PART_CHARS
  const encoded = ENCODED_RUN.test(path) || ENCODED_RUN.test(query)
  if (!tooLong && !encoded) return SAFE
  const why = tooLong
    ? 'has an unusually long path or query'
    : 'carries a long run of encoded-looking text'
  return confirmFinding(`The address ${why}, which can be used to send data out (${url.host})`, {
    network: true,
    effects: [
      {
        kind: 'network',
        paths: [],
        detail: `Opens an address that ${why}: ${url.origin}/…`,
      },
    ],
  })
}
