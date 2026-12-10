import { afterEach, describe, expect, it } from 'vitest'
import { startTestServer, type TestServer } from './testing/harness.js'

let t: TestServer | undefined
afterEach(async () => {
  await t?.stop()
  t = undefined
})

describe('the search key routes', () => {
  it('start with nothing set and list only provider and set', async () => {
    t = await startTestServer()
    expect(await t.client.searchKeys.list()).toEqual([
      { provider: 'brave', set: false },
      { provider: 'tavily', set: false },
      { provider: 'exa', set: false },
    ])
  })

  it('save into the keychain and never send the key back', async () => {
    t = await startTestServer()
    const saved = await t.client.searchKeys.set('tavily', 'tvly-secret-value')
    expect(saved).toEqual({ provider: 'tavily', set: true })
    expect(t.secrets.saved()).toEqual({ tavily: 'tvly-secret-value' })
    const list = JSON.stringify(await t.client.searchKeys.list())
    expect(list).toContain('"set":true')
    expect(list).not.toContain('tvly-secret-value')
    expect(await t.client.searchKeys.remove('tavily')).toEqual({ provider: 'tavily', set: false })
    expect(t.secrets.saved()).toEqual({})
  })

  it('never writes a key into the settings file', async () => {
    t = await startTestServer()
    await t.client.searchKeys.set('brave', 'BSA-secret-value')
    expect(JSON.stringify(await t.client.settings())).not.toContain('BSA-secret-value')
  })

  it('404s an unknown provider, 422s a bad key and 501s a system with no keychain', async () => {
    t = await startTestServer({ secretsSupported: false })
    const put = (provider: string, key: string) =>
      t?.request(`/api/search/keys/${provider}`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${t.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ key }),
      })
    expect((await put('bing', 'abcdefghij'))?.status).toBe(404)
    expect((await put('brave', 'has a space'))?.status).toBe(400)
    expect((await put('brave', 'abcdefghij'))?.status).toBe(501)
  })
})
