const TRACKING = /^(utm_.+|ref|ref_src|ref_url|fbclid|gclid|mc_cid|mc_eid|share_id|si|feature)$/i

/** A canonical form of a URL for duplicate checks; the input is returned lowercased if it won't parse. */
export function canonicalUrl(raw: string): string {
  let url: URL
  try {
    url = new URL(raw.trim())
  } catch {
    return raw.trim().toLowerCase()
  }
  let host = url.hostname.toLowerCase().replace(/^(www|m|mobile|old|np)\./, '')
  let path = url.pathname
  if (host === 'twitter.com') host = 'x.com'
  const kept = new URLSearchParams()
  if (host === 'youtu.be') {
    kept.set('v', path.slice(1))
    host = 'youtube.com'
    path = '/watch'
  } else if (host === 'youtube.com' && path === '/watch') {
    kept.set('v', url.searchParams.get('v') ?? '')
  } else {
    for (const [key, value] of [...url.searchParams.entries()].sort(([a], [b]) =>
      a.localeCompare(b),
    )) {
      if (!TRACKING.test(key)) kept.append(key, value)
    }
  }
  const query = kept.toString()
  const trimmed = path.length > 1 ? path.replace(/\/+$/, '') : path
  return `${host}${trimmed}${query === '' ? '' : `?${query}`}`
}

/** Lowercase a hostname and drop trailing dots, so `X.com.` and `x.com` compare equal. */
export function normalizeHost(host: string): string {
  return host.toLowerCase().replace(/\.+$/, '')
}

/** True if `host` is `domain` or one of its subdomains. */
export function isHostOrSubdomain(host: string, domain: string): boolean {
  const h = normalizeHost(host)
  return h === domain || h.endsWith(`.${domain}`)
}

/** The normalised hostname of a URL, or undefined if it does not parse. */
export function hostOf(raw: string): string | undefined {
  try {
    return normalizeHost(new URL(raw).hostname)
  } catch {
    return undefined
  }
}

const X_DOMAINS = ['x.com', 'twitter.com']

export function isXHost(host: string): boolean {
  return X_DOMAINS.some((domain) => isHostOrSubdomain(host, domain))
}

/** The URL if it is a well-formed http(s) URL, else undefined. */
export function httpUrl(raw: string | null | undefined): string | undefined {
  if (raw == null) return undefined
  try {
    const { protocol } = new URL(raw)
    return protocol === 'https:' || protocol === 'http:' ? raw : undefined
  } catch {
    return undefined
  }
}

/** The only hosts each source may fetch, on every request and every redirect hop. */
export const SOURCE_HOSTS: Readonly<Record<'hn' | 'reddit' | 'youtube' | 'x', readonly string[]>> =
  {
    hn: ['hn.algolia.com', 'news.ycombinator.com'],
    reddit: ['www.reddit.com', 'old.reddit.com', 'reddit.com'],
    youtube: ['www.youtube.com', 'youtube.com', 'm.youtube.com'],
    x: ['x.com', 'www.x.com', 'twitter.com', 'www.twitter.com'],
  }

/** True for an https URL on the default port whose host is in `hosts`. */
export function isAllowedUrl(raw: string, hosts: readonly string[]): boolean {
  try {
    const url = new URL(raw)
    return (
      url.protocol === 'https:' && url.port === '' && hosts.includes(normalizeHost(url.hostname))
    )
  } catch {
    return false
  }
}
