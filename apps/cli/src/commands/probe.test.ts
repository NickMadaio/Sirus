import type { ModelProfile } from '@sirus/contracts'
import { sampleProfile } from '@sirus/contracts/testing'
import { PROBE_VERSION, createProfileStore, type ProbeOptions } from '@sirus/models'
import { describe, expect, it } from 'vitest'
import { resolveDataDirs } from '../paths.js'
import { run } from '../run.js'
import {
  DIGEST,
  captureIo,
  createFakeEnv,
  createFakeProvider,
  loadedModel,
  modelInfo,
} from '../testing/fakes.js'

interface Setup {
  readonly loaded?: readonly ReturnType<typeof loadedModel>[]
  readonly fetchVersion?: boolean
}

function setup(options: Setup = {}) {
  let seen: ProbeOptions | undefined
  const profile: ModelProfile = sampleProfile({
    model: 'qwen:4b',
    digest: DIGEST,
    probeVersion: PROBE_VERSION,
  })
  const env = createFakeEnv({
    provider: createFakeProvider({ models: [modelInfo('qwen:4b')], loaded: options.loaded ?? [] }),
    ...(options.fetchVersion === true
      ? { fetch: () => Promise.resolve(new Response(JSON.stringify({ version: '0.99.1' }))) }
      : {}),
    probe: (probeOptions) => {
      seen = probeOptions
      probeOptions.onProgress?.({ type: 'start', testId: 'T0' })
      probeOptions.onProgress?.({
        type: 'done',
        testId: 'T0',
        result: { id: 'T0', name: 'speed', pass: true, measure: { testSec: 2.34 }, notes: [] },
      })
      probeOptions.onProgress?.({ type: 'start', testId: 'T10' })
      probeOptions.onProgress?.({
        type: 'done',
        testId: 'T10',
        result: { id: 'T10', name: 'vision', pass: null, measure: {}, notes: [] },
      })
      probeOptions.onProgress?.({ type: 'start', testId: 'T1' })
      probeOptions.onProgress?.({
        type: 'done',
        testId: 'T1',
        result: { id: 'T1', name: 'native call', pass: false, measure: {}, notes: [] },
      })
      return Promise.resolve(profile)
    },
  })
  return { env, seen: () => seen }
}

async function probe(args: readonly string[], options: Setup = {}) {
  const { env, seen } = setup(options)
  const cap = captureIo()
  const code = await run(['probe', ...args], cap.io, () => env)
  return { code, out: cap.out(), err: cap.err(), seen, env }
}

describe('sirus probe', () => {
  it('refuses a cold model without --yes, and never calls the probe', async () => {
    const result = await probe(['qwen:4b'])
    expect(result.code).toBe(2)
    expect(result.err).toContain('qwen:4b is not loaded')
    expect(result.err).toContain('--yes')
    expect(result.seen()).toBeUndefined()
  })

  it('refuses a context that differs from the loaded one, without --yes', async () => {
    const result = await probe(['qwen:4b', '--num-ctx', '8192'], {
      loaded: [loadedModel('qwen:4b', 16384)],
    })
    expect(result.code).toBe(2)
    expect(result.err).toContain('reloads')
    expect(result.seen()).toBeUndefined()
  })

  it('probes at the loaded context by default, shows progress and saves the profile', async () => {
    const result = await probe(['qwen:4b'], {
      loaded: [loadedModel('qwen:4b', 16384)],
      fetchVersion: true,
    })
    expect(result.code).toBe(0)
    expect(result.seen()).toMatchObject({
      model: 'qwen:4b',
      numCtx: 16384,
      keepAlive: 7260,
      runtimeVersion: '0.99.1',
    })
    expect(result.out).toContain('  T0 speed pass (2.3 s)')
    expect(result.out).toContain('  T10 vision skipped')
    expect(result.out).toContain('  T1 native call fail')
    expect(result.out).toContain('Saved profile: callMode native')
    const stored = await createProfileStore(resolveDataDirs(result.env).profiles).read(DIGEST)
    expect(stored?.model).toBe('qwen:4b')
  })

  it('uses the tier default for a cold model with --yes', async () => {
    const result = await probe(['qwen:4b', '--yes'])
    expect(result.code).toBe(0)
    expect(result.seen()?.numCtx).toBe(32768)
    expect(result.out).toContain('Loading qwen:4b at 32768 tokens.')
    expect(result.seen()?.runtimeVersion).toBe('unknown')
    expect(result.seen()?.keepAlive).toBe(1800)
  })

  it('honours --num-ctx with --yes', async () => {
    const result = await probe(['qwen:4b', '--num-ctx', '8192', '--yes'])
    expect(result.seen()?.numCtx).toBe(8192)
  })

  it('rejects bad options and unknown models', async () => {
    const bad = await probe(['qwen:4b', '--num-ctx', 'lots', '--yes'])
    expect(bad.code).toBe(1)
    expect(bad.err).toContain('Invalid probe options')
    const unknown = await probe(['nope:1b', '--yes'])
    expect(unknown.code).toBe(1)
    expect(unknown.err).toContain('Model "nope:1b" is not installed. Installed: qwen:4b')
  })

  it('skips the load check for an OpenAI-compatible server', async () => {
    const { env, seen } = setup()
    const cap = captureIo()
    const wrapped = {
      ...env,
      createProvider: () =>
        createFakeProvider({ kind: 'openai-compatible', models: [modelInfo('qwen:4b')] }),
    }
    const code = await run(
      ['--runtime', 'openai', '--base-url', 'http://127.0.0.1:8080', 'probe', 'qwen:4b'],
      cap.io,
      () => wrapped,
    )
    expect(code).toBe(0)
    expect(seen()).toBeDefined()
  })
})
