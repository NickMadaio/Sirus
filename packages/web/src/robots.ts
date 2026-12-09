import { systemWebClock, type WebClock } from './types.js'

export interface RobotsRules {
  readonly allow: readonly string[]
  readonly disallow: readonly string[]
}

const ALLOW_ALL: RobotsRules = { allow: [], disallow: [] }

/** Rules for the `*` user agent from a robots.txt body. Other agents' groups are ignored. */
export function parseRobots(text: string): RobotsRules {
  const allow: string[] = []
  const disallow: string[] = []
  let inGroup = false
  let sawRule = false
  let applies = false
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '').trim()
    const colon = line.indexOf(':')
    if (colon < 0) continue
    const field = line.slice(0, colon).trim().toLowerCase()
    const value = line.slice(colon + 1).trim()
    if (field === 'user-agent') {
      if (!inGroup || sawRule) applies = false
      inGroup = true
      sawRule = false
      if (value === '*') applies = true
    } else if (field === 'allow' || field === 'disallow') {
      sawRule = true
      if (!applies || value === '') continue
      ;(field === 'allow' ? allow : disallow).push(value)
    }
  }
  return { allow, disallow }
}

function toPattern(rule: string): RegExp {
  const escaped = rule.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')
  return new RegExp(`^${escaped.endsWith('\\$') ? `${escaped.slice(0, -2)}$` : escaped}`)
}

function longestMatch(rules: readonly string[], path: string): number {
  return rules.reduce(
    (best, rule) => (toPattern(rule).test(path) ? Math.max(best, rule.length) : best),
    -1,
  )
}

/** The longest matching rule wins; on a tie, Allow wins. */
export function isPathAllowed(rules: RobotsRules, path: string): boolean {
  return longestMatch(rules.allow, path) >= longestMatch(rules.disallow, path)
}

export interface RobotsFetchResult {
  readonly status: number
  readonly text: string
}

export interface RobotsCheckerOptions {
  /**
   * Whether to check robots.txt at all. Default true. Turn it off only for sites the user owns or
   * has permission to read; skipping robots.txt is a politeness decision, not a technical one.
   */
  readonly enabled?: boolean
  /** Fetches `<origin>/robots.txt`. A network failure should reject; the checker then allows. */
  readonly fetchRobots: (url: string, signal?: AbortSignal) => Promise<RobotsFetchResult>
  /** How long a host's rules are kept. Default 1 hour. */
  readonly ttlMs?: number
  readonly clock?: WebClock
}

export interface RobotsChecker {
  allowed(url: string, signal?: AbortSignal): Promise<boolean>
}

interface CacheEntry {
  readonly rules: Promise<RobotsRules>
  readonly expires: number
}

/** Checks robots.txt for the `*` agent, fetching once per host and caching the rules. Missing or unreadable files allow everything. */
export function createRobotsChecker(options: RobotsCheckerOptions): RobotsChecker {
  const clock = options.clock ?? systemWebClock
  const ttl = options.ttlMs ?? 3_600_000
  const cache = new Map<string, CacheEntry>()

  async function load(origin: string, signal?: AbortSignal): Promise<RobotsRules> {
    try {
      const result = await options.fetchRobots(`${origin}/robots.txt`, signal)
      return result.status >= 200 && result.status < 300 ? parseRobots(result.text) : ALLOW_ALL
    } catch {
      return ALLOW_ALL
    }
  }

  return {
    async allowed(url, signal) {
      if (options.enabled === false) return true
      const target = new URL(url)
      const hit = cache.get(target.origin)
      const entry =
        hit !== undefined && hit.expires > clock.now()
          ? hit
          : { rules: load(target.origin, signal), expires: clock.now() + ttl }
      cache.set(target.origin, entry)
      return isPathAllowed(await entry.rules, `${target.pathname}${target.search}`)
    },
  }
}
