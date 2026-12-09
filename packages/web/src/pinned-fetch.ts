import { lookup as dnsLookup } from 'node:dns/promises'
import { request as httpRequest, type IncomingMessage } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { isIP, type LookupFunction } from 'node:net'
import { Readable } from 'node:stream'
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib'
import { SirusError } from '@sirus/contracts'
import type { FetchFn } from './types.js'
import { isPrivateAddress, isPrivateHost, type LookupAll } from './url.js'

export interface PinnedFetchOptions {
  /** Resolves names (`dns.promises.lookup` by default); tests pass a fake. */
  readonly lookup?: LookupAll
  /** Which resolved addresses are refused. Default `isPrivateAddress`; tests loosen it. */
  readonly isBlocked?: (address: string) => boolean
}

const MAX_HOPS = 5
const NULL_BODY = new Set([101, 204, 205, 304])

const denied = (host: string): SirusError =>
  new SirusError(
    'policy_denied',
    `${host} is (or resolves to) a local or private-network address, which this tool does not read`,
  )

const bare = (hostname: string): string => hostname.replace(/^\[|\]$/g, '').replace(/\.+$/, '')

function decoded(res: IncomingMessage): Readable {
  switch (res.headers['content-encoding']?.toLowerCase()) {
    case 'gzip':
    case 'x-gzip':
      return res.pipe(createGunzip())
    case 'deflate':
      return res.pipe(createInflate())
    case 'br':
      return res.pipe(createBrotliDecompress())
    default:
      return res
  }
}

function toResponse(res: IncomingMessage): Response {
  const headers = new Headers()
  for (const [name, value] of Object.entries(res.headers)) {
    if (name === 'content-encoding' || name === 'content-length' || value === undefined) continue
    for (const item of Array.isArray(value) ? value : [value]) headers.append(name, item)
  }
  const status = res.statusCode ?? 502
  if (NULL_BODY.has(status)) {
    res.resume()
    return new Response(null, { status, headers })
  }
  const body = Readable.toWeb(decoded(res)) as unknown as ReadableStream<Uint8Array>
  return new Response(body, { status, statusText: res.statusMessage ?? '', headers })
}

/**
 * A `fetch` for untrusted URLs that cannot be steered at the local network. The name is resolved
 * once per request and the socket is opened to one of THOSE addresses (the connection is pinned
 * to the vetted answer, so a DNS rebind between check and connect has nothing to exploit). IP
 * literals and private names are refused before any lookup. Redirects are followed here (up to
 * five hops) or returned as-is for `redirect: 'manual'`; every hop is vetted again.
 */
export function createPinnedFetch(options: PinnedFetchOptions = {}): FetchFn {
  const lookup: LookupAll = options.lookup ?? ((host, opts) => dnsLookup(host, opts))
  const isBlocked = options.isBlocked ?? isPrivateAddress

  const vet = async (hostname: string) => {
    const host = bare(hostname)
    if (isIP(host) !== 0) {
      if (isBlocked(host)) throw denied(host)
      return [{ address: host, family: isIP(host) }]
    }
    if (isPrivateHost(host)) throw denied(host)
    const answers = await lookup(host, { all: true })
    if (answers.length === 0 || answers.some((a) => isBlocked(a.address))) throw denied(host)
    return answers
  }

  const once = async (url: URL, init: RequestInit): Promise<IncomingMessage> => {
    const answers = await vet(url.hostname)
    // The vetted answers are what the socket gets; nothing is resolved a second time.
    const pinned: LookupFunction = (_host, opts, callback) => {
      const first = answers[0]
      if (first === undefined) {
        callback(new Error('no address'), '', 4)
      } else if ((opts as { all?: boolean }).all === true) {
        ;(callback as unknown as (e: null, a: typeof answers) => void)(null, answers)
      } else {
        callback(null, first.address, first.family)
      }
    }
    const headers: Record<string, string> = {}
    new Headers(init.headers).forEach((value, name) => {
      headers[name] = value
    })
    const send = url.protocol === 'https:' ? httpsRequest : httpRequest
    return new Promise((resolve, reject) => {
      const req = send(
        url,
        {
          method: init.method ?? 'GET',
          headers: { 'accept-encoding': 'gzip, deflate, br', ...headers },
          lookup: pinned,
          ...(init.signal === null || init.signal === undefined ? {} : { signal: init.signal }),
        },
        resolve,
      )
      req.on('error', reject)
      req.end()
    })
  }

  return async (input, init = {}) => {
    let current = new URL(input)
    for (let hop = 0; hop <= MAX_HOPS; hop += 1) {
      if (current.protocol !== 'http:' && current.protocol !== 'https:') {
        throw new SirusError('policy_denied', `${current.protocol} addresses are not fetched`)
      }
      const res = await once(current, init)
      const location = res.headers.location
      const status = res.statusCode ?? 0
      if (init.redirect === 'manual' || status < 300 || status >= 400 || location === undefined) {
        return toResponse(res)
      }
      res.resume()
      current = new URL(location, current)
    }
    throw new SirusError('tool_failed', `${input} redirected too many times.`)
  }
}
