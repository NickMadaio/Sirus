import type { ModelDetails, ModelProvider } from '@sirus/contracts'
import type { ProfileStore } from '@sirus/models'
import { describe, expect, it } from 'vitest'
import { resolveTarget, type TargetInput } from './target.js'
import { details, loadedModel, modelInfo } from './testing/models.js'

function input(
  detailsFor: Partial<ModelDetails>,
  loaded: ReturnType<typeof loadedModel>[] = [],
  extra: Partial<TargetInput> = {},
): TargetInput {
  const provider = {
    id: 'fake',
    kind: 'ollama',
    listModels: () =>
      Promise.resolve([modelInfo('m:27b', { parameterSize: '27B', sizeBytes: 17e9 })]),
    loadedModels: () => Promise.resolve(loaded),
    showModel: (name: string) => Promise.resolve(details(name, detailsFor)),
  } as unknown as ModelProvider
  return {
    provider,
    profiles: { readFresh: () => Promise.resolve(undefined) } as unknown as ProfileStore,
    defaultModel: undefined,
    allowLoad: true,
    keepAliveSeconds: 300,
    nowMs: 0,
    totalMemBytes: 128 * 1024 ** 3,
    model: 'm:27b',
    numCtx: undefined,
    ...extra,
  }
}

describe('the context a target gets', () => {
  it('never asks for more than the model was trained for (Ollama would clamp it)', async () => {
    const target = await resolveTarget(input({ maxContext: 4096 }))
    expect(target.numCtx).toBe(4096)
    expect(target.maxContext).toBe(4096)
  })

  it('caps a context the caller asked for the same way', async () => {
    const target = await resolveTarget(input({ maxContext: 8192 }, [], { numCtx: 65_536 }))
    expect(target.numCtx).toBe(8192)
  })

  it('leaves a model with plenty of context at its tier default', async () => {
    const target = await resolveTarget(input({ maxContext: 262_144 }))
    expect(target.numCtx).toBe(65_536)
  })

  it('reports the context a loaded model really has, not what a turn would like', async () => {
    const target = await resolveTarget(
      input({ maxContext: 262_144 }, [loadedModel('m:27b', 4096)], { allowLoad: false }),
    )
    expect(target.numCtx).toBe(4096)
  })
})
