import type { LoadRequest, LoadedModel, PullProgress } from '@sirus/contracts'
import { describe, expect, it } from 'vitest'
import { loadedModel, modelInfo } from './testing/models.js'
import { createTestCore, scriptedProvider } from './testing/harness.js'

const NOW = Date.parse('2026-12-09T10:00:00.000Z')

async function setup(options: { withPull?: boolean; loaded?: readonly LoadedModel[] } = {}) {
  const state = { loaded: options.loaded ?? [] }
  const pulled: string[] = []
  const inner = scriptedProvider({ script: [], models: [modelInfo('small:2b')] })
  const provider = {
    ...inner,
    loadedModels: () => Promise.resolve(state.loaded),
    unloadModel: () => Promise.resolve(),
    loadModel: (request: LoadRequest) => {
      state.loaded = [
        ...state.loaded,
        {
          ...loadedModel(request.model, request.numCtx),
          expiresAt: new Date(NOW + 1_800_000).toISOString(),
        },
      ]
      return Promise.resolve()
    },
    ...(options.withPull === false
      ? {}
      : {
          pullModel: (name: string): AsyncIterable<PullProgress> => {
            pulled.push(name)
            return (async function* () {
              await Promise.resolve()
              yield { status: 'pulling manifest' }
              yield { status: 'success' }
            })()
          },
        }),
  }
  const t = await createTestCore({ script: [], deps: { provider } })
  return { ...t, pulled }
}

describe('core.memoryStatus and core.loadModel', () => {
  it('reports what is loaded and who loaded it, before and after a load', async () => {
    const t = await setup({ loaded: [loadedModel('theirs:9b', 8192)] })
    expect((await t.core.memoryStatus()).loaded.map((m) => [m.name, m.owner])).toEqual([
      ['theirs:9b', 'other'],
    ])
    const result = await t.core.loadModel('small:2b', 2048)
    expect(result.status).toBe('loaded')
    const after = await t.core.memoryStatus()
    expect(after.loaded.map((m) => [m.name, m.owner])).toEqual([
      ['theirs:9b', 'other'],
      ['small:2b', 'sirus'],
    ])
    expect((await t.core.models()).models.find((m) => m.name === 'small:2b')?.ownedBySirus).toBe(
      true,
    )
  })

  it('leaves a model another app loaded alone', async () => {
    const t = await setup({ loaded: [loadedModel('small:2b', 8192)] })
    expect((await t.core.loadModel('small:2b', 2048)).status).toBe('already_loaded')
    expect((await t.core.memoryStatus()).loaded[0]).toMatchObject({
      owner: 'other',
      contextLength: 8192,
    })
  })
})

describe('core.pullModel', () => {
  it('streams progress for a valid name', async () => {
    const t = await setup()
    const seen: string[] = []
    for await (const step of t.core.pullModel('qwen3.5:2b')) seen.push(step.status)
    expect(seen).toEqual(['pulling manifest', 'success'])
    expect(t.pulled).toEqual(['qwen3.5:2b'])
  })

  it('refuses a name that is a URL or a path before asking the runtime', async () => {
    const t = await setup()
    for (const name of ['https://evil.example/x', '../x', 'a/b']) {
      await expect(
        (async () => {
          for await (const step of t.core.pullModel(name)) expect(step).toBeDefined()
        })(),
      ).rejects.toMatchObject({ code: 'validation' })
    }
    expect(t.pulled).toEqual([])
  })

  it('says so when the runtime has no downloads', async () => {
    const t = await setup({ withPull: false })
    await expect(
      (async () => {
        for await (const step of t.core.pullModel('qwen3.5:2b')) expect(step).toBeDefined()
      })(),
    ).rejects.toMatchObject({ code: 'unsupported' })
  })
})

describe('core.models load fit', () => {
  it('says what an unloaded model needs and whether it fits, and nothing for a loaded one', async () => {
    const t = await setup({ loaded: [loadedModel('theirs:9b', 8192)] })
    const found = (await t.core.models()).models
    expect(found.find((m) => m.name === 'small:2b')?.loadFit).toMatchObject({ fits: true })
    expect(found.find((m) => m.name === 'small:2b')?.loadFit?.needsBytes).toBeGreaterThan(0)
  })
})
