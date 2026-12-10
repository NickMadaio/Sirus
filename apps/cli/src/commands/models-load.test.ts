import { describe, expect, it } from 'vitest'
import { run } from '../run.js'
import {
  captureIo,
  createFakeEnv,
  createFakeProvider,
  loadedModel,
  modelInfo,
} from '../testing/fakes.js'
import { loadFit } from '@sirus/runtime'
import type { LoadRequest, PullProgress } from '@sirus/contracts'

const GIB = 1024 ** 3

function setup(opts: { loaded?: boolean; total?: number; free?: number } = {}) {
  const loads: LoadRequest[] = []
  const pulls: string[] = []
  const base = createFakeProvider({
    models: [modelInfo('small:1b', { sizeBytes: 1 * GIB })],
    loaded: opts.loaded === true ? [loadedModel('small:1b', 8192)] : [],
  })
  const provider = {
    ...base,
    loadModel: (request: LoadRequest) => {
      loads.push(request)
      return Promise.resolve()
    },
    pullModel: async function* (name: string): AsyncGenerator<PullProgress> {
      pulls.push(name)
      await Promise.resolve()
      yield { status: 'downloading', completedBytes: 50, totalBytes: 100 }
      yield { status: 'success' }
    },
  }
  const env = createFakeEnv({
    provider,
    totalMemBytes: opts.total ?? 32 * GIB,
    ...(opts.free === undefined ? {} : { freeMemBytes: opts.free }),
  })
  return { env, loads, pulls }
}

async function exec(args: readonly string[], opts?: Parameters<typeof setup>[0]) {
  const s = setup(opts)
  const cap = captureIo()
  const code = await run(args, cap.io, () => s.env)
  return { code, out: cap.out(), err: cap.err(), ...s }
}

describe('sirus models load', () => {
  it('loads an installed model with a finite keep-alive', async () => {
    const r = await exec(['models', 'load', 'small:1b'])
    expect(r.code).toBe(0)
    expect(r.loads).toEqual([{ model: 'small:1b', numCtx: 32768, keepAliveSeconds: 300 }])
    expect(r.out).toContain('Loaded small:1b')
  })

  it('uses the context asked for, within the shared range', async () => {
    const r = await exec(['models', 'load', 'small:1b', '--num-ctx', '4096'])
    expect(r.loads[0]?.numCtx).toBe(4096)
    const bad = await exec(['models', 'load', 'small:1b', '--num-ctx', '2000000'])
    expect(bad.code).not.toBe(0)
    expect(bad.loads).toHaveLength(0)
  })

  it('decides the fit with the same function as the runtime loader', async () => {
    const free = 3 * GIB
    const fit = loadFit({
      sizeBytes: 1 * GIB,
      numCtx: 32768,
      resident: [],
      totalMemBytes: 32 * GIB,
      availableBytes: free,
    })
    const r = await exec(['models', 'load', 'small:1b'], { free })
    expect(r.loads.length === 1).toBe(fit.fits)
  })

  it('does nothing when it is already loaded', async () => {
    const r = await exec(['models', 'load', 'small:1b'], { loaded: true })
    expect(r.loads).toHaveLength(0)
    expect(r.out).toContain('already loaded')
  })

  it('refuses a load that will not fit, without loading', async () => {
    const r = await exec(['models', 'load', 'small:1b'], { free: 2 * GIB })
    expect(r.code).not.toBe(0)
    expect(r.err).toContain("won't fit")
    expect(r.loads).toHaveLength(0)
  })

  it('names the installed models when the model is unknown', async () => {
    const r = await exec(['models', 'load', 'nope:1b'])
    expect(r.code).not.toBe(0)
    expect(r.err).toContain('not installed')
  })
})

describe('sirus models pull', () => {
  it('streams progress', async () => {
    const r = await exec(['models', 'pull', 'llama3.2:3b'])
    expect(r.code).toBe(0)
    expect(r.pulls).toEqual(['llama3.2:3b'])
    expect(r.out).toContain('downloading 50%')
    expect(r.out).toContain('Pulled llama3.2:3b')
  })

  it('rejects names that are not name[:tag]', async () => {
    const r = await exec(['models', 'pull', 'https://evil.example/x'])
    expect(r.code).not.toBe(0)
    expect(r.pulls).toHaveLength(0)
  })
})

describe('sirus models unload', () => {
  function unloadSetup(loaded: boolean) {
    const provider = createFakeProvider({
      models: [modelInfo('small:1b', { sizeBytes: 1 * GIB })],
      loaded: loaded ? [loadedModel('small:1b', 8192)] : [],
    })
    return { provider, env: createFakeEnv({ provider }) }
  }

  it('does not pretend: it explains that unloading happens from the app, and unloads nothing', async () => {
    const { provider, env } = unloadSetup(true)
    const cap = captureIo()
    const code = await run(['models', 'unload', 'small:1b'], cap.io, () => env)
    expect(code).not.toBe(0)
    expect(cap.err()).toContain('from the SIRUS app')
    expect(cap.err()).toContain('Unload')
    expect(cap.out()).not.toContain('Unloaded')
    expect(provider.unloaded()).toEqual([])
  })

  it('says the same when the model is not loaded, naming it', async () => {
    const { provider, env } = unloadSetup(false)
    const cap = captureIo()
    const code = await run(['models', 'unload', 'small:1b'], cap.io, () => env)
    expect(code).not.toBe(0)
    expect(cap.err()).toContain('small:1b')
    expect(provider.unloaded()).toEqual([])
  })
})
