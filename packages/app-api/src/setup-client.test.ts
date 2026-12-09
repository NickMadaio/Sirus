import { describe, expect, it } from 'vitest'
import { createAppClient } from './client.js'
import { fakeFetch } from './fixtures.js'
import { ROUTES } from './routes.js'
import { SettingsSchema } from './schemas.js'
import { SetupStatusSchema } from './setup-schemas.js'

const base = { baseUrl: 'http://127.0.0.1:9', token: 'tok' }
const status = {
  firstRunNeeded: true,
  completedSteps: [],
  tryIt: { question: 'Why is the sky blue?' },
}

describe('setup client', () => {
  it('calls each read with its path and query', async () => {
    const { fetch, calls } = fakeFetch(200, status)
    const { setup } = createAppClient({ ...base, fetch })
    await setup.status()
    await setup.completeStep('brain')
    await setup.finish()
    expect(calls.map((c) => `${c.init.method ?? ''} ${c.url.replace(base.baseUrl, '')}`)).toEqual([
      'GET /api/setup',
      'POST /api/setup/steps/brain/complete',
      'POST /api/setup/finish',
    ])
  })

  it('sends brain scan and search url as query values, and bodies as JSON', async () => {
    const { fetch, calls } = fakeFetch(200, {})
    const { setup } = createAppClient({ ...base, fetch })
    await setup.brain(true).catch(() => undefined)
    await setup.brain().catch(() => undefined)
    await setup.search('http://localhost:8888').catch(() => undefined)
    await setup.applyAccounts({ socialX: true }).catch(() => undefined)
    expect(calls[0]?.url).toContain('/api/setup/brain?scan=1')
    expect(calls[1]?.url).toContain('scan=0')
    expect(calls[2]?.url).toContain('/api/setup/search?url=http%3A%2F%2Flocalhost%3A8888')
    expect(JSON.parse(calls[3]?.init.body as string)).toEqual({ socialX: true })
  })

  it('refuses a bad body before sending', async () => {
    const { fetch, calls } = fakeFetch(200, {})
    const { setup } = createAppClient({ ...base, fetch })
    await expect(setup.applyBrain({ action: 'delete', path: '/x' } as never)).rejects.toThrow()
    expect(calls).toHaveLength(0)
  })

  it('rejects a reply that breaks the contract', async () => {
    const { fetch } = fakeFetch(200, { firstRunNeeded: 'yes' })
    await expect(createAppClient({ ...base, fetch }).setup.status()).rejects.toMatchObject({
      code: 'invalid_response',
    })
  })
})

describe('setup schemas', () => {
  it('keeps the setup record optional in settings, and secret-free', () => {
    const settings = {
      runtime: { kind: 'ollama', baseUrl: 'http://127.0.0.1:11434' },
      orchestrator: false,
      search: { ddgs: true },
      shortcut: 'Control+Option+Space',
      workspaceRoots: [],
    }
    expect(SettingsSchema.safeParse(settings).success).toBe(true)
    const withSetup = SettingsSchema.parse({
      ...settings,
      setup: { completedSteps: ['models'], apiKey: 'sk-should-not-survive' },
    })
    expect(JSON.stringify(withSetup)).not.toContain('sk-should')
  })

  it('mounts every setup route under /api/setup with a method', () => {
    const names = Object.keys(ROUTES).filter((name) => name.startsWith('setup'))
    expect(names.length).toBe(14)
    for (const name of names) {
      expect(ROUTES[name as keyof typeof ROUTES].path.startsWith('/api/setup')).toBe(true)
    }
    expect(SetupStatusSchema.safeParse(status).success).toBe(true)
  })
})
