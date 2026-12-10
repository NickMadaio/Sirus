import { SETUP_STEPS, SetupModelsSchema, SetupStatusSchema } from '@sirus/app-api'
import { describe, expect, it } from 'vitest'
import { createMockSetup } from './mock-setup.js'

const at = () => Date.parse('2026-12-09T10:00:00.000Z')

describe('mock setup', () => {
  it('is finished by default so the home view shows', async () => {
    const setup = createMockSetup('done', at)
    expect((await setup.status()).firstRunNeeded).toBe(false)
  })

  it('answers with the same shapes as the real routes', async () => {
    const setup = createMockSetup('fresh', at)
    expect(SetupStatusSchema.safeParse(await setup.status()).success).toBe(true)
    expect(SetupModelsSchema.safeParse(await setup.models()).success).toBe(true)
    expect(
      SetupModelsSchema.safeParse(await createMockSetup('no-runtime', at).models()).success,
    ).toBe(true)
    expect(
      SetupModelsSchema.safeParse(await createMockSetup('no-models', at).models()).success,
    ).toBe(true)
  })

  it('records steps in order and finishes', async () => {
    const setup = createMockSetup('fresh', at)
    await setup.completeStep('search')
    await setup.completeStep('models')
    expect((await setup.status()).completedSteps).toEqual(['models', 'search'])
    const done = await setup.finish()
    expect(done.firstRunNeeded).toBe(false)
    expect(done.completedSteps).toEqual([...SETUP_STEPS])
    await expect(setup.completeStep('nope' as never)).rejects.toThrow()
  })

  it('asks before loading a model and probes loaded ones on its own', async () => {
    const setup = createMockSetup('fresh', at)
    expect((await setup.probe()).started).toEqual(['qwen3:32b', 'llama3.2:3b'])
    expect((await setup.probe({ model: 'gemma3:12b' })).status).toBe('needs_consent')
    expect((await setup.probe({ model: 'gemma3:12b', allowLoad: true })).status).toBe('started')
    expect((await setup.probe({ model: 'nope' })).status).toBe('refused')
    const probed = (await setup.models()).models.filter((m) => m.probe === 'probed')
    expect(probed.map((m) => m.name)).toEqual(['qwen3:32b', 'llama3.2:3b', 'gemma3:12b'])
  })

  it('remembers the brain, search and account choices', async () => {
    const setup = createMockSetup('fresh', at)
    const first = await setup.brain()
    expect(first.status).toBe('choose')
    expect(first.candidates.map((item) => item.name)).toEqual(["Atlas's brain", 'Notes'])
    await setup.applyBrain({ action: 'create', path: '~/Brain' })
    expect((await setup.brain()).brain?.path).toBe('~/Brain')
    await setup.applySearch({ searxngUrl: 'http://127.0.0.1:8888', ddgs: false })
    expect((await setup.search()).current).toEqual({
      searxngUrl: 'http://127.0.0.1:8888',
      ddgs: false,
    })
    expect((await setup.applyAccounts({ socialX: true })).x.enabled).toBe(true)
    expect((await setup.checkPermissions()).status).toBe('unavailable')
  })
})
