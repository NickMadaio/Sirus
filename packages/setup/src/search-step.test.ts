import { describe, expect, it } from 'vitest'
import {
  assertSearchHostAllowed,
  checkSearch,
  checkSearchUrl,
  withSearchChoice,
} from './search-step.js'
import { baseSettings, routedFetch } from './testing/fakes.js'

const RESULTS = { results: [] }
const exec = (code: number) => () => Promise.resolve({ code, stdout: '', stderr: '' })
const noExec = exec(1)
const url = (base: string) => `${base}/search?format=json&q=test`

describe('checkSearch', () => {
  it('finds a SearXNG on the usual local ports, in order', async () => {
    const fetch = routedFetch({ [url('http://127.0.0.1:8080')]: RESULTS })
    const result = await checkSearch({ fetch, exec: exec(0) }, baseSettings)
    expect(result.searxng).toEqual({
      found: true,
      url: 'http://127.0.0.1:8080',
      tried: ['http://127.0.0.1:8888', 'http://127.0.0.1:8080'],
    })
    expect(result.fallback.ready).toBe(true)
  })

  it('reports none found, and the keyless fallback state', async () => {
    const result = await checkSearch({ fetch: routedFetch({}), exec: exec(1) }, baseSettings)
    expect(result.searxng.found).toBe(false)
    expect(result.fallback).toMatchObject({ enabled: true, ready: false })
    expect(result.keys.supported).toBe(false)
    expect(result.keys.note).toContain('keychain')
  })

  it('tries only the address the user gave', async () => {
    const fetch = routedFetch({ [url('https://search.example.net')]: RESULTS })
    const result = await checkSearch(
      { fetch, exec: exec(0) },
      baseSettings,
      'https://search.example.net/',
    )
    expect(result.searxng).toMatchObject({ found: true, url: 'https://search.example.net' })
    expect(fetch.calls().every((c) => c.startsWith('https://search.example.net'))).toBe(true)
  })

  it('treats a missing uv as "not ready" when the program cannot run at all', async () => {
    const boom = () => Promise.reject(new Error('ENOENT'))
    const result = await checkSearch({ fetch: routedFetch({}), exec: boom }, baseSettings)
    expect(result.fallback.ready).toBe(false)
  })

  it('refuses an address that is not http(s)', () => {
    expect(() => checkSearchUrl('ftp://x')).toThrow(/http/)
    expect(() => checkSearchUrl('not a url')).toThrow(/http/)
    expect(checkSearchUrl(' http://localhost:8888/ ')).toBe('http://localhost:8888')
  })
})

describe('withSearchChoice', () => {
  it('saves an address and the fallback switch, leaving the rest alone', () => {
    const next = withSearchChoice(baseSettings, {
      searxngUrl: 'http://127.0.0.1:8888',
      ddgs: false,
    })
    expect(next.search).toEqual({ searxngUrl: 'http://127.0.0.1:8888', ddgs: false })
    expect(next.shortcut).toBe(baseSettings.shortcut)
  })

  it('clears the address when it is blank', () => {
    const had = { ...baseSettings, search: { searxngUrl: 'http://a', ddgs: true } }
    expect(withSearchChoice(had, { searxngUrl: '  ', ddgs: true }).search).toEqual({ ddgs: true })
  })

  it('rejects a bad address', () => {
    expect(() =>
      withSearchChoice(baseSettings, { searxngUrl: 'javascript:1', ddgs: true }),
    ).toThrow()
  })
})

describe('search addresses that are never contacted', () => {
  const blocked = [
    'http://169.254.169.254/latest',
    'http://169.254.0.7:8888',
    'http://[fd00:ec2::254]/',
    'http://[::ffff:169.254.169.254]/',
    'http://metadata.google.internal/',
    'http://[fe80::1]:8080',
  ]

  it.each(blocked)('refuses %s before any request, in a check and in a save', async (address) => {
    const fetch = routedFetch({})
    await expect(checkSearch({ fetch, exec: noExec }, baseSettings, address)).rejects.toThrow(
      /not allowed/,
    )
    await expect(assertSearchHostAllowed(address)).rejects.toThrow(/not allowed/)
    expect(fetch.calls()).toEqual([])
  })

  it('refuses a name that resolves to a link-local address', async () => {
    const lookup = () => Promise.resolve([{ address: '169.254.169.254', family: 4 }])
    await expect(assertSearchHostAllowed('http://searx.example/', lookup)).rejects.toThrow(
      /not allowed/,
    )
  })

  it('allows loopback and home-network addresses', async () => {
    const lookup = () => Promise.resolve([{ address: '192.168.1.20', family: 4 }])
    for (const address of [
      'http://127.0.0.1:8888',
      'http://192.168.1.20:8080',
      'http://nas.local',
    ]) {
      await expect(assertSearchHostAllowed(address, lookup)).resolves.toBeUndefined()
    }
  })

  it('does not follow a redirect, and counts one as not found', async () => {
    const seen: (RequestInit | undefined)[] = []
    const fetch = (_url: string, init?: RequestInit) => {
      seen.push(init)
      return Promise.resolve(
        new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/' } }),
      )
    }
    const result = await checkSearch({ fetch, exec: noExec }, baseSettings, 'http://127.0.0.1:9')
    expect(result.searxng.found).toBe(false)
    expect(seen.length).toBeGreaterThan(0)
    expect(seen.every((init) => init?.redirect === 'manual')).toBe(true)
  })
})
