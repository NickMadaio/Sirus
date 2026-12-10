import { describe, expect, it } from 'vitest'
import type { BrowserManager } from '@sirus/browser'
import { SirusCoreConfigSchema, type SirusCoreConfig } from './config.js'
import { searchProviders } from './search-wiring.js'

const config = (extra: Record<string, unknown> = {}): SirusCoreConfig =>
  SirusCoreConfigSchema.parse({
    runtime: { kind: 'ollama', baseUrl: 'http://127.0.0.1:11434' },
    dataDir: '/data',
    workspaceRoots: ['/work'],
    ...extra,
  })

const fakeBrowser = (status: string, html = ''): BrowserManager =>
  ({ status: () => status, render: () => Promise.resolve(html) }) as unknown as BrowserManager

const ids = (cfg: SirusCoreConfig, browser = fakeBrowser('missing')): readonly string[] =>
  searchProviders({
    config: cfg,
    fetch: () => Promise.reject(new Error('no network in tests')),
    exec: () => Promise.reject(new Error('no programs in tests')),
    browser,
    version: '1.0.0',
  }).map((p) => p.id)

describe('the search chain order', () => {
  it('on a clean machine: SearXNG, ddgs (when installed), Tavily keyless, then the reference sources', () => {
    expect(ids(config())).toEqual(['searxng', 'ddgs', 'tavily-keyless', 'wikipedia', 'ddg-instant'])
  })

  it('puts the browser scraper before the reference-only sources', () => {
    expect(ids(config({ browser: { enabled: true } }))).toEqual([
      'searxng',
      'ddgs',
      'tavily-keyless',
      'browser',
      'wikipedia',
      'ddg-instant',
    ])
  })

  it('puts the user keys first, in order, and skips keyless Tavily when a Tavily key exists', () => {
    const keys = { braveApiKey: 'b', tavilyApiKey: 't', exaApiKey: 'e' }
    expect(ids(config({ search: keys }))).toEqual([
      'searxng',
      'brave',
      'tavily',
      'exa',
      'ddgs',
      'wikipedia',
      'ddg-instant',
    ])
  })

  it('leaves out what the user switched off', () => {
    const off = config({ ddgs: false, search: { cloudKeyless: false } })
    expect(ids(off)).toEqual(['searxng', 'wikipedia', 'ddg-instant'])
  })

  it('has the browser scraper only when the browser is on and the fallback allowed', () => {
    expect(ids(config({ browser: { enabled: true } }))).toContain('browser')
    expect(
      ids(config({ browser: { enabled: true }, search: { browserFallback: false } })),
    ).not.toContain('browser')
    expect(ids(config()).includes('browser')).toBe(false)
  })

  it('the scraper refuses until the browser is installed, then renders through it', async () => {
    const cfg = config({ browser: { enabled: true } })
    const run = (browser: BrowserManager) => {
      const providers = searchProviders({
        config: cfg,
        fetch: () => Promise.reject(new Error('no network')),
        exec: () => Promise.reject(new Error('no programs')),
        browser,
        version: '1.0.0',
      })
      return providers.find((p) => p.id === 'browser')?.search('q', { limit: 1 })
    }
    await expect(run(fakeBrowser('missing'))).rejects.toMatchObject({ code: 'unsupported' })
    expect(await run(fakeBrowser('ready', '<html></html>'))).toEqual([])
  })

  it('looks for SearXNG lazily and says so when none runs', async () => {
    const [searxng] = searchProviders({
      config: config(),
      fetch: () => Promise.reject(new Error('refused')),
      exec: () => Promise.reject(new Error('x')),
      browser: fakeBrowser('missing'),
      version: '1.0.0',
    })
    await expect(searxng?.search('q', { limit: 1 })).rejects.toThrow(/No SearXNG/)
  })
})

describe('search keys from the keychain', () => {
  const secrets = (saved: Record<string, string>) => ({
    supported: true,
    get: (account: string) => Promise.resolve(saved[account]),
    set: () => Promise.resolve(),
    remove: () => Promise.resolve(),
  })
  const build = (saved: Record<string, string>) =>
    searchProviders({
      config: config(),
      fetch: () => Promise.reject(new Error('no network in tests')),
      exec: () => Promise.reject(new Error('no programs in tests')),
      browser: fakeBrowser('missing'),
      version: '1.0.0',
      secrets: secrets(saved),
    })

  it('puts the keyed providers after SearXNG, before keyless Tavily', () => {
    expect(build({}).map((p) => p.id)).toEqual([
      'searxng',
      'brave',
      'tavily',
      'exa',
      'ddgs',
      'tavily-keyless',
      'wikipedia',
      'ddg-instant',
    ])
  })

  it('makes keyless Tavily step aside once a Tavily key is saved', async () => {
    const keyless = (saved: Record<string, string>) =>
      build(saved).find((p) => p.id === 'tavily-keyless')
    expect(await keyless({})?.isAvailable?.()).toBe(true)
    expect(await keyless({ tavily: 'tvly-key-value' })?.isAvailable?.()).toBe(false)
  })
})
