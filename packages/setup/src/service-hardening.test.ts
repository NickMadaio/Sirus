import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { sampleProfile } from '@sirus/contracts/testing'
import { PROBE_VERSION } from '@sirus/models'
import { ollamaUrlFromEnv } from '@sirus/runtime'
import { describe, expect, it } from 'vitest'
import { runtimeAddresses } from './runtime-detect.js'
import { createSetupService } from './service.js'
import { createSettingsFilePort, defaultSettings, readSettingsFile } from './settings-file.js'
import {
  baseSettings,
  digestOf,
  fakeProvider,
  loadedModel,
  modelInfo,
  routedFetch,
  testDeps,
} from './testing/fakes.js'

function filePort() {
  const deps = testDeps()
  mkdirSync(deps.dataDir, { recursive: true })
  const path = join(deps.dataDir, 'settings.json')
  return { deps, path, port: createSettingsFilePort(path, defaultSettings({})) }
}

describe('saving settings from several places at once', () => {
  it('keeps every change when saves overlap', async () => {
    const { deps, path, port } = filePort()
    const service = createSetupService({ ...deps, settings: port })
    await Promise.all([
      service.completeStep('models'),
      service.applyAccounts({ socialX: true }),
      service.completeStep('search'),
      service.applySearch({ ddgs: false }),
    ])
    const saved = await readSettingsFile(path)
    expect(saved?.setup?.completedSteps).toEqual(expect.arrayContaining(['models', 'search']))
    expect(saved?.socialX).toBe(true)
    expect(saved?.search.ddgs).toBe(false)
  })

  it('leaves no temp file behind, and uses a fresh temp name per write', async () => {
    const { deps, path, port } = filePort()
    await Promise.all([port.save(baseSettings), port.save(baseSettings), port.save(baseSettings)])
    expect(readdirSync(deps.dataDir).filter((n) => n.endsWith('.tmp'))).toEqual([])
    expect(existsSync(path)).toBe(true)
  })
})

describe('a settings file that cannot be read', () => {
  it('is moved aside, not overwritten, and the user is told', async () => {
    const { deps, path } = filePort()
    writeFileSync(path, '{ not json')
    const warnings: string[] = []
    const port = createSettingsFilePort(path, defaultSettings({}), (text) => warnings.push(text))
    await createSetupService({ ...deps, settings: port }).completeStep('models')
    const aside = readdirSync(deps.dataDir).filter((n) => /^settings\.corrupt-.*\.json$/.test(n))
    expect(aside).toHaveLength(1)
    expect(readFileSync(join(deps.dataDir, aside[0] ?? ''), 'utf8')).toBe('{ not json')
    expect(warnings.join(' ')).toContain(aside[0])
    expect((await readSettingsFile(path))?.setup?.completedSteps).toEqual(['models'])
  })

  it('stays quiet when the file is simply missing', async () => {
    const { deps, path } = filePort()
    const warnings: string[] = []
    const port = createSettingsFilePort(path, defaultSettings({}), (text) => warnings.push(text))
    await createSetupService({ ...deps, settings: port }).completeStep('models')
    expect(warnings).toEqual([])
  })
})

describe('choosing Ollama again', () => {
  it('keeps a custom Ollama address from the environment', () => {
    const env = { OLLAMA_HOST: '10.0.0.5:11500' }
    const settings = {
      ...baseSettings,
      runtime: { kind: 'openai-compatible' as const, baseUrl: 'http://127.0.0.1:1234' },
    }
    expect(runtimeAddresses(settings, env).ollama).toBe(ollamaUrlFromEnv(env))
    expect(runtimeAddresses(settings, env).ollama).not.toBe('http://127.0.0.1:11434')
  })

  it('saves that address when the user switches back', async () => {
    const env = { OLLAMA_HOST: '10.0.0.5:11500' }
    const base = testDeps({ env })
    const service = createSetupService({
      ...base,
      settings: {
        ...base.settings,
        load: () =>
          Promise.resolve({
            ...baseSettings,
            runtime: { kind: 'openai-compatible', baseUrl: 'http://127.0.0.1:1234' },
          }),
      },
    })
    await service.useRuntime('ollama')
    expect(base.settings.current().runtime).toEqual({
      kind: 'ollama',
      baseUrl: ollamaUrlFromEnv(env),
    })
  })
})

describe('a model that left memory before its probe', () => {
  it('is skipped when it is no longer loaded', async () => {
    let calls = 0
    const loaded = [loadedModel('hot:3b')]
    const provider = {
      ...fakeProvider({ models: [modelInfo('hot:3b')], loaded }),
      loadedModels: () => {
        calls += 1
        return Promise.resolve(calls <= 2 ? loaded : [])
      },
    }
    const probed: string[] = []
    const service = createSetupService(
      testDeps({
        createProvider: () => provider,
        fetch: routedFetch({}),
        probe: (options) => {
          probed.push(options.model)
          return Promise.resolve(
            sampleProfile({
              model: options.model,
              digest: digestOf(options.model),
              probeVersion: PROBE_VERSION,
            }),
          )
        },
      }),
    )
    const result = await service.probe({})
    await service.whenProbesDone()
    expect(probed).toEqual([])
    expect(result.status).toBe('nothing_to_do')
  })

  it('is skipped when it was reloaded at another context', async () => {
    let calls = 0
    const provider = {
      ...fakeProvider({ models: [modelInfo('hot:3b')] }),
      loadedModels: () => {
        calls += 1
        return Promise.resolve([loadedModel('hot:3b', calls <= 2 ? 16384 : 4096)])
      },
    }
    const probed: string[] = []
    const service = createSetupService(
      testDeps({
        createProvider: () => provider,
        probe: (options) => {
          probed.push(options.model)
          return Promise.reject(new Error('unused'))
        },
      }),
    )
    await service.probe({})
    await service.whenProbesDone()
    expect(probed).toEqual([])
  })
})

describe('saving a search address', () => {
  it('refuses a metadata address and saves nothing', async () => {
    const deps = testDeps()
    const service = createSetupService(deps)
    await expect(
      service.applySearch({ searxngUrl: 'http://169.254.169.254', ddgs: true }),
    ).rejects.toThrow(/not allowed/)
    expect(deps.settings.saves()).toBe(0)
  })
})
