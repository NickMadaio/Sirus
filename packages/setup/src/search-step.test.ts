import { describe, expect, it } from 'vitest'
import { checkSearch, checkSearchUrl, withSearchChoice } from './search-step.js'
import { baseSettings, routedFetch } from './testing/fakes.js'

const RESULTS = { results: [] }
const exec = (code: number) => () => Promise.resolve({ code, stdout: '', stderr: '' })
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
