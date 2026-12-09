import { describe, expect, it } from 'vitest'
import type { SearchChain } from '@sirus/web'
import { SirusCoreConfigSchema } from './config.js'
import { socialWebSearch } from './assemble.js'

const base = { runtime: { kind: 'ollama', baseUrl: 'http://127.0.0.1:11434' }, dataDir: '/d' }

describe('social config', () => {
  it('keeps X off unless it is turned on', () => {
    const parse = (extra: object) =>
      SirusCoreConfigSchema.parse({ ...base, workspaceRoots: ['/w'], ...extra }).social
    expect(parse({})?.x).not.toBe(true)
    expect(parse({ social: {} })).toEqual({ x: false })
    expect(parse({ social: { x: true } })).toEqual({ x: true })
  })
})

describe('socialWebSearch', () => {
  it('maps the chain results to web hits and passes the limit and signal', async () => {
    const seen: unknown[] = []
    const chain: SearchChain = {
      providerIds: ['p'],
      search: (query, options) => {
        seen.push([query, options.limit, options.signal])
        return Promise.resolve({
          provider: 'p',
          attempts: [],
          results: [
            {
              title: 'T',
              url: 'https://a.test/',
              snippet: 's',
              engine: 'e',
              publishedAt: '2026-01-01',
            },
            { title: 'U', url: 'https://b.test/', snippet: '' },
          ],
        })
      },
    }
    const signal = new AbortController().signal
    const hits = await socialWebSearch(chain)('q', { limit: 3, signal })
    expect(hits).toEqual([
      { title: 'T', url: 'https://a.test/', snippet: 's', publishedAt: '2026-01-01' },
      { title: 'U', url: 'https://b.test/', snippet: '' },
    ])
    expect(seen).toEqual([['q', 3, signal]])
  })
})
