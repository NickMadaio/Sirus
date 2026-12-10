import { describe, expect, it } from 'vitest'
import type { SecretStore } from '@sirus/platform'
import { keyedSearchProviders, resolveSearchKey } from './keyed-search.js'

function store(initial: Record<string, string> = {}, supported = true): SecretStore {
  const data = new Map(Object.entries(initial))
  return {
    supported,
    get: (account) => Promise.resolve(data.get(account)),
    set: (account, value) => {
      data.set(account, value)
      return Promise.resolve()
    },
    remove: (account) => {
      data.delete(account)
      return Promise.resolve()
    },
  }
}

describe('resolving a search key', () => {
  it('reads the keychain first, then the environment', async () => {
    const secrets = store({ brave: 'from-keychain' })
    expect(await resolveSearchKey('brave', { secrets, envKeys: { brave: 'from-env' } })).toBe(
      'from-keychain',
    )
    expect(await resolveSearchKey('exa', { secrets, envKeys: { exa: 'from-env' } })).toBe(
      'from-env',
    )
    expect(await resolveSearchKey('tavily', { secrets, envKeys: {} })).toBeUndefined()
  })

  it('treats a keychain that fails as no stored key', async () => {
    const broken: SecretStore = { ...store(), get: () => Promise.reject(new Error('locked')) }
    expect(await resolveSearchKey('brave', { secrets: broken, envKeys: { brave: 'e' } })).toBe('e')
  })
})

describe('keyed providers', () => {
  const fetchJson = (calls: string[]) => (url: string, init?: RequestInit) => {
    calls.push(`${url} ${JSON.stringify(init?.headers)}`)
    return Promise.resolve(
      Response.json({ web: { results: [{ title: 'T', url: 'https://a.test/' }] } }),
    )
  }

  it('are all in the chain with a keychain, and only the env ones without', () => {
    const fetch = fetchJson([])
    expect(keyedSearchProviders({ fetch, secrets: store(), envKeys: {} }).map((p) => p.id)).toEqual(
      ['brave', 'tavily', 'exa'],
    )
    expect(
      keyedSearchProviders({ fetch, secrets: undefined, envKeys: { exa: 'e' } }).map((p) => p.id),
    ).toEqual(['exa'])
    expect(keyedSearchProviders({ fetch, secrets: store({}, false), envKeys: {} })).toEqual([])
  })

  it('are available only while a key exists, and use a key saved after they were built', async () => {
    const calls: string[] = []
    const secrets = store()
    const [brave] = keyedSearchProviders({ fetch: fetchJson(calls), secrets, envKeys: {} })
    expect(await brave?.isAvailable?.()).toBe(false)
    await secrets.set('brave', 'saved-key')
    expect(await brave?.isAvailable?.()).toBe(true)
    const rows = await brave?.search('q', { limit: 3 })
    expect(rows?.[0]?.url).toBe('https://a.test/')
    expect(calls[0]).toContain('saved-key')
    await secrets.remove('brave')
    expect(await brave?.isAvailable?.()).toBe(false)
  })
})
