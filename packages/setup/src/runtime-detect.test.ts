import { describe, expect, it } from 'vitest'
import { detectRuntimes } from './runtime-detect.js'
import { baseSettings, routedFetch } from './testing/fakes.js'

const OLLAMA = 'http://127.0.0.1:11434'

describe('detectRuntimes', () => {
  it('reports every runtime as not found when nothing answers', async () => {
    const found = await detectRuntimes(routedFetch({}), baseSettings)
    expect(found.map((r) => [r.kind, r.reachable])).toEqual([
      ['ollama', false],
      ['llama-server', false],
      ['lm-studio', false],
    ])
  })

  it('reads the Ollama version and model count', async () => {
    const fetch = routedFetch({
      [`${OLLAMA}/api/version`]: { version: '0.9.1' },
      [`${OLLAMA}/api/tags`]: { models: [{ name: 'a' }, { name: 'b' }] },
    })
    const [ollama] = await detectRuntimes(fetch, baseSettings)
    expect(ollama).toMatchObject({
      kind: 'ollama',
      reachable: true,
      version: '0.9.1',
      modelCount: 2,
      selected: true,
    })
  })

  it('needs both /health and /v1/models for llama-server', async () => {
    const models = { data: [{ id: 'x' }] }
    const onlyModels = routedFetch({ 'http://127.0.0.1:8080/v1/models': models })
    expect((await detectRuntimes(onlyModels, baseSettings))[1]?.reachable).toBe(false)
    const both = routedFetch({
      'http://127.0.0.1:8080/v1/models': models,
      'http://127.0.0.1:8080/health': { status: 'ok' },
    })
    expect((await detectRuntimes(both, baseSettings))[1]).toMatchObject({
      reachable: true,
      modelCount: 1,
    })
  })

  it('finds LM Studio from /v1/models and marks the runtime SIRUS is set to use', async () => {
    const fetch = routedFetch({ 'http://127.0.0.1:1234/v1/models': { data: [] } })
    const settings = {
      ...baseSettings,
      runtime: { kind: 'openai-compatible' as const, baseUrl: 'http://127.0.0.1:1234/' },
    }
    const found = await detectRuntimes(fetch, settings)
    expect(found[2]).toMatchObject({ kind: 'lm-studio', reachable: true, selected: true })
    expect(found[0]?.selected).toBe(false)
  })

  it('looks for Ollama where the saved settings say it is (for OLLAMA_HOST)', async () => {
    const fetch = routedFetch({ 'http://127.0.0.1:9999/api/version': { version: '1' } })
    const settings = {
      ...baseSettings,
      runtime: { kind: 'ollama' as const, baseUrl: 'http://127.0.0.1:9999' },
    }
    const [ollama] = await detectRuntimes(fetch, settings)
    expect(ollama).toMatchObject({ baseUrl: 'http://127.0.0.1:9999', reachable: true })
  })

  it('ignores answers that are not what the runtime would say', async () => {
    const fetch = routedFetch({
      [`${OLLAMA}/api/version`]: { nope: true },
      [`${OLLAMA}/api/tags`]: 500,
    })
    expect((await detectRuntimes(fetch, baseSettings))[0]?.reachable).toBe(false)
  })
})
