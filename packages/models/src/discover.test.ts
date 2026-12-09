import { SirusError } from '@sirus/contracts'
import { describe, expect, it } from 'vitest'
import { discoverModels } from './discover.js'
import {
  createScriptedProvider,
  modelDetails,
  modelInfo,
  reply,
} from './testing/scripted-provider.js'

const script = () => reply()

describe('discoverModels', () => {
  it('lists models with their details', async () => {
    const provider = createScriptedProvider({
      script,
      models: [modelInfo('a:1b'), modelInfo('b:2b')],
    })
    const found = await discoverModels(provider)
    expect(found.models.map((m) => m.info.name)).toEqual(['a:1b', 'b:2b'])
    expect(found.models.every((m) => m.usableForChat)).toBe(true)
    expect(found.errors).toEqual([])
  })

  it('lists embedding-only models but marks them not usable for chat', async () => {
    const embed = modelDetails('embed:1', {
      capabilities: { tools: false, vision: false, thinking: false, embedding: true },
    })
    const provider = createScriptedProvider({
      script,
      models: [modelInfo('embed:1'), modelInfo('chat:1')],
      details: { 'embed:1': embed },
    })
    const found = await discoverModels(provider)
    expect(found.models.map((m) => [m.info.name, m.usableForChat])).toEqual([
      ['embed:1', false],
      ['chat:1', true],
    ])
  })

  it('records an error entry for a model whose details fail, and carries on', async () => {
    const provider = createScriptedProvider({
      script,
      models: [modelInfo('hf.co/odd/model:Q4'), modelInfo('ok:1b')],
      details: { 'hf.co/odd/model:Q4': new SirusError('model_not_found', 'gone') },
    })
    const found = await discoverModels(provider)
    expect(found.models.map((m) => m.info.name)).toEqual(['ok:1b'])
    expect(found.errors).toEqual([
      { name: 'hf.co/odd/model:Q4', code: 'model_not_found', message: 'gone' },
    ])
  })

  it('records a validation error for malformed details', async () => {
    const bad = { name: 'x' } as unknown as ReturnType<typeof modelDetails>
    const provider = createScriptedProvider({
      script,
      models: [modelInfo('x:1')],
      details: { 'x:1': bad },
    })
    const found = await discoverModels(provider)
    expect(found.errors[0]).toMatchObject({ name: 'x:1', code: 'validation' })
  })

  it('records a non-Error rejection as an error entry', async () => {
    const provider = createScriptedProvider({
      script,
      models: [modelInfo('x:1')],
      details: { 'x:1': new Error('weird') },
    })
    expect((await discoverModels(provider)).errors[0]).toMatchObject({
      code: 'validation',
      message: 'weird',
    })
  })

  it('throws when the list call itself fails', async () => {
    const provider = createScriptedProvider({
      script,
      listError: new SirusError('provider_unreachable', 'down'),
    })
    await expect(discoverModels(provider)).rejects.toMatchObject({ code: 'provider_unreachable' })
  })

  it('rethrows when aborted mid-way', async () => {
    const controller = new AbortController()
    const provider = createScriptedProvider({
      script,
      models: [modelInfo('x:1')],
      details: { 'x:1': new Error('aborted') },
    })
    controller.abort()
    await expect(discoverModels(provider, controller.signal)).rejects.toBeInstanceOf(SirusError)
  })
})

describe('discoverModels concurrency', () => {
  const many = Array.from({ length: 17 }, (_, i) => modelInfo(`m${String(i)}:1b`))

  it('reads at most four models at a time, and keeps the listed order', async () => {
    const base = createScriptedProvider({ script, models: many })
    let inFlight = 0
    let peak = 0
    const provider = {
      ...base,
      showModel: async (name: string, signal?: AbortSignal) => {
        inFlight += 1
        peak = Math.max(peak, inFlight)
        await new Promise((resolve) => setTimeout(resolve, 1))
        inFlight -= 1
        return base.showModel(name, signal)
      },
    }
    const found = await discoverModels(provider)
    expect(peak).toBe(4)
    expect(found.models.map((m) => m.info.name)).toEqual(many.map((m) => m.name))
  })
})
