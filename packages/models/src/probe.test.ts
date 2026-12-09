import {
  createFixedClock,
  ModelProfileSchema,
  SirusError,
  type ProbeTestId,
} from '@sirus/contracts'
import { describe, expect, it } from 'vitest'
import { probeModel, type ProbeOptions, type ProbeProgress } from './probe.js'
import { PROBE_VERSION } from './probe-version.js'
import { idealScript } from './testing/ideal-model.js'
import {
  createScriptedProvider,
  modelDetails,
  modelInfo,
  reply,
  type ScriptedOptions,
} from './testing/scripted-provider.js'

function options(patch: Partial<ScriptedOptions> = {}, extra: Partial<ProbeOptions> = {}) {
  const provider = createScriptedProvider({ script: idealScript, ...patch })
  const base: ProbeOptions = {
    provider,
    model: 'example:9b',
    numCtx: 16384,
    keepAlive: 86400,
    clock: createFixedClock(Date.parse('2026-12-09T00:00:00Z'), 50),
    ...extra,
  }
  return { provider, base }
}

describe('probeModel', () => {
  it('builds a valid profile for a perfect model', async () => {
    const { base, provider } = options({
      loaded: [
        {
          name: 'example:9b',
          digest: 'a1b2c3d4e5f60718293a4b5c6d7e8f90',
          sizeBytes: 6_670_000_000,
          vramBytes: 6_670_000_000,
          contextLength: 16384,
          expiresAt: '2027-01-01T00:00:00.000Z',
        },
      ],
    })
    const profile = await probeModel({ ...base, runtimeVersion: '0.40.21' })
    expect(ModelProfileSchema.safeParse(profile).success).toBe(true)
    expect(profile).toMatchObject({
      model: 'example:9b',
      callMode: 'native',
      nativeTools: true,
      argAccuracy: 1,
      callRestraint: true,
      parallelCalls: 'parallel',
      sequentialOk: true,
      jsonReliability: 1,
      jsonWithThinkOk: true,
      textModeOk: true,
      thinking: 'optional',
      vision: false,
      tier: 'small',
      toolBudget: 8,
      recommendedNumCtx: 16384,
      tokensPerSec: 30,
      coldLoadSec: 1.5,
      memoryGB: 6.67,
      tooSlow: false,
      runtimeId: 'scripted',
      runtimeKind: 'ollama',
      runtimeVersion: '0.40.21',
      probeVersion: PROBE_VERSION,
      editFormat: 'searchReplace',
    })
    expect(profile.tests.T10.pass).toBeNull()
    expect(provider.requests.length).toBeGreaterThan(30)
  })

  it('never exceeds numCtx or uses keepAlive 0, and only uses fake tools', async () => {
    const { base, provider } = options()
    await probeModel(base)
    for (const request of provider.requests) {
      expect(request.numCtx).toBe(16384)
      expect(request.keepAlive).toBe(86400)
      expect(request.model).toBe('example:9b')
      for (const tool of request.tools ?? []) {
        expect([
          'get_weather',
          'add',
          'search_docs',
          'read_file',
          'lookup_price',
          'convert_currency',
          'book_table',
          'open_vault',
        ]).toContain(tool.name)
      }
    }
  })

  it('runs T10 only when the model reports vision', async () => {
    const vision = modelDetails('example:9b', {
      capabilities: { tools: true, vision: true, thinking: true, embedding: false },
    })
    const { base } = options({ details: { 'example:9b': vision } })
    const profile = await probeModel(base)
    expect(profile.vision).toBe(true)
    expect(profile.tests.T10.pass).toBe(true)
    expect(profile.capabilitiesLabel).toContain('vision')
  })

  it('reports progress for every test in order', async () => {
    const events: ProbeProgress[] = []
    const { base } = options({}, { onProgress: (e) => events.push(e) })
    await probeModel(base)
    const ids = events.filter((e) => e.type === 'start').map((e) => e.testId)
    expect(ids).toEqual([
      'T0',
      'T1',
      'T2',
      'T3',
      'T4',
      'T5',
      'T6',
      'T7',
      'T8',
      'T9',
      'T10',
    ] satisfies ProbeTestId[])
    expect(events.filter((e) => e.type === 'done')).toHaveLength(11)
  })

  it('falls to json mode when the model cannot call natively', async () => {
    const { base } = options({
      script: (r) => (r.tools ? reply({ content: 'I would use a tool.' }) : idealScript(r)),
    })
    const profile = await probeModel(base)
    expect(profile.callMode).toBe('json')
    expect(profile.nativeTools).toBe(false)
    expect(profile.toolBudget).toBe(5)
  })

  it('degrades to chatOnly and records the notes when nothing works', async () => {
    const { base } = options({ script: () => reply({ content: 'hello' }) })
    const profile = await probeModel(base)
    expect(profile.callMode).toBe('chatOnly')
    expect(profile.maxUsefulCtx).toBe(1024)
    expect(profile.editFormat).toBe('wholeFile')
    expect(profile.notes.join(' ')).toContain('T9 found no usable context')
  })

  it('turns a crashing test into a failed result without stopping the probe', async () => {
    const { base } = options({
      script: (r, i) => {
        if (i === 0) throw new Error('boom')
        return idealScript(r)
      },
    })
    const profile = await probeModel(base)
    expect(profile.tests.T0.pass).toBe(false)
    expect(profile.tests.T1.pass).toBe(true)
  })

  it('stops the whole probe on a fatal provider error', async () => {
    const { base } = options({ script: () => new SirusError('provider_unreachable', 'down') })
    await expect(probeModel(base)).rejects.toMatchObject({ code: 'provider_unreachable' })
  })

  it('rejects keepAlive 0 before any call', async () => {
    const { base, provider } = options()
    await expect(probeModel({ ...base, keepAlive: 0 })).rejects.toMatchObject({
      code: 'validation',
    })
    expect(provider.requests).toHaveLength(0)
  })

  it('rejects a bad numCtx, a missing model and a numCtx above the model maximum', async () => {
    const { base } = options()
    await expect(probeModel({ ...base, numCtx: 0 })).rejects.toMatchObject({ code: 'validation' })
    await expect(probeModel({ ...base, model: 'nope:1b' })).rejects.toMatchObject({
      code: 'model_not_found',
    })
    await expect(probeModel({ ...base, numCtx: 300_000 })).rejects.toMatchObject({
      code: 'validation',
    })
  })

  it('tolerates loadedModels failing and uses a size tier from the listing', async () => {
    const { base, provider } = options({
      models: [modelInfo('example:9b', { sizeBytes: 30e9, parameterSize: '80B' })],
      details: { 'example:9b': modelDetails('example:9b', { parameterSize: '' }) },
    })
    const failing = { ...provider, loadedModels: () => Promise.reject(new Error('ps failed')) }
    const profile = await probeModel({ ...base, provider: failing })
    expect(profile.memoryGB).toBe(0)
    expect(profile.tier).toBe('large')
    expect(profile.runtimeVersion).toBe('unknown')
  })

  it('honours an abort signal', async () => {
    const controller = new AbortController()
    controller.abort()
    const { base } = options()
    await expect(probeModel({ ...base, signal: controller.signal })).rejects.toMatchObject({
      code: 'cancelled',
    })
  })
})
