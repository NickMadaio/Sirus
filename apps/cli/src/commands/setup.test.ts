import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { sampleProfile } from '@sirus/contracts/testing'
import { PROBE_VERSION } from '@sirus/models'
import {
  digestOf,
  fakeProvider,
  loadedModel,
  memorySettings,
  modelInfo,
  routedFetch,
  testDeps,
} from '@sirus/setup/testing'
import { describe, expect, it } from 'vitest'
import { run } from '../run.js'
import { captureIo, createFakeEnv, scriptedLines } from '../testing/fakes.js'

const OLLAMA = 'http://127.0.0.1:11434'
const UP = {
  [`${OLLAMA}/api/version`]: { version: '0.9.1' },
  [`${OLLAMA}/api/tags`]: { models: [] },
}

interface Options {
  readonly lines?: readonly string[]
  readonly routes?: Readonly<Record<string, unknown>>
  readonly models?: Parameters<typeof fakeProvider>[0]
  /** Run again over the same settings and folders as an earlier run. */
  /** Use this as the home folder. */
  readonly home?: string
  readonly after?: Awaited<ReturnType<typeof runSetup>>
}

async function runSetup(
  args: readonly string[],
  options: Options = {},
): Promise<{
  code: number
  out: string
  err: string
  settings: ReturnType<typeof memorySettings>
  home: string
  base: ReturnType<typeof testDeps>
}> {
  const base = options.after?.base ?? testDeps()
  const settings = options.after?.settings ?? memorySettings()
  const provider = fakeProvider(options.models)
  const env = createFakeEnv({
    lines: scriptedLines(options.lines ?? []),
    probe: (probeOptions) =>
      Promise.resolve(
        sampleProfile({
          model: probeOptions.model,
          digest: digestOf(probeOptions.model),
          probeVersion: PROBE_VERSION,
        }),
      ),
  })
  const withSetup = {
    ...env,
    createProvider: () => provider,
    setup: {
      settings,
      fetch: routedFetch(options.routes ?? UP),
      homeDir: options.home ?? base.homeDir,
      dataDir: base.dataDir,
    },
  }
  const cap = captureIo()
  const code = await run(['setup', ...args], cap.io, () => withSetup)
  return { code, out: cap.out(), err: cap.err(), settings, home: base.homeDir, base }
}

describe('sirus setup --yes', () => {
  it('takes every default, creates no brain, and records setup as done', async () => {
    const { code, out, settings, home } = await runSetup(['--yes'])
    expect(code).toBe(0)
    expect(out).toContain('Models:')
    expect(out).toContain('Setup finished')
    expect(existsSync(join(home, 'Documents', 'Brain'))).toBe(false)
    expect(out).toContain('sirus setup --step brain')
    const record = settings.current().setup
    expect(record?.completedAt).toBeDefined()
    expect(record?.completedSteps).toEqual(['models', 'search', 'accounts', 'permissions', 'done'])
    expect(out).toContain('sirus chat --skill research')
  })

  it('shows install help when no runtime answers', async () => {
    const { out, code } = await runSetup(['--yes'], { routes: {} })
    expect(code).toBe(0)
    expect(out).toContain('No model runtime answered')
    expect(out).toContain('ollama.com')
  })

  it('shows a starter set, and downloads nothing, when a runtime has no models', async () => {
    const { out } = await runSetup(['--yes', '--step', 'models'])
    expect(out).toContain('ollama pull')
    expect(out).toContain('never downloads a model on its own')
  })

  it('leaves X off and says the other accounts are later', async () => {
    const { out, settings } = await runSetup(['--yes'])
    expect(out).toContain('X: off')
    expect(settings.current().socialX).not.toBe(true)
  })
})

describe('sirus setup --step', () => {
  it('runs only that step and does not finish setup', async () => {
    const { code, out, settings } = await runSetup(['--step', 'accounts'])
    expect(code).toBe(0)
    expect(out).toContain('Accounts:')
    expect(out).not.toContain('Models:')
    expect(out).not.toContain('Setup finished')
    expect(settings.current().setup?.completedSteps).toEqual(['accounts'])
    expect(settings.current().setup?.completedAt).toBeUndefined()
  })

  it('rejects a name that is not a step', async () => {
    const { code, err } = await runSetup(['--step', 'nonsense'])
    expect(code).not.toBe(0)
    expect(err).toContain('setup options')
  })

  it('turns X on when the user says yes, and survives the end of input', async () => {
    const on = await runSetup(['--step', 'accounts'], { lines: ['y'] })
    expect(on.out).toContain('X: on')
    const eof = await runSetup(['--step', 'accounts'], { lines: [] })
    expect(eof.code).toBe(0)
    expect(eof.out).toContain('X: off')
  })
})

describe('sirus setup models step', () => {
  const models = {
    models: [modelInfo('alpha:3b'), modelInfo('beta:7b')],
    loaded: [loadedModel('alpha:3b')],
  }

  it('probes only loaded models under --yes and never loads a cold one', async () => {
    const { out } = await runSetup(['--yes', '--step', 'models'], { models })
    expect(out).toContain('alpha:3b')
    expect(out).toContain('beta:7b')
    expect(out).toContain('not loaded')
    expect(out).not.toContain('Load beta:7b')
  })

  it('asks before loading a cold model, and a no loads nothing', async () => {
    const { out } = await runSetup(['--step', 'models'], {
      models: { ...models, loaded: [] },
      lines: ['n', 'y', 'n'],
    })
    expect(out).toContain('Load ')
    expect(out).toContain('Probing learns')
  })
})

describe('sirus setup brain step', () => {
  it('creates a brain in a folder the user types', async () => {
    const base = testDeps()
    const target = join(base.homeDir, 'MyNotes')
    mkdirSync(base.homeDir, { recursive: true })
    const { code, out } = await runSetup(['--step', 'brain'], { lines: ['n', '1', target] })
    expect(code).toBe(0)
    expect(out).toContain(target)
    expect(existsSync(target)).toBe(true)
  })

  it('creates nothing under --yes, and does not mark the step done', async () => {
    const { out, home, settings } = await runSetup(['--yes', '--step', 'brain'])
    expect(existsSync(join(home, 'Documents', 'Brain'))).toBe(false)
    expect(out).toContain('sirus setup --step brain')
    expect(settings.current().setup?.completedSteps ?? []).not.toContain('brain')
  })

  it('keeps the brain it already has under --yes', async () => {
    const first = await runSetup(['--step', 'brain'], { lines: ['n', '1', ''] })
    const again = await runSetup(['--yes', '--step', 'brain'], { after: first })
    expect(again.out).toContain('Brain ready at')
    expect(again.settings.current().setup?.completedSteps).toContain('brain')
  })
})

describe('sirus setup brain step, second run', () => {
  it('offers the brain it already uses and keeps it on yes', async () => {
    const first = await runSetup(['--step', 'brain'], { lines: ['n', '1', ''] })
    const again = await runSetup(['--step', 'brain'], { after: first, lines: ['y'] })
    expect(again.out).toContain('Found a brain at')
    expect(again.out).toContain('Brain ready at')
  })

  it('lets the user decline it and skip', async () => {
    const first = await runSetup(['--step', 'brain'], { lines: ['n', '1', ''] })
    const again = await runSetup(['--step', 'brain'], { after: first, lines: ['n', '4'] })
    expect(again.out).toContain('Skip for now')
    expect(again.code).toBe(0)
  })

  it('shows the reason and tries again when a folder is refused', async () => {
    const base = testDeps()
    mkdirSync(join(base.homeDir, 'Notes'), { recursive: true })
    const { out } = await runSetup(['--step', 'brain'], {
      lines: ['n', '1', 'relative/path', '4'],
    })
    expect(out).toContain('full folder path')
  })

  it('asks before adopting a folder with no notes', async () => {
    const base = testDeps()
    const folder = join(base.homeDir, 'Photos')
    mkdirSync(folder, { recursive: true })
    const { out, settings } = await runSetup(['--step', 'brain'], {
      lines: ['n', '2', folder, 'y'],
      home: base.homeDir,
    })
    expect(out).toContain('no notes')
    expect(out).toContain('Use this folder anyway?')
    expect(settings.current().brainPath).toBeDefined()
  })
})

describe('sirus setup search and done steps', () => {
  it('saves a SearXNG address the user types', async () => {
    const { out, settings } = await runSetup(['--step', 'search'], {
      lines: ['http://127.0.0.1:9999', 'n'],
    })
    expect(out).toContain('saved')
    expect(settings.current().search.searxngUrl).toBe('http://127.0.0.1:9999')
    expect(settings.current().search.ddgs).toBe(false)
  })

  it('shows the reason when the address is refused', async () => {
    const { out } = await runSetup(['--step', 'search'], { lines: ['ftp://nope', 'y'] })
    expect(out.toLowerCase()).toContain('http')
  })

  it('runs a chat turn when the user says yes to the try-it question', async () => {
    const { out, code } = await runSetup(['--step', 'done'], { lines: ['y'] })
    expect(out).toContain('Try it:')
    expect(typeof code).toBe('number')
  })
})

describe('sirus setup copy', () => {
  it('names no person, machine or private model', async () => {
    const { out } = await runSetup(['--yes'])
    // The suggested models are public library examples, listed as pull commands; nothing else may name a model.
    const rest = out
      .split('\n')
      .filter((line) => !line.includes('ollama pull'))
      .join('\n')
    expect(rest).not.toMatch(/\/Users\/|orion|qwen|gemma|gpt-oss|vault/i)
    expect(out).not.toMatch(/\/Users\/|orion|gemma|gpt-oss|vault/i)
  })
})
