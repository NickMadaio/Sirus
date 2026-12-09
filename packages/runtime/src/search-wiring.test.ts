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
  it('on a clean machine: SearXNG, Tavily keyless, ddgs, then the reference sources', () => {
    expect(ids(config())).toEqual(['searxng', 'tavily-keyless', 'ddgs', 'wikipedia', 'ddg-instant'])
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

  it('ends with the browser scraper only when the browser is on and the fallback allowed', () => {
    const on = config({ browser: { enabled: true } })
    expect(ids(on).at(-1)).toBe('browser')
    expect(
      ids(config({ browser: { enabled: true }, search: { browserFallback: false } })).at(-1),
    ).toBe('ddg-instant')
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
      return providers.at(-1)?.search('q', { limit: 1 })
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
