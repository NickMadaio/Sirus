import { request as httpRequest } from 'node:http'
import { SirusError } from '@sirus/contracts'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createAppServer, type AppServerOptions } from './server.js'
import {
  DEFAULT_SETTINGS,
  DEV_ORIGIN,
  startTestServer,
  type TestServer,
} from './testing/harness.js'
import { createFakeCore } from './testing/fake-core.js'

let t: TestServer
beforeEach(async () => {
  t = await startTestServer()
})
afterEach(async () => {
  await t.stop()
})

const bare = (path: string, init: RequestInit = {}): Promise<Response> =>
  fetch(`${t.base}${path}`, init)

/** A second server whose core is the fake with some methods replaced. */
async function withCore(
  override: Partial<ReturnType<typeof createFakeCore>>,
  extra: Partial<AppServerOptions> = {},
): Promise<{ url: string; close: () => Promise<void> }> {
  const server = createAppServer({
    core: { ...createFakeCore(), ...override },
    settingsStore: t.store,
    setup: t.setup,
    brain: t.brain,
    browser: t.browser,
    searchTools: t.searchTools,
    secrets: t.secrets,
    version: 'x',
    allowedOrigins: [],
    token: 'k',
    ...extra,
  })
  const { port } = await server.listen(0)
  return { url: `http://127.0.0.1:${String(port)}`, close: () => server.close() }
}

const authed = { headers: { Authorization: 'Bearer k' } }

describe('authentication', () => {
  it('returns 401 without a token, with a wrong one and with a malformed header', async () => {
    for (const headers of [{}, { Authorization: 'Bearer nope' }, { Authorization: t.token }]) {
      const response = await bare('/api/health', { headers })
      expect(response.status).toBe(401)
      expect(await response.json()).toMatchObject({ error: { code: 'unauthorized' } })
    }
  })

  it('accepts the bearer token', async () => {
    expect((await t.request('/api/health')).status).toBe(200)
  })

  it('takes ?token= on the stream only', async () => {
    const stream = await fetch(`${t.base}/api/stream?token=${t.token}`)
    expect(stream.status).toBe(200)
    expect(stream.headers.get('content-type')).toContain('text/event-stream')
    await stream.body?.cancel()
    expect((await bare(`/api/health?token=${t.token}`)).status).toBe(401)
    expect((await bare('/api/stream?token=wrong')).status).toBe(401)
    expect((await bare('/api/stream')).status).toBe(401)
  })

  it('uses a random 32-byte hex token unless one is injected', async () => {
    expect(t.token).toMatch(/^[0-9a-f]{64}$/)
    const other = createAppServer({
      core: createFakeCore(),
      settingsStore: t.store,
      setup: t.setup,
      brain: t.brain,
      browser: t.browser,
      searchTools: t.searchTools,
      secrets: t.secrets,
      version: 'x',
      allowedOrigins: [],
    })
    const { token } = await other.listen(0)
    expect(token).toMatch(/^[0-9a-f]{64}$/)
    expect(token).not.toBe(t.token)
    await other.close()
  })
})

describe('origin and host', () => {
  it('forbids an unknown origin, even with the token', async () => {
    const response = await t.request('/api/health', { headers: { Origin: 'https://evil.example' } })
    expect(response.status).toBe(403)
    expect(response.headers.get('access-control-allow-origin')).toBeNull()
  })

  it('allows the app origins and sets CORS headers for them only', async () => {
    for (const origin of ['tauri://localhost', 'http://tauri.localhost', DEV_ORIGIN]) {
      const response = await t.request('/api/health', { headers: { Origin: origin } })
      expect(response.status).toBe(200)
      expect(response.headers.get('access-control-allow-origin')).toBe(origin)
      expect(response.headers.get('vary')).toBe('Origin')
    }
    const none = await t.request('/api/health')
    expect(none.headers.get('access-control-allow-origin')).toBeNull()
  })

  it('answers preflights for allowed origins without a token, and refuses others', async () => {
    const ok = await bare('/api/sessions', {
      method: 'OPTIONS',
      headers: { Origin: DEV_ORIGIN, 'Access-Control-Request-Method': 'POST' },
    })
    expect(ok.status).toBe(204)
    expect(ok.headers.get('access-control-allow-headers')).toContain('Authorization')
    expect(ok.headers.get('access-control-allow-methods')).toContain('PATCH')
    expect(ok.headers.get('access-control-allow-methods')).toContain('DELETE')
    const bad = await bare('/api/sessions', {
      method: 'OPTIONS',
      headers: { Origin: 'http://x.test' },
    })
    expect(bad.status).toBe(403)
  })

  it('refuses a Host header that is not loopback (DNS rebinding)', async () => {
    const status = await new Promise<number>((resolve, reject) => {
      const url = new URL(t.base)
      const req = httpRequest(
        {
          host: url.hostname,
          port: url.port,
          path: '/api/health',
          headers: { Host: 'evil.example', Authorization: `Bearer ${t.token}` },
        },
        (response) => {
          response.resume()
          resolve(response.statusCode ?? 0)
        },
      )
      req.on('error', reject)
      req.end()
    })
    expect(status).toBe(403)
  })

  it('refuses to bind anything but loopback', async () => {
    const server = createAppServer({
      core: createFakeCore(),
      settingsStore: t.store,
      setup: t.setup,
      brain: t.brain,
      browser: t.browser,
      searchTools: t.searchTools,
      secrets: t.secrets,
      version: 'x',
      allowedOrigins: [],
    })
    await expect(server.listen(0, '0.0.0.0')).rejects.toThrow(/loopback/)
    await expect(server.listen(0, '192.168.1.5')).rejects.toThrow(/loopback/)
    await server.close()
  })
})

describe('request handling', () => {
  const post = (path: string, body: string): Promise<Response> =>
    t.request(path, { method: 'POST', body, headers: { 'Content-Type': 'application/json' } })

  it('returns 400 for broken JSON and for fields that fail the schema', async () => {
    const broken = await post('/api/sessions', '{nope')
    expect(broken.status).toBe(400)
    expect(await broken.json()).toMatchObject({ error: { code: 'bad_request' } })
    const session = await t.client.createSession({})
    const bad = await post(
      `/api/sessions/${session.id}/turns`,
      JSON.stringify({ text: '', numCtx: 'x' }),
    )
    expect(bad.status).toBe(400)
    const { error } = (await bad.json()) as { error: { message: string } }
    expect(error.message).toContain('text')
    expect(error.message).toContain('numCtx')
  })

  it('returns 415 for a body that is not declared as JSON, before reading it', async () => {
    for (const headers of [
      {},
      { 'Content-Type': 'text/plain' },
      { 'Content-Type': 'multipart/form-data' },
    ]) {
      const response = await t.request('/api/sessions', {
        method: 'POST',
        body: JSON.stringify({ title: 'x' }),
        headers,
      })
      expect(response.status).toBe(415)
      expect(await response.json()).toMatchObject({ error: { code: 'unsupported_media_type' } })
    }
    expect(await t.client.sessions()).toEqual([])
  })

  it('accepts JSON with a charset, and bodiless POSTs without a content type', async () => {
    const ok = await t.request('/api/sessions', {
      method: 'POST',
      body: JSON.stringify({ title: 'x' }),
      headers: { 'content-type': 'Application/JSON; charset=utf-8' },
    })
    expect(ok.status).toBe(200)
    const session = await t.client.createSession({})
    t.core.finish((await t.client.startTurn(session.id, { text: 'hi' })).turnId)
    const turn = await t.client.startTurn(session.id, { text: 'again' })
    const cancel = await t.request(`/api/turns/${turn.turnId}/cancel`, { method: 'POST' })
    expect(cancel.status).toBe(200)
  })

  it('returns 400 for a bad query', async () => {
    expect((await t.request('/api/sessions?project=')).status).toBe(400)
  })

  it('returns 413 for a body over 1 MB', async () => {
    const response = await post('/api/sessions', JSON.stringify({ title: 'x'.repeat(1_100_000) }))
    expect(response.status).toBe(413)
    expect(await response.json()).toMatchObject({ error: { code: 'too_large' } })
  })

  it('returns 404 for unknown routes and 405 for the wrong method', async () => {
    expect((await t.request('/api/nothing')).status).toBe(404)
    expect((await t.request('/api/sessions/%E0%A4%A')).status).toBe(404)
    const wrong = await t.request('/api/health', { method: 'POST', body: '{}' })
    expect(wrong.status).toBe(405)
  })

  it('does not leak internals on a 500, and logs them', async () => {
    const logs: string[] = []
    const server = await withCore(
      { health: () => Promise.reject(new Error('secret path /Users/x')) },
      { logger: { error: (message) => logs.push(message) } },
    )
    const response = await fetch(`${server.url}/api/health`, authed)
    expect(response.status).toBe(500)
    expect(JSON.stringify(await response.json())).not.toContain('secret')
    expect(logs).toHaveLength(1)
    await server.close()
  })

  it('maps core error codes to statuses', async () => {
    const cases = [
      ['provider_unreachable', 503],
      ['model_not_found', 404],
      ['timeout', 504],
      ['policy_denied', 403],
      ['validation', 422],
    ] as const
    for (const [code, status] of cases) {
      const server = await withCore({ health: () => Promise.reject(new SirusError(code, 'nope')) })
      const response = await fetch(`${server.url}/api/health`, authed)
      expect(response.status).toBe(status)
      expect(await response.json()).toMatchObject({ error: { code } })
      await server.close()
    }
  })

  it('serves its defaults before anything is saved', async () => {
    expect(await t.store.load()).toEqual(DEFAULT_SETTINGS)
  })
})

describe('the permissions reset route', () => {
  const path = '/api/computer/permissions/reset'
  it('needs the token and refuses an unknown origin', async () => {
    expect((await bare(path, { method: 'POST' })).status).toBe(401)
    const response = await t.request(path, {
      method: 'POST',
      headers: { Origin: 'https://evil.example' },
    })
    expect(response.status).toBe(403)
  })

  it('resets with the token', async () => {
    expect((await t.request(path, { method: 'POST' })).status).toBe(200)
  })
})
