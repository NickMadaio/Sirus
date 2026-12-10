import { describe, expect, it } from 'vitest'
import { createAppClient } from './client.js'
import { fakeFetch } from './fixtures.js'
import { PutSearchKeyBodySchema } from './search-keys-schemas.js'

const base = { baseUrl: 'http://127.0.0.1:9', token: 'tok' }

describe('search keys client', () => {
  it('lists, saves with PUT and a body, and removes', async () => {
    const { fetch, calls } = fakeFetch(200, { provider: 'brave', set: true })
    const { searchKeys } = createAppClient({ ...base, fetch })
    await searchKeys.set('brave', 'BSA-secret-key')
    await searchKeys.remove('exa')
    expect(calls.map((c) => [c.init.method, c.url.replace(base.baseUrl, '')])).toEqual([
      ['PUT', '/api/search/keys/brave'],
      ['DELETE', '/api/search/keys/exa'],
    ])
    expect(JSON.parse(calls[0]?.init.body as string)).toEqual({ key: 'BSA-secret-key' })
  })

  it('lists only provider and set', async () => {
    const { fetch } = fakeFetch(200, [{ provider: 'tavily', set: false }])
    expect(await createAppClient({ ...base, fetch }).searchKeys.list()).toEqual([
      { provider: 'tavily', set: false },
    ])
  })

  it('refuses keys with spaces or control characters before sending', () => {
    expect(PutSearchKeyBodySchema.safeParse({ key: 'has a space' }).success).toBe(false)
    expect(PutSearchKeyBodySchema.safeParse({ key: 'short' }).success).toBe(false)
    expect(PutSearchKeyBodySchema.safeParse({ key: 'a-fake-test-key-1' }).success).toBe(true)
  })
})
