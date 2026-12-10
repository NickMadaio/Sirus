import { isIP } from 'node:net'
import { isPrivateAddress, isPrivateHost, type LookupAll } from '@sirus/web'

export interface VetDeps {
  /** Resolves names (`dns.promises.lookup` in production); tests pass a fake. */
  readonly lookup: LookupAll
  /** Which addresses are refused. Default: loopback, private, link-local, CGNAT, multicast… */
  readonly isBlocked?: (address: string) => boolean
}

export type Resolved =
  { readonly ok: true; readonly address: string } | { readonly ok: false; readonly reason: string }

/** A host as the proxy compares it: lower case, no brackets, no trailing dots. */
export const bareHost = (hostname: string): string =>
  hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.+$/, '')

const PRIVATE = 'is a local or private-network address'

async function lookupOne(host: string, deps: VetDeps): Promise<readonly string[] | undefined> {
  try {
    const found = await deps.lookup(host, { all: true })
    return found.length === 0 ? undefined : found.map((a) => a.address)
  } catch {
    return undefined
  }
}

/**
 * Where the proxy may connect for `hostname`: ONE address, resolved here, which the proxy then
 * connects to directly (so a name cannot answer differently between the check and the connection).
 * Private, loopback, link-local, CGNAT, multicast and IPv6 local or mapped addresses are refused,
 * unless the host is one the user typed this turn (`allowed`). A name that does not resolve is
 * refused, never retried elsewhere.
 */
export async function resolveTarget(
  hostname: string,
  allowed: ReadonlySet<string>,
  deps: VetDeps,
): Promise<Resolved> {
  const host = bareHost(hostname)
  const blocked = deps.isBlocked ?? isPrivateAddress
  const typed = allowed.has(host)
  if (isIP(host) !== 0) {
    return typed || !blocked(host)
      ? { ok: true, address: host }
      : { ok: false, reason: `${host} ${PRIVATE}` }
  }
  if (!typed && isPrivateHost(host)) return { ok: false, reason: `${host} ${PRIVATE}` }
  const addresses = await lookupOne(host, deps)
  const first = addresses?.[0]
  if (addresses === undefined || first === undefined) {
    return { ok: false, reason: `${host} could not be found` }
  }
  if (!typed && addresses.some(blocked)) {
    return { ok: false, reason: `${host} resolves to a local or private-network address` }
  }
  return { ok: true, address: first }
}
