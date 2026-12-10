import { Readable } from 'node:stream'
import { SirusError } from '@sirus/contracts'
import type { FetchFn } from '@sirus/web'
import { isTrustedUrl, type TrustedKind } from './chrome-manifest.js'

const MAX_HOPS = 5

const untrusted = (): SirusError =>
  new SirusError('policy_denied', 'The download was sent to an address that is not trusted.')

/** The next address of a redirect, or undefined when the reply is not one. */
function nextHop(response: Response, from: string): string | undefined {
  if (response.status < 300 || response.status > 399 || response.status === 304) return undefined
  const location = response.headers.get('location')
  if (location === null || location.trim() === '') throw untrusted()
  try {
    return new URL(location, from).toString()
  } catch {
    throw untrusted()
  }
}

/**
 * Fetch from Google's Chrome for Testing hosts only. Redirects are never followed by `fetch`
 * itself: each hop is checked against the same allow-list before it is requested.
 */
export async function trustedFetch(
  fetch: FetchFn,
  url: string,
  kind: TrustedKind,
  signal: AbortSignal | undefined,
): Promise<Response> {
  let current = url
  for (let hop = 0; hop <= MAX_HOPS; hop += 1) {
    if (!isTrustedUrl(current, kind)) throw untrusted()
    const response = await fetch(current, {
      redirect: 'manual',
      ...(signal === undefined ? {} : { signal }),
    })
    const next = nextHop(response, current)
    if (next === undefined) return response
    await response.body?.cancel().catch(() => undefined)
    current = next
  }
  throw new SirusError('tool_failed', 'The browser download was redirected too many times.')
}

/** Read a body as text, refusing it once it passes `maxBytes` (it is never held whole). */
export async function readCapped(response: Response, maxBytes: number): Promise<string> {
  if (response.body === null) return ''
  const source = Readable.fromWeb(response.body)
  const decoder = new TextDecoder()
  let text = ''
  let bytes = 0
  for await (const chunk of source) {
    const piece = chunk as Buffer
    bytes += piece.length
    if (bytes > maxBytes) {
      source.destroy()
      throw new SirusError('tool_failed', 'The browser list was larger than expected.')
    }
    text += decoder.decode(piece, { stream: true })
  }
  return text + decoder.decode()
}
