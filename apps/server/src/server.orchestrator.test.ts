import { afterEach, describe, expect, it } from 'vitest'
import { startTestServer, type TestServer } from './testing/harness.js'

let t: TestServer | undefined
afterEach(async () => {
  await t?.stop()
  t = undefined
})

describe('the orchestrator routes', () => {
  it('says which decision model, and that it is not installed yet', async () => {
    t = await startTestServer()
    const info = await t.client.orchestrator()
    expect(info.model).toMatch(/^tev1:/)
    expect(info).toMatchObject({
      installed: false,
      enabled: false,
      supported: true,
    })
  })

  it('a test of a model that is not installed is an answer, not an error', async () => {
    t = await startTestServer()
    const result = await t.client.testOrchestrator()
    expect(result.ok).toBe(false)
  })

  it('turns on by itself when the decision model is there, and off when the user says so', async () => {
    t = await startTestServer()
    const { model } = await t.client.orchestrator()
    t.core.setModels({
      models: [
        {
          name: model,
          digest: 'd',
          sizeBytes: 1,
          capabilities: [],
          loaded: null,
          profile: null,
        } as never,
      ],
      errors: [],
    })
    expect((await t.client.orchestrator()).enabled).toBe(true)
    const settings = await t.client.settings()
    await t.client.putSettings({ ...settings, orchestrator: false })
    expect((await t.client.orchestrator()).enabled).toBe(false)
  })
})
