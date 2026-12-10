import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MODEL_ROLES, SettingsSchema, type Settings } from '@sirus/app-api'
import { createSirusCore } from '@sirus/runtime'
import { parseArgs } from './args.js'
import {
  assertValidSettings,
  defaultSettings,
  defaultWorkspace,
  toCoreConfig,
} from './settings-config.js'
import { createFileSettingsStore } from './settings-store.js'
import { DEFAULT_SETTINGS } from './testing/harness.js'

let dir: string
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'sirus-settings-'))
})
afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

describe('file settings store: one save at a time', () => {
  it('keeps both changes when a quiet save and a locked read-modify-write overlap', async () => {
    const path = join(dir, 's.json')
    const store = createFileSettingsStore({
      path,
      defaults: DEFAULT_SETTINGS,
      affectsCore: () => false,
    })
    const change = (patch: Partial<typeof DEFAULT_SETTINGS>, wait: number) =>
      store.exclusive(async () => {
        const current = await store.load()
        await new Promise((resolve) => setTimeout(resolve, wait))
        await store.save({ ...current, ...patch })
      })
    await Promise.all([change({ orchestrator: true }, 30), change({ socialX: true }, 0)])
    const saved = SettingsSchema.parse(JSON.parse(await readFile(path, 'utf8')))
    expect(saved).toMatchObject({ orchestrator: true, socialX: true })
  })

  it('moves a file it cannot read aside, and says so', async () => {
    const path = join(dir, 's.json')
    await writeFile(path, '{not json')
    const warnings: string[] = []
    const store = createFileSettingsStore({
      path,
      defaults: DEFAULT_SETTINGS,
      onWarning: (text) => warnings.push(text),
    })
    await store.save(DEFAULT_SETTINGS)
    expect(warnings.join(' ')).toContain('settings.corrupt-')
  })
})

describe('file settings store', () => {
  it('falls back to defaults for a missing or broken file', async () => {
    const path = join(dir, 's.json')
    const store = createFileSettingsStore({ path, defaults: DEFAULT_SETTINGS })
    expect(await store.load()).toEqual(DEFAULT_SETTINGS)
    await writeFile(path, '{not json')
    expect(await store.load()).toEqual(DEFAULT_SETTINGS)
    await writeFile(path, '{"orchestrator":"yes"}')
    expect(await store.load()).toEqual(DEFAULT_SETTINGS)
  })

  it('validates before writing and tells the owner after', async () => {
    const path = join(dir, 'nested', 's.json')
    const onSaved = vi.fn()
    const store = createFileSettingsStore({
      path,
      defaults: DEFAULT_SETTINGS,
      validate: (settings) => {
        if (settings.orchestrator) throw new Error('no')
      },
      onSaved,
    })
    await expect(store.save({ ...DEFAULT_SETTINGS, orchestrator: true })).rejects.toThrow('no')
    await expect(readFile(path, 'utf8')).rejects.toThrow()
    expect(onSaved).not.toHaveBeenCalled()
    const saved = await store.save({ ...DEFAULT_SETTINGS, shortcut: 'Control+K' })
    expect(onSaved).toHaveBeenCalledWith(saved)
    expect((await store.load()).shortcut).toBe('Control+K')
  })
})

describe('a save the core cannot apply', () => {
  it('is not left saved when the new core fails to build', async () => {
    const path = join(dir, 's.json')
    const store = createFileSettingsStore({
      path,
      defaults: DEFAULT_SETTINGS,
      onSaved: () => {
        throw new Error('core would not start')
      },
    })
    await expect(store.save({ ...DEFAULT_SETTINGS, shortcut: 'Control+K' })).rejects.toThrow(
      'core would not start',
    )
    expect((await store.load()).shortcut).toBe(DEFAULT_SETTINGS.shortcut)
  })
})

describe('undoing a save the core cannot apply', () => {
  const failing = () => {
    throw new Error('core would not start')
  }

  it('removes the file when there was none before', async () => {
    const path = join(dir, 's.json')
    const store = createFileSettingsStore({ path, defaults: DEFAULT_SETTINGS, onSaved: failing })
    await expect(store.save({ ...DEFAULT_SETTINGS, shortcut: 'Control+K' })).rejects.toThrow(
      'core would not start',
    )
    await expect(readFile(path, 'utf8')).rejects.toThrow()
  })

  it('puts back the exact file that was there, not the defaults', async () => {
    const path = join(dir, 's.json')
    const saved = { ...DEFAULT_SETTINGS, shortcut: 'Control+J' }
    await writeFile(path, JSON.stringify(saved))
    const store = createFileSettingsStore({ path, defaults: DEFAULT_SETTINGS, onSaved: failing })
    await expect(store.save({ ...DEFAULT_SETTINGS, shortcut: 'Control+K' })).rejects.toThrow(
      'core would not start',
    )
    expect(JSON.parse(await readFile(path, 'utf8'))).toMatchObject({ shortcut: 'Control+J' })
  })

  it('keeps the original error, and says so, when the undo fails too', async () => {
    const path = join(dir, 's.json')
    const warnings: string[] = []
    const store = createFileSettingsStore({
      path,
      defaults: DEFAULT_SETTINGS,
      onWarning: (text) => warnings.push(text),
      onSaved: async () => {
        // Leave a folder where the file was, so putting the old file back cannot work.
        await rm(path, { force: true })
        await mkdir(join(path, 'blocker'), { recursive: true })
        await writeFile(join(path, 'blocker', 'x'), 'x')
        throw new Error('core would not start')
      },
    })
    await writeFile(path, JSON.stringify(DEFAULT_SETTINGS))
    await expect(store.save({ ...DEFAULT_SETTINGS, shortcut: 'Control+K' })).rejects.toThrow(
      'core would not start',
    )
    expect(warnings.some((text) => text.includes('could not be undone'))).toBe(true)
  })
})

describe('settings that do not reach the core', () => {
  it('are saved at once, without the guard or a core rebuild', async () => {
    const guarded = vi.fn()
    const guard = <T>(work: () => Promise<T>): Promise<T> => {
      guarded()
      return work()
    }
    const onSaved = vi.fn()
    const store = createFileSettingsStore({
      path: join(dir, 'q.json'),
      defaults: DEFAULT_SETTINGS,
      guard,
      onSaved,
      affectsCore: (previous, next) => previous.shortcut !== next.shortcut,
    })
    await store.save({
      ...DEFAULT_SETTINGS,
      brainPath: '/somewhere',
      setup: { completedSteps: ['models'] },
    })
    expect(guarded).not.toHaveBeenCalled()
    expect(onSaved).not.toHaveBeenCalled()
    expect((await store.load()).setup?.completedSteps).toEqual(['models'])
    await store.save({ ...DEFAULT_SETTINGS, shortcut: 'Control+K' })
    expect(guarded).toHaveBeenCalledOnce()
    expect(onSaved).toHaveBeenCalledOnce()
  })
})

describe('settings store guard', () => {
  it('wraps the whole save, and a refusal writes nothing', async () => {
    const path = join(dir, 'g.json')
    const onSaved = vi.fn()
    const store = createFileSettingsStore({
      path,
      defaults: DEFAULT_SETTINGS,
      onSaved,
      guard: () => Promise.reject(new Error('busy')),
    })
    await expect(store.save(DEFAULT_SETTINGS)).rejects.toThrow('busy')
    await expect(readFile(path, 'utf8')).rejects.toThrow()
    expect(onSaved).not.toHaveBeenCalled()
  })
})

describe('settings to core config', () => {
  it('defaults from OLLAMA_HOST and SIRUS_SEARXNG_URL', () => {
    expect(defaultSettings({ OLLAMA_HOST: 'box' }).runtime.baseUrl).toBe('http://box:11434')
    expect(defaultSettings({ SIRUS_SEARXNG_URL: 'http://s:1' }).search.searxngUrl).toBe(
      'http://s:1',
    )
    expect(defaultSettings({}).search).toEqual({
      ddgs: true,
      cloudKeyless: true,
      browserFallback: true,
    })
  })

  it('builds config with keys from the environment, never the settings', () => {
    const config = toCoreConfig(
      {
        ...DEFAULT_SETTINGS,
        defaultModel: 'm',
        search: { searxngUrl: 'http://s:1', ddgs: false },
        workspaceRoots: ['/w', ''],
      },
      '/data',
      {
        SIRUS_BRAVE_API_KEY: 'b',
        SIRUS_TAVILY_API_KEY: 't',
        SIRUS_EXA_API_KEY: 'e',
        SIRUS_OPENAI_API_KEY: 'k',
      },
      '/home/u',
    )
    expect(config).toEqual({
      runtime: { kind: 'ollama', baseUrl: 'http://127.0.0.1:11434', apiKey: 'k' },
      dataDir: '/data',
      workspaceRoots: ['/w'],
      searxngUrl: 'http://s:1',
      ddgs: false,
      search: {
        braveApiKey: 'b',
        tavilyApiKey: 't',
        exaApiKey: 'e',
        cloudKeyless: true,
        browserFallback: true,
      },
      defaultModel: 'm',
      social: { x: false },
      computer: { enabled: false },
      screen: { enabled: false },
      browser: { enabled: false },
      skills: { disabled: [], trustedProjects: [] },
    })
  })

  it('makes the built-in model the small role unless the user assigned one', () => {
    const plain = toCoreConfig(DEFAULT_SETTINGS, '/data', {}, '/h', 'qwen3.5:2b')
    expect(plain.roles).toEqual({ small: 'qwen3.5:2b' })
    const mixed = toCoreConfig(
      { ...DEFAULT_SETTINGS, roles: { large: 'big:70b' } },
      '/data',
      {},
      '/h',
      'qwen3.5:2b',
    )
    expect(mixed.roles).toEqual({ large: 'big:70b', small: 'qwen3.5:2b' })
    const chosen = toCoreConfig(
      { ...DEFAULT_SETTINGS, roles: { small: 'mine:3b' } },
      '/data',
      {},
      '/h',
      'qwen3.5:2b',
    )
    expect(chosen.roles).toEqual({ small: 'mine:3b' })
    expect(toCoreConfig(DEFAULT_SETTINGS, '/data', {}, '/h').roles).toBeUndefined()
  })

  it('hands the core the decision model, on Ollama only', () => {
    const config = toCoreConfig(DEFAULT_SETTINGS, '/data', {}, '/h', undefined, 'tev1:0.8b')
    expect(config.decision).toEqual({ model: 'tev1:0.8b', warm: true })
    const other = toCoreConfig(
      {
        ...DEFAULT_SETTINGS,
        runtime: { kind: 'openai-compatible', baseUrl: 'http://127.0.0.1:1234' },
      },
      '/data',
      {},
      '/h',
      undefined,
      'tev1:0.8b',
    )
    expect(other.decision).toBeUndefined()
    expect(toCoreConfig(DEFAULT_SETTINGS, '/data', {}, '/h').decision).toBeUndefined()
  })

  it('warms the decision model unless the orchestrator is switched off', () => {
    const off = { ...DEFAULT_SETTINGS, orchestrator: false }
    expect(toCoreConfig(off, '/d', {}, '/h', undefined, 'tev1:0.8b').decision?.warm).toBe(false)
    const on = { ...DEFAULT_SETTINGS, orchestrator: true }
    expect(toCoreConfig(on, '/d', {}, '/h', undefined, 'tev1:0.8b').decision?.warm).toBe(true)
  })

  it('passes the search switches to the core, on unless false', () => {
    const off = toCoreConfig(
      { ...DEFAULT_SETTINGS, search: { ddgs: true, cloudKeyless: false, browserFallback: false } },
      '/data',
      {},
      '/h',
    )
    expect(off.search).toEqual({ cloudKeyless: false, browserFallback: false })
  })

  it('passes the browser switch to the core', () => {
    const on = toCoreConfig({ ...DEFAULT_SETTINGS, browser: { enabled: true } }, '/data', {}, '/h')
    expect(on).toMatchObject({ browser: { enabled: true } })
  })

  it('passes social X, roles and the router policy to the core', () => {
    const config = toCoreConfig(
      {
        ...DEFAULT_SETTINGS,
        socialX: true,
        roles: { coder: 'qwen3-coder', small: 'phi' },
        routerPolicy: { rules: [] },
      },
      '/data',
      {},
      '/h',
    )
    expect(config).toMatchObject({
      social: { x: true },
      roles: { coder: 'qwen3-coder', small: 'phi' },
      routerPolicy: { rules: [] },
    })
  })

  it('computer use is off by default, and the setting turns it on for the core', () => {
    expect(defaultSettings({}).computerUse).toBeUndefined()
    const off = toCoreConfig(DEFAULT_SETTINGS, '/data', {}, '/h')
    expect(off).toMatchObject({ computer: { enabled: false } })
    const on = toCoreConfig({ ...DEFAULT_SETTINGS, computerUse: true }, '/data', {}, '/h')
    expect(on).toMatchObject({ computer: { enabled: true } })
    expect(() => {
      assertValidSettings({ ...DEFAULT_SETTINGS, computerUse: true }, '/data', {}, '/h')
    }).not.toThrow()
  })

  it('passes the switched-off skills and the trusted projects to the core', () => {
    expect(toCoreConfig(DEFAULT_SETTINGS, '/data', {}, '/h')).toMatchObject({
      skills: { disabled: [], trustedProjects: [] },
    })
    const off = toCoreConfig(
      { ...DEFAULT_SETTINGS, skills: { disabled: ['a'], trustedProjects: ['p1'] } },
      '/data',
      {},
      '/h',
    )
    expect(off).toMatchObject({ skills: { disabled: ['a'], trustedProjects: ['p1'] } })
  })

  it('caps both skills lists at 500 entries', () => {
    const many = Array.from({ length: 501 }, (_, i) => `n${String(i)}`)
    const ok = (skills: Settings['skills']): boolean =>
      SettingsSchema.safeParse({ ...DEFAULT_SETTINGS, skills }).success
    expect(ok({ disabled: many.slice(0, 500), trustedProjects: [] })).toBe(true)
    expect(ok({ disabled: many, trustedProjects: [] })).toBe(false)
    expect(ok({ disabled: [], trustedProjects: many })).toBe(false)
  })

  it('reads old settings that have no trustedProjects as none trusted', () => {
    const parsed = SettingsSchema.parse({ ...DEFAULT_SETTINGS, skills: { disabled: ['a'] } })
    expect(parsed.skills).toEqual({ disabled: ['a'], trustedProjects: [] })
  })

  it('the default permission mode is left out until chosen, and reaches the core when set', () => {
    expect(defaultSettings({}).permissions).toBeUndefined()
    expect(toCoreConfig(DEFAULT_SETTINGS, '/data', {}, '/h')).not.toHaveProperty('permissions')
    const auto = { ...DEFAULT_SETTINGS, permissions: { defaultMode: 'auto' as const } }
    expect(toCoreConfig(auto, '/data', {}, '/h')).toMatchObject({
      permissions: { defaultMode: 'auto' },
    })
    expect(() => {
      assertValidSettings(auto, '/data', {}, '/h')
    }).not.toThrow()
    const bad = { ...DEFAULT_SETTINGS, permissions: { defaultMode: 'yolo' } }
    expect(SettingsSchema.safeParse(bad).success).toBe(false)
  })

  it('screen viewing is off by default, separate from computer use, and the setting reaches the core', async () => {
    expect(defaultSettings({}).screen).toBeUndefined()
    expect(toCoreConfig(DEFAULT_SETTINGS, '/data', {}, '/h')).toMatchObject({
      screen: { enabled: false },
    })
    const on = toCoreConfig({ ...DEFAULT_SETTINGS, screen: { enabled: true } }, '/data', {}, '/h')
    expect(on).toMatchObject({ screen: { enabled: true }, computer: { enabled: false } })
    expect(() => {
      assertValidSettings({ ...DEFAULT_SETTINGS, screen: { enabled: true } }, '/data', {}, '/h')
    }).not.toThrow()
    expect(
      SettingsSchema.safeParse({ ...DEFAULT_SETTINGS, screen: { enabled: 'yes' } }).success,
    ).toBe(false)
    const store = createFileSettingsStore({
      path: join(dir, 'screen.json'),
      defaults: DEFAULT_SETTINGS,
    })
    await store.save({ ...DEFAULT_SETTINGS, screen: { enabled: true } })
    expect((await store.load()).screen).toEqual({ enabled: true })
  })

  it('saves and loads computerUse, and refuses a value that is not a boolean', async () => {
    const path = join(dir, 'computer.json')
    const store = createFileSettingsStore({ path, defaults: DEFAULT_SETTINGS })
    await store.save({ ...DEFAULT_SETTINGS, computerUse: true })
    expect((await store.load()).computerUse).toBe(true)
    expect(SettingsSchema.safeParse({ ...DEFAULT_SETTINGS, computerUse: 'yes' }).success).toBe(
      false,
    )
    expect(SettingsSchema.parse(DEFAULT_SETTINGS).computerUse).toBeUndefined()
  })

  it('knows every router role, refuses an unknown one, and survives a bad policy', () => {
    const roles = Object.fromEntries(MODEL_ROLES.map((role) => [role, 'm']))
    expect(SettingsSchema.safeParse({ ...DEFAULT_SETTINGS, roles }).success).toBe(true)
    expect(SettingsSchema.safeParse({ ...DEFAULT_SETTINGS, roles: { huge: 'm' } }).success).toBe(
      false,
    )
    const bad = { ...DEFAULT_SETTINGS, roles, routerPolicy: { nonsense: true } }
    expect(() => {
      assertValidSettings(bad, '/data', {}, '/h')
    }).not.toThrow()
    const core = createSirusCore(toCoreConfig(bad, '/data', {}, '/h'))
    expect(core).toBeDefined()
  })

  it('uses ~/SIRUS Workspace, outside the data folder, when none is set', () => {
    const roots = toCoreConfig(DEFAULT_SETTINGS, '/data', {}, '/home/u').workspaceRoots
    expect(roots).toEqual(['/home/u/SIRUS Workspace'])
    expect(defaultWorkspace('/home/u')).toBe('/home/u/SIRUS Workspace')
    expect(roots[0]?.startsWith('/data')).toBe(false)
    const own = toCoreConfig({ ...DEFAULT_SETTINGS, workspaceRoots: ['/mine'] }, '/data', {}, '/h')
    expect(own.workspaceRoots).toEqual(['/mine'])
  })

  it('rejects bad values', () => {
    expect(() => {
      assertValidSettings(DEFAULT_SETTINGS, '/data', {}, '/home/u')
    }).not.toThrow()
    expect(() => {
      assertValidSettings({ ...DEFAULT_SETTINGS, workspaceRoots: ['relative'] }, '/data', {}, '/h')
    }).toThrow()
    expect(() => {
      assertValidSettings(
        { ...DEFAULT_SETTINGS, runtime: { kind: 'ollama', baseUrl: 'nope' } },
        '/data',
        {},
        '/h',
      )
    }).toThrow()
  })
})

describe('parseArgs', () => {
  it('reads the flags and SIRUS_PORT', () => {
    expect(
      parseArgs(
        [
          '--port',
          '8123',
          '--data-dir',
          '/d',
          '--dev-origin',
          'http://localhost:5173/x',
          '--dev-origin',
          'http://127.0.0.1:5173',
        ],
        {},
      ),
    ).toEqual({
      port: 8123,
      dataDir: '/d',
      devOrigins: ['http://localhost:5173', 'http://127.0.0.1:5173'],
    })
    expect(parseArgs([], { SIRUS_PORT: '9001' }).port).toBe(9001)
    expect(parseArgs(['--port', '1'], { SIRUS_PORT: '9001' }).port).toBe(1)
    expect(parseArgs([], {})).toEqual({ port: undefined, dataDir: undefined, devOrigins: [] })
  })

  it('rejects unknown flags, missing values and bad ports', () => {
    expect(() => parseArgs(['--nope', '1'], {})).toThrow('Unknown option')
    expect(() => parseArgs(['--port'], {})).toThrow('needs a value')
    expect(() => parseArgs(['--port', 'x'], {})).toThrow()
    expect(() => parseArgs(['--dev-origin', 'not a url'], {})).toThrow()
  })
})
