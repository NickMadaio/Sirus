import { describe, expect, it } from 'vitest'
import type { Settings } from '@sirus/app-api'
import type { WarmState } from '@sirus/runtime'
import { createOrchestratorService } from './orchestrator-service.js'

const base: Settings = {
  runtime: { kind: 'ollama', baseUrl: 'http://127.0.0.1:11434' },
  search: { ddgs: true },
  shortcut: 'Control+Option+Space',
  workspaceRoots: [],
}

type Fetch = (url: string) => Promise<Response>

function serviceWith(
  settings: Settings,
  installed: readonly string[],
  fetch?: Fetch,
  warm: WarmState = { kind: 'ready' },
) {
  const names = installed.map((name) => ({ name }))
  return createOrchestratorService({
    core: {
      models: () => Promise.resolve({ models: names, errors: [] } as never),
      decisionStatus: () => warm,
      warmDecisionModel: () => Promise.resolve(warm),
    },
    settingsStore: { load: () => Promise.resolve(settings) },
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
        clarify: { type: 'noul', noul: 0.1 },
      }
      return Promise.resolve(new Response(JSON.stringify({ model: 'tev1:0.8b', answers })))
    }
    const result = await serviceWith(base, ['tev1:0.8b'], fetch).test()
    expect(seen).toContain('http://127.0.0.1:11434/v1/systemone')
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

  it('offers only the 0.8b (no choices), and honours a hand-set override', async () => {
    const info = await serviceWith(base, []).info()
    expect(info.model).toBe('tev1:0.8b')
    expect(info).not.toHaveProperty('choices')
    const own = await serviceWith({ ...base, decisionModel: 'tev1:4b' }, ['tev1:4b']).info()
    expect(own).toMatchObject({ model: 'tev1:4b', approxMb: 0 })
  })

  it('never uses a cloud model, even from a hand-edited settings file', async () => {
    const info = await serviceWith({ ...base, decisionModel: 'tev1:cloud' }, []).info()
    expect(info.model).toBe('tev1:0.8b')
  })

  it('says why an installed model is not running (no room), and that Ollama is too old', async () => {
    const full = await serviceWith(base, ['tev1:0.8b'], undefined, {
      kind: 'wont_fit',
      message: 'There is not enough free memory for tev1:0.8b.',
    }).info()
    expect(full.note).toBe('There is not enough free memory for tev1:0.8b.')
    const old: Fetch = () => Promise.resolve(new Response(JSON.stringify({ version: '0.34.0' })))
    const info = await serviceWith(base, ['tev1:0.8b'], old).info()
    expect(info).toMatchObject({ needsNewerOllama: true, enabled: false })
    expect(info.note).toMatch(/0\.35/)
    // The user's own switch still stands.
    const forced = await serviceWith({ ...base, orchestrator: true }, ['tev1:0.8b'], old).info()
    expect(forced.enabled).toBe(true)
  })

  it('refuses a model the runtime lists as hosted elsewhere', async () => {
    const remote: WarmState = { kind: 'remote', message: 'tev1:0.8b runs in the cloud.' }
    const info = await serviceWith(base, ['tev1:0.8b'], undefined, remote).info()
    expect(info).toMatchObject({
      installed: false,
      enabled: false,
      note: 'tev1:0.8b runs in the cloud.',
    })
  })

  it('tests through the same warm-up as a turn, and stops there when it fails', async () => {
    const wontFit: WarmState = { kind: 'wont_fit', message: 'No room for tev1:0.8b.' }
    const seen: string[] = []
    const fetch: Fetch = (url) => {
      seen.push(url)
      return Promise.reject(new Error('should not be called'))
    }
    const result = await serviceWith(base, ['tev1:0.8b'], fetch, wontFit).test()
    expect(result).toEqual({ ok: false, error: 'No room for tev1:0.8b.' })
    expect(seen.filter((url) => url.endsWith('/v1/systemone'))).toEqual([])
  })

  it('stops waiting when the test is cancelled', async () => {
    const service = createOrchestratorService({
      core: {
        models: () => Promise.resolve({ models: [{ name: 'tev1:0.8b' }], errors: [] } as never),
        decisionStatus: () => ({ kind: 'warming' }),
        warmDecisionModel: () => new Promise(() => undefined),
      },
      settingsStore: { load: () => Promise.resolve(base) },
    })
    const controller = new AbortController()
    const pending = service.test(controller.signal)
    controller.abort()
    const result = await pending
    expect(!result.ok && result.error).toMatch(/cancelled/)
  })
})
