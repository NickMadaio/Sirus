import type { Verdict } from './classify.js'
import { normalizeUrl } from './url.js'
import { systemWebClock, type WebClock } from './types.js'

export interface NegativeCacheOptions {
  /** How long a bad verdict is remembered. Default 10 minutes. */
  readonly ttlMs?: number
  readonly clock?: WebClock
}

export interface NegativeCache {
  get(url: string): Verdict | undefined
  /** Remembers only bad verdicts; `ok` is ignored. */
  set(url: string, verdict: Verdict): void
  readonly size: number
}

/** Remembers "this URL needs a login / is a shell / is blocked" so the loop does not retry it. */
export function createNegativeCache(options: NegativeCacheOptions = {}): NegativeCache {
  const ttl = options.ttlMs ?? 600_000
  const clock = options.clock ?? systemWebClock
  const entries = new Map<string, { verdict: Verdict; expires: number }>()
  const key = (url: string): string => normalizeUrl(url) ?? url
  return {
    get(url) {
      const entry = entries.get(key(url))
      if (entry === undefined) return undefined
      if (entry.expires <= clock.now()) {
        entries.delete(key(url))
        return undefined
      }
      return entry.verdict
    },
    set(url, verdict) {
      if (verdict === 'ok') return
      entries.set(key(url), { verdict, expires: clock.now() + ttl })
    },
    get size() {
      return entries.size
    },
  }
}
