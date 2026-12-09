import { createProfileStore, PROBE_VERSION } from '@sirus/models'
import { sampleProfile } from '@sirus/contracts/testing'
import { describe, expect, it } from 'vitest'
import { run } from '../run.js'
import {
  DIGEST,
  captureIo,
  createFakeEnv,
  createFakeProvider,
  loadedModel,
  modelInfo,
} from '../testing/fakes.js'
import { resolveDataDirs } from '../paths.js'

const provider = () =>
  createFakeProvider({
    models: [
      modelInfo('qwen:4b'),
      modelInfo('other:9b', { digest: 'sha256-other', family: undefined, sizeBytes: 800_000_000 }),
    ],
    loaded: [loadedModel('qwen:4b', 16384)],
  })

async function listing(args: readonly string[], profile = true) {
  const env = createFakeEnv({ provider: provider() })
  if (profile) {
    const dirs = resolveDataDirs(env)
    await createProfileStore(dirs.profiles).write(
      sampleProfile({
        model: 'qwen:4b',
        digest: DIGEST,
        probeVersion: PROBE_VERSION,
        toolBudget: 6,
      }),
    )
  }
  const cap = captureIo()
  const code = await run(['models', ...args], cap.io, () => env)
  return { code, out: cap.out(), err: cap.err() }
}

describe('sirus models', () => {
  it('lists size, family, capabilities, load state and profile summary', async () => {
    const { code, out } = await listing([])
    expect(code).toBe(0)
    const qwen = out.split('\n').find((line) => line.startsWith('qwen:4b')) ?? ''
    expect(qwen).toContain('2.5 GB')
    expect(qwen).toContain('qwen 4B')
    expect(qwen).toContain('tools,thinking')
    expect(qwen).toContain('yes, ctx 16384')
    expect(qwen).toContain('native, small, budget 6')
    const other = out.split('\n').find((line) => line.startsWith('other:9b')) ?? ''
    expect(other).toContain('800 MB')
    expect(other.trimEnd().endsWith('-')).toBe(true)
  })

  it('prints machine output with --json', async () => {
    const { out } = await listing(['--json'])
    const parsed = JSON.parse(out) as {
      models: readonly {
        name: string
        loaded: { contextLength: number } | null
        profile: { callMode: string; tier: string; toolBudget: number; stale: boolean } | null
      }[]
    }
    const qwen = parsed.models.find((m) => m.name === 'qwen:4b')
    expect(qwen?.loaded).toEqual({ contextLength: 16384 })
    expect(qwen?.profile).toEqual({
      callMode: 'native',
      tier: 'small',
      toolBudget: 6,
      stale: false,
    })
    expect(parsed.models.find((m) => m.name === 'other:9b')?.profile).toBeNull()
  })

  it('marks a profile from an older probe as stale', async () => {
    const env = createFakeEnv({ provider: provider() })
    await createProfileStore(resolveDataDirs(env).profiles).write(
      sampleProfile({ digest: DIGEST, probeVersion: PROBE_VERSION + 1 }),
    )
    const cap = captureIo()
    await run(['models'], cap.io, () => env)
    expect(cap.out()).toContain('(stale)')
  })

  it('says so when nothing is installed', async () => {
    const env = createFakeEnv({ provider: createFakeProvider() })
    const cap = captureIo()
    expect(await run(['models'], cap.io, () => env)).toBe(0)
    expect(cap.out()).toBe('No models installed.\n')
  })

  it('does not claim anything is loaded for an OpenAI-compatible server', async () => {
    const env = createFakeEnv({
      provider: createFakeProvider({
        kind: 'openai-compatible',
        models: [modelInfo('m')],
        loaded: [loadedModel('m', 4096)],
      }),
    })
    const cap = captureIo()
    await run(
      ['--runtime', 'openai', '--base-url', 'http://127.0.0.1:8080', 'models', '--json'],
      cap.io,
      () => env,
    )
    expect(
      (JSON.parse(cap.out()) as { models: { loaded: unknown }[] }).models[0]?.loaded,
    ).toBeNull()
  })

  it('explains an unreachable runtime', async () => {
    const env = createFakeEnv({ provider: createFakeProvider({ unreachable: true }) })
    const cap = captureIo()
    expect(await run(['models'], cap.io, () => env)).toBe(1)
    expect(cap.err()).toContain('Could not reach the ollama runtime at http://127.0.0.1:11434')
  })

  it('takes the runtime from OLLAMA_HOST and warns about a model it cannot read', async () => {
    const env = createFakeEnv({
      provider: { ...provider(), showModel: () => Promise.reject(new Error('odd metadata')) },
      vars: { OLLAMA_HOST: 'gpu-box' },
    })
    const cap = captureIo()
    expect(await run(['models'], cap.io, () => env)).toBe(0)
    expect(cap.err()).toContain('warning: could not read qwen:4b')
  })
})
