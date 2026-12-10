import { createOwnership } from '@sirus/models'
import type { LoadedModel, ModelProvider } from '@sirus/contracts'
import { describe, expect, it } from 'vitest'
import { memoryStatus } from './memory-status.js'
import { loadedModel } from './testing/models.js'

const GIB = 1024 ** 3
const NOW = Date.parse('2026-12-09T10:00:00.000Z')

function provider(loaded: readonly LoadedModel[], kind: 'ollama' | 'openai-compatible' = 'ollama') {
  return { kind, loadedModels: () => Promise.resolve(loaded) } as unknown as ModelProvider
}

const base = {
  totalMemBytes: 36 * GIB,
  availableMemBytes: () => Promise.resolve(10 * GIB),
  nowMs: NOW,
}

describe('memoryStatus', () => {
  it('reports total, available, the GPU budget and the margin', async () => {
    const status = await memoryStatus({
      ...base,
      provider: provider([]),
      ownership: createOwnership(),
    })
    expect(status).toMatchObject({
      totalBytes: 36 * GIB,
      availableBytes: 10 * GIB,
      gpuBudgetBytes: 24 * GIB,
      marginBytes: 1.5 * GIB,
      sirusBytes: 0,
      otherBytes: 0,
      loaded: [],
    })
  })

  it("calls every loaded model another app's unless SIRUS owns it", async () => {
    const ownership = createOwnership()
    const mine = {
      ...loadedModel('mine:2b', 4096),
      expiresAt: new Date(NOW + 600_000).toISOString(),
    }
    const theirs = loadedModel('theirs:9b', 8192)
    ownership.observe([], NOW)
    ownership.recordLoad('mine:2b', 4096, NOW)
    ownership.requestSent('mine:2b', [], NOW, 1800)
    ownership.requestStreaming('mine:2b', [mine], NOW)
    ownership.requestEnded('mine:2b', NOW)
    const status = await memoryStatus({ ...base, provider: provider([mine, theirs]), ownership })
    expect(status.loaded.map((m) => [m.name, m.owner])).toEqual([
      ['mine:2b', 'sirus'],
      ['theirs:9b', 'other'],
    ])
    expect(status.sirusBytes).toBe(mine.sizeBytes)
    expect(status.otherBytes).toBe(theirs.sizeBytes)
  })

  it('lists nothing for a runtime that keeps nothing resident', async () => {
    const status = await memoryStatus({
      ...base,
      provider: provider([loadedModel('x', 1)], 'openai-compatible'),
      ownership: createOwnership(),
    })
    expect(status.loaded).toEqual([])
  })
})
