import type { FetchFn } from '../types.js'

export interface FakeRoute {
  readonly status?: number
  readonly body?: string | Uint8Array
  readonly contentType?: string
}

export interface FakeFetch {
  readonly fetch: FetchFn
  /** Every URL requested, in order. */
  readonly calls: string[]
}

/** A fetch that serves canned routes (keyed by exact URL); anything else is a 404. */
export function fakeFetch(routes: Readonly<Record<string, FakeRoute | Error>>): FakeFetch {
  const calls: string[] = []
  const fetch: FetchFn = (input) => {
    calls.push(input)
    const route = routes[input]
    if (route instanceof Error) return Promise.reject(route)
    const {
      status = route === undefined ? 404 : 200,
      body = '',
      contentType = 'text/html; charset=utf-8',
    } = route ?? {}
    return Promise.resolve(
      new Response(typeof body === 'string' ? body : Buffer.from(body), {
        status,
        headers: { 'content-type': contentType },
      }),
    )
  }
  return { fetch, calls }
}

/** A fake clock whose `sleep` advances time instead of waiting. */
export function fakeClock(start = 0): {
  now(): number
  sleep(ms: number): Promise<void>
  readonly sleeps: number[]
} {
  let time = start
  const sleeps: number[] = []
  return {
    now: () => time,
    sleep: (ms) => {
      sleeps.push(ms)
      time += ms
      return Promise.resolve()
    },
    sleeps,
  }
}
