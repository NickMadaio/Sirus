import { describe, expect, it } from 'vitest'
import { run } from '../run.js'
import {
  captureIo,
  createFakeEnv,
  createFakeProvider,
  loadedModel,
  modelInfo,
  say,
  scriptedLines,
  type FakeProviderOptions,
} from '../testing/fakes.js'

interface Scenario {
  readonly lines: readonly string[]
  readonly provider?: Partial<FakeProviderOptions>
  readonly args?: readonly string[]
}

/** An interactive chat on a runtime that really loads on a chat call, and records unloads. */
async function chat(scenario: Scenario) {
  const provider = createFakeProvider({
    models: [modelInfo('qwen:4b')],
    loaded: [],
    script: [say('Hello.'), say('Again.')],
    loadOnChat: true,
    ...scenario.provider,
  })
  const env = createFakeEnv({ provider, lines: scriptedLines(scenario.lines) })
  const cap = captureIo()
  const args = [
    '--no-color',
    'chat',
    '--model',
    'qwen:4b',
    '--mode',
    'chat',
    ...(scenario.args ?? []),
  ]
  const code = await run(args, cap.io, () => env)
  return { code, out: cap.out(), err: cap.err(), provider }
}

describe('sirus chat quit prompt', () => {
  it('offers to unload a model this chat loaded, and unloads it on yes', async () => {
    const t = await chat({ lines: ['hi', '/exit', 'y'], args: ['--yes'] })
    expect(t.code).toBe(0)
    expect(t.out).toMatch(/Unload qwen:4b to free 3\.0 GB\? \[y\/N\]/)
    expect(t.out).toContain('Unloaded qwen:4b.')
    expect(t.provider.unloaded()).toEqual(['qwen:4b'])
  })

  it('keeps the model loaded on no, on a bare Enter and when input ends', async () => {
    for (const answer of [['n'], [''], []]) {
      const t = await chat({ lines: ['hi', '/exit', ...answer], args: ['--yes'] })
      expect(t.provider.unloaded()).toEqual([])
      expect(t.out).toContain('Left qwen:4b loaded.')
      expect(t.code).toBe(0)
    }
  })

  it('never asks about a model that was already loaded when SIRUS arrived', async () => {
    const t = await chat({
      lines: ['hi', '/exit', 'y'],
      provider: { loaded: [loadedModel('qwen:4b', 16384)] },
    })
    expect(t.out).not.toContain('Unload')
    expect(t.provider.unloaded()).toEqual([])
  })

  it('does not ask after a one-shot prompt', async () => {
    const t = await chat({ lines: ['y'], args: ['--yes', 'hi'] })
    expect(t.out).not.toContain('Unload')
    expect(t.provider.unloaded()).toEqual([])
  })

  it('does not ask when the chat never loaded anything', async () => {
    const t = await chat({ lines: ['/exit', 'y'], args: ['--yes'] })
    expect(t.out).not.toContain('Unload')
  })

  it('says so when the unload fails, and still exits cleanly', async () => {
    const t = await chat({
      lines: ['hi', '/exit', 'y'],
      args: ['--yes'],
      provider: { unloadFails: 'runtime said no' },
    })
    expect(t.code).toBe(0)
    expect(t.err).toContain('Could not unload qwen:4b')
    expect(t.err).toContain('runtime said no')
  })

  it('has nothing to ask on a runtime that cannot unload', async () => {
    const t = await chat({
      lines: ['hi', '/exit', 'y'],
      args: ['--yes'],
      provider: { noUnload: true },
    })
    expect(t.out).not.toContain('Unload qwen:4b to free')
  })
})
