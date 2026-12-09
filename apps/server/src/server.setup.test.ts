import { readFile } from 'node:fs/promises'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AppApiError } from '@sirus/app-api'
import { sampleProfile } from '@sirus/contracts/testing'
import { PROBE_VERSION } from '@sirus/models'
import {
  GIB,
  digestOf,
  fakeProvider,
  loadedModel,
  modelInfo,
  routedFetch,
} from '@sirus/setup/testing'
import { startTestServer, type TestServer } from './testing/harness.js'

const OLLAMA = 'http://127.0.0.1:11434'
const up = {
  [`${OLLAMA}/api/version`]: { version: '0.9.1' },
  [`${OLLAMA}/api/tags`]: { models: [] },
}

let t: TestServer | undefined
afterEach(async () => {
  await t?.stop()
  t = undefined
})
const server = (): TestServer => {
  if (t === undefined) throw new Error('server not started')
  return t
}

const post = (path: string, body: unknown, contentType = 'application/json') =>
  server().request(path, {
    method: 'POST',
    headers: { 'Content-Type': contentType },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })

describe('setup routes: auth and validation', () => {
  beforeEach(async () => {
    t = await startTestServer()
  })

  it('refuses every setup route without the token', async () => {
    for (const path of [
      '/api/setup',
      '/api/setup/models',
      '/api/setup/brain',
      '/api/setup/search',
    ]) {
      expect((await fetch(`${server().base}${path}`)).status).toBe(401)
    }
    const post401 = await fetch(`${server().base}/api/setup/finish`, { method: 'POST' })
    expect(post401.status).toBe(401)
  })

  it('answers the first-run status through the typed client', async () => {
    const status = await server().client.setup.status()
    expect(status.firstRunNeeded).toBe(true)
    expect(status.tryIt.question.length).toBeGreaterThan(10)
  })

  it('records steps, finishes, and keeps the record in the settings file', async () => {
    await server().client.setup.completeStep('models')
    const done = await server().client.setup.finish()
    expect(done.firstRunNeeded).toBe(false)
    const saved = JSON.parse(await readFile(server().settingsPath, 'utf8')) as {
      setup: { completedSteps: string[]; completedAt: string }
    }
    expect(saved.setup.completedSteps).toEqual(['models', 'done'])
    expect((await server().client.settings()).setup?.completedAt).toBe(saved.setup.completedAt)
  })

  it('rejects an unknown step with 422', async () => {
    const response = await post('/api/setup/steps/banana/complete', {})
    expect(response.status).toBe(422)
  })

  it('rejects a body that does not match the schema with 400', async () => {
    expect((await post('/api/setup/brain', { action: 'delete', path: '/x' })).status).toBe(400)
    expect((await post('/api/setup/runtime', { runtime: 'openai' })).status).toBe(400)
    expect((await post('/api/setup/accounts', { socialX: 'yes' })).status).toBe(400)
    expect((await post('/api/setup/search', { ddgs: 'no' })).status).toBe(400)
  })

  it('refuses a body that is not sent as JSON', async () => {
    expect((await post('/api/setup/accounts', '{"socialX":true}', 'text/plain')).status).toBe(415)
  })

  it('refuses a bad query value with 400', async () => {
    expect((await server().request('/api/setup/brain?scan=maybe')).status).toBe(400)
  })

  it('rejects a bad SearXNG address with 422 and saves nothing', async () => {
    const response = await post('/api/setup/search', { searxngUrl: 'ftp://x', ddgs: true })
    expect(response.status).toBe(422)
    expect((await server().client.settings()).search.searxngUrl).toBeUndefined()
  })

  it('saves the X switch through the accounts route', async () => {
    const accounts = await server().client.setup.applyAccounts({ socialX: true })
    expect(accounts.x.enabled).toBe(true)
    expect((await server().client.settings()).socialX).toBe(true)
  })

  it('explains permissions and will not check while computer use is off', async () => {
    const info = await server().client.setup.permissions()
    expect(info.blockedApps.appNames.length).toBeGreaterThan(0)
    expect((await server().client.setup.checkPermissions()).status).toBe('unavailable')
  })

  it('rejects a brain path that is not absolute with 422', async () => {
    expect((await post('/api/setup/brain', { action: 'create', path: 'Brain' })).status).toBe(422)
  })
})

describe('setup routes: with a runtime', () => {
  it('lists models, and probes loaded ones only, asking before a cold load', async () => {
    const probed: string[] = []
    t = await startTestServer({
      setup: {
        fetch: routedFetch(up),
        totalMemBytes: 64 * GIB,
        probe: (options) => {
          probed.push(options.model)
          return Promise.resolve(
            sampleProfile({
              model: options.model,
              digest: digestOf(options.model),
              probeVersion: PROBE_VERSION,
            }),
          )
        },
        createProvider: () =>
          fakeProvider({
            models: [modelInfo('hot:3b'), modelInfo('cold:3b')],
            loaded: [loadedModel('hot:3b')],
          }),
      },
    })
    const { setup } = server().client
    const before = await setup.models()
    expect(before.runtimes[0]).toMatchObject({ kind: 'ollama', reachable: true })
    expect(before.models.map((m) => m.probe)).toEqual(['idle', 'idle'])

    expect(await setup.probe()).toMatchObject({ status: 'started', started: ['hot:3b'] })
    expect(await setup.probe({ model: 'cold:3b' })).toMatchObject({ status: 'needs_consent' })
    expect(probed).not.toContain('cold:3b')
    await server().setup.whenProbesDone()
    expect((await setup.models()).models.find((m) => m.name === 'hot:3b')?.probe).toBe('probed')

    expect(await setup.probe({ model: 'cold:3b', allowLoad: true })).toMatchObject({
      status: 'started',
    })
    await server().setup.whenProbesDone()
    expect(probed).toEqual(['hot:3b', 'cold:3b'])
  })

  it('creates a brain and finds it again', async () => {
    t = await startTestServer()
    const home = (await server().client.setup.brain()).defaultPath
    const made = await server().client.setup.applyBrain({ action: 'create', path: home })
    expect(made.brain.mode).toBe('created')
    expect((await server().client.settings()).brainPath).toBe(made.brain.path)
    expect((await server().client.setup.brain()).status).toBe('found')
    await expect(
      server().client.setup.applyBrain({ action: 'create', path: made.brain.path }),
    ).rejects.toMatchObject({ status: 422 } satisfies Partial<AppApiError>)
  })
})
