import { describe, expect, it } from 'vitest'
import { SirusCoreConfigSchema } from './config.js'
import { decisionDeps } from './decision-wiring.js'

const base = {
  runtime: { kind: 'ollama', baseUrl: 'http://127.0.0.1:11434' },
  dataDir: '/tmp/sirus-data',
  workspaceRoots: ['/tmp/work'],
} as const

describe('decisionDeps', () => {
  it('is absent without a decision setting', () => {
    expect(decisionDeps(SirusCoreConfigSchema.parse(base), undefined)).toBeUndefined()
  })

  it('is absent on a runtime that cannot answer the decision contract', () => {
    const config = SirusCoreConfigSchema.parse({
      ...base,
      runtime: { kind: 'openai-compatible', baseUrl: 'http://127.0.0.1:1234' },
      decision: { model: 'tev1:0.8b' },
    })
    expect(decisionDeps(config, undefined)).toBeUndefined()
  })

  it('fills in the budget, shuffling and the keep-alive', () => {
    const config = SirusCoreConfigSchema.parse({ ...base, decision: { model: 'tev1:0.8b' } })
    expect(decisionDeps(config, undefined)).toMatchObject({
      model: 'tev1:0.8b',
      timeoutMs: 1500,
      shuffle: true,
      keepAlive: 1800,
    })
  })

  it('sends the call through the given fetch', async () => {
    const seen: string[] = []
    const config = SirusCoreConfigSchema.parse({ ...base, decision: { model: 'tev1:0.8b' } })
    const deps = decisionDeps(config, (url) => {
      seen.push(url)
      return Promise.resolve(new Response('{}', { status: 404 }))
    })
    await deps?.backend
      .decide({ model: 'm', state: 's', questions: { q: { type: 'noul', instructions: 'i' } } })
      .catch(() => undefined)
    expect(seen).toEqual(['http://127.0.0.1:11434/v1/systemone'])
  })
})

describe('the decision model name', () => {
  it('must be a local name[:tag]: no cloud tag, no URL', () => {
    for (const model of ['tev1:cloud', 'x:120b-cloud', 'https://x.test/m', 'a/b']) {
      expect(SirusCoreConfigSchema.safeParse({ ...base, decision: { model } }).success).toBe(false)
    }
  })
})
