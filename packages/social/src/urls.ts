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

/** True if `host` is `domain` or one of its subdomains. */
export function isHostOrSubdomain(host: string, domain: string): boolean {
  const h = host.toLowerCase()
  return h === domain || h.endsWith(`.${domain}`)
}

export function hostOf(raw: string): string | undefined {
  try {
    return new URL(raw).hostname.toLowerCase()
  } catch {
    return undefined
  }
}

const X_DOMAINS = ['x.com', 'twitter.com']

export function isXHost(host: string): boolean {
  return X_DOMAINS.some((domain) => isHostOrSubdomain(host, domain))
}
