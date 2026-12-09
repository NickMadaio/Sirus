import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import type { IncomingMessage } from 'node:http'

export const LOOPBACK_HOSTS: readonly string[] = ['127.0.0.1', '::1', 'localhost']

export function isLoopbackHost(host: string): boolean {
  return LOOPBACK_HOSTS.includes(host)
}

export function generateToken(): string {
  return randomBytes(32).toString('hex')
}

const digest = (value: string): Buffer => createHash('sha256').update(value).digest()

/** Constant-time comparison (both sides hashed first so lengths never leak). */
export function tokensMatch(expected: string, given: string | undefined): boolean {
  if (given === undefined || given === '') return false
  return timingSafeEqual(digest(expected), digest(given))
}

/** The token from `Authorization: Bearer`, or from `?token=` when the caller allows it. */
export function readToken(
  request: IncomingMessage,
  url: URL,
  allowQuery: boolean,
): string | undefined {
  const header = request.headers.authorization
  if (header !== undefined) {
    const match = /^Bearer (.+)$/.exec(header)
    return match?.[1]
  }
  return allowQuery ? (url.searchParams.get('token') ?? undefined) : undefined
}

/** The Host header must name this machine, so DNS rebinding cannot reach the API. */
export function hostIsLoopback(request: IncomingMessage): boolean {
  const host = request.headers.host
  if (host === undefined) return false
  const name = host.startsWith('[') ? host.slice(1, host.indexOf(']')) : (host.split(':')[0] ?? '')
  return isLoopbackHost(name)
}

export type OriginVerdict = 'none' | 'allowed' | 'forbidden'

export function checkOrigin(request: IncomingMessage, allowed: ReadonlySet<string>): OriginVerdict {
  const origin = request.headers.origin
  if (origin === undefined) return 'none'
  return allowed.has(origin) ? 'allowed' : 'forbidden'
}

/** CORS headers, only for an allowed origin. */
export function corsHeaders(
  request: IncomingMessage,
  verdict: OriginVerdict,
): Record<string, string> {
  if (verdict !== 'allowed') return {}
  return {
    'Access-Control-Allow-Origin': request.headers.origin ?? '',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, PUT, DELETE, OPTIONS',
    'Access-Control-Max-Age': '600',
    Vary: 'Origin',
  }
}
