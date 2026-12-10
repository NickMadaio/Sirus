import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { sampleProfile } from '@sirus/contracts/testing'
import type { ProbeOptions } from '@sirus/models'
import { PROBE_VERSION, createProfileStore } from '@sirus/models'
import { dataDirs } from '@sirus/runtime'
import { describe, expect, it } from 'vitest'
import { createSetupService } from './service.js'
import {
  digestOf,
  GIB,
  fakeProvider,
  loadedModel,
  modelInfo,
  routedFetch,
  testDeps,
} from './testing/fakes.js'

const OLLAMA = 'http://127.0.0.1:11434'
const up = {
  [`${OLLAMA}/api/version`]: { version: '0.9.1' },
  [`${OLLAMA}/api/tags`]: { models: [] },
}

function probeStub() {
  const seen: ProbeOptions[] = []
  const probe = (options: ProbeOptions) => {
    seen.push(options)
    options.onProgress?.({ type: 'start', testId: 'T0' })
    return Promise.resolve(
      sampleProfile({
        model: options.model,
        digest: digestOf(options.model),
        probeVersion: PROBE_VERSION,
      }),
    )
  }
  return { probe, seen }
}

describe('setup service: status and steps', () => {
  it('starts needing a first run, records steps, and finishes', async () => {
    const service = createSetupService(testDeps())
    expect((await service.status()).firstRunNeeded).toBe(true)
    await service.completeStep('models')
    const after = await service.completeStep('search')
    expect(after.completedSteps).toEqual(['models', 'search'])
    const done = await service.finish()
    expect(done.firstRunNeeded).toBe(false)
    expect(done.completedAt).toBe('2026-12-09T10:00:00.000Z')
  })

  it('refuses a step that does not exist', async () => {
    const service = createSetupService(testDeps())
    await expect(service.completeStep('banana')).rejects.toThrow(/not a setup step/)
  })
})

describe('setup service: models', () => {
  it('explains how to install Ollama when no runtime answers', async () => {
    const service = createSetupService(
      testDeps({ createProvider: () => fakeProvider({ unreachable: true }) }),
    )
    const result = await service.models()
    expect(result.install?.url).toBe('https://ollama.com/download')
    expect(result.models).toEqual([])
    expect(result.starterSet).toBeUndefined()
  })

  it('suggests an example starter set, sized from memory, when there are no models', async () => {
    const service = createSetupService(
      testDeps({ fetch: routedFetch(up), totalMemBytes: 16 * GIB }),
    )
    const result = await service.models()
    expect(result.install).toBeUndefined()
    expect(result.starterSet?.memoryGb).toBe(16)
    expect(result.starterSet?.label.toLowerCase()).toContain('example')
  })

  it('offers the faster MLX builds on an Apple-silicon Mac with 32 GB, and GGUF elsewhere', async () => {
    const names = async (platform: NodeJS.Platform, arch: string, gb: number, version: string) =>
      (
        await createSetupService(
          testDeps({
            fetch: routedFetch({ ...up, [`${OLLAMA}/api/version`]: { version } }),
            platform,
            arch,
            totalMemBytes: gb * GIB,
          }),
        ).models()
      ).starterSet?.models.map((m) => m.name) ?? []
    expect(await names('darwin', 'arm64', 32, '0.40.21')).toContain('qwen3.5:9b-nvfp4')
    expect(await names('darwin', 'arm64', 32, '0.9.1')).toContain('qwen3.5:9b')
    expect(await names('darwin', 'arm64', 16, '0.40.21')).toContain('qwen3.5:9b')
    expect(await names('darwin', 'x64', 32, '0.40.21')).toContain('qwen3.5:9b')
    expect(await names('win32', 'arm64', 32, '0.40.21')).toContain('qwen3.5:9b')
  })

  it('has no built-in model: nothing named in the answer but suggestions and the orchestrator', async () => {
    const result = await createSetupService(
      testDeps({ fetch: routedFetch(up), totalMemBytes: 16 * GIB }),
    ).models()
    expect(Object.keys(result)).not.toContain('builtin')
  })

  it('keeps suggesting models after some are installed, marking the installed ones', async () => {
    const result = await createSetupService(
      testDeps({
        fetch: routedFetch(up),
        totalMemBytes: 16 * GIB,
        createProvider: () =>
          fakeProvider({ models: [modelInfo('qwen3.5:4b')], loaded: [loadedModel('qwen3.5:4b')] }),
      }),
    ).models()
    const four = result.starterSet?.models.find((m) => m.name === 'qwen3.5:4b')
    expect(four?.installed).toBe(true)
    expect(result.starterSet?.models.some((m) => !m.installed)).toBe(true)
  })

  it("offers SIRUS's orchestrator (the 0.8b on every machine) until installed", async () => {
    const small = await createSetupService(
      testDeps({ fetch: routedFetch(up), totalMemBytes: 16 * GIB }),
    ).models()
    expect(small.orchestrator).toMatchObject({ name: 'tev1:0.8b', installed: false })
    expect(small.orchestrator?.approxMb).toBeGreaterThan(0)
    // A big machine gets the same one: the 4b is only ever the user's own choice.
    const big = await createSetupService(
      testDeps({
        fetch: routedFetch(up),
        totalMemBytes: 32 * GIB,
        createProvider: () => fakeProvider({ models: [modelInfo('tev1:0.8b')], loaded: [] }),
      }),
    ).models()
    expect(big.orchestrator).toMatchObject({ name: 'tev1:0.8b', installed: true })
  })

  it('lists installed models with their probe state', async () => {
    const store = (dir: string) => createProfileStore(dataDirs(dir).profiles)
    const deps = testDeps({
      fetch: routedFetch(up),
      createProvider: () =>
        fakeProvider({
          models: [modelInfo('a:1b'), modelInfo('b:3b'), modelInfo('embed:s')],
          loaded: [loadedModel('a:1b')],
          embedding: ['embed:s'],
        }),
    })
    await store(deps.dataDir).write(
      sampleProfile({ model: 'b:3b', digest: digestOf('b:3b'), probeVersion: PROBE_VERSION }),
    )
    const result = await createSetupService(deps).models()
    const by = Object.fromEntries(result.models.map((m) => [m.name, m]))
    expect(by['a:1b']).toMatchObject({ loaded: true, probe: 'idle', embedding: false })
    expect(by['b:3b']).toMatchObject({ loaded: false, probe: 'probed' })
    expect(by['embed:s']?.embedding).toBe(true)
    expect(result.starterSet?.models.map((m) => m.installed)).toContain(false)
  })

  it('switches to a detected runtime and saves it', async () => {
    const deps = testDeps({
      fetch: routedFetch({
        'http://127.0.0.1:1234/v1/models': { data: [{ id: 'm' }] },
      }),
    })
    const result = await createSetupService(deps).useRuntime('lm-studio')
    expect(deps.settings.current().runtime).toEqual({
      kind: 'openai-compatible',
      baseUrl: 'http://127.0.0.1:1234',
    })
    expect(result.runtimes.find((r) => r.kind === 'lm-studio')?.selected).toBe(true)
  })
})

describe('setup service: probing', () => {
  function setup(loaded: boolean) {
    const stub = probeStub()
    const deps = testDeps({
      fetch: routedFetch(up),
      probe: stub.probe,
      createProvider: () =>
        fakeProvider({
          models: [modelInfo('hot:3b'), modelInfo('cold:3b')],
          loaded: loaded ? [loadedModel('hot:3b', 16384)] : [],
        }),
    })
    mkdirSync(deps.dataDir, { recursive: true })
    return { deps, service: createSetupService(deps), stub }
  }

  it('probes only what is already loaded, at the loaded context, and saves the profile', async () => {
    const { deps, service, stub } = setup(true)
    const result = await service.probe({})
    expect(result).toMatchObject({ status: 'started', started: ['hot:3b'] })
    await service.whenProbesDone()
    expect(stub.seen).toHaveLength(1)
    expect(stub.seen[0]).toMatchObject({ model: 'hot:3b', numCtx: 16384, runtimeVersion: '0.9.1' })
    expect(stub.seen[0]?.keepAlive).not.toBe(0)
    const models = await service.models()
    expect(models.models.find((m) => m.name === 'hot:3b')?.probe).toBe('probed')
    expect(models.models.find((m) => m.name === 'cold:3b')?.probe).toBe('idle')
    expect(deps.settings.saves()).toBe(0)
  })

  it('does nothing in the background when nothing is loaded', async () => {
    const { service, stub } = setup(false)
    expect(await service.probe({})).toMatchObject({ status: 'nothing_to_do', started: [] })
    expect(stub.seen).toEqual([])
  })

  it('asks before loading a model that is not loaded, and never starts the probe', async () => {
    const { service, stub } = setup(false)
    const result = await service.probe({ model: 'cold:3b' })
    expect(result.status).toBe('needs_consent')
    expect(result.message).toContain('not loaded')
    await service.whenProbesDone()
    expect(stub.seen).toEqual([])
  })

  it('probes a cold model once the user agrees', async () => {
    const { service, stub } = setup(false)
    const result = await service.probe({ model: 'cold:3b', allowLoad: true })
    expect(result.status).toBe('started')
    await service.whenProbesDone()
    expect(stub.seen.map((s) => s.model)).toEqual(['cold:3b'])
  })

  it('refuses for good a load that does not fit next to what is loaded', async () => {
    const stub = probeStub()
    const deps = testDeps({
      fetch: routedFetch(up),
      probe: stub.probe,
      totalMemBytes: 8 * GIB,
      createProvider: () =>
        fakeProvider({
          models: [modelInfo('huge:70b', { sizeBytes: 60 * GIB }), modelInfo('hot:3b')],
          loaded: [loadedModel('hot:3b')],
        }),
    })
    const result = await createSetupService(deps).probe({ model: 'huge:70b', allowLoad: true })
    expect(result.status).toBe('refused')
    expect(stub.seen).toEqual([])
  })

  it('refuses a model that is not installed, and a runtime that is down', async () => {
    const { service } = setup(true)
    expect((await service.probe({ model: 'nope' })).status).toBe('refused')
    const down = createSetupService(
      testDeps({ createProvider: () => fakeProvider({ unreachable: true }) }),
    )
    expect(await down.probe({})).toMatchObject({ status: 'refused', started: [] })
  })

  it('shows a failed probe on the model, without stopping the others', async () => {
    const deps = testDeps({
      fetch: routedFetch(up),
      probe: () => Promise.reject(new Error('the model fell over')),
      createProvider: () =>
        fakeProvider({ models: [modelInfo('hot:3b')], loaded: [loadedModel('hot:3b')] }),
    })
    const service = createSetupService(deps)
    await service.probe({})
    await service.whenProbesDone()
    const model = (await service.models()).models[0]
    expect(model).toMatchObject({ probe: 'failed', probeMessage: 'the model fell over' })
  })

  it('does not start a second probe of a model that is already running', async () => {
    const { service, stub } = setup(true)
    await service.probe({})
    const again = await service.probe({ model: 'hot:3b' })
    expect(again.message).toContain('already')
    await service.whenProbesDone()
    expect(stub.seen).toHaveLength(1)
  })
})

describe('setup service: search, accounts, brain, permissions', () => {
  it('saves the search choice and X switch in the settings', async () => {
    const deps = testDeps()
    const service = createSetupService(deps)
    await service.applySearch({ searxngUrl: 'http://127.0.0.1:8888', ddgs: false })
    await service.applyAccounts({ socialX: true })
    expect(deps.settings.current()).toMatchObject({
      search: { searxngUrl: 'http://127.0.0.1:8888', ddgs: false },
      socialX: true,
    })
    expect((await service.accounts()).x.enabled).toBe(true)
  })

  it('creates a brain and remembers where it is', async () => {
    const deps = testDeps()
    const service = createSetupService(deps)
    const done = await service.applyBrain({
      action: 'create',
      path: join(deps.homeDir, 'Documents', 'Brain'),
    })
    expect(deps.settings.current().brainPath).toBe(done.brain.path)
    expect((await service.brain(false)).status).toBe('found')
  })

  it('describes permissions without starting anything', async () => {
    const service = createSetupService(testDeps({ platform: 'darwin' }))
    const info = await service.permissions()
    expect(info.canCheck).toBe(false)
    expect((await service.checkPermissions()).status).toBe('unavailable')
  })
})
