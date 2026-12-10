import { describe, expect, it } from 'vitest'
import type { Settings } from '@sirus/app-api'
import { createOrchestratorService } from './orchestrator-service.js'

const GIB = 1024 ** 3
const base: Settings = {
  runtime: { kind: 'ollama', baseUrl: 'http://127.0.0.1:11434' },
  search: { ddgs: true },
  shortcut: 'Control+Option+Space',
  workspaceRoots: [],
}

type Fetch = (url: string) => Promise<Response>

function serviceWith(settings: Settings, installed: readonly string[], fetch?: Fetch) {
  const names = installed.map((name) => ({ name }))
  return createOrchestratorService({
    core: { models: () => Promise.resolve({ models: names, errors: [] } as never) },
    settingsStore: { load: () => Promise.resolve(settings) },
    totalMemBytes: 16 * GIB,
    ...(fetch === undefined ? {} : { fetch }),
  })
}

const answer = (name: string) => ({
  type: 'choice',
  choice: name,
  probabilities: { [name]: 1, other: 0 },
  confidence: 0.9,
})

describe('the orchestrator service', () => {
  it('is on by default only once the decision model is installed', async () => {
    expect(await serviceWith(base, []).info()).toMatchObject({
      enabled: false,
      installed: false,
      model: 'tev1:0.8b',
      supported: true,
    })
    expect(await serviceWith(base, ['tev1:0.8b']).info()).toMatchObject({
      enabled: true,
      installed: true,
    })
  })

  it("follows the user's switch, and their choice of model", async () => {
    const off = await serviceWith({ ...base, orchestrator: false }, ['tev1:0.8b']).info()
    expect(off.enabled).toBe(false)
    const on = await serviceWith({ ...base, orchestrator: true }, []).info()
    expect(on.enabled).toBe(true)
    const chosen = await serviceWith({ ...base, decisionModel: 'nimble' }, ['nimble']).info()
    expect(chosen).toMatchObject({ model: 'nimble', approxMb: 0, installed: true })
  })

  it('is unsupported on a runtime that is not Ollama', async () => {
    const info = await serviceWith(
      { ...base, runtime: { kind: 'openai-compatible', baseUrl: 'http://127.0.0.1:1234' } },
      ['tev1:0.8b'],
    ).info()
    expect(info).toMatchObject({ supported: false, enabled: false, installed: false })
  })

  it('tests with one sample decision through the runtime', async () => {
    const seen: string[] = []
    const fetch: Fetch = (url) => {
      seen.push(url)
      const answers = {
        skill: answer('research'),
        model: answer('standard'),
        clarify: {
          type: 'score',
          score: 0.1,
          probabilities: { '0': 0.9, '1': 0.1 },
          confidence: 0.8,
        },
      }
      return Promise.resolve(new Response(JSON.stringify({ model: 'tev1:0.8b', answers })))
    }
    const result = await serviceWith(base, ['tev1:0.8b'], fetch).test()
    expect(seen[0]).toBe('http://127.0.0.1:11434/v1/systemone')
    expect(result).toMatchObject({ ok: true, skill: { choice: 'research' }, clarify: false })
  })

  it('says why a test cannot run or failed, without throwing', async () => {
    const missing = await serviceWith(base, []).test()
    expect(!missing.ok && missing.error).toMatch(/not installed/)
    const failing: Fetch = () => Promise.reject(new TypeError('fetch failed'))
    const down = await serviceWith(base, ['tev1:0.8b'], failing).test()
    expect(!down.ok && down.error).toMatch(/could not be reached/)
    const other = await serviceWith(
      { ...base, runtime: { kind: 'openai-compatible', baseUrl: 'http://x' } },
      ['tev1:0.8b'],
    ).test()
    expect(other.ok).toBe(false)
  })
})
